import test from 'node:test';
import assert from 'node:assert/strict';
import { lyricTimingOffer, partWords, songJobId } from '../app/veyrnox/_lib/music/video/lyricTiming.mjs';

test('a new song is offered at the paid price, never the free first Best Cut', () => {
  assert.deepEqual(lyricTimingOffer({ clips: [{ cached: false, free: true, paidCredits: 15, credits: 0 }] }), { credits: 15, cached: false });
  assert.deepEqual(lyricTimingOffer({ clips: [{ cached: false, credits: 10 }] }), { credits: 10, cached: false });
});

test('a song already timed is offered free', () => {
  assert.deepEqual(lyricTimingOffer({ clips: [{ cached: true, credits: 0 }] }), { credits: 0, cached: true });
});

test('a malformed preflight is not an offer', () => {
  for (const body of [null, {}, { clips: [] }, { clips: [{ cached: false, credits: 0 }] }, { clips: [{ cached: false, credits: 1.5 }] }, { clips: [{}, {}] }]) {
    assert.equal(lyricTimingOffer(body), null);
  }
});

test('the song words inside the part, relative to its start', () => {
  const analysis = { chunks: [
    { start: 1.0, end: 1.4, text: 'before' },
    { start: 9.9, end: 10.3, text: 'edge' },
    { start: 12.0, end: 12.5, text: 'Hold' },
    { start: 12.6, end: 12.9, text: 'on' },
    { start: 39.8, end: 40.4, text: 'late' },
    { start: 41.0, end: 41.5, text: 'after' },
  ] };
  assert.deepEqual(partWords(analysis, 10000, 30000), [
    { text: 'Hold', startMs: 2000, endMs: 2500 },
    { text: 'on', startMs: 2600, endMs: 2900 },
  ]);
});

test('no analysis gives no words', () => {
  assert.deepEqual(partWords(null, 0, 30000), []);
  assert.deepEqual(partWords({ chunks: 'x' }, 0, 30000), []);
});

test('the job id comes from the song pick, checked as a uuid', () => {
  assert.equal(songJobId({ job_id: '0f8c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f' }), '0f8c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f');
  assert.equal(songJobId({ job_id: 'nope' }), null);
  assert.equal(songJobId({}), null);
  assert.equal(songJobId({ audio_url: '/api/v1/jobs/0f8c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f/asset' }), '0f8c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f');
  assert.equal(songJobId({ audio_url: 'https://evil.example/api/v1/jobs/0f8c2b4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f/asset' }), null);
});
