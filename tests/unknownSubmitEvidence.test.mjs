import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
const { finishGenerationSubmit } = await import('../lib/generationProviderSubmit.js');
const { unknownSubmitResponse } = await import('../lib/submitRejection.js');
const crun = await import('../packages/adapters/crun.js');
const fal = await import('../packages/adapters/fal.js');
const grsai = await import('../packages/adapters/grsai.js');
const kie = await import('../packages/adapters/kie.js');
const openrouter = await import('../packages/adapters/openrouter.js');
const higgsfield = await import('../packages/adapters/higgsfield.js');

const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' };
const KEYS = ['event', 'job_id', 'reason_code', 'http_status', 'body_code', 'elapsed_ms'];

/** Run one submit whose supplier answer is `result`; collect the log, the database calls and the reply. */
async function finish(t, result, { provider = 'crun', recordOk = true, takesMs = 0, annotate = true } = {}) {
  const logs = []; const calls = []; let clock = 1_000_000;
  t.mock.method(Date, 'now', () => clock);
  t.mock.method(console, 'error', (...args) => { logs.push(args); });
  t.mock.method(globalThis, 'fetch', async (target, init) => {
    const name = new URL(target).pathname.split('/').at(-1);
    calls.push([name, JSON.parse(init.body)]);
    // The database time that follows must not be counted as supplier time.
    clock += 5_000;
    if (name === 'job_submit_rejected' && !annotate) throw new Error('db down');
    return Response.json({ ok: name !== 'job_submitted' || recordOk });
  });
  const response = await finishGenerationSubmit({ jobId: 'job', userId: 'user', credits: 4,
    modelRow: { provider, provider_endpoint: 'fixture' }, ownRoute: null, offerRoutes: [],
    rawKeys: [], rawAssets: [], record: {}, modelInputs: { prompt: 'PRIVATE PROMPT' }, storedInputs: {}, sources: {},
    provider: { submit: async () => { clock += takesMs; return result; } },
    providerKey: 'PRIVATE KEY', balanceAfter: 100, debit: {},
  }, cfg);
  return { response, body: await response.json(), calls, logs, event: unknownEvent(logs) };
}

function unknownEvent(logs) {
  const events = logs.map(([line]) => { try { return JSON.parse(line); } catch { return null; } })
    .filter((line) => line?.event === 'generation.submit_unknown');
  assert.equal(events.length, 1, 'exactly one generation.submit_unknown line');
  return events[0];
}

const CASES = [
  ['crun', { error: 'provider_timeout', errorCode: 'provider_timeout' }, 'provider_timeout', null, null],
  ['crun', { error: 'provider_unreachable', errorCode: 'provider_unreachable' }, 'provider_unreachable', null, null],
  ['crun', { error: 'x', errorCode: 'provider_unreachable', httpStatus: 503, bodyCode: 503 }, 'provider_unreachable', 503, 503],
  ['crun', { error: 'x', errorCode: 'provider_unreachable', httpStatus: 200, bodyCode: 500 }, 'provider_unreachable', 200, 500],
  ['crun', { error: 'x', errorCode: 'provider_missing_task_id', httpStatus: 200, bodyCode: 200 }, 'provider_missing_task_id', 200, 200],
  ['crun', { error: 'provider_bad_response', errorCode: 'provider_bad_response' }, 'provider_bad_response', null, null],
  ['crun', { error: 'crun 500/0: content_policy' }, 'provider_unreachable', 500, 0],
  ['crun', { error: 'transport' }, 'provider_unreachable', null, null],
  ['fal', { error: 'fal 504: PRIVATE REPLY' }, 'provider_unreachable', 504, null],
  ['fal', { error: 'fal 408: PRIVATE REPLY' }, 'provider_timeout', 408, null],
  ['fal', { error: 'transport: This operation was aborted' }, 'provider_timeout', null, null],
  ['fal', { error: 'transport: PRIVATE REPLY' }, 'provider_unreachable', null, null],
  ['fal', { error: 'fal returned non-JSON' }, 'provider_bad_response', null, null],
  ['fal', { error: 'fal did not return request_id' }, 'provider_missing_task_id', null, null],
  ['kie', { error: 'kie 500/455: PRIVATE REPLY' }, 'provider_unreachable', 500, 455],
  ['kie', { error: 'kie 502/-1: PRIVATE REPLY' }, 'provider_unreachable', 502, null],
  ['kie', { error: 'kie returned an invalid response' }, 'provider_bad_response', null, null],
  ['kie', { error: 'kie did not return a taskId' }, 'provider_missing_task_id', null, null],
  ['grsai', { error: 'provider_unavailable', errorCode: 'provider_unavailable', httpStatus: 503 }, 'provider_unavailable', 503, null],
  ['grsai', { error: 'provider_response_invalid', errorCode: 'provider_response_invalid' }, 'provider_response_invalid', null, null],
  ['openrouter', { error: 'openrouter 503: PRIVATE REPLY', errorCode: 'provider_unavailable' }, 'provider_unavailable', 503, null],
  ['openrouter', { error: 'transport: PRIVATE REPLY', errorCode: 'provider_timeout' }, 'provider_timeout', null, null],
  ['higgsfield', { error: 'higgsfield 503/unknown' }, 'provider_unreachable', 503, null],
  ['higgsfield', { error: 'higgsfield response unavailable' }, 'provider_response_invalid', null, null],
  ['higgsfield', { error: 'higgsfield invalid request_id' }, 'provider_missing_task_id', null, null],
];

for (const [provider, result, reason, status, code] of CASES) {
  test(`${provider}: "${result.error}" logs ${reason}, ${status}, ${code}`, async (t) => {
    const { event } = await finish(t, { ok: false, outcome: 'unknown', ...result }, { provider, takesMs: 1_500 });
    assert.deepEqual(event, { event: 'generation.submit_unknown', job_id: 'job',
      reason_code: reason, http_status: status, body_code: code, elapsed_ms: 1_500 });
  });
}

test('never logs a prompt, raw reply, key or unexpected value', async (t) => {
  const results = [
    ...CASES.map(([, result]) => result),
    { error: 'PRIVATE REPLY', errorCode: 'private_reply' },
    { error: 'fal 503: PRIVATE REPLY\nkie 500/500: PRIVATE REPLY', errorCode: 'PRIVATE REPLY' },
    { error: { toString() { throw new Error('PRIVATE REPLY'); } }, errorCode: { a: 'PRIVATE REPLY' },
      httpStatus: 'PRIVATE REPLY', bodyCode: ['PRIVATE REPLY'] },
    { error: 'PRIVATE REPLY fal 503:', httpStatus: 99999, bodyCode: -4 },
  ];
  for (const result of results) {
    const { logs, event } = await finish(t, { ok: false, outcome: 'unknown', ...result,
      prompt: 'PRIVATE PROMPT', raw: 'PRIVATE REPLY', apiKey: 'PRIVATE KEY' });
    assert.deepEqual(Object.keys(event), KEYS);
    assert.doesNotMatch(JSON.stringify(logs), /private/i);
    assert.match(event.reason_code, /^provider_[a-z_]+$/);
    for (const key of ['http_status', 'body_code']) assert.ok(event[key] === null || Number.isInteger(event[key]));
    t.mock.restoreAll();
  }
});

test('an unrecognised answer is logged as unspecified, without its text', async (t) => {
  const { event } = await finish(t, { ok: false, outcome: 'unknown', error: 'something new', errorCode: 'something_new' });
  assert.equal(event.reason_code, 'provider_unspecified');
});

test('the job note, credits and customer reply stay the same for every unclear answer', async (t) => {
  for (const [provider, result] of CASES) {
    const { response, body, calls } = await finish(t, { ok: false, outcome: 'unknown', ...result }, { provider });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(body, { error: 'outcome_unknown', job_id: 'job' });
    assert.deepEqual(calls, [['job_submit_rejected', { p_job_id: 'job', p_error_code: 'provider_outcome_unknown' }]]);
    t.mock.restoreAll();
  }
});

test('the reason is still logged when the job note cannot be saved', async (t) => {
  const { event, response } = await finish(t, { ok: false, outcome: 'unknown', errorCode: 'provider_timeout' },
    { takesMs: 15_000, annotate: false });
  assert.equal(response.status, 503);
  assert.equal(event.reason_code, 'provider_timeout');
  assert.equal(event.elapsed_ms, 15_000);
});

test('an accepted task whose record is lost is not reported as a supplier fault', async (t) => {
  const { event, calls } = await finish(t, { ok: true, providerJobId: 'task' }, { recordOk: false, takesMs: 900 });
  assert.deepEqual(event, { event: 'generation.submit_unknown', job_id: 'job',
    reason_code: 'submission_not_recorded', http_status: null, body_code: null, elapsed_ms: 900 });
  assert.deepEqual(calls.map(([name]) => name), ['job_submitted', 'job_submit_rejected']);
});

test('a caller without details still gets the same reply and a complete line', async (t) => {
  const logs = [];
  t.mock.method(console, 'error', (...args) => { logs.push(args); });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ok: true }));
  const response = await unknownSubmitResponse('job', cfg);
  assert.equal(response.status, 503);
  assert.deepEqual(unknownEvent(logs), { event: 'generation.submit_unknown', job_id: 'job',
    reason_code: 'provider_unspecified', http_status: null, body_code: null, elapsed_ms: null });
});

// The real adapters, so a changed message or field cannot silently turn a reason into "unspecified".
const ADAPTERS = {
  crun: () => crun.submitTask({ job_id: 'job', provider_endpoint: 'crun:suno/sounds-generate', inputs: { prompt: 'rain' } }, { apiKey: 'k' }),
  fal: () => fal.submitJob({ job_id: 'job', provider_endpoint: 'fal-ai/flux/schnell', inputs: { prompt: 'rain' } },
    { falKey: 'k', webhookBaseUrl: 'https://veyrnox.test/api/v1/webhooks/fal' }),
  grsai: () => grsai.submitTask({ job_id: 'job', provider_endpoint: 'grsai:nano-banana-pro', inputs: { prompt: 'rain' } }, { apiKey: 'k' }),
  kie: () => kie.submitTask({ job_id: 'job', provider_endpoint: 'market:google/nano-banana', inputs: { prompt: 'rain' } },
    { apiKey: 'k', callbackUrl: 'https://veyrnox.test/api/v1/webhooks/kie' }),
  openrouter: () => openrouter.submitVideo({ job_id: 'job', provider_endpoint: 'bytedance/seedance-2.0-fast', inputs: { prompt: 'rain' } },
    { apiKey: 'k', callbackUrl: 'https://veyrnox.test/api/v1/webhooks/openrouter' }),
  higgsfield: () => higgsfield.submitTask({ job_id: 'job', provider_endpoint: 'higgsfield:kling-video/v2.6/pro/text-to-video', inputs: { prompt: 'rain' } }, { apiKey: 'k' }),
};

for (const [provider, submit] of Object.entries(ADAPTERS)) {
  test(`${provider} adapter: a 503 reaches the log line with its status`, async (t) => {
    t.mock.method(console, 'error', () => {});
    t.mock.method(globalThis, 'fetch', async () => new Response('PRIVATE REPLY', { status: 503 }));
    const result = await submit();
    t.mock.restoreAll();
    assert.equal(result.outcome, 'unknown', JSON.stringify(result));
    const { event } = await finish(t, result, { provider });
    assert.equal(event.http_status, 503);
    assert.notEqual(event.reason_code, 'provider_unspecified');
  });
}

// Crun models whose replies are redacted return a plain string with no typed code, so each case needs its own proof.
const REDACTED_CRUN = {
  'google/veo3-1-lite-i2v': { prompt: 'PRIVATE PROMPT', image_url: 'https://media.test/private.png' },
  'qwen3-tts/speech-synthesis': { prompt: 'PRIVATE PROMPT' },
  'bytedance/seedance2-0-r2v': { prompt: 'PRIVATE PROMPT', image_url: 'https://media.test/private.png' },
};
const privateReply = (body) => async () => Response.json({ message: 'PRIVATE REPLY', ...body });
const hangUntilAborted = (_url, { signal }) => new Promise((_resolve, reject) => {
  signal.addEventListener('abort', () => reject(signal.reason), { once: true });
});

for (const [name, answer, reason, status, code, submitted] of [
  ['HTTP 200 with a server error in the reply', privateReply({ code: 500 }), 'provider_unreachable', 200, 500,
    { error: 'crun 200/500' }],
  ['HTTP 200 without a task id', privateReply({ code: 200, data: {} }), 'provider_missing_task_id', 200, 200,
    { error: 'crun 200/200' }],
  // No errorCode here: other callers store that field, and what they store must not change.
  ['our own time limit', hangUntilAborted, 'provider_timeout', null, null,
    { error: 'transport', unknownReason: 'provider_timeout' }],
]) {
  test(`redacted crun models: ${name} logs ${reason}`, async (t) => {
    for (const [model, inputs] of Object.entries(REDACTED_CRUN)) {
      t.mock.method(globalThis, 'fetch', answer);
      const result = await crun.submitTask({ job_id: 'job', provider_endpoint: `crun:${model}`, inputs },
        { apiKey: 'PRIVATE KEY', timeoutMs: 20 });
      t.mock.restoreAll();
      const { event, logs, body, calls } = await finish(t, result, { takesMs: 1_500 });
      assert.deepEqual(event, { event: 'generation.submit_unknown', job_id: 'job',
        reason_code: reason, http_status: status, body_code: code, elapsed_ms: 1_500 }, model);
      assert.deepEqual(result, { ok: false, outcome: 'unknown', ...submitted }, model);
      assert.doesNotMatch(JSON.stringify([result, logs]), /private/i);
      assert.deepEqual(body, { error: 'outcome_unknown', job_id: 'job' });
      assert.deepEqual(calls, [['job_submit_rejected', { p_job_id: 'job', p_error_code: 'provider_outcome_unknown' }]]);
      t.mock.restoreAll();
    }
  });
}

test('the operator guide covers every guarded supplier and every logged field', () => {
  const guide = readFileSync(new URL('../docs/operations/provider-spend-guards.md', import.meta.url), 'utf8');
  const section = guide.split('## Ambiguous asynchronous submissions')[1];
  assert.ok(section);
  for (const name of ['Crun', 'fal', 'KIE', 'GrsAI', 'OpenRouter', 'Higgsfield']) assert.match(section, new RegExp(name));
  for (const key of KEYS) assert.ok(key === 'event' || section.includes(`\`${key}\``), key);
  assert.ok(section.includes('generation.submit_unknown'));
});

test('both operator guides hold the one settle rule and none of the texts it replaced', () => {
  const read = (path) => readFileSync(new URL(`../docs/${path}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  const guards = read('operations/provider-spend-guards.md');
  const music = read('runbooks/crun-suno-music-activation.md');
  for (const guide of [guards, music]) {
    assert.match(guide, /Exactly one supplier task fits by time, model and content/);
    assert.match(guide, /None fits, more than one fits, or you are not sure/);
    assert.match(guide, /Never attach one: it could be another person's work/);
    assert.match(guide, /Veyrnox pays the supplier/);
    assert.match(guide, /not linked to another Veyrnox job/);
    assert.match(guide, /15 minutes/);
    assert.doesNotMatch(guide, /leave it held until the supplier confirms which task is ours|If the supplier confirms that it rejected/);
  }
  assert.match(guards, /No settle function covers the job/);
  assert.match(guards, /hold it and escalate/);
  assert.match(guards, /\*\*A direct job:\*\*.{0,200}hold it until the automatic refund below is live/);
  assert.doesNotMatch(guards, /sound effect that the function refuses/);
  assert.match(guards, /reconcile_music_video_dispatch_unknown\('<job uuid>', '<attempt token>', 'REJECTED', NULL\)/);
  assert.match(music, /crun\.dispatch_evidence_alert/);
  assert.match(guards, /music_video\.dispatch_evidence_alert/);
});
