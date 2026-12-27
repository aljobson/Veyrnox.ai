import test from 'node:test';
import assert from 'node:assert/strict';
import { currentFinish, finishPlan, referenceModel, referencePlan, nativeClipOffer, nativeEndpoints, nativeSizeChoices, videoLengthChoices } from '../app/veyrnox/_lib/referencePlan.mjs';
import { searchStudioModels } from '../app/veyrnox/_lib/searchStudioModels.mjs';
import { workflowOffers } from '../app/veyrnox/_lib/createWorkflows.js';
import { takeTemplateMediaHandoff, writeTemplateMediaHandoff } from '../app/veyrnox/_lib/templateMediaHandoff.js';

const photo = () => new Blob(['photo'], { type: 'image/jpeg' });
const [a, b, c] = [photo(), photo(), photo()];
const photos = [a, b].map(file => ({ file, frames: [file] }));
const movie = { file: new Blob(['clip'], { type: 'video/mp4' }), frames: [a, b, c] };
const model = { id: 'video-editor', kind: 'video' };
const params = new URLSearchParams('saveSize=4K');

test('only the declared start and end slots receive the matching photo pair', () => {
  const pair = { ...model, modality: 'image-to-video', media: { image: { required: true }, endImage: { maxFiles: 1 } } };
  const draft = { images: [a, b], finish: referencePlan(photos, true, 'frames') };
  assert.deepEqual(nativeEndpoints(pair, draft), { image: a, endImage: b });
  assert.equal(nativeEndpoints(pair, { ...draft, images: [b, a] }), null);
  assert.equal(nativeEndpoints(pair, { ...draft, finish: referencePlan(photos, true) }), null);
  assert.equal(nativeEndpoints({ ...pair, media: { image: { maxFiles: 2 } } }, draft), null);
  assert.equal(nativeEndpoints({ ...pair, media: { ...pair.media, audio: { required: true } } }, draft), null);
  assert.equal(nativeEndpoints({ ...pair, gated: true }, draft), null);
});

test('Flash uses two ordered endpoint slots only for Frames and only when the catalogue declares both', () => {
  const image = { required: true, maxFiles: 1 };
  const photo = { id: 'seedance-2.6-flash-photo', modality: 'image-to-video', kind: 'video', credits: 99,
    takesPrompt: true, durations: [5, 10, 15, 30], media: { image } };
  const native = { ...photo, media: { image, endImage: { required: false, maxFiles: 1 } } };
  const other = { ...native, id: 'other-pair', credits: 50 };
  const refs = { ...photo, id: 'references', media: { image: { required: true, maxFiles: 4 } } };
  assert.deepEqual(workflowOffers([photo], 'frames'), []);
  assert.deepEqual(workflowOffers([native, refs], 'reference').map(row => row.model), [refs]);
  const choices = workflowOffers([native, refs, other], 'frames').map(row => row.model);
  assert.equal(referenceModel(choices, '', 'seedance-2.6-flash', true), native);
  assert.equal(referenceModel(choices, native.id, 'other', true), native);
  assert.equal(referenceModel(choices, other.id, 'seedance-2.6-flash', true), other);
  for (const ordered of [photos, [...photos].reverse()]) {
    const finish = referencePlan(ordered, true, 'frames');
    const target = {}, templateId = 'ref-' + crypto.randomUUID();
    assert.ok(writeTemplateMediaHandoff(target, { templateId, modelId: native.id, images: finish.frames, finish }));
    const handoff = takeTemplateMediaHandoff(target, templateId, native.id);
    const slots = nativeEndpoints(native, handoff);
    assert.equal(slots.image, ordered[0].file);
    assert.equal(slots.endImage, ordered[1].file);
    assert.equal(nativeEndpoints(photo, handoff), null);
    assert.equal(nativeEndpoints(native, { ...handoff, finish: referencePlan(ordered, true) }), null);
    assert.equal(takeTemplateMediaHandoff(target, templateId, native.id), null);
  }
});

test('full video needs one matching active, priced offer and an MP4', () => {
  const edit = { id: 'seedance-2.5-edit', modality: 'video-to-video', credits: 417,
    media: { video: { required: true, maxFiles: 1, maxBytesExclusive: 5 } } };
  const extend = { ...edit, id: 'seedance-2.5-extend', credits: 429 };
  const choices = [edit, extend];
  assert.equal(nativeClipOffer(choices, 'extend', movie.file, 4.5), extend);
  assert.equal(nativeClipOffer(choices, 'restyle', movie.file, 10), edit);
  for (const seconds of [NaN, undefined, 3.99, 6.01]) assert.equal(nativeClipOffer(choices, 'extend', movie.file, seconds), null);
  assert.equal(nativeClipOffer(choices, 'restyle', movie.file, 10.01), null);
  for (const offers of [[], [edit], [extend, extend], [{ ...extend, gated: true }], [{ ...extend, credits: 0 }]]) {
    assert.equal(nativeClipOffer(offers, 'extend', movie.file, 5), null);
  }
  for (const file of [a, new Blob(['clip'], { type: 'video/webm' }), new Blob(['large'], { type: 'video/mp4' })]) {
    assert.equal(nativeClipOffer(choices, 'extend', file, 5), null);
  }
});

test('adding photos preserves the matching edit model when eligible and respects manual selections', () => {
  const standard = { id: 'nano-banana-3-edit', credits: 5 };
  const pro = { id: 'nano-banana-pro-edit-grsai', credits: 12 };
  const choices = [standard, pro];
  assert.equal(referenceModel(choices, '', 'nano-banana-pro-grsai', false), pro);
  assert.equal(referenceModel([pro, standard], '', 'nano-banana-3', false), standard);
  assert.equal(referenceModel(choices, standard.id, 'nano-banana-pro-grsai', false), standard);
  assert.equal(referenceModel(choices, pro.id, 'nano-banana-3', false), pro);
  assert.equal(referenceModel([standard], pro.id, 'nano-banana-pro-grsai', false), standard);
  assert.equal(referenceModel([], '', 'nano-banana-3', false), undefined);
  const pair = { id: 'pair' }, flash = { id: 'seedance-2.6-flash-photo' };
  assert.equal(referenceModel([pair, flash], '', 'seedance-2.6-flash', false), flash);
  assert.equal(referenceModel([pair, flash], '', 'seedance-2.6-flash', true), pair);
});

test('sizes preserve current model, modality, duration and pricing, without inventing an export tier', () => {
  const offer = (id, label, price, extra = {}) => ({
    model: { id, kind: 'video', modality: 'image-to-video', ...extra },
    durations: [5], options: [{ tierId: '', label, price }],
  });
  const pool = [offer('a', '720p', 105), offer('b', '720p', 99), offer('c', '1080p', 135),
    offer('d', '4K', 1, { gated: true }), offer('e', '480p', 3, { modality: 'text-to-video' }),
    offer('f', '1K', 6), offer('g', '480p', 0), { ...offer('h', '4K', 7), durations: [10] }];
  const rows = nativeSizeChoices(pool, 'a', 5, item => item.options);
  assert.deepEqual(rows.map(row => [row.offer.model.id, row.label, row.price]), [['a', '720p', 105], ['c', '1080p', 135]]);
  assert.deepEqual(nativeSizeChoices(pool, 'absent', 5, item => item.options), []);
});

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

test('the selected video controls all rail stops and their billable options', () => {
  const flash = { kind: 'video', id: 'flash', durations: [30, 5, 15, 10, 20, 30] };
  const quote = seconds => ({ label: seconds + 's', price: seconds / 5 * 99 });
  assert.deepEqual(videoLengthChoices(flash, quote).map(item => item.price), [99, 198, 297, 396, 594]);
  const fixed = { ...flash, id: 'fixed', durations: [5] };
  for (const label of ['6s', '8s']) {
    assert.deepEqual(videoLengthChoices(fixed, () => ({ label, price: 23 })), [{ label, seconds: 5, price: 23 }]);
  }
  assert.deepEqual(videoLengthChoices({ ...flash, durations: [5, 10] }, quote).map(item => item.label), ['5s', '10s']);
  for (const invalid of [{ gated: true }, { premium: true }, { kind: 'image' }, { isEdit: true },
    { takesPlan: true }, { takesTopic: true }, { durations: [null, '30', -5, 1.5] }]) {
    assert.deepEqual(videoLengthChoices({ ...flash, ...invalid }, quote), []);
  }
  assert.deepEqual(videoLengthChoices(flash, () => ({ label: '8s', price: null })), []);
});

test('generation sizes retain native prices and tier ids even outside the export presets', () => {
  const sizes = (kind, labels) => nativeSizeChoices([{ model: { kind, id: 'a', modality: 'text-to-' + kind },
    durations: [15] }], 'a', 15, () => labels.map((label, i) => ({ label, tierId: String(i), price: 10 + i })))
    .map(({ label, tierId, price }) => [label, tierId, price]);
  assert.deepEqual(sizes('video', ['768P', ' 512p ', '4k', '720P', '480.5p', '1K', '7 20p', '2p']),
    [['512p', '1', 11], ['720p', '3', 13], ['768p', '0', 10], ['4K', '2', 12]]);
  assert.deepEqual(sizes('image', ['2K', '1.5k', '1K', '720p', '', null]),
    [['1K', '2', 12], ['1.5K', '1', 11], ['2K', '0', 10]]);
  assert.deepEqual(sizes('video', ['720p', '720P', '1080p']), [['1080p', '2', 12]]);
});
