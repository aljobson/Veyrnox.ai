import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MUSIC_VIDEO_MODELS, MUSIC_VIDEO_SHOT_MODELS, musicVideoModel, promptMaxOf } from '../app/veyrnox/_lib/music/video/model.mjs';
import { textProblem } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { routePromptMax } from '../lib/promptRouteLimits.js';

// AI Music Video takes the same prompt length as Create a Video for the same model. There is no flat limit.
// Veo 3.1 and Veo 3.1 Fast are off sale (0724, UAT C-3), so they are not offered.
const expected = { 'veo-3.1-lite-kie': 3500, 'kling-2.6-pro-kie': 2500, 'seedance-2.0-fast': 30000, 'magi-2': 15000, 'hailuo-02-kie': 1500, 'wan-2.5-kie': 800 };
/** The limit Create a Video is offered: the lowest of the model's routes, or its one route's own limit. */
const createLimit = (model) => routePromptMax(model.id) ?? capabilityFor(model.endpoint)?.inputs?.prompt?.max;

test('every model has the limit Create a Video uses for it', () => {
  for (const model of MUSIC_VIDEO_SHOT_MODELS) {
    assert.equal(promptMaxOf(model), createLimit(model), model.id);
    assert.equal(promptMaxOf(model, [{ id: model.id, takesPrompt: true, promptMax: createLimit(model) }]), createLimit(model), model.id);
  }
  assert.deepEqual(Object.fromEntries(MUSIC_VIDEO_MODELS.map((model) => [model.id, promptMaxOf(model)])), expected);
});

test('a 300-character prompt is accepted on every model, and one character over the model limit is not', () => {
  for (const model of MUSIC_VIDEO_MODELS) {
    const max = promptMaxOf(model);
    assert.equal(textProblem('p'.repeat(300), max), null, model.id);
    assert.equal(textProblem('p'.repeat(max), max), null, model.id);
    assert.notEqual(textProblem('p'.repeat(max + 1), max), null, model.id);
  }
});

test('the catalog decides when it lists the model, and the table stands in when it does not', () => {
  const lite = musicVideoModel('veo-3.1-lite-kie');
  assert.equal(promptMaxOf(lite, [{ id: lite.id, takesPrompt: true, promptMax: 4000 }]), 4000);
  assert.equal(promptMaxOf(lite, [{ id: 'wan-2.5-kie', takesPrompt: true, promptMax: 800 }]), 3500);
  assert.equal(promptMaxOf(lite, [{ id: lite.id, takesPrompt: false, promptMax: 30000 }]), 3500);
});

test('the page reads the limit from the same catalog hook as Create a Video', () => {
  const page = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8');
  assert.match(page, /const \{ models: catalog \} = useCatalog\(\)/);
  assert.equal(page.match(/max=\{promptMax\}/g).length, 2);
});
