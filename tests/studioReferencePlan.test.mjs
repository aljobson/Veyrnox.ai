import test from 'node:test';
import assert from 'node:assert/strict';
import { currentFinish, finishPlan, referencePlan } from '../app/veyrnox/_lib/referencePlan.mjs';
import { searchStudioModels } from '../app/veyrnox/_lib/searchStudioModels.mjs';

const photo = () => new Blob(['photo'], { type: 'image/jpeg' });
const [a, b, c] = [photo(), photo(), photo()];
const photos = [a, b].map(file => ({ file, frames: [file] }));
const movie = { file: new Blob(['clip'], { type: 'video/mp4' }), frames: [a, b, c] };
const model = { id: 'video-editor', kind: 'video' };
const params = new URLSearchParams('saveSize=4K');

test('two ordered photos are ordinary references until the user selects endpoints', () => {
  assert.equal(referencePlan(photos, true).mode, 'reference');
  const plan = referencePlan([...photos].reverse(), true, 'frames');
  assert.equal(plan.files.first, b);
  assert.equal(plan.files.last, a);
  assert.equal(plan.lockEndpoints, true);
  assert.equal(referencePlan(photos.slice(1), true, 'frames').mode, 'reference');
  assert.equal(referencePlan(photos, false, 'frames').mode, 'edit');
  const result = finishPlan(model, params, { images: [b, a], finish: plan });
  assert.equal(result.lockEndpoints, true);
  assert.equal(currentFinish(result, model.id, [{file:b}, {file:a}]), result);
  assert.equal(currentFinish(result, model.id, [{file:a}, {file:b}]), null);
  assert.equal(currentFinish(result, 'different', [{file:b}, {file:a}]), null);
});

test('extension sends only the last still and restyling keeps the source clip local', () => {
  for (const mode of ['extend', 'restyle']) {
    const plan = referencePlan([movie], true, mode);
    assert.equal(plan.frames.includes(movie.file), false);
    assert.equal(plan.frames.length, mode === 'extend' ? 1 : 3);
    assert.equal(plan.frames.at(-1), c);
    const result = finishPlan(model, params, { images: plan.frames, finish: plan });
    assert.equal(result.mode, mode);
    assert.equal(result.files[mode === 'extend' ? 'original' : 'soundtrack'], movie.file);
    assert.equal(currentFinish(result, model.id, []), null);
  }
  assert.equal(referencePlan([movie, photos[0]], true, 'extend').mode, 'reference');
  assert.equal(referencePlan([movie], false, 'restyle').mode, 'edit');
});

test('export sizes are separate from billable resolution and reject incompatible or duplicate values', () => {
  for (const [kind, sizes] of [['video', ['480p', '720p', '1080p', '4K']], ['image', ['1K', '2K', '4K']]]) {
    for (const target of sizes) {
      const draft = finishPlan({ id: 'active', kind }, new URLSearchParams({ saveSize: target, resolution: 'different' }));
      assert.equal(draft.target, target);
      assert.equal(Object.hasOwn(draft, 'resolution'), false);
    }
  }
  for (const query of ['saveSize=4K&saveSize=720p','saveSize=1K','resolution=720p','saveSize=constructor']) {
    assert.equal(finishPlan(model, new URLSearchParams(query)), null);
  }
});

test('search never auto-matches an unlisted release to a related model or its price', () => {
  const rows = ['Seedance 2.6 Flash', 'HappyWan', 'Seedream v4', 'Wan 2.5'].map(name => ({ name, detail: '720p · 25 credits' }));
  for (const [query, suggested] of [['Seedance 2.6',0], ['Seedance 2.5',0], ['HappyWan Prime',1], ['Seedream 5.5',2]]) {
    const { matches, suggestions } = searchStudioModels(rows, query);
    assert.deepEqual(matches, []);
    assert.equal(suggestions[0], rows[suggested]);
  }
  assert.deepEqual(searchStudioModels(rows, 'seedance-2.6 FLASH').matches, [rows[0]]);
  assert.deepEqual(searchStudioModels(rows, '720p').matches, rows);
  assert.deepEqual(searchStudioModels(rows, '').matches, rows);
});
