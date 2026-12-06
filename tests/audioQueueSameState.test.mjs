import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { permittedAudioQueue, sameAudioQueueState } from '../app/veyrnox/_lib/audioQueueStorage.mjs';

// MusicQueueProvider sits above every page. Its first read of the stored queue must not change its context
// when nothing changed: a context change reaching a page that is still streaming makes React render the page
// a second time beside the server's copy (page QA: /presets 3,170 DOM nodes against a 3,000 budget).
const initial = { version: 2, owner: '', queue: [], index: 0, playing: false };
const slug = 'a'.repeat(24);

test('an empty stored queue reads back as the provider\'s initial state', () => {
  const loaded = { ...permittedAudioQueue({}, { publicEnabled: true, ownedEnabled: true, owner: 'alice' }), playing: false };
  assert.equal(sameAudioQueueState(initial, loaded), true);
});

test('any real difference still counts as a change', () => {
  const withTrack = { ...initial, queue: [{ type: 'public_slug', slug }] };
  assert.equal(sameAudioQueueState(initial, withTrack), false);
  assert.equal(sameAudioQueueState(withTrack, { ...withTrack, queue: [{ type: 'public_slug', slug, title: 'x' }] }), false);
  assert.equal(sameAudioQueueState(initial, { ...initial, owner: 'alice' }), false);
  assert.equal(sameAudioQueueState(initial, { ...initial, playing: true }), false);
  assert.equal(sameAudioQueueState(withTrack, { ...withTrack, queue: [...withTrack.queue] }), true);
});

test('the provider keeps its state when a load reads the same queue', () => {
  const source = readFileSync(new URL('../app/veyrnox/_components/music/MusicQueue.jsx', import.meta.url), 'utf8');
  assert.match(source, /setState\(\(current\) => \(sameAudioQueueState\(current, next\) \? current : next\)\)/);
});
