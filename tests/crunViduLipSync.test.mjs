import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, endpointKind, parseEndpoint, submitTask } from '../packages/adapters/crun.js';

const vidu = { model: 'vidu/lip-sync' };
const video = 'https://r2.example/join.mp4?sig=secret';
const audio = 'https://r2.example/song-cut.mp3?sig=secret';

test('Vidu Lip Sync is a Crun video endpoint', () => {
  assert.deepEqual(parseEndpoint('crun:vidu/lip-sync'), vidu);
  assert.equal(endpointKind('crun:vidu/lip-sync'), 'video');
});

test('Vidu Lip Sync sends exactly the video and the song cut', () => {
  assert.deepEqual(buildRequest(vidu, { video_url: video, audio_url: audio }), {
    ok: true, body: { model: 'vidu/lip-sync', input: { video_url: video, audio_url: audio } },
  });
});

test('Vidu Lip Sync refuses data addresses, plain http, missing links and extra keys', () => {
  assert.deepEqual(buildRequest(vidu, { video_url: video, audio_url: 'data:audio/mpeg;base64,AAAA' }), { ok: false, error: 'inputs_invalid:audio_url' });
  assert.deepEqual(buildRequest(vidu, { video_url: 'http://r2.example/join.mp4', audio_url: audio }), { ok: false, error: 'inputs_invalid:video_url' });
  assert.deepEqual(buildRequest(vidu, { audio_url: audio }), { ok: false, error: 'inputs_invalid:video_url' });
  assert.match(buildRequest(vidu, { video_url: video, audio_url: audio, text: 'speak' }).error, /^inputs_key_not_allowed:text/);
});

test('a Vidu refusal never keeps Crun text that could carry the signed links', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ code: 422, message: `bad ${video}` }), { status: 422 });
  try {
    const answer = await submitTask({ job_id: 'abc', provider_endpoint: 'crun:vidu/lip-sync', inputs: { video_url: video, audio_url: audio } }, { apiKey: 'k' });
    assert.equal(answer.ok, false);
    assert.equal(answer.outcome, 'rejected');
    assert.equal(JSON.stringify(answer).includes('secret'), false);
  } finally { globalThis.fetch = real; }
});
