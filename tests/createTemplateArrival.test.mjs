import { loadCreateFlow } from './helpers/createRuntime.mjs';
import { readCreateSource } from './helpers/createSource.mjs';
import * as createAttach from '../lib/createAttach.mjs';
import * as ownerProofOverlay from '../lib/ownerProofOverlay.mjs';
import { IMAGE_TEMPLATES } from '../app/veyrnox/_lib/imageTemplates.js';
import { registerPhotoArrivalTests, registerSyntxOverrideArrivalTests } from './helpers/imageTemplatePhotoChecks.mjs';
import * as imageTemplateModels from '../app/veyrnox/_lib/imageTemplateModels.js';
import test from 'node:test';
import { fromFallback as imageFallbackCatalog } from '../app/veyrnox/_lib/useCatalog.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as templateDraft from '../app/veyrnox/_lib/templateDraft.js';
import * as templateMediaHandoff from '../app/veyrnox/_lib/templateMediaHandoff.js';
import * as landingDraft from '../app/veyrnox/_lib/landingDraft.js';
import * as tokens from '../app/veyrnox/_lib/tokens.js';
import * as generationSettings from '../app/veyrnox/_lib/generationSettings.js';
import * as imageBatch from '../app/veyrnox/_lib/imageBatch.js';
import * as freeAllowance from '../app/veyrnox/_lib/freeAllowance.js';
import * as promptBox from '../app/veyrnox/_lib/promptBox.js';
import * as generateHint from '../app/veyrnox/_lib/generateHint.js';
import * as chatMedia from '../app/veyrnox/_lib/chatMedia.js';
import * as generationSlots from '../lib/generationSourceSlots.mjs';
import * as aspectShapes from '../lib/aspectShapes.mjs';
import * as templateStart from '../lib/templateStartCheck.js';
import * as promptLimits from '../lib/generationPromptLimits.js';
import * as publicModelIds from '../lib/publicModelIds.js';

import { TemplatePicker, harness, find, control, generate, prompt, why, card, sourcePickers, addFilesDialog, original, other, audio, preset } from './helpers/createArrivalHarness.mjs';

test('Create opens audio templates in-page and leaves the current draft mounted', async () => {
  const h = harness({ preset: '', model: audio.id }, { fetchedPreset: null, models: [original, audio] });
  try {
    const tree = await h.settle();
    const button = find(tree, node => node.props?.['data-testid'] === 'create-open-templates');
    assert.equal(button.props['aria-label'], 'label.Templates');
    button.props.onClick();
    const after = await h.settle();
    assert.deepEqual(h.navigations, []);
    assert.ok(find(after, node => node.type === TemplatePicker));
  } finally { h.close(); }
});

test('Create keeps image template browsing in its picker with the generic label', async () => {
  const h = harness({ preset: '', model: original.id }, { fetchedPreset: null, models: [original, audio] });
  try {
    let tree = await h.settle();
    const button = find(tree, node => node.props?.['data-testid'] === 'create-open-templates');
    assert.equal(button.props['aria-label'], 'label.Templates');
    button.props.onClick();
    tree = await h.settle();
    assert.ok(find(tree, node => node.type === TemplatePicker));
    assert.deepEqual(h.navigations, []);
  } finally { h.close(); }
});

test('Create arrival applies URL recipe and submits original-model attribution only on the original model', async () => {
  for (const model of [original, other]) for (const durationSeconds of [5, 10]) for (const blocked of [false, true]) {
    const h = harness({ model: model.id, aspect: '4:5', duration: `${durationSeconds}s` }, {
      blocked, saved: { ...preset, model: original.id, templateId: preset.id, durationSeconds: durationSeconds === 5 ? 10 : 5 },
    });
    try {
      const tree = await h.settle();
      assert.equal(prompt(tree).props.value, preset.prompt);
      assert.equal(control(tree, 'duration').props.value, `${durationSeconds}s`);
      assert.equal(control(tree, 'aspect').props.value, model === original ? '9:16' : '4:5');
      assert.equal(card(tree)?.props.preset ?? null, preset); // the template stays on screen on any model
      assert.equal(Boolean(card(tree)?.props.otherModelName), model !== original);
      assert.deepEqual(card(tree).props.settings, {
        prompt: preset.prompt,
        model: model.name,
        aspect: model === original ? '9:16' : '4:5',
        duration: `${durationSeconds}s`,
        sourceRequired: false,
        sourceLabel: '',
      });
      assert.equal(typeof card(tree).props.onEdit, 'function');
      assert.equal(generate(tree).props.disabled, false);
      await generate(tree).props.onClick();
      assert.equal(h.requests.length, 1);
      assert.deepEqual(h.requests[0].inputs, { prompt: preset.prompt, aspect_ratio: model === original ? '9:16' : '4:5', duration_seconds: durationSeconds, negative_prompt: preset.negativePrompt });
      assert.equal(h.requests[0].model_id, model.id);
      assert.equal(h.requests[0].preset, model === original ? preset.id : undefined);
    } finally { h.close(); }
  }
});

test('Create waits for live catalog validation, rejects gated URL model, and ignores another template draft', async () => {
  for (const requested of ['unknown', other.id]) {
    const h = harness({ model: requested }, { loading: true, models: [original, { ...other, gated: true }], saved: { prompt: 'Unrelated', model: other.id, templateId: 'other-template', aspect: '1:1', durationSeconds: 5 } });
    try {
      await h.settle();
      h.catalogReady();
      const tree = await h.settle();
      assert.equal(prompt(tree).props.value, preset.prompt);
      assert.equal(control(tree, 'duration').props.value, '10s');
      assert.equal(card(tree).props.preset, preset);
      await generate(tree).props.onClick();
      assert.equal(h.requests[0].model_id, original.id);
    } finally { h.close(); }
  }
});

test('changing model inside Create keeps personal edits and never reapplies the arrival recipe', async () => {
  const h = harness({ model: original.id, duration: '10s' });
  try {
    let tree = await h.settle();
    prompt(tree).props.onChange({ target: { value: 'Personal edit after arrival' } });
    control(tree, 'duration').props.onChange('5s');
    find(tree, node => node.props?.['data-model-id'] === other.id).props.onClick();
    tree = await h.settle();
    assert.equal(prompt(tree).props.value, 'Personal edit after arrival');
    assert.equal(control(tree, 'duration').props.value, '5s');
    assert.equal(card(tree)?.props.preset ?? null, preset); // still shown after the model change, flagged as made for another model
    assert.ok(card(tree).props.otherModelName);
    await generate(tree).props.onClick();
    assert.equal(h.requests[0].preset, undefined); // but not sent: the gateway takes a template only on its own model
    assert.equal(h.requests[0].inputs.prompt, 'Personal edit after arrival');
  } finally { h.close(); }
});

test('the linked template summary follows live prompt, duration and aspect edits', async () => {
  const h = harness({ model: original.id, duration: '10s' });
  try {
    let tree = await h.settle();
    prompt(tree).props.onChange({ target: { value: 'My adjusted template scene' } });
    control(tree, 'duration').props.onChange('5s');
    control(tree, 'aspect').props.onChange('16:9');
    tree = await h.settle();
    assert.deepEqual(card(tree).props.settings, {
      prompt: 'My adjusted template scene',
      model: original.name,
      aspect: '16:9',
      duration: '5s',
      sourceRequired: false,
      sourceLabel: '',
    });
  } finally { h.close(); }
});

test('the linked template summary shows the same provider-adjusted duration as its control', async () => {
  const adjusted = { ...original, presentation: { durationByOption: { 5: 6 } } };
  const h = harness({ model: original.id, duration: '5s' }, { models: [adjusted, other] });
  try {
    const tree = await h.settle();
    assert.equal(card(tree).props.settings.duration, '6s');
    assert.match(control(tree, 'duration').props.formatOption('5s'), /6s/);
  } finally { h.close(); }
});

test('template summary navigation focuses the visible selected control and safe read-only cards', async () => {
  const h = harness({ model: original.id });
  const previousDocument = globalThis.document;
  try {
    let focused = '';
    const hiddenControl = { getClientRects: () => [], focus: () => { focused = 'hidden'; } };
    const visibleControl = { getClientRects: () => [{}], focus: () => { focused = 'visible'; } };
    const modelSection = {
      scrollIntoView() {}, matches: () => false, hasAttribute: () => false,
      querySelectorAll: selector => selector.startsWith('[aria-pressed') ? [hiddenControl] : [hiddenControl, visibleControl],
    };
    const costSection = {
      scrollIntoView() {}, matches: () => false, hasAttribute: () => false, querySelectorAll: () => [],
      focus: () => { focused = 'cost'; },
    };
    globalThis.document = {
      querySelector: selector => selector.includes('create.models') ? modelSection : selector.includes('create.cost') ? costSection : null,
    };
    const tree = await h.settle();
    card(tree).props.onEdit('models');
    assert.equal(focused, 'visible');
    card(tree).props.onEdit('cost');
    assert.equal(focused, 'cost');
    assert.equal(costSection.tabIndex, -1);
  } finally {
    globalThis.document = previousDocument;
    h.close();
  }
});

test('template source summary keeps an attached photo editable after changing models', async () => {
  const photo = Object.assign(new Blob(['photo'], { type: 'image/jpeg' }), { name: 'other-reference.jpg' });
  const otherWithMedia = { ...other, media: { image: { required: true, maxFiles: 1 } } };
  const h = harness({ model: other.id }, { models: [original, otherWithMedia] });
  const previousDocument = globalThis.document;
  try {
    let tree = await h.settle();
    sourcePickers(tree).props.onPick('image', photo, null, 0);
    tree = await h.settle();
    assert.equal(card(tree).props.settings.sourceLabel, 'other-reference.jpg');

    let focused = false;
    const input = {
      focus() { focused = true; },
      getClientRects: () => [1],
    };
    const uploadSection = {
      scrollIntoView() {},
      matches: () => false,
      querySelectorAll: () => [input],
      hasAttribute: () => true,
    };
    globalThis.document = {
      querySelector: selector => selector.includes('create.upload') ? uploadSection : null,
    };
    card(tree).props.onEdit('upload');
    tree = await h.settle();
    assert.equal(focused, true);
    assert.equal(addFilesDialog(tree), undefined);
    assert.equal(sourcePickers(tree).props.sources.image.file, photo);
  } finally {
    globalThis.document = previousDocument;
    h.close();
  }
});

test('template source summary names an unlabeled attached Library asset', async () => {
  const withMedia = { ...original, media: { image: { required: true, maxFiles: 1 } } };
  const h = harness({ model: original.id }, { models: [withMedia] });
  try {
    let tree = await h.settle();
    sourcePickers(tree).props.onPick('image', null, { id: 'asset-1', url: 'https://example.test/image.jpg' }, 0);
    tree = await h.settle();
    assert.equal(card(tree).props.settings.sourceLabel, 'app.create.sources.image.label');
  } finally { h.close(); }
});

test('Create applies matching personal edits on another model and falls back to saved model without URL model', async () => {
  for (const params of [{ model: other.id }, {}]) {
    const h = harness(params, { saved: { prompt: 'Edited community scene', templateId: preset.id, model: other.id, aspect: '1:1', durationSeconds: 5, negativePrompt: 'No blur' } });
    try {
      const tree = await h.settle();
      assert.equal(prompt(tree).props.value, 'Edited community scene');
      assert.equal(control(tree, 'aspect').props.value, '1:1');
      assert.equal(control(tree, 'duration').props.value, '5s');
      await generate(tree).props.onClick();
      assert.equal(h.requests[0].model_id, other.id);
      assert.equal(h.requests[0].inputs.negative_prompt, 'No blur');
      assert.equal(h.requests[0].preset, undefined);
    } finally { h.close(); }
  }
});

test('ordinary Create drafts still arrive before the catalog and do not replay when it settles', async () => {
  const h = harness({ preset: '', model: original.id }, { loading: true, saved: { model: original.id, prompt: 'Ordinary studio draft' } });
  try {
    let tree = await h.settle();
    assert.equal(prompt(tree).props.value, 'Ordinary studio draft');
    prompt(tree).props.onChange({ target: { value: 'My edit while loading' } });
    h.catalogReady();
    tree = await h.settle();
    assert.equal(prompt(tree).props.value, 'My edit while loading');
    assert.equal(card(tree)?.props.preset ?? null, null);
  } finally { h.close(); }
});

test('Create still refuses missing required sources and prompts over 30,000', async () => {
  const withMedia = { ...original, media: { image: { required: true, maxFiles: 1 } } };
  for (const saved of [undefined]) {
    const h = harness({ model: original.id }, { models: [withMedia], saved });
    try {
      const tree = await h.settle();
      assert.equal(generate(tree).props.disabled, true);
      // The person is told what is missing instead of facing a silent grey button.
      assert.ok(why(tree), 'a disabled Generate says why');
      // (The harness stubs the error-copy table; generateHint.test.mjs checks each hint maps to real copy.)
      assert.equal(generate(tree).props['aria-describedby'], 'vx-generate-why');
      await generate(tree).props.onClick();
      assert.equal(h.requests.length, 0);
    } finally { h.close(); }
  }
  const h = harness({ model: original.id });
  try {
    prompt(await h.settle()).props.onChange({ target: { value: 'x'.repeat(30001) } });
    const tree = await h.settle();
    assert.equal(generate(tree).props.disabled, true);
    assert.match(why(tree), /PromptCount\.over/, 'the single status line explains the over-long prompt');
    await generate(tree).props.onClick();
    assert.equal(h.requests.length, 0);
  } finally { h.close(); }
});

test('a recovered source needing reattachment stays missing and opens Add files from the template summary', async () => {
  const withMedia = { ...original, media: { image: { required: true, maxFiles: 1 } } };
  const h = harness({ model: original.id }, { models: [withMedia], saved: {
    prompt: preset.prompt,
    model: original.id,
    templateId: preset.id,
    sources: { image: { needsUpload: true, label: 'old-reference.jpg' } },
  } });
  try {
    let tree = await h.settle();
    assert.equal(card(tree).props.settings.sourceLabel, '');
    card(tree).props.onEdit('upload');
    tree = await h.settle();
    assert.ok(addFilesDialog(tree));
  } finally { h.close(); }
});

test('Create consumes the one-time template photo into the required source slot', async () => {
  const photo = Object.assign(new Blob(['photo'], { type: 'image/jpeg' }), { name: 'portrait.jpg' });
  const withMedia = { ...original, media: { image: { required: true, maxFiles: 1 } } };
  const h = harness({ model: original.id }, { models: [withMedia], handoff: photo });
  try {
    const tree = await h.settle();
    assert.equal(sourcePickers(tree).props.sources.image.file, photo);
    assert.match(sourcePickers(tree).props.sources.image.previewUrl, /^blob:/);
    assert.equal(card(tree).props.settings.sourceLabel, 'portrait.jpg');
    assert.equal(generate(tree).props.disabled, false, 'no rights tick is asked for: the Terms carry the statement');
    assert.equal(templateMediaHandoff.takeTemplateMediaHandoff(globalThis.window, preset.id, original.id), null);
  } finally { h.close(); }
});

test('Create explains when a one-time template photo no longer matches the arriving model', async () => {
  const photo = Object.assign(new Blob(['photo'], { type: 'image/jpeg' }), { name: 'portrait.jpg' });
  const withMedia = { ...original, media: { image: { kind: 'image', required: true } } };
  const h = harness({ model: original.id }, { models: [withMedia, other], handoff: photo, handoffModelId: other.id });
  try {
    let tree = await h.settle();
    assert.equal(sourcePickers(tree).props.sources.image, undefined);
    assert.ok(find(tree, node => node.type === 'p' && node.props?.children === 'app.create.templatePhotoHandoff'));
    assert.equal(templateMediaHandoff.hasTemplateMediaHandoff(globalThis.window), false);
    sourcePickers(tree).props.onPick('image', photo, null, 0);
    tree = await h.settle();
    assert.equal(find(tree, node => node.type === 'p' && node.props?.children === 'app.create.templatePhotoHandoff'), undefined);
  } finally { h.close(); }
});

test('Create silently clears a one-time photo for another or missing template', async () => {
  const photo = Object.assign(new Blob(['photo'], { type: 'image/jpeg' }), { name: 'portrait.jpg' });
  for (const options of [
    { handoffTemplateId: 'another-template' },
    { handoffTemplateId: preset.id, fetchedPreset: null },
  ]) {
    const h = harness({ model: original.id }, { ...options, handoff: photo });
    try {
      const tree = await h.settle();
      assert.equal(find(tree, node => node.type === 'p' && node.props?.children === 'app.create.templatePhotoHandoff'), undefined);
      assert.equal(templateMediaHandoff.hasTemplateMediaHandoff(globalThis.window), false);
    } finally { h.close(); }
  }
});


test('real image templates arrive and submit image inputs without a video duration', async () => {
  const { IMAGE_TEMPLATES } = await import('../app/veyrnox/_lib/imageTemplates.js');
  const models = imageFallbackCatalog().filter(model => ['nano-banana-kie', 'nano-banana-pro-grsai', 'seedream-4'].includes(model.id)).map(model => ({ ...model, modality: 'text-to-image', credits: 7 }));
  for (const image of IMAGE_TEMPLATES.filter(p => !p.photo)) {
    const h = harness({ preset: image.id, model: image.model, duration: '10s' }, { fetchedPreset: image, models });
    try {
      const tree = await h.settle();
      assert.equal(prompt(tree).props.value, image.prompt);
      assert.equal(generate(tree).props.disabled, false);
      await generate(tree).props.onClick();
      assert.equal(h.requests[0].model_id, image.model);
      assert.equal(h.requests[0].inputs.prompt, image.prompt);
      assert.equal(h.requests[0].inputs.aspect_ratio, image.aspect);
      assert.equal('duration_seconds' in h.requests[0].inputs, false);
      assert.equal('durationSeconds' in h.requests[0].inputs, false);
      assert.equal(h.requests[0].template_id, undefined);
      assert.equal(h.requests[0].preset, undefined);
    } finally { h.close(); }
  }
});


test('selecting a real image card inside Create replaces a video recipe and submits no duration', async () => {
  const { IMAGE_TEMPLATES } = await import('../app/veyrnox/_lib/imageTemplates.js');
  const image = IMAGE_TEMPLATES.find((template) => !template.photo);
  const model = { id: image.model, name: image.model, kind: 'image', modality: 'text-to-image', credits: 7, aspects: [image.aspect] };
  const h = harness({ preset: '', model: original.id }, { fetchedPreset: image, models: [original, model] });
  try {
    let tree = await h.settle();
    find(tree, node => node.props?.['data-testid'] === 'create-open-templates').props.onClick();
    tree = await h.settle();
    await find(tree, node => node.type === TemplatePicker).props.onPick({ id: image.id });
    tree = await h.settle();
    assert.equal(prompt(tree).props.value, image.prompt);
    assert.equal(card(tree).props.preset.id, image.id);
    assert.equal(generate(tree).props.disabled, false);
    await generate(tree).props.onClick();
    assert.equal(h.requests[0].model_id, image.model);
    assert.equal(h.requests[0].inputs.aspect_ratio, image.aspect);
    assert.equal('duration_seconds' in h.requests[0].inputs, false);
  } finally { h.close(); }
});

registerPhotoArrivalTests({ harness, generate, prompt, sourcePickers });

registerSyntxOverrideArrivalTests({ harness, generate, sourcePickers, templates: IMAGE_TEMPLATES });


const removeLeftOut = tree => find(tree, node => node.type === 'button' && String(node.props?.['aria-label']).startsWith('app.publish.smartlink.remove'));
const switchButton = tree => find(tree, node => node.type === 'button' && String(node.props?.children).startsWith('app.create.attach.switchTo'));
const photo = { id: 'public-photo', url: 'https://fixture.test/photo.png', mimeType: 'image/png', label: 'Photo' };
const song = { id: 'public-song', url: 'https://fixture.test/song.mp3', mimeType: 'audio/mpeg', label: 'Song' };
const picksFiles = async (h, assets) => {
  let tree = await h.settle();
  prompt(tree).props.onChange({ target: { value: 'Public custom prompt' } });
  find(tree, node => node.props?.['data-testid'] === 'create-add-files').props.onClick();
  tree = await h.settle();
  await addFilesDialog(tree).props.onAdd(assets.map(asset => ({ asset })));
  return h.settle();
};

test('a photo the newly chosen model cannot use is shown and holds Create back until it is removed', async () => {
  const withImage = { ...original, media: { image: { required: false, maxFiles: 1 } } };
  const textOnly = { ...other, media: {} };
  const h = harness({ preset: '', model: original.id }, { fetchedPreset: null, models: [withImage, textOnly], upload: () => assert.fail('Library image must not upload') });
  try {
    let tree = await h.settle();
    prompt(tree).props.onChange({ target: { value: 'Public custom prompt' } });
    sourcePickers(tree).props.onPick('image', null, photo);
    tree = await h.settle();
    find(tree, node => node.props?.['data-model-id'] === other.id).props.onClick();
    tree = await h.settle();
    assert.equal(generate(tree).props.disabled, true);
    assert.match(why(tree), /app\.create\.attach\.leftOut/);
    await generate(tree).props.onClick();
    assert.equal(h.requests.length, 0);
    assert.ok(switchButton(tree), 'the model that takes the photo is offered');
    removeLeftOut(tree).props.onClick();
    tree = await h.settle();
    assert.equal(generate(tree).props.disabled, false);
    await generate(tree).props.onClick();
    assert.equal(h.requests.length, 1);
    assert.equal(h.requests[0].model_id, other.id);
  } finally { h.close(); }
});

test('attaching never changes the open model; Switch does, with the same file', async () => {
  const textOnly = { ...original, media: {} };
  const takesPhoto = { ...other, media: { image: { required: true, maxFiles: 1 } } };
  const h = harness({ preset: '', model: original.id }, { fetchedPreset: null, models: [textOnly, takesPhoto], upload: () => assert.fail('Library image must not upload') });
  try {
    let tree = await picksFiles(h, [photo]);
    assert.equal(Object.keys(sourcePickers(tree).props.media).length, 0, 'the open model stays');
    assert.equal(generate(tree).props.disabled, true);
    switchButton(tree).props.onClick();
    tree = await h.settle();
    assert.equal(sourcePickers(tree).props.sources.image.assetId, photo.id);
    assert.equal(switchButton(tree), undefined);
    assert.equal(generate(tree).props.disabled, false);
    await generate(tree).props.onClick();
    assert.equal(h.requests[0].model_id, other.id);
  } finally { h.close(); }
});

test('a mixed pick keeps the photo, shows the song it cannot use and offers the model that takes both', async () => {
  const photoOnly = { ...original, media: { image: { required: true, maxFiles: 1 } } };
  const both = { ...other, media: { image: { required: true, maxFiles: 1 }, audio: { required: true } } };
  const h = harness({ preset: '', model: original.id }, { fetchedPreset: null, models: [photoOnly, both], upload: () => assert.fail('Library files must not upload') });
  try {
    let tree = await picksFiles(h, [photo, song]);
    assert.equal(sourcePickers(tree).props.sources.image.assetId, photo.id);
    assert.equal(sourcePickers(tree).props.sources.audio.assetId, song.id);
    assert.match(removeLeftOut(tree).props['aria-label'], /Song/);
    assert.equal(generate(tree).props.disabled, true);
    switchButton(tree).props.onClick();
    tree = await h.settle();
    assert.equal(removeLeftOut(tree), undefined);
    assert.equal(generate(tree).props.disabled, false);
  } finally { h.close(); }
});

test('private-slot withdrawal blocks only its attached image and offers removal',async()=>{
  const privateModel={...original,ownerProofImage:true,media:{image:{required:false,maxFiles:1}}};
  const publicModel={...original,media:{}};
  const h=harness({preset:'',model:original.id},{fetchedPreset:null,models:[privateModel],upload:()=>assert.fail('Library image must not upload')});
  try {
    let tree=await h.settle();prompt(tree).props.onChange({target:{value:'Owner proof prompt'}});
    sourcePickers(tree).props.onPick('image',null,{id:'owner-photo',url:'https://fixture.test/photo.png'});
    await h.settle();h.catalogReady([publicModel]);tree=await h.settle();
    assert.equal(generate(tree).props.disabled,true);
    await generate(tree).props.onClick();assert.equal(h.requests.length,0);
    const remove=find(tree,node=>node.type==='button'&&node.props?.children==='app.create.sources.image.remove');
    assert.ok(remove);remove.props.onClick();tree=await h.settle();
    assert.equal(generate(tree).props.disabled,false);
  } finally {h.close();}
});

for (const placement of ['Switch', 'draft restore', 'carried image']) test(`${placement}: a private image slot followed by withdrawal sends no request`, async () => {
  const privateModel = { ...other, ownerProofImage: true, media: { image: { required: false, maxFiles: 1 } } };
  const publicModel = { ...other, media: {} };
  const firstModel = { ...original, media: placement === 'carried image' ? { image: { required: false, maxFiles: 1 } } : {} };
  const h = harness({ preset: '', model: original.id }, { fetchedPreset: null, models: [firstModel, privateModel], upload: () => assert.fail('must not upload') });
  const asset = { id: 'owned-photo', url: 'https://fixture.test/image.png', mimeType: 'image/png' };
  try {
    let tree = await h.settle();
    prompt(tree).props.onChange({ target: { value: 'Move slowly' } });
    if (placement === 'Switch') {
      find(tree, node => node.props?.['data-testid'] === 'create-add-files').props.onClick();
      tree = await h.settle();
      await addFilesDialog(tree).props.onAdd([{ asset }]);
      tree = await h.settle();
      const switchButton = find(tree, node => node.type === 'button' && String(node.props?.children).startsWith('app.create.attach.switchTo'));
      assert.ok(switchButton); switchButton.props.onClick();
    } else if (placement === 'draft restore') {
      h.restore({ modelId: other.id, goal: 'video', prompt: 'Restored image', duration: '5s', aspect: '16:9', count: 1,
        seed: '', negative: '', voice: '', audioDurations: {}, cinemaOn: false, cinema: {}, characterOn: false, character: {} },
        { image: { assetId: asset.id, previewUrl: asset.url } });
    } else {
      sourcePickers(tree).props.onPick('image', null, asset);
      tree = await h.settle();
      find(tree, node => node.props?.['data-model-id'] === other.id).props.onClick();
    }
    tree = await h.settle();
    assert.ok(sourcePickers(tree).props.media.image);
    assert.equal(sourcePickers(tree).props.sources.image.assetId, asset.id);
    h.catalogReady([firstModel, publicModel]); tree = await h.settle();
    assert.equal(generate(tree).props.disabled, true);
    await generate(tree).props.onClick(); assert.equal(h.requests.length, 0);
    const remove = find(tree, node => node.type === 'button' && node.props?.children === 'app.create.sources.image.remove');
    assert.ok(remove); remove.props.onClick(); tree = await h.settle();
    assert.equal(generate(tree).props.disabled, false);
  } finally { h.close(); }
});

for (const receiptLayout of [false, true]) test(`template arrival prints its total only on Generate (receipt flag ${receiptLayout})`, async () => {
  const h = harness({ model: original.id }, { receiptLayout });
  try {
    const tree = await h.settle();
    assert.ok(card(tree));
    assert.equal(Object.hasOwn(card(tree).props.settings, 'cost'), false);
    assert.match(generate(tree).props.children, / · /);
    assert.equal(generate(tree).props.disabled, false);
  } finally { h.close(); }
});

import { keepVideo, videoSession } from '../app/veyrnox/_lib/videoTransfer.js';
function prepareVideo(saved) {
  globalThis.localStorage = { getItem:key=>key==='veyrnox_supabase_session'?JSON.stringify({expires_at:1,cookie_session:true,user:{id:'alice'}}):null };
  if (saved) keepVideo(videoSession(),saved.videoFit.key,JSON.stringify({...saved,at:Date.now()}));
}

test('strict video arrival keeps portrait and exact option or stops before submission', async () => {
  const saved = { model: original.id, aspect: '9:16', prompt: 'A blue lake', durationSeconds: 10,
    videoFit: { key: 'turn', id: original.id, aspect: '9:16', seconds: 10, credits: 34 } };
  for (const value of [saved, undefined, {...saved, videoFit: {...saved.videoFit, key:'old'}}, {...saved, videoFit: {...saved.videoFit, credits: 1}}]) {
    prepareVideo(value);
    const h = harness({ model: original.id, preset: '', videoFit: 'turn', duration: '5s', aspect: '16:9' }, { saved: value, fetchedPreset: null });
    try {
      let tree = await h.settle();
      assert.equal(h.requests.length,0);
      assert.equal(generate(tree).props.disabled, value !== saved);
      if (value === saved) {
        assert.equal(control(tree,'aspect').props.value,'9:16');
        assert.equal(control(tree,'duration').props.value,'10s');
      }
      await generate(tree).props.onClick();
      if (value === saved) assert.deepEqual(h.requests[0].inputs,{prompt:saved.prompt,aspect_ratio:'9:16',duration_seconds:10});
      else assert.equal(h.requests.length,0);
    } finally { h.close(); }
  }
});

test('deliberate edits after a matched video handoff are reflected in the new request', async () => {
  const saved = {model:original.id, prompt:'Clouds', durationSeconds:10, aspect:'9:16',
    videoFit:{key:'turn',id:original.id,seconds:10,aspect:'9:16',credits:34}};
  prepareVideo(saved);
  const h = harness({model:original.id,preset:'',videoFit:'turn'},{saved,fetchedPreset:null});
  try {
    let tree = await h.settle();
    control(tree,'duration').props.onChange('5s');
    control(tree,'aspect').props.onChange('16:9');
    tree = await h.settle();
    await generate(tree).props.onClick();
    assert.deepEqual(h.requests[0].inputs,{prompt:'Clouds',aspect_ratio:'16:9',duration_seconds:5});
  } finally { h.close(); }
});

test('a switch before Create or before submit cannot reuse a private prompt or quote', async()=>{
  const saved={ model: original.id, aspect:'9:16',prompt:'Private example',durationSeconds:10,oddlingPicks:{color:'blue'},
    videoFit:{key:'turn',id:original.id,aspect:'9:16',seconds:10,credits:34} };
  for (const target of [null,'bob']) for (const before of [true,false]) {
    prepareVideo(saved);
    const change=()=>{ globalThis.localStorage={getItem:key=>target&&key==='veyrnox_supabase_session'?JSON.stringify({expires_at:1,cookie_session:true,user:{id:target}}):null}; };
    if (before) change();
    const h=harness({model:original.id,preset:'',videoFit:'turn',passport:'1'},{fetchedPreset:null});
    try {
      const tree=await h.settle();
      if (before) {
        assert.notEqual(prompt(tree).props.value,saved.prompt);
        assert.equal(generate(tree).props.disabled,true);
      } else change();
      await generate(tree).props.onClick();
      assert.equal(h.requests.length,0);
    } finally { h.close(); }
  }
});

test('an expired arrival allows new words but cannot recover a prior prompt',async()=>{
  prepareVideo();
  const h=harness({model:original.id,preset:'',videoFit:'expired'},{fetchedPreset:null});
  try {
    let tree=await h.settle();
    assert.equal(generate(tree).props.disabled,true);
    prompt(tree).props.onChange({target:{value:'A new request'}});
    tree=await h.settle();
    assert.equal(generate(tree).props.disabled,false);
    await generate(tree).props.onClick();
    assert.equal(h.requests[0].inputs.prompt,'A new request');
  } finally {h.close();}
});
