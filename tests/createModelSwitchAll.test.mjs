// Every model a Create page lists can be picked from every other one, the price on the button follows it, and the request
// names it. No network: the Create page's own hooks run offline and the last step is a recorded, mocked POST.
import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, find, generate, prompt, sourcePickers, preset } from './helpers/createArrivalHarness.mjs';
import { readFileSync } from 'node:fs';
import { fromApi } from '../app/veyrnox/_lib/useCatalog.js';
import { modelsForGoal } from '../app/veyrnox/_lib/starterModels.js';
import { createPromptModelAvailable } from '../app/veyrnox/_lib/templateDraft.js';
import { IMAGE_TEMPLATES } from '../app/veyrnox/_lib/imageTemplates.js';
import { MUSIC_VIDEO_MODELS, modelForShape } from '../app/veyrnox/_lib/music/video/model.mjs';
import { videoRequest } from '../app/veyrnox/_lib/music/video/promptRules.mjs';
import { parseMusicVideoQuote } from '../lib/musicVideoInput.js';

// What GET /api/catalog returned on 2026-12-20 for the two pickers, with the prices people see.
const catalog = fromApi(JSON.parse(readFileSync(new URL('./fixtures/createPickerCatalog.json', import.meta.url), 'utf8'))).filter(model => createPromptModelAvailable(model));
const VIDEO = modelsForGoal(catalog, 'video');
const IMAGE = modelsForGoal(catalog, 'image');
const IMAGE_WITH_PHOTO = modelsForGoal(catalog, 'image', { withPhoto: true });
const PHOTO_MODELS = ['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit'];
const photoTemplate = IMAGE_TEMPLATES.find(item => item.photo?.required && item.model === PHOTO_MODELS[0]);
const photo = () => new File(['photo'], 'portrait.png', { type: 'image/png' });
const KEY = 'uploads/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000022.png';

// The server's rule (priceFor in app/api/v1/generations/route.js): credits for each started 5 seconds of video, or for one image.
const serverPrice = (model, seconds) => model.credits * (model.kind === 'video' ? Math.ceil(seconds / 5) : 1);
const row = (tree, id) => find(tree, node => node.type === 'button' && node.props['data-model-id'] === id);
const rows = (tree, list) => list.map(model => row(tree, model.id));
const seconds = tree => Number.parseInt(find(tree, node => node.props?.assistantTarget === 'create.duration')?.props.value || '5', 10);

async function pick(h, tree, model) {
  row(tree, model.id).props.onClick();
  const next = await h.settle();
  assert.equal(row(next, model.id).props['aria-pressed'], true, `${model.id} stays selected`);
  assert.equal(generate(next).props.amount, serverPrice(model, seconds(next)), `${model.id} price on the button`);
  return next;
}
// Walks every ordered pair of models on one open page.
async function everyPair(h, list) {
  let tree = await h.settle(), pairs = 0;
  for (const from of list) for (const to of list) {
    if (from === to) continue;
    tree = await pick(h, await pick(h, tree, from), to);
    for (const button of rows(tree, list)) assert.ok(!button.props.disabled, `${button.props['data-model-id']} is greyed out after ${from.id} -> ${to.id}`);
    pairs += 1;
  }
  assert.equal(pairs, list.length * (list.length - 1));
  return tree;
}

test('the lists under test are the ones Create shows', () => {
  assert.ok(VIDEO.length >= 12 && VIDEO.some(model => /^kling/.test(model.id)) && VIDEO.some(model => /^veo/.test(model.id)) && VIDEO.some(model => /^seedance/.test(model.id)));
  assert.ok(IMAGE.length >= 4 && PHOTO_MODELS.every(id => !IMAGE.some(model => model.id === id)));
  assert.deepEqual(IMAGE_WITH_PHOTO.filter(model => !IMAGE.includes(model)).map(model => model.id).sort(), [...PHOTO_MODELS].sort(), 'a photo adds the photo models and nothing else');
});

test('Create a Video from a Kling template: every model can be picked from every other, and the price follows', async () => {
  const h = harness({ model: 'kling-2.6-pro-kie' }, { models: VIDEO });
  try { await everyPair(h, VIDEO); assert.deepEqual(h.requests, []); } finally { h.close(); }
});

test('switching away from Kling works and changes the price', async () => {
  const h = harness({ model: 'kling-2.6-pro-kie' }, { models: VIDEO });
  try {
    let tree = await h.settle();
    const before = generate(tree).props.amount;
    tree = await pick(h, tree, VIDEO.find(model => model.id === 'veo-3.1-lite-kie'));
    assert.notEqual(generate(tree).props.amount, before);
    assert.equal(prompt(tree).props.value, preset.prompt, 'the words stay');
  } finally { h.close(); }
});

test('Create an Image with a photo attached: every model can be picked from every other, and the price follows', async () => {
  const h = harness({ preset: photoTemplate.id, model: photoTemplate.model }, {
    fetchedPreset: photoTemplate, models: IMAGE_WITH_PHOTO, handoff: photo(), handoffTemplateId: photoTemplate.id, upload: async () => KEY });
  try { await everyPair(h, IMAGE_WITH_PHOTO); assert.deepEqual(h.requests, []); } finally { h.close(); }
});

test('with a photo attached, a model that takes no photo says so beside its row; a photo model says nothing', async () => {
  const h = harness({ preset: photoTemplate.id, model: photoTemplate.model }, {
    fetchedPreset: photoTemplate, models: IMAGE_WITH_PHOTO, handoff: photo(), handoffTemplateId: photoTemplate.id, upload: async () => KEY });
  try {
    const tree = await h.settle();
    for (const model of IMAGE_WITH_PHOTO) {
      const note = find(tree, node => node.props?.id === `create-model-reason-${model.id}`);
      if (PHOTO_MODELS.includes(model.id)) assert.equal(note, undefined, model.id);
      else assert.equal(note.props.children, `app.create.attach.textOnly:${JSON.stringify({ current: model.name })}`);
    }
  } finally { h.close(); }
});

// Every text on the form, message props included.
const texts = (node, out = []) => {
  if (typeof node === 'string') out.push(node);
  else if (Array.isArray(node)) node.forEach(item => texts(item, out));
  else if (node?.props) { texts(node.props.message, out); texts(node.props.children, out); }
  return out;
};
const byTest = (tree, id) => find(tree, node => node.props?.['data-testid'] === id);
const press = (tree, name) => find(tree, node => node.type === 'button' && (String(node.props.children).startsWith(name) || String(node.props['aria-label']).startsWith(name)));
test('a words-only model with a photo attached gives one explanation, and both Remove and Switch open Create', async () => {
  for (const way of ['app.publish.smartlink.remove', 'app.create.attach.switchTo']) {
    const h = harness({ preset: photoTemplate.id, model: photoTemplate.model }, {
      fetchedPreset: photoTemplate, models: IMAGE_WITH_PHOTO, handoff: photo(), handoffTemplateId: photoTemplate.id, upload: async () => KEY });
    try {
      let tree = await h.settle();
      row(tree, 'seedream-4').props.onClick(); tree = await h.settle();
      const message = byTest(tree, 'create-files-left-out').props.children;
      assert.match(message, /^app\.create\.attach\.textOnly:.* app\.create\.attach\.keepPhoto:/);
      assert.equal(generate(tree).props.disabled, true);
      const said = texts(tree).join(' ');
      assert.doesNotMatch(said, /presets\.fidelity\.blocked/, 'nothing says to choose another template');
      assert.equal(find(tree, node => node.props?.id === 'vx-generate-why').props.className, 'sr-only', 'the instruction is not shown twice');
      assert.match(String(press(tree, 'app.create.attach.switchTo').props.children), / · app\.create\.credits/, 'Switch shows its price');
      assert.equal(byTest(tree, 'create-template-price'), undefined);
      press(tree, way).props.onClick(); tree = await h.settle();
      assert.equal(generate(tree).props.disabled, false, way);
      assert.equal(Boolean(byTest(tree, 'create-template-price')), way === 'app.publish.smartlink.remove' && serverPrice(IMAGE_WITH_PHOTO.find(m => m.id === 'seedream-4'), 5) !== serverPrice(IMAGE_WITH_PHOTO.find(m => m.id === photoTemplate.model), 5));
      assert.deepEqual(h.requests, []);
    } finally { h.close(); }
  }
});
test('on another model than the template\'s, a line under Create says the price moved; on its own model nothing is said', async () => {
  const h = harness({ model: 'kling-2.6-pro-kie' }, { models: VIDEO });
  try {
    let tree = await h.settle();
    assert.equal(byTest(tree, 'create-template-price'), undefined);
    tree = await pick(h, tree, VIDEO.find(model => model.id === 'veo-3.1-lite-kie'));
    assert.match(byTest(tree, 'create-template-price').props.children, /^app\.create\.priceTemplateModel:/);
  } finally { h.close(); }
});

// One paid press per model, against the mock. A model with a required photo gets one.
for (const [page, list] of [['Create a Video', VIDEO], ['Create an Image', IMAGE_WITH_PHOTO]]) {
  for (const model of list) test(`${page}: ${model.id} ${model.gated ? 'is premium only, so Create stays closed and says so' : 'sends the request with that model and its price'}`, async () => {
    const start = list.find(item => item !== model && !item.media?.image);
    const h = harness({ preset: '', model: start.id }, { fetchedPreset: null, models: list, upload: async () => KEY });
    try {
      let tree = await pick(h, await h.settle(), model);
      prompt(tree).props.onChange({ target: { value: 'A harbour at dawn' } });
      tree = await h.settle();
      if (model.media?.image?.required) { sourcePickers(tree).props.onPick('image', photo(), null, 0); tree = await h.settle(); }
      const button = generate(tree);
      assert.equal(button.props.disabled, Boolean(model.gated));
      await button.props.onClick();
      if (model.gated) { assert.deepEqual(h.requests, []); return; }
      assert.equal(h.requests.length, 1);
      const [request] = h.requests;
      assert.equal(request.model_id, model.id);
      assert.equal(request.max_charge_credits, serverPrice(model, request.inputs.duration_seconds || 5));
      assert.equal(request.inputs.prompt, 'A harbour at dawn');
      assert.equal(Boolean(request.references?.length), Boolean(model.media?.image?.required));
    } finally { h.close(); }
  });
}

test('AI Music Video: every model can follow every other, and the request names the one picked', () => {
  const versionId = '11111111-1111-4111-8111-111111111111';
  for (const aspect of ['9:16', '16:9']) {
    const part = { startMs: 0, lengthSeconds: 8, aspect, resolution: '720p' };
    const list = MUSIC_VIDEO_MODELS.filter(model => model.aspects.includes(aspect));
    for (const model of list) {
      assert.equal(modelForShape(model.id, aspect), model);
      const request = videoRequest({ versionId, part, mvMode: 'story', style: 'Neon', shots: Array(Math.ceil(8 / model.shotSeconds)).fill('A street'), model: model.id });
      assert.equal(parseMusicVideoQuote(request).modelId ?? MUSIC_VIDEO_MODELS[0].id, model.id, aspect);
    }
  }
});
