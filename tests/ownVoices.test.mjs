import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ownVoiceErrorKey, ownVoiceFileOk, saveOwnVoice } from '../app/veyrnox/_lib/ownVoiceClient.js';
import { readGenerationSources, resolveGenerationSources } from '../lib/generationSources.js';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { OWN_VOICE_CONSENT_VERSION, OWN_VOICE_MAX_BYTES, ownVoiceFailure, parseOwnVoiceDelete, parseOwnVoiceMutation } from '../lib/ownVoices.js';
import { publicProductInventory } from '../lib/productKnowledge.js';
import { ownVoiceModelOpen, resolveOwnVoiceSource } from '../lib/ownVoiceSource.js';
import { isPrivateModelId, OWN_VOICE_MODEL } from '../lib/privateModelIds.js';
import { endpointKind, buildRequest, parseEndpoint } from '../packages/adapters/crun.js';

const ENDPOINT = 'crun:qwen3-tts/voice-cloning';
const VOICE = '11111111-1111-4111-8111-111111111111';
const AUTH = '22222222-2222-4222-8222-222222222222';
const ON = { APP_RUNTIME_FLAGS: '{"ownVoice":true}' };
const reserve = over => ({
  action: 'reserve', name: ' Me ', content_type: 'audio/wav', size_bytes: 1000, own_voice_confirmed: true,
  consent_version: OWN_VOICE_CONSENT_VERSION, idempotency_key: 'attempt-1', ...over,
});
const wav = { ok: true, field: 'audio_url', url: 'https://r2.example/v.wav', contentType: 'audio/wav', sizeBytes: 1000, seconds: 12 };

test('the model is reachable only while its switch is on, and is hidden from pickers', () => {
  assert.equal(ownVoiceModelOpen(OWN_VOICE_MODEL, {}), false);
  assert.equal(ownVoiceModelOpen(OWN_VOICE_MODEL, ON), true);
  assert.equal(ownVoiceModelOpen('kling-o1-swap-crun', ON), false);
  assert.equal(isPrivateModelId(OWN_VOICE_MODEL), true);
});

test('a save needs the own-voice confirmation in its current version', () => {
  assert.equal(parseOwnVoiceMutation(reserve()).name, 'Me');
  for (const over of [{ own_voice_confirmed: false }, { own_voice_confirmed: 'true' }, { consent_version: 'own-voice-2020-01-01' }]) {
    assert.equal(parseOwnVoiceMutation(reserve(over)).error, 'own_voice_confirmation_required');
  }
});

test('a save refuses bad names, types, sizes and unknown keys', () => {
  const error = over => parseOwnVoiceMutation(reserve(over)).error;
  assert.equal(error({ name: ' ' }), 'voice_name_invalid');
  assert.equal(error({ name: 'a\nb' }), 'voice_name_invalid');
  assert.equal(error({ content_type: 'audio/webm' }), 'voice_type_unsupported');
  assert.equal(error({ size_bytes: OWN_VOICE_MAX_BYTES + 1 }), 'voice_size_invalid');
  assert.equal(error({ r2_key: 'x' }), 'invalid_request');
  assert.equal(parseOwnVoiceMutation(null).error, 'invalid_request');
  assert.equal(parseOwnVoiceDelete({ id: 'x' }).error, 'voice_id_invalid');
});

test('database refusals map to typed errors and anything else stays generic', () => {
  assert.deepEqual(ownVoiceFailure({ code: 'VOICE_LIMIT' }), { error: 'voice_limit', status: 409 });
  assert.deepEqual(ownVoiceFailure({ code: 'constructor' }), { error: 'voices_unavailable', status: 502 });
});

test('Crun receives the text, language and one reference recording, nothing else', () => {
  const target = parseEndpoint(ENDPOINT);
  assert.equal(endpointKind(ENDPOINT), 'speech');
  assert.deepEqual(buildRequest(target, { prompt: 'Hello', audio_url: wav.url, duration_seconds: 5 }).body, {
    model: 'qwen3-tts/voice-cloning', input: { text: 'Hello', language_type: 'Auto', reference_audio: wav.url },
  });
  const refused = inputs => buildRequest(target, { prompt: 'Hello', audio_url: wav.url, ...inputs }).error;
  assert.equal(refused({ prompt: ' ' }), 'prompt_required');
  assert.equal(refused({ prompt: 'a'.repeat(601) }), 'inputs_invalid:prompt');
  assert.equal(refused({ audio_url: 'http://x/v.wav' }), 'inputs_invalid:audio_url');
  assert.equal(refused({ tts_language: 'Klingon' }), 'inputs_invalid:tts_language');
  assert.ok(refused({ tts_voice: 'Cherry' }));
});

test('the slot takes a saved voice only, and a saved voice fits no other slot', async () => {
  const record = capabilityFor(ENDPOINT);
  const voiceRef = { slot: 'audio', origin: 'voice', voice_id: VOICE };
  const deps = { voice: async () => wav, upload: async () => wav, asset: async () => wav };
  const run = (references, target = record) => resolveGenerationSources({ authId: AUTH, references, record: target }, deps);
  const ok = await run([voiceRef]);
  assert.deepEqual([ok.inputs.audio_url, ok.references], [wav.url, [voiceRef]]);
  assert.deepEqual([ok.sourceKeys, ok.sourceAssets], [{}, {}], 'never listed as an upload, which the sweep deletes');
  assert.equal((await run([{ slot: 'audio', origin: 'upload', key: 'u/x.wav' }])).error, 'source_slot_invalid');
  assert.equal((await run([{ slot: 'audio', origin: 'asset', asset_id: VOICE }])).error, 'source_slot_invalid');
  assert.equal((await run([voiceRef], { ...record, media: { audio: { field: 'audio_url' } } })).error, 'source_slot_invalid');
  assert.equal((await run([voiceRef, voiceRef])).error, 'source_count_exceeded');
});

test('a voice reference must be a uuid in the audio slot', () => {
  assert.equal(readGenerationSources({ references: [{ slot: 'audio', origin: 'voice', voice_id: VOICE }] }).voices.length, 1);
  for (const ref of [{ slot: 'image', origin: 'voice', voice_id: VOICE }, { slot: 'audio', origin: 'voice', voice_id: 'x' }]) {
    assert.equal(readGenerationSources({ references: [ref] }).error, 'references_invalid');
  }
});

test('a voice is looked up for the caller, and only a ready one of the right length is used', async () => {
  const asked = [];
  const read = voice => async (...args) => { asked.push(args); return { ok: true, voices: voice ? [voice] : [] }; };
  const ready = { status: 'ready', r2_key: 'own-voices/x.wav', mime_type: 'audio/wav' };
  const run = (voice, source = wav) => resolveOwnVoiceSource(AUTH, VOICE, {}, {}, { read: read(voice), inspect: async () => source });
  assert.equal((await run(ready)).url, wav.url);
  assert.deepEqual(asked[0], [AUTH, VOICE]);
  assert.equal((await run(null)).error, 'source_not_found');
  assert.equal((await run({ ...ready, status: 'pending' })).error, 'source_not_found');
  assert.equal((await run(ready, { ...wav, seconds: null })).error, 'source_unreadable');
});

test('saving uploads the file, then asks the server to check it', async () => {
  const file = { type: 'audio/x-wav', size: 1000, name: 'me.wav' };
  const calls = [];
  const request = async (path, init) => {
    const body = JSON.parse(init.body); calls.push(body.action);
    return body.action === 'reserve' ? { id: VOICE, upload_url: 'https://r2/put', content_type: 'audio/wav', idempotent: true } : { voice: { id: VOICE } };
  };
  const save = status => saveOwnVoice({ file, name: 'Me', idempotencyKey: 'attempt-1', request, put: async () => ({ ok: status < 300, status }) });
  assert.equal(ownVoiceFileOk(file), true);
  assert.equal(ownVoiceFileOk({ ...file, type: 'audio/webm' }), false);
  assert.deepEqual([(await save(200)).id, calls], [VOICE, ['reserve', 'complete']]);
  assert.equal((await save(412)).id, VOICE, 'a replayed upload is already stored');
  await assert.rejects(save(500), /upload_failed/);
  assert.equal(ownVoiceErrorKey('voice_limit', 'save'), 'app.myVoice.error.limit');
  assert.equal(ownVoiceErrorKey('toString', 'save'), 'app.myVoice.error.save');
});

test('the policy limits voice cloning to your own voice', () => {
  assert.match(readFileSync('lib/i18n/messages/legal/en/aup.mjs', 'utf8'), /voice-cloning tool we offer is only for your own voice/);
});

test('Vey names the page only while the switch is on', () => {
  const named = env => publicProductInventory(env).some(entry => entry.route === '/app/my-voice');
  assert.deepEqual([named({}), named(ON)], [false, true]);
});

test('a save under a new name first gives back the place an unfinished one holds', async () => {
  const file = { type: 'audio/wav', size: 1000, name: 'me.wav' };
  const calls = [];
  let pending = null;
  const request = async (path, init) => {
    const body = JSON.parse(init.body); calls.push([init.method, body.action || body.id]);
    return body.action === 'reserve' ? { id: VOICE, upload_url: 'https://r2/put', content_type: 'audio/wav' } : { voice: { id: VOICE } };
  };
  const save = (over, status) => saveOwnVoice({ file, name: 'Me', idempotencyKey: 'attempt-1', request, onPending: id => { pending = id; }, put: async () => ({ ok: status < 300, status }), ...over });
  await assert.rejects(save({}, 500), /upload_failed/);
  assert.equal(pending, VOICE);
  calls.length = 0;
  await save({ name: 'Renamed', idempotencyKey: 'attempt-2', releaseId: pending }, 200);
  assert.deepEqual(calls, [['DELETE', VOICE], ['POST', 'reserve'], ['POST', 'complete']]);
});

test('a failed release keeps the id, so the next try can release it', async () => {
  const seen = [];
  await assert.rejects(saveOwnVoice({ file: { type: 'audio/wav', size: 1 }, name: 'Me', idempotencyKey: 'attempt-2', releaseId: VOICE, onPending: id => seen.push(id), request: async () => { throw new Error('offline'); } }), /offline/);
  assert.deepEqual(seen, []);
});
