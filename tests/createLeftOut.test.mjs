import test from 'node:test';
import assert from 'node:assert/strict';
import { fitSources, leftOutFiles, placeFiles, switchOfferFor } from '../lib/createLeftOut.mjs';

const text = { id: 't', name: 'Text', kind: 'video', credits: 10, media: {} };
const i2v = { id: 'i2v', name: 'Motion', kind: 'video', credits: 20, media: { image: { required: true } } };
const gated = { ...i2v, id: 'g', credits: 1, gated: true };
const frames = { id: 'frames', name: 'Frames', kind: 'video', credits: 30, media: { image: { required: true }, endImage: { required: false } } };
const lipsync = { id: 'lip', name: 'Lip', kind: 'video', credits: 40, media: { image: { required: true }, audio: { required: true } } };
const pictures = { id: 'pics', name: 'Pics', kind: 'image', credits: 3, media: { image: { maxFiles: 3 } } };
const clip = { id: 'clip', name: 'Clip', kind: 'video', credits: 9, media: { video: { required: true } } };
const src = name => ({ assetId: name, previewUrl: `https://x.test/${name}`, label: name });
const a = src('a'), b = src('b'), c = src('c'), song = src('song'), film = src('film');
const item = (kind, source) => ({ kind, source });
const offer = (models, current, sources) => switchOfferFor(models, current, sources, leftOutFiles(current.media, sources));

test('a file the model has no slot for is kept and reported, never dropped', () => {
  const { sources, released } = placeFiles(text.media, {}, [item('image', a)]);
  assert.deepEqual(sources, { image: a });
  assert.deepEqual(released, []);
  assert.deepEqual(leftOutFiles(text.media, sources).map(f => [f.slot, f.index, f.over]), [['image', 0, false]]);
  assert.deepEqual(leftOutFiles(i2v.media, sources), []);
});

test('a mixed pick places what fits and leaves the rest on the form', () => {
  const { sources } = placeFiles(i2v.media, {}, [item('image', a), item('audio', song), item('video', film)]);
  assert.deepEqual(sources, { image: a, audio: song, video: film });
  assert.deepEqual(leftOutFiles(i2v.media, sources).map(f => f.source), [film, song]);
});

test('new files replace the same kind only, and the replaced ones are released', () => {
  const { sources, released } = placeFiles(lipsync.media, { image: a, audio: song }, [item('image', b)]);
  assert.deepEqual(sources, { audio: song, image: b });
  assert.deepEqual(released, [a]);
});

test('two pictures fill the start and end frames; a third stays visible as one too many', () => {
  assert.deepEqual(placeFiles(frames.media, {}, [a, b].map(x => item('image', x))).sources, { image: a, endImage: b });
  const { sources } = placeFiles(frames.media, {}, [a, b, c].map(x => item('image', x)));
  assert.deepEqual(sources, { image: [a, c], endImage: b });
  assert.deepEqual(leftOutFiles(frames.media, sources).map(f => [f.source, f.over]), [[c, true]]);
});

test('empty template places do not count as files, and only the place decides there', () => {
  const media = { image: { maxFiles: 2 } };
  assert.deepEqual(leftOutFiles(media, { image: [{}, a] }, { positional: true }), []);
  assert.deepEqual(leftOutFiles(media, { image: [{}, a, b] }, { positional: true }).map(f => f.index), [2]);
});

test('choosing a model moves files into its free slots, and back, without losing one', () => {
  const onText = { image: [a, b] };
  assert.deepEqual(fitSources(frames.media, onText), { image: a, endImage: b });
  assert.deepEqual(fitSources(pictures.media, { image: a, endImage: b }), { image: [a, b] });
  const same = { image: a };
  assert.equal(fitSources(i2v.media, same), same);
  assert.equal(fitSources(text.media, same), same);
});

test('the offer names an open model that takes the files, and nothing is offered when all fit', () => {
  assert.deepEqual(offer([text, gated, i2v, frames], text, { image: a }), { model: i2v, takesAll: true });
  assert.equal(offer([text, i2v], i2v, { image: a }), null);
  assert.equal(offer([text, gated], text, { image: a }), null);
  assert.equal(switchOfferFor([i2v], null, { image: a }, []), null);
});

test('a mixed pick offers the model that takes the most of it', () => {
  assert.deepEqual(offer([text, i2v, lipsync], i2v, { image: a, audio: song }), { model: lipsync, takesAll: true });
  assert.deepEqual(offer([i2v, clip], i2v, { image: a, video: film }), { model: clip, takesAll: false });
  assert.equal(offer([frames, clip], frames, { image: a, endImage: b, video: film }), null, 'never a model that takes fewer files');
});

test('a full slot offers a model with more room, not another full one', () => {
  assert.equal(offer([i2v, pictures], i2v, { image: [a, b] }).model, pictures);
  assert.equal(offer([i2v, { ...i2v, id: 'i2v-2' }], i2v, { image: [a, b] }), null);
});
