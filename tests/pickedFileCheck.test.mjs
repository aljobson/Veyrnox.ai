import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkPickedFile, signatureType } from '../lib/pickedFileCheck.mjs';
import { attachAcceptFor, attachCapacity } from '../lib/createAttach.mjs';

const bytes = (...parts) => {
  const out = new Uint8Array(32);
  let at = 0;
  for (const part of parts) for (const b of typeof part === 'string' ? [...part].map(c => c.charCodeAt(0)) : part) out[at++] = b;
  return out;
};
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0]);
const MP4 = bytes([0, 0, 0, 0x20], 'ftypisom');
const HEIC = bytes([0, 0, 0, 0x18], 'ftypheic');
const AVIF = bytes([0, 0, 0, 0x1c], 'ftypavif');
const GIF = bytes('GIF89a');
const WEBM = bytes([0x1a, 0x45, 0xdf, 0xa3]);
const WAV = bytes('RIFF', [0, 0, 0, 0], 'WAVE');
const file = (data, name, type) => new File([data], name, { type });

test('a 7-byte text file named x.png is refused, not taken as a picture', async () => {
  const result = await checkPickedFile(file('not png', 'x.png', 'image/png'));
  assert.deepEqual(result, { ok: false, code: 'unreadable' });
});

test('a file whose bytes are another kind than its name says is refused', async () => {
  assert.equal((await checkPickedFile(file(MP4, 'clip.png', 'image/png'))).ok, false);
  assert.equal((await checkPickedFile(file(PNG, 'song.mp3', 'audio/mpeg'))).ok, false);
});

test('real pictures, videos and sounds pass, converted types included', async () => {
  for (const [data, name, type, kind] of [
    [PNG, 'a.png', 'image/png', 'image'], [JPEG, 'a.jpg', 'image/jpeg', 'image'], [HEIC, 'a.heic', '', 'image'],
    [AVIF, 'a.avif', 'image/avif', 'image'], [GIF, 'a.gif', 'image/gif', 'image'], [MP4, 'a.mp4', 'video/mp4', 'video'],
    [WEBM, 'a.webm', 'video/webm', 'video'], [WAV, 'a.wav', 'audio/wav', 'audio'],
  ]) assert.deepEqual(await checkPickedFile(file(data, name, type)), { ok: true, kind }, name);
});

test('ISO media brands split pictures from videos', () => {
  assert.equal(signatureType(HEIC), 'image/heic');
  assert.equal(signatureType(AVIF), 'image/avif');
  assert.equal(signatureType(MP4), 'video/mp4');
  assert.equal(signatureType(bytes('hello')), null);
});

test('a model with no media slots offers only what models of its kind take', () => {
  const t2i = { id: 'sana', kind: 'image', credits: 1, media: {} };
  const edit = { id: 'edit', kind: 'image', credits: 3, media: { image: { maxFiles: 2 } } };
  const lipsync = { id: 'lip', kind: 'video', credits: 40, media: { image: {}, audio: {} } };
  assert.deepEqual(attachCapacity(t2i, [t2i, edit, lipsync]), { image: 3, video: 0, audio: 0 });
  assert.equal(attachAcceptFor({ image: 3, video: 0, audio: 0 }).includes('video/'), false);
  assert.equal(attachAcceptFor({ image: 3, video: 0, audio: 0 }).includes('audio/'), false);
  assert.match(attachAcceptFor({ image: 3, video: 0, audio: 0 }), /image\/png/);
});

test('Add files checks the bytes before keeping a file and narrows the picker to the model', () => {
  const dialog = readFileSync('app/veyrnox/_components/AddFilesDialog.js', 'utf8');
  assert.match(dialog, /await checkPickedFile\(file\)/);
  assert.match(dialog, /accept=\{attachAcceptFor\(capacity\)\}/);
  const page = readCreateSource();
  assert.match(page, /attachCapacity\(model, models\)/);
});
