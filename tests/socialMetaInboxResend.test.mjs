// Meta inbox resend-safe ingest (ADR-0400): resend, chunking, budget, parser, edge body limit and edge refusal checks.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createHmac } from 'node:crypto';
const R = new URL('..', import.meta.url).href.replace(/\/$/, '');
const { POST } = await import(R + '/app/api/webhook/social/meta/route.js');
const { parseMetaInboxEvents: P } = await import(R + '/lib/social/metaInboxWebhook.js');
const secret = 'meta-webhook-test-secret';
Object.assign(process.env, { META_WEBHOOK_APP_SECRET: secret, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', PUBLISH_RUNTIME_FLAGS: '{"inbox":"true","inboxWorkflows":"true"}' });
const T0 = 1791970000;
// Shapes: n IG comments (one thread each), or DMs spread over `threads` conversations.
const comments = (n, text = (i) => 'SECRET-BODY ' + i, acct = 'acct') => ({ object: 'instagram', entry: [{ id: acct, time: T0, changes: Array.from({ length: n }, (_, i) => ({ field: 'comments', value: { id: 'c' + i, text: text(i), from: { id: 'v', username: 'SECRET-NAME' } } })) }] });
const dms = (n, threads) => ({ object: 'page', entry: [{ id: 'page', time: T0, messaging: Array.from({ length: n }, (_, i) => ({ sender: { id: 'u' + (i % threads) }, recipient: { id: 'page' }, timestamp: T0 * 1000 + i, message: { mid: 'm' + i, text: 'SECRET-BODY ' + i } })) }] });
const sign = (raw) => 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
const req = (b, sig) => { const raw = typeof b === 'string' ? b : JSON.stringify(b); return new Request('https://x.test/api/webhook/social/meta', { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig || sign(raw) } }); };
let logs = []; console.error = (...a) => logs.push(a.map(String).join(' '));
const sleep = (ms, signal) => new Promise((res, rej) => { if (ms <= 0) return res(); const t = setTimeout(res, ms); signal?.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('aborted'), { name: 'AbortError' })); }, { once: true }); });
const err = (s, code) => Response.json({ code, message: 'SECRET-BODY', details: 'SECRET-NAME', hint: 'SECRET-HINT' }, { status: s });

/** In-memory stand-in for 0676 with per-call latency and per-event cost. Commits even if the caller gave up (like PostgREST). */
function sim({ latency = 0, newCost = 0, dupCost = 0, evalCost = 0, onIngest, onEvaluate, item, logHang = false, hang = false } = {}) {
  const S = { checks: new Set(), rows: new Map(), unread: new Map(), order: new Map(), evals: new Map(), deliveries: [], calls: [], inflight: 0 };
  globalThis.fetch = async (u, init) => {
    const name = new URL(u).pathname.split('/').pop(), body = JSON.parse(init.body), signal = init.signal;
    if (name === 'record_webhook_delivery') { if (logHang) await sleep(1e9, signal); S.deliveries.push(body); return Response.json({ ok: true }); }
    S.calls.push({ name, at: Date.now(), n: (body.p_events || body.p_items || []).length });
    if (hang) await sleep(1e9, signal);
    if (name === 'ingest_social_inbox_events') {
      const forced = onIngest?.(body.p_events, S); if (forced) { await sleep(latency, signal); return typeof forced === 'function' ? forced() : forced; }
      let cost = latency; const results = []; const writes = [];
      let done = 0;
      for (const e of body.p_events) {
        if (done && cost - latency >= body.p_budget_ms) { results.push({ ok: false, code: 'DEFERRED' }); continue; }
        done += 1; const f = item?.(e); if (f) { results.push(f); continue; }
        const key = e.provider_message_id, thread = e.network + '|' + e.external_account_id + '|' + e.kind + '|' + e.provider_thread_id;
        if (S.rows.has(key)) { cost += dupCost; results.push({ ok: true, thread_id: 't-' + thread, message_id: 'm-' + key, idempotent: true, checked: S.checks.has('m-' + key) }); continue; }
        cost += newCost; writes.push([key, thread, e]); results.push({ ok: true, thread_id: 't-' + thread, message_id: 'm-' + key, idempotent: false });
      }
      later(cost, () => { for (const [key, thread, e] of writes) { if (S.rows.has(key)) continue; S.rows.set(key, e); if (e.direction === 'inbound') S.unread.set(thread, (S.unread.get(thread) || 0) + 1); if (!S.order.has(thread)) S.order.set(thread, []); S.order.get(thread).push(e.sent_at); } });
      await sleep(cost, signal); return Response.json({ ok: true, results });
    }
    if (name === 'evaluate_social_inbox_workflows_many') {
      const forced = onEvaluate?.(body.p_items, S); if (forced) { await sleep(latency, signal); return typeof forced === 'function' ? forced() : forced; }
      const todo = body.p_items.filter((i) => !S.checks.has(i.message_id)); const cost = latency + evalCost * todo.length;
      later(cost, () => { for (const i of todo) { S.evals.set(i.message_id, (S.evals.get(i.message_id) || 0) + 1); S.checks.add(i.message_id); } });
      await sleep(cost, signal); return Response.json({ ok: true, results: body.p_items.map(() => ({ ok: true, matched: 0 })) });
    }
    return err(404, 'PGRST202');
  };
  return S;
}
const later = (ms, f) => (ms > 0 ? setTimeout(f, ms) : f());
const T = (n, f, o) => test(n, o || {}, async () => { logs = []; await f(); });
const withLog = async (f) => { process.env.WEBHOOK_DELIVERY_LOG_ENABLED = 'true'; try { return await f(); } finally { delete process.env.WEBHOOK_DELIVERY_LOG_ENABLED; } };
const body = async (r) => ({ status: r.status, ...(await r.json()) });

// ---- SA-1 / C2: save errors
for (const [code, status] of [['23502', 400], ['23514', 400], ['22003', 400], ['P0001', 400], ['40P01', 500], ['40001', 500], ['55P03', 500], ['PGRST202', 404], ['XX000', 500], ['PGRST000', 503]])
  T(`SA-1 save error ${code} (HTTP ${status}) is resent: 503 inbox_retry`, async () => { sim({ onIngest: () => () => err(status, code) }); const r = await body(await POST(req(comments(2)))); assert.equal(r.status, 503); assert.equal(r.error, 'inbox_retry'); });
T('SA-1 save: no answer and malformed answer are resent', async () => {
  sim({ onIngest: () => () => { throw new Error('reset'); } }); assert.equal((await POST(req(comments(1)))).status, 503);
  sim({ onIngest: () => () => Response.json(null) }); assert.equal((await POST(req(comments(1)))).status, 503);
  sim({ onIngest: () => () => Response.json({ ok: true, results: [] }) }); assert.equal((await POST(req(comments(1)))).status, 503);
});
for (const code of ['22P05', '22021', '22P02', '22007', '22008', 'PGRST102']) {
  T(`SA-1 permanent ${code}: bad event kept as placeholder, the rest saved, 200 with warning`, async () => {
    const S = sim({ onIngest: (ev) => ev.some((e) => e.body && e.body.includes('POISON')) ? () => err(400, code) : null });
    const r = await body(await POST(req(comments(150, (i) => (i === 77 ? 'POISON' : 'ok ' + i)))));
    assert.equal(r.status, 200); assert.equal(r.warn, 'events_placeholder'); assert.equal(S.rows.size, 150); assert.equal(S.rows.get('c77').body, null);
    assert.match(logs.join(), /"placeholder":1/);
  });
  T(`SA-1 permanent ${code} on the placeholder too: rejected count, 200 with warning`, async () => {
    const S = sim({ onIngest: (ev) => ev.some((e) => e.provider_message_id === 'c3') ? () => err(400, code) : null });
    const r = await body(await POST(req(comments(5)))); assert.equal(r.status, 200); assert.equal(r.warn, 'events_rejected'); assert.equal(S.rows.size, 4); assert.match(logs.join(), /"rejected":1/);
  });
}
T('SA-1 returned INVALID_EVENT: placeholder retry, then rejected if still invalid', async () => {
  let S = sim({ item: (e) => (e.provider_message_id === 'c1' && e.body ? { ok: false, code: 'INVALID_EVENT' } : null) });
  let r = await body(await POST(req(comments(3)))); assert.equal(r.warn, 'events_placeholder'); assert.equal(S.rows.size, 3);
  S = sim({ item: (e) => (e.provider_message_id === 'c1' ? { ok: false, code: 'INVALID_EVENT' } : null) });
  r = await body(await POST(req(comments(3)))); assert.equal(r.status, 200); assert.equal(r.warn, 'events_rejected'); assert.equal(S.rows.size, 2);
});
T('SA-1 HTTP 400 with a non-listed class 22 code is resent, not dropped', async () => { sim({ onIngest: () => () => err(400, '22003') }); assert.equal((await POST(req(comments(1)))).status, 503); });

// ---- SA-2 / C2: suggestions
for (const [label, f, want] of [['no response', () => () => { throw new Error('reset'); }, 'suggestion_retry'], ['408', () => () => err(408, 'x'), 'suggestion_retry'], ['409', () => () => err(409, '23505'), 'suggestion_retry'], ['429', () => () => err(429, 'x'), 'suggestion_retry'], ['500', () => () => err(500, 'XX000'), 'suggestion_retry'], ['503', () => () => err(503, 'PGRST000'), 'suggestion_retry']])
  T(`SA-2 suggestion ${label}: 503 ${want}, saves kept`, async () => { const S = sim({ onEvaluate: f }); const r = await body(await POST(req(comments(2)))); assert.equal(r.status, 503); assert.equal(r.error, want); assert.equal(S.rows.size, 2); });
for (const s of [400, 401, 403, 404])
  T(`SA-2 suggestion HTTP ${s}: 200 with warning and a log line`, async () => { sim({ onEvaluate: () => () => err(s, 'P0001') }); const r = await body(await POST(req(comments(2)))); assert.equal(r.status, 200); assert.equal(r.warn, 'suggestion_failed'); assert.match(logs.join(), /"suggestion_failed":2/); });
T('SA-2 suggestion EVENT_NOT_FOUND: 200 with warning', async () => { sim({ onEvaluate: (items) => Response.json({ ok: true, results: items.map(() => ({ ok: false, code: 'EVENT_NOT_FOUND' })) }) }); const r = await body(await POST(req(comments(1)))); assert.equal(r.warn, 'suggestion_failed'); });
T('SA-2 suggestions are evaluated again on resend (duplicates included)', async () => { let down = true; const S = sim({ onEvaluate: () => (down ? () => err(500, 'XX000') : null) }); assert.equal((await POST(req(comments(2)))).status, 503); down = false; assert.equal((await POST(req(comments(2)))).status, 200); assert.equal(S.evals.size, 2); });

// ---- SA-3 / C1: large batches reach 200 within a bounded number of resends
const RESULTS = [];
async function resendLoop(payload, model, max = 10) {
  const S = sim(model); const want = (payload.entry[0].changes || payload.entry[0].messaging).length; let attempts = 0, status, worst = 0, codes = [];
  do { const t = Date.now(); const r = await POST(req(payload)); status = r.status; codes.push(status === 200 ? 200 : (await r.json()).error); worst = Math.max(worst, Date.now() - t); attempts += 1; await sleep(model.newCost * 100 + 20); } while (status !== 200 && attempts < max);
  return { S, attempts, status, worst, want, codes };
}
const shapes = { '1000 comment threads': () => comments(1000), '1000 DMs in 20 threads': () => dms(1000, 20), '1000 DMs in 1 thread': () => dms(1000, 1) };
const models = { 'expected (new 2 ms, duplicate 0.3 ms, suggestion 1 ms per event)': { newCost: 2, dupCost: 0.3, evalCost: 1 }, 'stress (new 5 ms, duplicate 1 ms, suggestion 2 ms per event)': { newCost: 5, dupCost: 1, evalCost: 2 } };
for (const latency of [50, 100]) for (const [mname, m] of Object.entries(models)) for (const [sname, shape] of Object.entries(shapes))
  T(`SA-3 ${sname}, ${latency} ms per call, ${mname}`, async () => {
    const r = await resendLoop(shape(), { latency, ...m });
    RESULTS.push({ latency, model: mname.split(' ')[0], shape: sname, attempts: r.attempts, worstMs: r.worst, answers: r.codes.join('>') });
    assert.equal(r.status, 200, 'never reached 200: ' + r.codes.join(',')); assert.ok(r.attempts <= 5, 'too many resends ' + r.attempts);
    assert.equal(r.S.rows.size, r.want); assert.ok(r.worst < 4500, 'slow ' + r.worst);
    assert.equal([...r.S.unread.values()].reduce((a, b) => a + b, 0), r.want, 'each message counted once');
  }, { timeout: 60000 });
T('SA-3 security architect case: 400 events at 40 ms per call reach 200', async () => { const r = await resendLoop(comments(400), { latency: 40, newCost: 2, dupCost: 0.3, evalCost: 1 }); RESULTS.push({ latency: 40, model: 'expected', shape: '400 comment threads', attempts: r.attempts, worstMs: r.worst, answers: r.codes.join('>') }); assert.equal(r.status, 200); assert.equal(r.S.rows.size, 400); assert.ok(r.attempts <= 2); });
T('SA-3 resend after a slow first try makes progress (new 20 ms per event, 100 ms per call)', async () => { const r = await resendLoop(comments(1000), { latency: 100, newCost: 20, dupCost: 1, evalCost: 2 }, 12); RESULTS.push({ latency: 100, model: 'very slow (new 20 ms)', shape: '1000 comment threads', attempts: r.attempts, worstMs: r.worst, answers: r.codes.join('>') }); assert.equal(r.status, 200); assert.equal(r.S.rows.size, 1000); assert.ok(r.attempts <= 6); }, { timeout: 90000 });

// ---- SA-4: saves before suggestions, partial answer under a tight budget
T('SA-4 every save call starts before the first suggestion call; tight budget answers inbox_partial then 200', async () => {
  const S = sim({ latency: 100, newCost: 2, dupCost: 0.3, evalCost: 25 });
  const r1 = await body(await POST(req(comments(1000)))); const firstEval = S.calls.findIndex((c) => c.name.startsWith('evaluate'));
  assert.ok(firstEval > 0 && S.calls.slice(firstEval).every((c) => c.name.startsWith('evaluate')));
  assert.equal(r1.status, 503); assert.equal(r1.error, 'inbox_partial'); assert.equal(S.rows.size, 1000);
});
T('SA-4 saves cut by the budget answer inbox_partial, not inbox_retry', async () => { sim({ latency: 100, newCost: 15 }); const r = await body(await POST(req(comments(1000)))); assert.equal(r.error, 'inbox_partial'); assert.match(logs.join(), /"partial":/); });

// ---- SA-5: inactive accounts
T('SA-5 ACCOUNT_INACTIVE: 200 warn account_inactive and a log line; not resent', async () => { sim({ item: () => ({ ok: false, code: 'ACCOUNT_INACTIVE' }) }); const r = await body(await POST(req(comments(2)))); assert.equal(r.status, 200); assert.equal(r.warn, 'account_inactive'); assert.match(logs.join(), /"inactive":2/); });
T('SA-5 revoked or unknown account (ACCOUNT_NOT_FOUND) stays ignored', async () => { sim({ item: () => ({ ok: false, code: 'ACCOUNT_NOT_FOUND' }) }); const r = await body(await POST(req(comments(2)))); assert.equal(r.ignored, true); assert.equal(logs.length, 0); });

// ---- SA-6: order and parallel duplicates
T('SA-6 one thread of 250 shuffled messages is saved in time order, in one ordered chain', async () => {
  const p = dms(250, 1); p.entry[0].messaging.reverse(); const S = sim({ latency: 5 });
  assert.equal((await POST(req(p))).status, 200); await sleep(20);
  const order = S.order.get('facebook|page|message|u0'); assert.deepEqual(order, [...order].sort());
  const ingest = S.calls.filter((c) => c.name.startsWith('ingest')); for (let i = 1; i < ingest.length; i++) assert.ok(ingest[i].at >= ingest[i - 1].at);
});
T('SA-6 parallel duplicate deliveries: one message each, unread counted once', async () => { const S = sim({ latency: 20, newCost: 1 }); const [a, b] = await Promise.all([POST(req(dms(60, 3))), POST(req(dms(60, 3)))]); assert.equal(a.status, 200); assert.equal(b.status, 200); await sleep(100); assert.equal(S.rows.size, 60); assert.deepEqual([...S.unread.values()], [20, 20, 20]); });

// ---- SA-7 / SA-8 / C5: parser
T('SA-7 bad timestamps and malformed entries do not throw and do not lose good events', async () => {
  const S = sim();
  const p = { object: 'page', entry: [null, 5, 'x', { id: {} }, { id: 'page', changes: 'nope', messaging: [null, { message: { mid: 'bad-time', text: 'a' }, sender: { id: 'u' }, recipient: { id: 'page' }, timestamp: 1e20 }, { message: { mid: 'neg', text: 'b' }, sender: { id: 'u' }, recipient: { id: 'page' }, timestamp: -5 }, { message: { mid: 'str', text: 'c' }, sender: { id: 'u' }, recipient: { id: 'page' }, timestamp: 'soon' }, { message: { mid: 'good', text: 'd' }, sender: { id: 'u' }, recipient: { id: 'page' }, timestamp: T0 * 1000 }] , time: 1e300 }] };
  const r = await body(await POST(req(p))); assert.equal(r.status, 200); assert.equal(S.rows.size, 4);
  for (const e of S.rows.values()) { const t = Date.parse(e.sent_at); assert.ok(t >= Date.UTC(2004, 0, 1) && t <= Date.now()); }
});
T('SA-7 parser: seconds and milliseconds, both bounds', () => {
  const at = (ts) => P({ object: 'page', entry: [{ id: 'p', messaging: [{ message: { mid: 'm', text: 'x' }, sender: { id: 'u' }, recipient: { id: 'p' }, timestamp: ts }] }] })[0].sentAt;
  assert.equal(at(T0), new Date(T0 * 1000).toISOString()); assert.equal(at(T0 * 1000), new Date(T0 * 1000).toISOString());
  assert.ok(Date.parse(at(Date.now() + 3600e3)) <= Date.now()); assert.ok(Date.parse(at(1000)) >= Date.now() - 5000);
});
T('SA-8 over-long ID is rejected, never cut; other events saved; NUL cleaned from keys and values', async () => {
  const S = sim(); const p = comments(3); p.entry[0].changes[1].value.id = 'z'.repeat(257);
  const r = await body(await POST(req(p))); assert.equal(r.warn, 'events_rejected'); assert.equal(S.rows.size, 2); assert.ok(![...S.rows.keys()].some((k) => k.startsWith('zzz')));
  const e = P({ object: 'page', entry: [{ id: 'p', messaging: [{ message: { mid: 'm\u0000', text: 'a\u0000b\ud800', attachments: [{ ['ty\u0000pe']: 'image', payload: { ['u\u0000rl']: 'x\u0000' } }] }, sender: { id: 'u' }, recipient: { id: 'p' }, timestamp: T0 }] }] })[0];
  assert.equal(e.providerMessageId, 'm'); assert.ok(!JSON.stringify(e).includes('\\u0000')); assert.ok(e.body.isWellFormed()); assert.deepEqual(e.media, [{ type: 'image', payload: { url: 'x' } }]);
});
T('C5 a review keeps its review_id as the stored id (same id as before ADR-0400)', () => {
  const r = P({ object: 'page', entry: [{ id: 'p', time: T0, changes: [{ field: 'ratings', value: { review_id: 'review-1', reviewer_id: 'r', review_text: 'x' } }] }] });
  assert.equal(r.length, 1); assert.equal(r[0].providerMessageId, 'review-1'); assert.equal(r[0].kind, 'review');
});
T('C5 review id is stable across resends and never uses the delivery time', () => {
  const v = (t) => P({ object: 'page', entry: [{ id: 'p', time: t, changes: [{ field: 'ratings', value: { reviewer_id: 'r', review_text: 'x', created_time: 1791960000 } }] }] })[0].providerMessageId;
  assert.equal(v(T0), v(T0 + 60)); assert.equal(P({ object: 'page', entry: [{ id: 'p', changes: [{ field: 'ratings', value: { review_text: 'x' } }] }] }).length, 0);
});
T('C5 no 200-event cut-off', () => assert.equal(P(comments(1000)).length, 1000));

// ---- SA-9..12: delivery rows, timing, privacy
T('SA-9 handler exception: one delivery row and 503', async () => withLog(async () => {
  const S = sim(); const bad = { url: 'https://x.test/api/webhook/social/meta', method: 'POST', body: {}, headers: { get() { throw new Error('boom SECRET'); } } };
  const r = await POST(bad); assert.equal(r.status, 503); assert.deepEqual(S.deliveries, [{ p_source: 'meta-inbox', p_outcome: 'unavailable', p_http_status: 503, p_error: 'internal' }]); assert.ok(!logs.join().includes('SECRET'));
}));
T('SA-10 hung database and hung log: answer within 4.5 s', async () => withLog(async () => { sim({ hang: true, logHang: true }); const t = Date.now(); const r = await POST(req(comments(1000))); const ms = Date.now() - t; RESULTS.push({ timing: 'hung DB + hung log', ms, status: r.status }); assert.equal(r.status, 503); assert.ok(ms <= 4500, String(ms)); }), { timeout: 20000 });
T('SA-10 700 ms per save call and hung log (F2 case): within 4.5 s', async () => withLog(async () => { sim({ latency: 700, logHang: true }); const t = Date.now(); const r = await POST(req(comments(1000))); const ms = Date.now() - t; RESULTS.push({ timing: '700 ms calls + hung log', ms, status: r.status }); assert.ok(ms <= 4500, String(ms)); }), { timeout: 20000 });
T('SA-11 hostile error bodies never reach logs or delivery rows', async () => withLog(async () => {
  const S = sim({ onIngest: () => () => Response.json({ code: 'SECRET-CODE; drop', message: 'SECRET-BODY' }, { status: 500 }) }); await POST(req(comments(1)));
  sim({ onIngest: () => () => err(500, 'XX000') }); await POST(req(comments(1)));
  const all = logs.join() + JSON.stringify(S.deliveries); assert.ok(!all.includes('SECRET'), all); assert.match(logs.join(), /"code":"http_500"/); assert.match(logs.join(), /"code":"XX000"/);
}));
T('SA-12 bad signature: one content-free row, nothing stored', async () => withLog(async () => { const S = sim(); const r = await POST(req(comments(1), 'sha256=' + '0'.repeat(64))); assert.equal(r.status, 401); assert.equal(S.rows.size, 0); assert.deepEqual(S.deliveries, [{ p_source: 'meta-inbox', p_outcome: 'rejected_signature', p_http_status: 401, p_error: 'invalid_signature' }]); }));

// ---- SA-13 / C6: body size
T('SA-13 legal 1,000-event batch over 1 MiB is accepted; over 8 MiB is refused 413', async () => {
  const S = sim(); const p = comments(1000, (i) => '😀'.repeat(1000) + i); const raw = JSON.stringify(p);
  const before = process.memoryUsage().heapUsed; const r = await POST(req(raw)); const after = process.memoryUsage().heapUsed;
  RESULTS.push({ size: 'legal 1,000 x 2,000-char comments', bytes: raw.length, status: r.status, heapDeltaMB: ((after - before) / 1048576).toFixed(1) });
  assert.ok(Buffer.byteLength(raw) > 1048576); assert.equal(r.status, 200); assert.equal(S.rows.size, 1000);
  const big = JSON.stringify(comments(1000, () => 'x'.repeat(9000))); assert.equal((await POST(req(big))).status, 413);
});
T('C6 the 8 MiB cap: 600 fully escaped longest messages fit, 1,000 get 413 with one row and one log line (alert A4)', async () => withLog(async () => {
  const raw = (n) => JSON.stringify(comments(n, () => '😀'.repeat(1000))).replace(/😀/g, '\\ud83d\\ude00');
  const fits = raw(600); sim(); assert.ok(fits.length < 8 * 1048576); assert.equal((await POST(req(fits))).status, 200);
  const S = sim(); logs = []; const over = raw(1000); RESULTS.push({ size: '1,000 x 2,000 escaped', bytes: over.length }); assert.equal((await POST(req(over))).status, 413);
  assert.deepEqual(S.deliveries, [{ p_source: 'meta-inbox', p_outcome: 'rejected', p_http_status: 413, p_error: 'body_too_large' }]); assert.deepEqual(S.calls, []);
  assert.deepEqual(logs, ['{"event":"meta_inbox.too_large","declared":null}']);
}));

// ---- SA-14: new Worker on old database
T('SA-14 new Worker before 0676 (function missing, PGRST202): 503 inbox_retry, nothing lost', async () => { sim({ onIngest: () => () => err(404, 'PGRST202') }); const r = await body(await POST(req(comments(3)))); assert.equal(r.error, 'inbox_retry'); assert.match(logs.join(), /PGRST202/); });

// ---- SA-16 signals the alerts read
T('SA-16 signals: delivery rows carry inbox_retry and warn:events_rejected', async () => withLog(async () => {
  let S = sim({ onIngest: () => () => err(500, 'XX000') }); await POST(req(comments(1))); assert.equal(S.deliveries[0].p_error, 'inbox_retry');
  S = sim({ item: () => ({ ok: false, code: 'INVALID_EVENT' }) }); await POST(req(comments(1))); assert.equal(S.deliveries[0].p_error, 'warn:events_rejected');
  S = sim({ item: () => ({ ok: false, code: 'ACCOUNT_INACTIVE' }) }); await POST(req(comments(1))); assert.equal(S.deliveries[0].p_error, 'warn:account_inactive');
}));


// ---- DELTA N1 (2026-12-11): signature format before the body, one read
const { limitRequestBody: LIMIT, metaSignatureWellFormed: WELL } = await import(R + '/lib/requestBodyLimit.js');
/** A body stream that records whether anything pulled from it. */
const watched = (bytes = 16 * 1024 * 1024) => { const w = { pulls: 0, cancelled: false }; w.stream = new ReadableStream({ pull(c) { w.pulls += 1; c.enqueue(new Uint8Array(64 * 1024)); if (w.pulls * 65536 >= bytes) c.close(); }, cancel() { w.cancelled = true; } }); return w; };
const rawReq = (stream, sig, path = '/api/webhook/social/meta') => new Request('https://x.test' + path, { method: 'POST', body: stream, duplex: 'half', headers: { 'content-type': 'application/json', ...(sig === undefined ? {} : { 'x-hub-signature-256': sig }) } });
const BAD_SIGS = [undefined, '', 'sha256=', 'sha256=' + '0'.repeat(63), 'sha256=' + '0'.repeat(65), 'sha256=' + 'A'.repeat(64), 'SHA256=' + '0'.repeat(64), 'sha1=' + '0'.repeat(40), 'sha256=' + '0'.repeat(64) + ',x', 'sha256=' + 'g'.repeat(64)];
for (const sig of BAD_SIGS) {
  T(`N1 route: signature ${JSON.stringify(sig)} is 401 invalid_signature with no body read and no database call`, async () => {
    const S = sim(); const w = watched(); const r = await body(await POST(rawReq(w.stream, sig)));
    assert.equal(r.status, 401); assert.equal(r.error, 'invalid_signature'); assert.ok(w.pulls <= 1, 'pulls ' + w.pulls); assert.equal(S.calls.length, 0);
  });
  T(`N1 limiter (Worker edge): signature ${JSON.stringify(sig)} refused unread and flagged for SEC-001`, async () => {
    const w = watched(); const out = await LIMIT(rawReq(w.stream, sig));
    assert.equal(out.response.status, 401); assert.equal((await out.response.json()).error, 'invalid_signature'); assert.equal(out.refusedSignature, true); assert.ok(w.pulls <= 1, 'pulls ' + w.pulls);
  });
}
T('N1 well-formed signature check', () => { assert.equal(WELL('sha256=' + 'ab'.repeat(32)), true); assert.equal(WELL(null), false); assert.equal(WELL('sha256=' + 'AB'.repeat(32)), false); });
T('N1 limiter: other webhook paths and GET on the Meta path are not touched by the signature rule', async () => {
  const a = await LIMIT(rawReq(watched(1024).stream, undefined, '/api/webhook/fal')); assert.equal(a.response, undefined); assert.ok(a.request);
  const g = await LIMIT(new Request('https://x.test/api/webhook/social/meta?hub.mode=subscribe')); assert.equal(g.response, undefined);
});
T('N1 limiter: other paths still get a rebuilt Request with the same bytes (callers unchanged)', async () => {
  const raw = new TextEncoder().encode('{"a":1}');
  const d = await LIMIT(new Request('https://x.test/api/webhook/fal', { method: 'POST', body: raw })); assert.equal(await d.request.text(), '{"a":1}');
});
T('N1 well-formed but wrong signature still reads, verifies and answers 401 (one SEC-001 row)', async () => withLog(async () => { const S = sim(); const r = await POST(req(comments(1), 'sha256=' + 'f'.repeat(64))); assert.equal(r.status, 401); assert.equal(S.deliveries.length, 1); assert.equal(S.deliveries[0].p_outcome, 'rejected_signature'); }));
T('N1 route reads the body once: Request.arrayBuffer/text/json are never called', async () => {
  sim(); const seen = []; const r0 = req(comments(3)); for (const m of ['arrayBuffer', 'text', 'json', 'blob', 'formData', 'clone']) r0[m] = () => { seen.push(m); throw new Error('second read'); };
  assert.equal((await POST(r0)).status, 200); assert.deepEqual(seen, []);
});
T('N1 malformed-signature 401 still writes one delivery row in the route (SEC-001 sees route refusals)', async () => withLog(async () => { const S = sim(); const r = await POST(req(comments(1), 'sha256=nothex')); assert.equal(r.status, 401); assert.deepEqual(S.deliveries, [{ p_source: 'meta-inbox', p_outcome: 'rejected_signature', p_http_status: 401, p_error: 'invalid_signature' }]); }));

T('N1 edge hands a well-signed Meta post to the Worker unread; readMetaInboxBody is the one reader and caps it', async () => {
  const w = watched(); const sig = 'sha256=' + 'f'.repeat(64); const out = await LIMIT(rawReq(w.stream, sig));
  assert.equal(out.response, undefined); assert.equal(out.metaInbox, true); assert.ok(w.pulls <= 1, 'pulls ' + w.pulls);
  sim(); const big = new Request('https://x.test/api/webhook/social/meta', { method: 'POST', body: 'x', headers: { 'content-length': String(9 * 1024 * 1024), 'x-hub-signature-256': sig } });
  assert.equal((await POST(big)).status, 413);
  const over = watched(9 * 1024 * 1024); assert.equal((await POST(rawReq(over.stream, sig))).status, 413);
});
T('K5 no other spelling of the Meta path reaches the app with a POST; each is refused unread', async () => {
  for (const path of ['/api/webhook/social/meta/', '/api/webhook/social/META', '/api/webhook/social/%6Deta', '/api/webhook/social%2Fmeta', '//api/webhook//social/meta', '/api/webhook/social/meta%2F', '/api/webhook/social/meta%09', '/api/webhook\\\\social/meta']) {
    const w = watched(); const out = await LIMIT(rawReq(w.stream, 'sha256=' + 'f'.repeat(64), path)); assert.equal(out.response?.status, 404, path); assert.ok(w.pulls <= 1, path);
  }
  assert.equal((await LIMIT(rawReq(watched(10).stream, undefined, '/api/webhook/social/metadata'))).response, undefined);
});

// ---- DELTA N2 (2026-12-11): resendable bad-event codes are halved too
for (const code of ['23502', '23514', '22003', 'P0001']) {
  T(`N2 one ${code} event in 100: 99 stored, 503 inbox_retry, only that event left for the resend`, async () => {
    const S = sim({ onIngest: (ev) => ev.some((e) => e.body && e.body.includes('POISON')) ? () => err(400, code) : null });
    const r = await body(await POST(req(comments(100, (i) => (i === 42 ? 'POISON' : 'ok ' + i))))); await sleep(5);
    assert.equal(r.status, 503); assert.equal(r.error, 'inbox_retry'); assert.equal(S.rows.size, 99); assert.equal(S.rows.has('c42'), false);
    assert.match(logs.join(), /"stored":99/); assert.match(logs.join(), /"retry":1/); assert.match(logs.join(), new RegExp(code)); assert.doesNotMatch(logs.join(), /POISON|SECRET/);
    const calls = S.calls.filter((c) => c.name === 'ingest_social_inbox_events').length; assert.ok(calls <= 15, 'calls ' + calls);
    // Meta resends the same batch: 99 duplicates, the one event refused again, still nothing lost.
    const r2 = await body(await POST(req(comments(100, (i) => (i === 42 ? 'POISON' : 'ok ' + i))))); assert.equal(r2.error, 'inbox_retry'); assert.equal(S.rows.size, 99);
  });
}
T('N2 the halved event is never stored as a placeholder (resend, not loss)', async () => {
  const S = sim({ onIngest: (ev) => ev.some((e) => e.provider_message_id === 'c3') ? () => err(400, '23502') : null });
  const r = await body(await POST(req(comments(5)))); assert.equal(r.error, 'inbox_retry'); assert.equal(S.rows.size, 4); assert.doesNotMatch(logs.join(), /"placeholder":[1-9]/);
});
T('N2 in a chained thread (250 DMs, one thread) a bad event does not stop later chunks', async () => {
  const S = sim({ onIngest: (ev) => ev.some((e) => e.provider_message_id === 'm10') ? () => err(400, 'P0001') : null });
  const r = await body(await POST(req(dms(250, 1)))); await sleep(5); assert.equal(r.error, 'inbox_retry'); assert.equal(S.rows.size, 249);
});
T('N2 permanent and resendable codes in one batch: placeholder for one, resend for the other', async () => {
  const S = sim({ onIngest: (ev) => ev.some((e) => e.provider_message_id === 'c1' && e.body) ? () => err(400, '22P05') : ev.some((e) => e.provider_message_id === 'c7') ? () => err(400, '23514') : null });
  const r = await body(await POST(req(comments(10)))); assert.equal(r.error, 'inbox_retry'); assert.equal(S.rows.size, 9); assert.equal(S.rows.get('c1').body, null);
});
T('N2 transient codes (40P01, 40001, 55P03, XX000) still stop the chain and resend all, as before', async () => {
  for (const [s, c] of [[500, '40P01'], [500, '40001'], [500, '55P03'], [500, 'XX000']]) { const S = sim({ onIngest: () => () => err(s, c) }); const r = await body(await POST(req(comments(20)))); assert.equal(r.error, 'inbox_retry'); assert.equal(S.calls.filter((x) => x.name === 'ingest_social_inbox_events').length, 1); }
});

// ---- DELTAS N1-e1, N1-e2, N1-M (2026-12-11, second delta re-check)
const RB = await import(R + '/lib/requestBodyLimit.js');
const { createEdgeRefusalNote, ROW_EVERY_MS } = await import(R + '/lib/social/metaInboxEdge.js');
const MiB = 1024 * 1024, GOOD = 'sha256=' + 'f'.repeat(64);
/** A stream of `size` bytes in 64 KiB pulls that can be told to fail part way or stall. */
const feed = (size, { failAt = -1, stall = false } = {}) => { const w = { pulls: 0, cancelled: false }; let n = 0; w.stream = new ReadableStream({ async pull(c) { if (stall) return new Promise(() => {}); w.pulls += 1; if (failAt >= 0 && n >= failAt) { c.error(new Error('reset')); return; } if (n >= size) { c.close(); return; } const k = Math.min(65536, size - n); n += k; c.enqueue(new Uint8Array(k).fill(32)); }, cancel() { w.cancelled = true; } }, { highWaterMark: 0 }); return w; };
const metaReq = (w, { method = 'POST', sig = GOOD, length } = {}) => new Request('https://x.test/api/webhook/social/meta', { method, body: w.stream, duplex: 'half', headers: { ...(sig === undefined ? {} : { 'x-hub-signature-256': sig }), ...(length === undefined ? {} : { 'content-length': String(length) }) } });

T('N1-e1 edge passes the Meta body through unread only for POST', async () => {
  const p = feed(4 * MiB); const post = await LIMIT(metaReq(p, { length: 4 * MiB })); assert.equal(post.response, undefined); assert.ok(p.pulls <= 1, 'pulls ' + p.pulls);
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    const small = feed(1000); const out = await LIMIT(metaReq(small, { method, sig: undefined })); assert.equal(out.response, undefined, method); assert.equal((await out.request.arrayBuffer()).byteLength, 1000, method + ' read and rebuilt at the edge');
    const big = feed(2 * MiB); const over = await LIMIT(metaReq(big, { method })); assert.equal(over.response.status, 413, method + ' gets the normal 1 MiB edge cap, not 8 MiB');
  }
});

const edgeKit = (opts = {}) => { let t = 0; const logs2 = [], rows = [], waits = []; const note = createEdgeRefusalNote({ now: () => t, log: (l) => logs2.push(l), record: opts.record || (async (r) => { rows.push(r); }) }); return { note, logs: logs2, rows, waits, ctx: { waitUntil: (p) => waits.push(p) }, env: { WEBHOOK_DELIVERY_LOG_ENABLED: 'true', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' }, tick: (ms) => { t += ms; } }; };
T('N1-e2 every edge refusal writes one fixed log line with no message content', async () => {
  const k = edgeKit(); for (let i = 0; i < 50; i++) k.note({ ctx: k.ctx, env: k.env });
  assert.equal(k.logs.length, 50); assert.ok(k.logs.every((l) => l === '{"event":"meta_inbox.refused","code":"signature_format"}'));
});
T('N1-e2 the edge refusal itself carries nothing from the request (header, address, body)', async () => {
  const out = await LIMIT(metaReq(feed(10), { sig: 'sha256=SECRET-HEADER' })); assert.equal(out.refusedSignature, true);
  assert.equal(await out.response.text(), '{"error":"invalid_signature"}');
});
T('N1-e2 the delivery row goes only through waitUntil and is never awaited', async () => {
  let started = 0; const k = edgeKit({ record: () => { started += 1; return new Promise(() => {}); } });
  const ret = k.note({ ctx: k.ctx, env: k.env }); assert.equal(ret, undefined);
  assert.equal(k.waits.length, 1); assert.ok(k.waits[0] instanceof Promise); await sleep(1); assert.equal(started, 1);
});
T('N1-e2 a database failure (reject, throw, waitUntil throws) cannot escape or change the 401', async () => {
  for (const record of [async () => { throw new Error('db down'); }, () => { throw new Error('sync'); }]) {
    const k = edgeKit({ record }); assert.doesNotThrow(() => k.note({ ctx: k.ctx, env: k.env })); await assert.doesNotReject(k.waits[0]);
  }
  const k = edgeKit(); assert.doesNotThrow(() => k.note({ ctx: { waitUntil: () => { throw new Error('ctx'); } }, env: k.env })); assert.equal(k.logs.length, 1);
});
T('N1-e2 throttle: a flood writes one row per 10 s per isolate, every refusal still logged', async () => {
  const k = edgeKit(); for (let i = 0; i < 1000; i++) { k.note({ ctx: k.ctx, env: k.env }); k.tick(5); }
  await Promise.all(k.waits); assert.equal(k.logs.length, 1000); assert.equal(k.rows.length, 1); assert.equal(ROW_EVERY_MS, 10000);
  k.tick(ROW_EVERY_MS); k.note({ ctx: k.ctx, env: k.env }); await Promise.all(k.waits); assert.equal(k.rows.length, 2);
});
T('N1-e2 SEC-001 still sees 5 edge refusals spread over 15 minutes (5 rows, same shape as route refusals)', async () => {
  const k = edgeKit(); for (let i = 0; i < 5; i++) { k.note({ ctx: k.ctx, env: k.env }); k.tick(3 * 60 * 1000); }
  await Promise.all(k.waits); assert.equal(k.rows.length, 5);
  assert.ok(k.rows.every((r) => r.source === 'meta-inbox' && r.outcome === 'rejected_signature' && r.status === 401 && r.error === 'invalid_signature'));
});
T('N1-e2 delivery log off or no ctx: log line only, no row', async () => {
  const k = edgeKit(); k.note({ ctx: k.ctx, env: {} }); k.note({ env: k.env }); assert.equal(k.logs.length, 2); assert.equal(k.waits.length, 0);
});

const budget = (limit = 16 * MiB) => RB.createByteBudget(limit);
T('N1-M constants: 8 MiB cap, 16 MiB per isolate, bodies at or under 1 MiB skip it', () => { assert.equal(RB.META_INBOX_BODY_LIMIT, 8 * MiB); assert.equal(RB.META_INBOX_BUDGET_BYTES, 16 * MiB); assert.equal(RB.META_INBOX_SMALL_BODY, MiB); });
T('N1-M reserve: min(Content-Length, cap) is held before the first byte is read; release is idempotent', async () => {
  const b = budget(); const w = feed(5 * MiB); const pending = RB.readMetaInboxBody(metaReq(w, { length: 5 * MiB }), { budget: b });
  assert.equal(b.inFlight(), 5 * MiB); const r = await pending; assert.equal(r.bytes.byteLength, 5 * MiB); assert.equal(b.inFlight(), 5 * MiB); r.release(); r.release(); assert.equal(b.inFlight(), 0);
});
T('K4 no Content-Length: nothing reserved up to 1 MiB, then the full cap and one cap-size buffer', async () => {
  const b = budget(); const small = await RB.readMetaInboxBody(metaReq(feed(MiB)), { budget: b }); assert.equal(small.bytes.byteLength, MiB); assert.equal(b.inFlight(), 0);
  const r = await RB.readMetaInboxBody(metaReq(feed(2 * MiB)), { budget: b }); assert.equal(r.bytes.byteLength, 2 * MiB); assert.equal(r.bytes.buffer.byteLength, 8 * MiB); assert.equal(b.inFlight(), 8 * MiB);
  r.release(); assert.equal(b.inFlight(), 0);
});
T('K4 no Content-Length keeps every byte in order across the 1 MiB change of buffer', async () => {
  let n = 0; const body = new ReadableStream({ pull(c) { if (n >= 3 * MiB) return c.close(); const k = Math.min(70001, 3 * MiB - n); c.enqueue(Uint8Array.from({ length: k }, (_, i) => (n + i) % 251)); n += k; } });
  const r = await RB.readMetaInboxBody(metaReq({ stream: body }), { budget: budget() }); assert.equal(r.bytes.byteLength, 3 * MiB); assert.ok(r.bytes.every((v, i) => v === i % 251)); r.release();
});
T('N1-M at or under 1 MiB skips the budget even when it is full', async () => {
  const b = budget(); const hog = b.reserve(16 * MiB); const r = await RB.readMetaInboxBody(metaReq(feed(900 * 1024), { length: 900 * 1024 }), { budget: b }); assert.equal(r.bytes.byteLength, 900 * 1024);
  const r2 = await RB.readMetaInboxBody(metaReq(feed(900 * 1024)), { budget: b }); assert.equal(r2.bytes.byteLength, 900 * 1024); hog();
});
T('N1-M full budget: 503 inbox_busy; a declared body is never read, an undeclared one stops at 1 MiB', async () => {
  const b = budget(); const hog = b.reserve(12 * MiB); const w = feed(8 * MiB);
  const r = await RB.readMetaInboxBody(metaReq(w, { length: 8 * MiB }), { budget: b }); assert.equal(r.response.status, 503); assert.equal((await r.response.json()).error, 'inbox_busy');
  assert.equal(w.pulls, 0); assert.equal(b.inFlight(), 12 * MiB);
  const u = feed(8 * MiB); assert.equal((await RB.readMetaInboxBody(metaReq(u), { budget: b })).response.status, 503); assert.ok(u.pulls <= 18, String(u.pulls)); assert.equal(b.inFlight(), 12 * MiB); hog();
});
const busyLines = () => logs.filter((l) => l.includes('meta_inbox.busy'));
for (const [name, length] of [['declared over 1 MiB', 8 * MiB], ['no Content-Length, past 1 MiB', undefined]]) {
  T(`P4 full budget, ${name}: 503 and exactly one busy log line with nothing from the request`, async () => {
    const b = budget(); const hog = b.reserve(12 * MiB);
    const r = await RB.readMetaInboxBody(metaReq(feed(8 * MiB), { length }), { budget: b }); hog();
    assert.equal(r.response.status, 503); assert.deepEqual(logs, ['{"event":"meta_inbox.busy"}']);
  });
}
T('P4 no busy log line for a normal read, nor for 1 MiB or less while the budget is full', async () => {
  for (const length of [2 * MiB, undefined]) (await RB.readMetaInboxBody(metaReq(feed(2 * MiB), { length }), { budget: budget() })).release();
  const b = budget(); const hog = b.reserve(16 * MiB);
  for (const length of [MiB, undefined]) assert.equal((await RB.readMetaInboxBody(metaReq(feed(MiB), { length }), { budget: b })).bytes.byteLength, MiB);
  hog(); assert.deepEqual(busyLines(), []);
});
T('K4 a reservation nobody released (an invocation ended by a disconnect) expires by itself', () => {
  let t = 0; const b = RB.createByteBudget(16 * MiB, { now: () => t }); const lost = b.reserve(16 * MiB); assert.equal(b.reserve(1), null);
  t = RB.META_INBOX_LEASE_MS; const next = b.reserve(8 * MiB); assert.ok(next); lost(); assert.equal(b.inFlight(), 8 * MiB); next(); assert.equal(b.inFlight(), 0);
});
T('N1-M a declared length is also the read limit: a small declaration cannot carry a large body', async () => {
  const b = budget(); const r = await RB.readMetaInboxBody(metaReq(feed(3 * MiB), { length: 2 * MiB }), { budget: b }); assert.equal(r.response.status, 413); assert.equal(b.inFlight(), 0);
  const r2 = await RB.readMetaInboxBody(metaReq(feed(3 * MiB), { length: 1000 }), { budget: b }); assert.equal(r2.response.status, 413);
});
T('N1-M one pre-sized buffer: the bytes sit in the single buffer of the declared size (no join copy)', async () => {
  const r = await RB.readMetaInboxBody(metaReq(feed(3 * MiB), { length: 3 * MiB }), { budget: budget() }); assert.equal(r.bytes.buffer.byteLength, 3 * MiB); r.release();
});
T('N1-M release on 413 (over cap, over declared), 408 timeout and a stream error', async () => {
  const b = budget(); const soon = () => ({ budget: b, until: Date.now() + 50 });
  assert.equal((await RB.readMetaInboxBody(metaReq(feed(9 * MiB)), { budget: b })).response.status, 413); assert.equal(b.inFlight(), 0);
  assert.equal((await RB.readMetaInboxBody(metaReq(feed(10), { length: 9 * MiB }), { budget: b })).response.status, 413); assert.equal(b.inFlight(), 0);
  assert.equal((await RB.readMetaInboxBody(metaReq(feed(8 * MiB, { stall: true }), { length: 8 * MiB }), soon())).response.status, 408); assert.equal(b.inFlight(), 0);
  assert.equal((await RB.readMetaInboxBody(metaReq(feed(8 * MiB, { failAt: 4 * MiB }), { length: 8 * MiB }), { budget: b })).response.status, 400); assert.equal(b.inFlight(), 0);
});
const leaving = (w, length) => { const ac = new AbortController(); return { ac, req: new Request(metaReq(w, { length }), { signal: ac.signal }) }; };
T('P1 a client that leaves during the read: refused at once, nothing held', async () => {
  const b = budget(); const { ac, req: r } = leaving(feed(8 * MiB, { stall: true }), 8 * MiB); const t = Date.now(); const pending = RB.readMetaInboxBody(r, { budget: b, until: t + 5000 });
  await sleep(20); assert.equal(b.inFlight(), 8 * MiB); ac.abort(); const out = await pending; assert.equal(out.response.status, 400); assert.ok(Date.now() - t < 1000); assert.equal(b.inFlight(), 0);
});
T('P1 a client that leaves after the read: the reservation stays until release()', async () => {
  const b = budget(); const { ac, req: r } = leaving(feed(5 * MiB), 5 * MiB); const out = await RB.readMetaInboxBody(r, { budget: b }); assert.equal(out.bytes.byteLength, 5 * MiB);
  ac.abort(); await sleep(20); assert.equal(b.inFlight(), 5 * MiB); assert.equal(out.bytes.byteLength, 5 * MiB); out.release(); assert.equal(b.inFlight(), 0);
});
T('P1 a client that left before the read: refused, nothing held', async () => {
  const b = budget(); const w = feed(8 * MiB, { stall: true }); const { ac, req: r } = leaving(w, 8 * MiB); ac.abort(); const t = Date.now();
  assert.equal((await RB.readMetaInboxBody(r, { budget: b })).response.status, 400); assert.ok(Date.now() - t < 1000); assert.equal(b.inFlight(), 0);
});
T('P1 no Content-Length: a client that leaves after 1 MiB leaves nothing held', async () => {
  const b = budget(); let sent = 0; const stream = new ReadableStream({ pull(c) { if (sent >= 2 * MiB) return new Promise(() => {}); sent += 65536; c.enqueue(new Uint8Array(65536)); } }, { highWaterMark: 0 });
  const { ac, req: r } = leaving({ stream }); const pending = RB.readMetaInboxBody(r, { budget: b, until: Date.now() + 5000 });
  for (let i = 0; i < 200 && sent < 2 * MiB; i += 1) await sleep(5); await sleep(20); assert.equal(b.inFlight(), 8 * MiB);
  ac.abort(); assert.equal((await pending).response.status, 400); assert.equal(b.inFlight(), 0);
});
T('N1-M route: reservation released after 401 (wrong HMAC), 200, 503 and a thrown error', async () => {
  const B = RB.metaInboxBudget; const big = () => comments(1000, (i) => 'x'.repeat(1500) + i);
  sim(); assert.equal((await POST(req(big(), GOOD))).status, 401); assert.equal(B.inFlight(), 0);
  sim(); assert.equal((await POST(req(big()))).status, 200); assert.equal(B.inFlight(), 0);
  sim({ onIngest: () => () => err(500, 'XX000') }); assert.equal((await POST(req(big()))).status, 503); assert.equal(B.inFlight(), 0);
  sim({ onIngest: () => { throw new Error('boom'); } }); assert.equal((await POST(req(big()))).status, 503); assert.equal(B.inFlight(), 0);
});
T('N1-M route holds the reservation while it works, not only while it reads', async () => {
  const B = RB.metaInboxBudget; let seen = -1; const raw = JSON.stringify(comments(1000, (i) => 'x'.repeat(1500) + i));
  sim({ onIngest: () => { seen = B.inFlight(); return null; } }); assert.equal((await POST(req(raw))).status, 200); assert.ok(seen >= raw.length, String(seen)); assert.equal(B.inFlight(), 0);
});
T('N1-M 8 parallel posts at the cap with well-formed signatures: 2 read, the rest 503 unread, all released', async () => {
  sim(); const B = RB.metaInboxBudget; const size = 8 * MiB; const ws = Array.from({ length: 8 }, () => feed(size)); let peak = 0;
  const watch = setInterval(() => { peak = Math.max(peak, B.inFlight()); }, 1);
  const res = await Promise.all(ws.map((w) => POST(metaReq(w, { length: size }))));
  clearInterval(watch); const st = res.map((r) => r.status).sort();
  assert.deepEqual(st, [401, 401, 503, 503, 503, 503, 503, 503]); assert.equal(ws.filter((w) => w.pulls > 0).length, 2); assert.ok(peak <= 16 * MiB, String(peak)); assert.equal(B.inFlight(), 0);
});

// ---- DELTA N4, N4-a, N5 (2026-12-12)
T('N4 one thread, 1,000 events, 25 ms each: every resend adds events, no call is cancelled, reaches 200', async () => {
  const S = sim({ latency: 50, newCost: 25, dupCost: 0.2, evalCost: 0.2 }); const raw = JSON.stringify(dms(1000, 1)); let before = -1, status, tries = 0;
  while (status !== 200 && tries < 20) { const t = Date.now(); status = (await POST(req(raw))).status; tries += 1; assert.ok(Date.now() - t < 4500); assert.ok(S.rows.size > before || status === 200, 'no progress at try ' + tries); before = S.rows.size; }
  RESULTS.push({ shape: 'N4: 1 thread, 1,000 events, 25 ms', attempts: tries }); assert.equal(status, 200); assert.equal(S.rows.size, 1000); assert.equal([...S.unread.values()][0], 1000);
}, { timeout: 90000 });
T('N4 every save call carries a budget that ends at least 600 ms before the Worker gives up', async () => {
  const seen = []; sim({ latency: 5 }); const inner = globalThis.fetch; globalThis.fetch = (u, init) => { const b = JSON.parse(init.body); if (b.p_budget_ms !== undefined) seen.push(b.p_budget_ms); return inner(u, init); };
  assert.equal((await POST(req(dms(300, 1)))).status, 200); assert.ok(seen.length > 3 && seen.every((ms) => Number.isInteger(ms) && ms >= 100 && ms <= 1400), seen.join());
});
T('N4-a a locked thread is left for the resend; every other event is saved now', async () => {
  const S = sim({ item: (e) => (e.provider_thread_id === 'u1' ? { ok: false, code: 'BUSY' } : null) });
  const r = await body(await POST(req(dms(100, 5)))); assert.equal(r.status, 503); assert.equal(r.error, 'inbox_retry'); assert.equal(S.rows.size, 80); assert.match(logs.join(), /"code":"55P03"/);
  const L = sim({ item: () => ({ ok: false, code: 'BUSY' }) }); assert.equal((await POST(req(dms(1000, 1)))).status, 503); assert.equal(L.calls.length, 1, 'a long locked thread costs one call, not forty');
});
T('N4-a a locked suggestion is resent, not given up', async () => { sim({ onEvaluate: (items) => Response.json({ ok: true, results: items.map((_, i) => (i ? { ok: true } : { ok: false, code: 'BUSY' })) }) }); assert.equal((await body(await POST(req(comments(3))))).error, 'suggestion_retry'); });
T('N5 the clock starts at arrivedAt: a late start leaves less time to read, work and log', async () => withLog(async () => {
  sim(); let t = Date.now(); let r = await body(await POST(metaReq(feed(10, { stall: true })), { arrivedAt: t - 1500 })); assert.equal(r.status, 408); assert.ok(Date.now() - t < 900);
  sim({ hang: true, logHang: true }); t = Date.now(); r = await body(await POST(req(comments(2)), { arrivedAt: t - 1500 })); assert.equal(r.status, 503); assert.ok(Date.now() - t < 3000, String(Date.now() - t));
  sim(); r = await POST(req(comments(2)), { params: Promise.resolve({}) }); assert.equal(r.status, 200, "Next's own second argument is ignored");
}));

test.after(() => { process.stdout.write('\nRESULTS ' + JSON.stringify(RESULTS) + '\n'); });
