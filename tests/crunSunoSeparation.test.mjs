import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEndpoint, endpointKind, buildRequest, interpretTask, classifyTaskInfoResponse } from '../packages/adapters/crun.js';

const ENDPOINT = 'crun:suno/vocal-separatio';
const done = (mediaInfo) => ({ code: 200, data: { status: 'success', result: { code: 200, media_info: mediaInfo } } });

test('the Suno vocal split is a stems endpoint the adapter owns', () => {
  assert.deepEqual(parseEndpoint(ENDPOINT), { model: 'suno/vocal-separatio' });
  assert.equal(endpointKind(ENDPOINT), 'stems');
});

test('a split names the Crun song task and its track, and always asks for vocal mode', () => {
  const built = buildRequest(parseEndpoint(ENDPOINT), { task_id: 'task_123', suno_id: 'abc-123' });
  assert.deepEqual(built, { ok: true, body: { model: 'suno/vocal-separatio', input: { task_id: 'task_123', suno_id: 'abc-123', mode: 'vocal' } } });
});

test('a split refuses anything but a well-formed task and track id', () => {
  const target = parseEndpoint(ENDPOINT);
  assert.equal(buildRequest(target, { task_id: 'task_123' }).error, 'inputs_invalid:suno_id');
  assert.equal(buildRequest(target, { suno_id: 'abc' }).error, 'inputs_invalid:task_id');
  assert.equal(buildRequest(target, { task_id: 'task 1', suno_id: 'abc' }).error, 'inputs_invalid:task_id');
  assert.equal(buildRequest(target, { task_id: 't', suno_id: 'a/b' }).error, 'inputs_invalid:suno_id');
  assert.equal(buildRequest(target, { task_id: 't', suno_id: 'a', mode: 'instrumental' }).error, 'inputs_key_not_allowed:mode');
  assert.equal(buildRequest(target, null).error, 'inputs_invalid');
});

test('a finished split returns the vocal stem as its output and both stems by name', () => {
  const got = interpretTask(done({ origin_url: 'https://cdn.example/o.mp3', vocal_url: 'https://cdn.example/v.mp3', instrumental_url: 'https://cdn.example/i.mp3' }), 'stems');
  assert.equal(got.ok, true);
  assert.equal(got.state, 'success');
  assert.equal(got.outputUrl, 'https://cdn.example/v.mp3');
  assert.deepEqual(got.stems, { vocal_url: 'https://cdn.example/v.mp3', instrumental_url: 'https://cdn.example/i.mp3' });
});

test('a split success without an https vocal stem is not a success', () => {
  assert.equal(interpretTask(done({ vocal_url: 'http://cdn.example/v.mp3' }), 'stems').ok, false);
  assert.equal(interpretTask(done({}), 'stems').ok, false);
  assert.equal(interpretTask({ code: 200, data: { status: 'success', result: null } }, 'stems').ok, false);
  const got = interpretTask(done({ vocal_url: 'https://cdn.example/v.mp3', instrumental_url: 'ftp://x' }), 'stems');
  assert.deepEqual(got.stems, { vocal_url: 'https://cdn.example/v.mp3', instrumental_url: null });
});

test('task info for a split goes through the stems reading', () => {
  const got = classifyTaskInfoResponse(200, done({ vocal_url: 'https://cdn.example/v.mp3' }), 'stems');
  assert.equal(got.state, 'success');
  assert.equal(got.outputUrl, 'https://cdn.example/v.mp3');
  assert.equal(classifyTaskInfoResponse(200, { code: 200, data: { status: 'running' } }, 'stems').state, 'pending');
});
