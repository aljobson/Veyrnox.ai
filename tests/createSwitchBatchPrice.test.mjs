// The Switch button names the amount Create shows once it is pressed. The real page runs offline; nothing is sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harness, find, generate } from './helpers/createArrivalHarness.mjs';
import { fromApi } from '../app/veyrnox/_lib/useCatalog.js';
import { modelsForGoal } from '../app/veyrnox/_lib/starterModels.js';
import { createPromptModelAvailable } from '../app/veyrnox/_lib/templateDraft.js';
import { IMAGE_TEMPLATES } from '../app/veyrnox/_lib/imageTemplates.js';

const catalog = fromApi(JSON.parse(readFileSync(new URL('./fixtures/createPickerCatalog.json', import.meta.url), 'utf8'))).filter(model => createPromptModelAvailable(model));
const TARGET = 'nano-banana-pro-edit-grsai', TIERED = 'nano-banana-pro-edit', TEXT_ONLY = 'seedream-4';
const template = IMAGE_TEMPLATES.find(item => item.photo?.required && item.model === TARGET);
const IMAGES = modelsForGoal(catalog, 'image', { withPhoto: true });
const button = tree => find(tree, node => node.type === 'button' && String(node.props.children).startsWith('app.create.attach.switchTo'));
const control = (tree, name) => find(tree, node => node.props?.assistantTarget === `create.${name}`);

const pick = (tree, id) => find(tree, node => node.type === 'button' && node.props['data-model-id'] === id).props.onClick();

async function open(target, freeMap = {}) {
  const h = harness({ preset: template.id, model: TARGET }, { fetchedPreset: template, models: IMAGES, freeMap,
    handoff: new File(['photo'], 'portrait.png', { type: 'image/png' }), handoffTemplateId: template.id,
    upload: async () => 'uploads/00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000022.png' });
  pick(await h.settle(), target);
  // Only this photo model is left, so Switch has one model to offer.
  h.catalogReady(IMAGES.filter(model => model.id === target || !model.media?.image));
  return { h, tree: await h.settle() };
}
const shown = amount => amount === 0 ? 'publish.plan.colFree' : `app.create.credits:${JSON.stringify({ count: amount })}`;

for (const [target, resolution, unit] of [[TARGET, '', 12], [TIERED, '', 47], [TIERED, '4k', 94]]) for (const count of [1, 4]) for (const free of new Set([0, 1, count])) {
  const want = unit * Math.max(0, count - free);
  test(`${target} ${resolution || 'base'} x${count}, ${free} free: Switch and Create both show ${want}`, async () => {
    const { h, tree: first } = await open(target, { [target]: free });
    let tree = first;
    try {
      if (resolution) { control(tree, 'resolution').props.onChange(resolution); tree = await h.settle(); }
      control(tree, 'count').props.onChange(count); tree = await h.settle();
      pick(tree, TEXT_ONLY); tree = await h.settle();
      const said = String(button(tree).props.children);
      assert.ok(said.endsWith(` · ${shown(want)}`), said);
      button(tree).props.onClick(); tree = await h.settle();
      assert.equal(generate(tree).props.amount, want);
      assert.equal(control(tree, 'count').props.value, count, 'the count stays');
      assert.deepEqual(h.requests, [], 'nothing was sent');
    } finally { h.close(); }
  });
}
