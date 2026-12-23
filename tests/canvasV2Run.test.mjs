import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canvasV2AttemptKey,
  canvasV2Choices,
  canvasV2ClipSeconds,
  canvasV2Fingerprint,
  canvasV2GenerationBody,
  canvasV2JobState,
  canvasV2PollDelay,
  canvasV2Price,
  canvasV2ReferenceMax,
  submitCanvasV2Run,
} from '../app/veyrnox/_lib/canvasV2Run.js';

const model = (id, kind, credits, extra = {}) => ({ id, name: id, kind, credits, takesPrompt: true, media: {}, ...extra });
const catalog = [
  model('slow-cheap', 'image', 2),
  model('nano-banana-a1', 'image', 6),
  model('gated-one', 'image', 1, { gated: true }),
  model('needs-photo', 'image', 1, { media: { image: { required: true } } }),
  model('clip', 'video', 10, { durations: [5, 10] }),
];

test('the composer picks a prompt-only model, shows its price and offers the cheapest lower-priced switch', () => {
  const { options, chosen, fastest, cheaper } = canvasV2Choices(catalog, { type: 'image' });
  assert.ok(options.length >= 2);
  assert.ok(options.every(option => !['gated-one', 'needs-photo', 'clip'].includes(option.model.id)));
  assert.equal(chosen, fastest);
  assert.equal(chosen.price, chosen.model.credits);
  if (chosen.model.id !== 'slow-cheap') assert.equal(cheaper.model.id, 'slow-cheap');
  const kept = canvasV2Choices(catalog, { type: 'image', model: 'slow-cheap' });
  assert.equal(kept.chosen.model.id, 'slow-cheap');
  assert.equal(kept.cheaper, null);
  assert.deepEqual(canvasV2Choices(catalog, { type: 'prompt' }).options, []);
});

test('a video price follows the clip length the model sells', () => {
  const clip = catalog[4];
  assert.equal(canvasV2Price(clip, { duration: 30 }), canvasV2Price(clip, { duration: 5 }));
  assert.ok(canvasV2Price(clip, { duration: 10 }) > canvasV2Price(clip, { duration: 5 }));
});

test('the request confirms the shown price and caps the charge at it', () => {
  const body = canvasV2GenerationBody({ model: catalog[4], prompt: '  a run  ', settings: { duration: 10, aspect: '16:9' }, idempotencyKey: 'idem-test-2', price: 20 });
  assert.deepEqual(body, { model_id: 'clip', idempotency_key: 'idem-test-2', inputs: { prompt: 'a run', duration_seconds: 10 }, confirmed_credits: 20, max_charge_credits: 20 });
});

test('one Create sends exactly one request and returns the queued job', async () => {
  const calls = [];
  const fetcher = async (path, init) => { calls.push([path, JSON.parse(init.body)]); return { job_id: 'job_9' }; };
  const run = await submitCanvasV2Run({ fetcher, model: catalog[1], prompt: 'fox', price: 6, idempotencyKey: 'key-abcdefgh' });
  assert.deepEqual(run, { state: 'queued', jobId: 'job_9', idempotencyKey: 'key-abcdefgh', confirmedCredits: 6 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/generations');
});

test('a retry reuses the key after every ambiguous send result', () => {
  let minted = 0;
  const fresh = () => { minted += 1; return 'fresh-key'; };
  for (const error of ['send_failed', 'no_job']) {
    assert.equal(canvasV2AttemptKey({ state: 'failed', error, idempotencyKey: 'original-key' }, fresh), 'original-key');
  }
  assert.equal(minted, 0, 'an uncertain retry never mints a second chargeable request');
  assert.equal(canvasV2AttemptKey({ state: 'idle', error: 'price_changed' }, fresh), 'fresh-key');
  assert.equal(minted, 1);
});

test('a moved price comes back as the new price with nothing charged; unclear failures keep the key', async () => {
  const priceMoved = async () => { throw Object.assign(new Error('x'), { code: 'credit_confirmation_mismatch', status: 409, body: { expected_credits: 8 } }); };
  assert.deepEqual(await submitCanvasV2Run({ fetcher: priceMoved, model: catalog[1], prompt: 'fox', price: 6, idempotencyKey: 'key-abcdefgh' }),
    { state: 'idle', error: 'price_changed', expectedCredits: 8 });
  const offline = async () => { throw Object.assign(new Error('x'), { code: 'network_error' }); };
  assert.deepEqual(await submitCanvasV2Run({ fetcher: offline, model: catalog[1], prompt: 'fox', price: 6, idempotencyKey: 'key-abcdefgh' }),
    { state: 'failed', error: 'send_failed', idempotencyKey: 'key-abcdefgh' });
  const never = async () => { throw new Error('must not be called'); };
  assert.equal((await submitCanvasV2Run({ fetcher: never, model: catalog[1], prompt: '  ', price: 6, idempotencyKey: 'key-abcdefgh' })).error, 'empty_prompt');
  assert.equal((await submitCanvasV2Run({ fetcher: never, model: null, prompt: 'x', price: 6, idempotencyKey: 'key-abcdefgh' })).error, 'not_ready');
});

test('polling backs off from 2 s to at most 15 s and maps job states', () => {
  assert.equal(canvasV2PollDelay(0), 2000);
  assert.ok(canvasV2PollDelay(2) > canvasV2PollDelay(1));
  assert.equal(canvasV2PollDelay(50), 15000);
  assert.deepEqual(['succeeded', 'failed', 'running', 'queued', 'weird'].map(state => canvasV2JobState({ state })), ['done', 'failed', 'running', 'queued', 'queued']);
});

test('the shown clip length is what the model makes, not its billing unit', () => {
  // Veo Lite as the app reads it: one fixed 8 s clip sold as one 5 s pricing unit (lib/veoLiteDuration.js).
  const lite = model('veo-3.1-lite-kie', 'video', 23, { name: 'Veo 3.1 Lite (8s)', durations: [5], presentation: { fixedDurationLabel: '8s' } });
  assert.equal(canvasV2ClipSeconds(lite, { duration: 8 }), 8);
  assert.equal(canvasV2ClipSeconds(lite, { duration: 30 }), 8);
  assert.equal(canvasV2Price(lite, { duration: 8 }), 23, 'price stays one unit');
  assert.equal(canvasV2GenerationBody({ model: lite, prompt: 'run', settings: { duration: 8 }, idempotencyKey: 'idem-test-2', price: 23 }).inputs.duration_seconds, 5, 'the request keeps the billing unit the gateway takes');
  const mapped = model('mapped', 'video', 10, { durations: [5, 10], presentation: { durationByOption: { 5: '6s', 10: '12' } } });
  assert.equal(canvasV2ClipSeconds(mapped, { duration: 10 }), 12);
  assert.equal(canvasV2ClipSeconds(catalog[4], { duration: 10 }), 10, 'no label: the sold length');
  assert.equal(canvasV2ClipSeconds(catalog[0], {}), undefined, 'images have no length');
});

test('connected pictures move the card to models that read them, unless the person picks words only', () => {
  const reader = model('reader', 'image', 9, { media: { image: { required: false, maxFiles: 2 } } });
  const maskToo = model('mask-too', 'image', 1, { media: { image: { required: true }, mask: { required: true } } });
  const models = [...catalog, reader, maskToo];
  const none = canvasV2Choices(models, { type: 'image' }, 0);
  assert.equal(none.canReference, false);
  const withPictures = canvasV2Choices(models, { type: 'image' }, 1);
  assert.equal(withPictures.usesReferences, true);
  assert.ok(withPictures.options.every(option => option.model.media.image), 'a model that ignores the picture is never offered here');
  assert.ok(withPictures.options.every(option => option.model.id !== 'mask-too'), 'nor one that needs something else attached');
  const words = canvasV2Choices(models, { type: 'image', settings: { refs: false } }, 1);
  assert.equal(words.usesReferences, false);
  assert.equal(words.canReference, true, 'the choice stays available');
  assert.equal(canvasV2ReferenceMax(reader), 2);
  assert.equal(canvasV2ReferenceMax(catalog[0]), 0);
});

test('the request carries connected pictures up to the model limit, and none to a model that cannot read them', () => {
  const reader = model('reader', 'image', 9, { media: { image: { required: false, maxFiles: 2 } } });
  const send = (target, references) => canvasV2GenerationBody({ model: target, prompt: 'fox', references, idempotencyKey: 'idem-test-3', price: 9 });
  const body = send(reader, ['a', 'b', 'c']);
  assert.deepEqual(body.references, [{ slot: 'image', origin: 'asset', asset_id: 'a' }, { slot: 'image', origin: 'asset', asset_id: 'b' }]);
  assert.equal(body.consent, true);
  for (const plain of [send(catalog[0], ['a']), send(reader, [])]) {
    assert.equal('references' in plain, false);
    assert.equal('consent' in plain, false);
  }
});

test('a retry after an unclear failure keeps its key only while the request is unchanged', () => {
  const request = { model: catalog[1], prompt: 'fox', settings: {}, references: [], price: 6 };
  const sent = canvasV2Fingerprint(request);
  assert.equal(canvasV2Fingerprint({ ...request }), sent);
  const failed = { state: 'failed', error: 'send_failed', idempotencyKey: 'original-key', sent };
  assert.equal(canvasV2AttemptKey(failed, () => 'fresh-key', sent), 'original-key');
  const reader = model('reader', 'image', 6, { media: { image: { required: false } } });
  for (const changed of [{ prompt: 'wolf' }, { model: catalog[0] }, { price: 7 }]) {
    assert.equal(canvasV2AttemptKey(failed, () => 'fresh-key', canvasV2Fingerprint({ ...request, ...changed })), 'fresh-key', JSON.stringify(changed));
  }
  assert.notEqual(canvasV2Fingerprint({ ...request, model: reader, references: ['a'] }), canvasV2Fingerprint({ ...request, model: reader, references: ['b'] }));
});

test('a definite refusal is told apart from a lost connection, and only the lost one keeps its key', async () => {
  const send = status => submitCanvasV2Run({ fetcher: async () => { throw Object.assign(new Error('x'), { code: 'source_not_found', status }); }, model: catalog[1], prompt: 'fox', price: 6, idempotencyKey: 'key-abcdefgh' });
  assert.deepEqual(await send(400), { state: 'idle', error: 'refused' });
  assert.deepEqual(await send(429), { state: 'idle', error: 'too_many' });
  for (const status of [409, 500, 503, undefined]) assert.deepEqual(await send(status), { state: 'failed', error: 'send_failed', idempotencyKey: 'key-abcdefgh' });
});
