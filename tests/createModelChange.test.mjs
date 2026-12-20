import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { templateModelSwapIssue } from '../app/veyrnox/_lib/createModelChange.js';
import { ownPromptOf } from '../app/veyrnox/_lib/privateTemplatePrompt.js';
import { templateById } from '../app/veyrnox/_lib/templates.js';
import { templateModelId } from '../app/veyrnox/_lib/tokens.js';

const quickChange = templateById('seedance-quick-change-2');
const quickChangePrompt = ownPromptOf(quickChange);
const quickChangeModel = { id: templateModelId(quickChange), kind: 'video' };

test('a linked template says when another model cannot take its whole prompt', () => {
  assert.equal(quickChangePrompt.length, 2772);
  assert.deepEqual(templateModelSwapIssue({
    template: quickChange,
    templateModel: quickChangeModel,
    targetModel: { id: 'kling-3.0-standard-i2v', kind: 'video', promptMax: 2500 },
    prompt: quickChangePrompt,
  }), { code: 'prompt-too-long', count: 2772, max: 2500 });

  assert.deepEqual(templateModelSwapIssue({
    template: quickChange,
    templateModel: quickChangeModel,
    targetModel: { id: 'seedance-2.0-reference', kind: 'video', promptMax: 20_000 },
    prompt: quickChangePrompt,
  }), null);
});

test('sound-effect templates do not silently become speech scripts', () => {
  const template = { id: 'city-rain-window', kind: 'audio' };
  const soundModel = { id: 'suno-sounds', kind: 'audio', isSpeech: false };
  assert.deepEqual(templateModelSwapIssue({
    template,
    templateModel: soundModel,
    targetModel: { id: 'qwen3-tts', kind: 'audio', isSpeech: true },
    prompt: 'Rain on a city window with distant traffic.',
  }), { code: 'audio-purpose' });
  assert.deepEqual(templateModelSwapIssue({
    template,
    templateModel: soundModel,
    targetModel: { id: 'elevenlabs-sfx-v2', kind: 'audio', isSpeech: false },
    prompt: 'Rain on a city window with distant traffic.',
  }), null);
});

test('a Kling template leaves every other model free to choose', () => {
  assert.deepEqual(templateModelSwapIssue({
    template: { id: 'community-midnight-sports-drive', kind: 'video' },
    templateModel: { id: 'kling-3.0-standard-i2v', kind: 'video' },
    targetModel: { id: 'seedance-2.0-fast', kind: 'video', promptMax: 20_000 },
    prompt: 'A midnight sports-car drive through a neon city.',
  }), null);
});

test('model choices stay unrestricted when no template is linked or the template model remains selected', () => {
  assert.equal(templateModelSwapIssue({ template: null, templateModel: null, targetModel: quickChangeModel, prompt: quickChangePrompt }), null);
  assert.equal(templateModelSwapIssue({ template: quickChange, templateModel: quickChangeModel, targetModel: quickChangeModel, prompt: quickChangePrompt }), null);
});

test('Create says beside the model picker that a linked template can be made with any model, and locks none', async () => {
  const source = await import('node:fs/promises').then(({ readFile }) => readCreateSource());
  assert.match(source, /data-testid="create-template-model-note"/);
  assert.match(source, /linkedTemplate\s*&&[\s\S]*t\('app\.create\.templateModelSwitch'\)/);
  assert.match(source, /id="create-template-model-note"[\s\S]*text-vx-fg-muted/);
  assert.match(source, /aria-describedby=\{linkedTemplate \? 'create-template-model-note' : undefined\}/);
  assert.doesNotMatch(source, /disabled=\{Boolean\(issue\)\}/);
  assert.doesNotMatch(source, /\{issue \? ` — \$\{modelSwapIssueText\(issue\)\}` : ''\}/);
  assert.doesNotMatch(source, /\{issue && <span[^>]*text-vx-danger[^>]*>\{modelSwapIssueText\(issue\)\}<\/span>\}/);
});
