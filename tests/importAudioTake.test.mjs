import test from 'node:test';
import assert from 'node:assert/strict';
import { configureShelfStorage, getShelf } from '../app/veyrnox/_lib/music/instrumentShelf.js';
import { IMPORT_AUDIO_MAX_SEC, importAudioFile } from '../app/veyrnox/_lib/music/importAudioTake.js';

const memory = () => ({ list: async () => [], put: async () => true, remove: async () => true });
const file = (name, type = 'audio/mpeg', size = 1000) => ({ name, type, size, arrayBuffer: async () => new ArrayBuffer(size) });
const decoded = (channels, sampleRate = 48000) => ({ numberOfChannels: channels.length, length: channels[0].length, sampleRate, getChannelData: (i) => channels[i] });

test('an imported stereo file lands on the Takes shelf as one 48 kHz mono take named after the file', async () => {
  configureShelfStorage(memory());
  const take = await importAudioFile(file('vocals.mp3'), { decode: async () => decoded([new Float32Array([1, 0.5]), new Float32Array([0, 0.5])]) });
  assert.equal(take.label, 'vocals');
  assert.equal(take.sampleRate, 48000);
  assert.deepEqual([...take.samples], [0.5, 0.5]);
  assert.equal(getShelf()[0].id, take.id);
});

test('a file that is not audio, is empty, or is longer than the limit is refused and nothing is added', async () => {
  configureShelfStorage(memory());
  await assert.rejects(importAudioFile(file('photo.png', 'image/png'), { decode: async () => assert.fail('decoded') }), /audio file/);
  await assert.rejects(importAudioFile(file('blank.wav', 'audio/wav'), { decode: async () => decoded([new Float32Array(0)]) }), /no audio/);
  const long = new Float32Array(48000 * IMPORT_AUDIO_MAX_SEC + 1);
  await assert.rejects(importAudioFile(file('long.wav', 'audio/wav'), { decode: async () => decoded([long]) }), /10 minutes/);
  await assert.rejects(importAudioFile(file('broken.mp3'), { decode: async () => { throw new Error('EncodingError'); } }), /could not be read/);
  assert.equal(getShelf().length, 0);
});

test('a 44.1 kHz file is resampled to 48 kHz instead of refused, whatever rate the browser decodes it at', async () => {
  configureShelfStorage(memory());
  const resampled = [];
  const take = await importAudioFile(file('song.wav', 'audio/wav'), {
    decode: async () => decoded([new Float32Array(441)], 44100),
    resample: async (buffer) => { resampled.push(buffer.sampleRate); return decoded([new Float32Array(480)]); },
  });
  assert.deepEqual(resampled, [44100]);
  assert.equal(take.sampleRate, 48000);
  assert.equal(take.samples.length, 480);
});
