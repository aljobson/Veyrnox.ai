import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as decisions from '../app/veyrnox/_components/music/musicAutoQuote.js';
import * as confirmation from '../app/veyrnox/_components/music/musicConfirmation.js';
import { createQuoteGate } from '../lib/quoteRevisionGate.js';
import { musicHookHarness, loadMusic } from './helpers/musicCreateHookHarness.mjs';
const { autoQuoteDecision, pressDecision } = decisions;
const eligible = { ready: true, signedIn: true, available: true, saved: true, requestKey: 'request' };
test('auto quote requires settled eligible saved inputs and deduplicates the exact request', () => {
  assert.equal(autoQuoteDecision(eligible), 'quote');
  for (const patch of [{ busy: 'quoting' }, { ready: false }, { pendingConfirmation: {} }, { alreadyUsed: true }, { signedIn: false }, { available: false }, { saved: false }, { dirty: true }, { attemptedKey: 'request' }, { quote: {} }]) assert.equal(autoQuoteDecision({ ...eligible, ...patch }), 'wait');
  assert.equal(decisions.stableMusicRequest({ b: 2, a: 1 }), decisions.stableMusicRequest({ a: 1, b: 2 }));
});
test('a press needing a price quotes only; a later press confirms at equal or different price', () => {
  const now = 1000;
  assert.equal(pressDecision({ ready: false }), 'wait');
  assert.equal(pressDecision({ ready: true, now }), 'quote');
  const expired = { quote_id: 'q1', expires_at: new Date(999).toISOString(), total_credits: 18, affordable: true };
  assert.equal(pressDecision({ ready: true, quote: expired, now }), 'quote');
  for (const price of [18, 25]) {
    assert.equal(pressDecision({ ready: true, quote: expired, now }), 'quote');
    assert.equal(pressDecision({ ready: true, quote: { ...expired, total_credits: price, expires_at: new Date(2000).toISOString() }, now }), 'confirm');
  }
  assert.equal(pressDecision({ pendingConfirmation: { quoteId: 'q1', key: 'same' }, quote: expired, now }), 'confirm');
  assert.equal(pressDecision({ pendingConfirmation: {}, accountMatches: false }), 'wait');
  assert.equal(pressDecision({ pendingConfirmation: {}, busy: 'confirming' }), 'wait');
});
function serverHarness(guardConfirmation = true, { keepStorage = false } = {}) {
  // Each test is a fresh browser tab unless it is simulating a reload of the same tab.
  if (!keepStorage) {
    // Every Node version gets the same in-memory tab storage a browser provides.
    const store = new Map();
    globalThis.sessionStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  }
  const harness = musicHookHarness();
  let userId = 'original', outcome, keys = 0, celebrations = 0;
  const posts = [];
  const quote = { quote_id: 'q1', total_credits: 18, balance_after: 82, affordable: true, expires_at: new Date(0).toISOString() };
  const { useMusicServerState } = loadMusic('app/veyrnox/_components/music/useMusicServerState.js', {
    react: harness.hooks,
    '../../_lib/useMusicCelebrations': { useMusicCelebrations: () => () => { celebrations++; } },
    '../../../../lib/quoteRevisionGate.js': { createQuoteGate },
    '../../../lib/authClient': { getStoredUserId: () => userId },
    './musicConfirmation': confirmation,
    '../../_lib/gateway': { makeIdempotencyKey: () => `key-${++keys}`, notifyBalanceChanged() {}, gatewayFetch: async (path, options) => {
      if (path === '/music/entitlements') return { available: true, balance: 100 };
      if (path === '/music/generation-quotes') { posts.push({ path }); return quote; }
      posts.push({ path, ...JSON.parse(options.body) });
      if (outcome instanceof Error) throw outcome;
      return outcome;
    } },
  });
  const render = () => harness.render(() => useMusicServerState({ active: false, guardConfirmation }));
  return { render, posts, quote, setOutcome: value => { outcome = value; }, account: value => { userId = value; }, get celebrations() { return celebrations; } };
}
for (const code of ['network_error', 'gateway_error', 'pair_acceptance_unknown']) test(`${code}: reload, expiry and clearQuote preserve the exact confirm key`, async () => {
  const h = serverHarness();
  await h.render().reviewQuote({ mode: 'simple' });
  h.setOutcome(Object.assign(Error(code), { code, status: code === 'gateway_error' ? 502 : undefined }));
  await h.render().confirmQuote();
  const pending = h.render().pendingConfirmation;
  assert.equal(pending.quoteId, 'q1');
  await h.render().reload(); h.render().clearQuote();
  assert.deepEqual(h.render().pendingConfirmation, pending);
  assert.equal(pressDecision({ pendingConfirmation: pending, quote: h.render().quote }), 'confirm');
  await h.render().confirmQuote();
  assert.deepEqual(h.posts.filter(p => p.path === '/music/generations')[0], h.posts.filter(p => p.path === '/music/generations')[1]);
  assert.deepEqual(h.render().pendingConfirmation, pending);
  assert.equal(h.posts.filter(p => p.path === '/music/generation-quotes').length, 1);
});
test('null/truncated success is unknown and never celebrates; a valid retry settles', async () => {
  const h = serverHarness(); await h.render().reviewQuote({ mode: 'simple' });
  h.setOutcome(null); await h.render().confirmQuote();
  assert.equal(h.celebrations, 0); assert.equal(h.render().generations.length, 0); assert.ok(h.render().pendingConfirmation);
  assert.equal(h.render().errorCode, 'receipt_unknown');
  assert.doesNotMatch(h.render().error, /No new request was confirmed|has not been confirmed/);
  const pending = h.render().pendingConfirmation;
  await h.render().reload(); h.render().clearQuote();
  assert.deepEqual(h.render().pendingConfirmation, pending);
  h.setOutcome({ generation_id: 'done', balance_after: 82, state: 'succeeded' }); await h.render().confirmQuote();
  assert.equal(h.celebrations, 1); assert.equal(h.render().pendingConfirmation, null);
  const posts = h.posts.filter(p => p.path === '/music/generations'); assert.equal(posts[0].idempotency_key, posts[1].idempotency_key);
});
test('default Chat contract still drops quote and key after ambiguous failure and clearQuote', async () => {
  const h = serverHarness(false); await h.render().reviewQuote({});
  h.setOutcome(Object.assign(Error('network'), { code: 'network_error' })); await h.render().confirmQuote();
  assert.equal(h.render().pendingConfirmation, null); h.render().clearQuote(); assert.equal(h.render().quote, null);
  await h.render().reviewQuote({}); await h.render().confirmQuote();
  const posts = h.posts.filter(p => p.path === '/music/generations'); assert.notEqual(posts[0].idempotency_key, posts[1].idempotency_key);
});
test('account_changed after dispatch retains pending and refuses another account or signed out retry', async () => {
  const h = serverHarness(); await h.render().reviewQuote({});
  h.setOutcome(Object.assign(Error('switched'), { code: 'account_changed', status: 409 })); await h.render().confirmQuote();
  const pending = h.render().pendingConfirmation; assert.equal(pending.userId, 'original');
  for (const account of ['other', null]) { h.account(account); await h.render().confirmQuote(); assert.deepEqual(h.render().pendingConfirmation, pending); }
  assert.equal(h.posts.filter(p => p.path === '/music/generations').length, 1);
  h.account('original'); await h.render().confirmQuote(); assert.equal(h.posts.filter(p => p.path === '/music/generations').length, 2);
});
test('definitive expiry clears pending; next press can only quote', async () => {
  const h = serverHarness(); await h.render().reviewQuote({});
  h.setOutcome(Object.assign(Error('expired'), { code: 'quote_expired', status: 409 })); await h.render().confirmQuote();
  assert.equal(h.render().pendingConfirmation, null); assert.equal(h.render().quote, null);
  assert.equal(pressDecision({ ready: true, quote: h.render().quote }), 'quote');
});
test('already used reconciles and clears pending without automatically requesting another quote', async () => {
  const h = serverHarness(); await h.render().reviewQuote({});
  h.setOutcome(Object.assign(Error('used'), { code: 'quote_already_used', status: 409 })); await h.render().confirmQuote();
  assert.equal(h.render().pendingConfirmation, null); assert.equal(h.render().reconciled, 1); assert.equal(h.render().quote, null);
  assert.equal(h.posts.filter(p => p.path === '/music/generation-quotes').length, 1);
});
test('only the explicit press handler confirms; refresh always returns without confirming', () => {
  const source = readFileSync('app/veyrnox/_components/music/useMusicAutoQuote.js', 'utf8');
  assert.equal(source.match(/confirmQuote\(/g)?.length, 1);
  assert.ok(source.indexOf('confirmQuote(') > source.indexOf('async function press('));
  for (const file of ['SunoSimpleFields', 'SunoCustomDraftFields', 'CustomDraftFields', 'MusicSimpleFields', 'MusicCreateAction', 'MusicServerStudio']) assert.doesNotMatch(readFileSync(`app/veyrnox/_components/music/${file}.jsx`, 'utf8'), /confirmQuote\(/);
  const notice = readFileSync('app/veyrnox/_components/music/MusicDescribeRestoredNotice.jsx', 'utf8');
  assert.match(notice, /onClick=\{\(\) => setConfirm\(true\)\}/); assert.match(notice, /keep\.current\?\.focus/); assert.match(notice, /event\.key === 'Escape'/);
});

test('the real debounce waits 900ms, cancels on edit, never saves, and stops after refreshing on press', async t => {
  const before = globalThis.window;
  const timers = new Map(); let sequence = 0;
  globalThis.window = { setTimeout(fn, delay) { const id = ++sequence; timers.set(id, { fn, delay }); return id; }, clearTimeout(id) { timers.delete(id); } };
  t.after(() => { globalThis.window = before; });
  const h = musicHookHarness(), reviews = [], confirms = [];
  const session = { busy: '', signedIn: true, entitlements: { available: true }, quote: null, reconciled: 0,
    quoteRevisionNow: () => 3, reviewQuote: async request => { reviews.push(request); return { quote_id: 'new', total_credits: 18 }; },
    confirmQuote: async context => { confirms.push(context); }, accountMatches: true };
  const { useMusicAutoQuote } = loadMusic('app/veyrnox/_components/music/useMusicAutoQuote.js', {
    react: h.hooks, './musicAutoQuote': decisions, './MusicCreateSession': { useMusicCreateSession: () => session },
  });
  let request = { prompt: 'first' }, custom;
  const render = () => h.render(() => useMusicAutoQuote({ request, ready: true, custom,
    review: () => session.reviewQuote(request), context: { title: 'title' } }));
  render(); assert.equal(timers.size, 1); assert.equal([...timers.values()][0].delay, 900);
  request = { prompt: 'edited' }; render(); assert.equal(timers.size, 1);
  const timer = [...timers.values()][0]; timers.clear(); await timer.fn();
  assert.deepEqual(reviews, [{ prompt: 'edited' }]); render(); assert.equal(timers.size, 0);
  custom = { status: 'unsaved', dirty: true, saveNow() { assert.fail('debounce must not save'); } };
  request = { prompt: 'dirty' }; render(); assert.equal(timers.size, 0);
  custom = { ...custom, status: 'saved', dirty: false }; render(); assert.equal(timers.size, 1);
  session.pendingConfirmation = { quoteId: 'pending' }; render(); assert.equal(timers.size, 0);
  session.pendingConfirmation = null; session.reconciled = 1; render(); assert.equal(timers.size, 0);
  request = { prompt: 'changed after reconciliation' }; render(); assert.equal(timers.size, 1);
  session.quote = { quote_id: 'expired', total_credits: 18, affordable: true, expires_at: new Date(0).toISOString() };
  await render().press(); assert.equal(confirms.length, 0); assert.equal(reviews.length, 2);
  session.quote = { quote_id: 'new', total_credits: 18, affordable: true, expires_at: new Date(Date.now() + 60000).toISOString() };
  await render().press(); assert.equal(confirms.length, 1);
});

test('the single button renders only the payable server total, never a list or model price', () => {
  const source = readFileSync('app/veyrnox/_components/music/MusicCreateAction.jsx', 'utf8');
  assert.match(source, /quote\.total_credits/); assert.doesNotMatch(source, /list_credits|credits_per_candidate|model\.total_credits/);
  assert.match(source, /quote\.balance_after/); assert.match(source, /quote\.expires_at/);
  assert.match(source, /window\.confirm\(t\('app.music.suno.startOverWarning'\)\)/);
});

test('unstructured and 5xx errors cannot masquerade as definitive rejection', async () => {
  for (const error of [Error('quote_expired'), Object.assign(Error('gateway'), { code: 'quote_expired', status: 502 }), Object.assign(Error('gateway'), { code: 'quote_already_used', status: 502 })]) {
    const h = serverHarness(); await h.render().reviewQuote({}); h.setOutcome(error); await h.render().confirmQuote();
    assert.ok(h.render().pendingConfirmation); assert.equal(h.render().quote.quote_id, 'q1');
  }
});
test('default mode also rejects null receipts without celebration and preserves the retry key', async () => {
  const h = serverHarness(false); await h.render().reviewQuote({}); h.setOutcome(null); await h.render().confirmQuote();
  assert.equal(h.celebrations, 0); assert.equal(h.render().errorCode, 'receipt_unknown'); assert.equal(h.render().pendingConfirmation, null);
  h.setOutcome({ generation_id: 'done', balance_after: 82, state: 'succeeded' }); await h.render().confirmQuote();
  const posts = h.posts.filter(p => p.path === '/music/generations'); assert.equal(posts[0].idempotency_key, posts[1].idempotency_key);
});
test('double presses share one in-flight confirmation; explicit abandon releases the guard', async () => {
  const h = serverHarness(); await h.render().reviewQuote({}); let resolve;
  h.setOutcome(new Promise(done => { resolve = done; }));
  const send = h.render().confirmQuote(); await h.render().confirmQuote(); h.render().abandonConfirmation();
  assert.equal(h.posts.filter(p => p.path === '/music/generations').length, 1); assert.ok(h.render().pendingConfirmation);
  resolve(null); await send; h.render().abandonConfirmation();
  assert.equal(h.render().pendingConfirmation, null); assert.equal(h.render().quote, null);
});

test('structured validation 4xx is definitive; a bare client error is not', () => {
  for (const code of ['invalid_request', 'invalid_json', 'body_too_large', 'quote_id_invalid', 'contract_invalid']) {
    assert.equal(confirmation.definitiveMusicRejection({ code, status: 400, body: { error: code } }), true);
    assert.equal(confirmation.definitiveMusicRejection({ code, status: 400 }), false);
  }
});

test('all new create copy is translated in every app locale with matching placeholders', async () => {
  const { checkCatalog } = await import('../lib/i18n/check.mjs');
  const { default: english } = await import('../lib/i18n/messages/app/en/music-suno.mjs');
  const keys = 'saveNow err.receipt_unknown instrumentalPrivateNote creditDetails seedPreviewNote seedMix describeVocalControls createSong vocals surprise paused slotsFull notEnough creditsLink alreadyCreated retrySafe originalAccount originalAccountNamed priceUpdated priceRefresh priceHeld retryCreate startOver startOverWarning clearDraftQuestion keep yourSongs vocalsUnavailable structure coWrite noAutoSend chatRequest openAssistant editLines focusLyrics expandStyle selectLines durationPrice durationFixed'.split(' ').map(key => `app.music.suno.${key}`);
  const en = Object.fromEntries(keys.map(key => [key, english[key]]));
  for (const locale of ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${locale}/music-suno.mjs`);
    const localized = Object.fromEntries(keys.map(key => [key, messages[key]]));
    assert.deepEqual(checkCatalog(en, localized, locale), []);
    for (const key of keys) { assert.ok(messages[key], `${locale}: ${key}`); if (locale !== 'en') assert.notEqual(messages[key], english[key], `${locale}: ${key}`); }
  }
});

test('Describe requests respect the unchanged Suno contract, including its custom-only duration', async () => {
  const { sunoDescribeQuoteRequest } = await import('../app/veyrnox/_components/music/musicSunoForm.js');
  const { parseCrunMusicQuote, crunEntitlement } = await import('../lib/musicCrunContract.js');
  const model = { id: 'ace-step-1.5', ...crunEntitlement({ id: 'ace-step-1.5' }) };
  const vocals = sunoDescribeQuoteRequest({ model, prompt: 'Harbour song', instrumental: false, title: 'Local working title', durationSeconds: 120 });
  assert.equal(parseCrunMusicQuote(vocals).ok, true); assert.equal(vocals.instrumental, false);
  // UAT 2026-12-21 C-4: the typed title names the vocal song; Suno still gets the simple brief.
  assert.equal(vocals.title, 'Local working title'); assert.equal(parseCrunMusicQuote(vocals).providerMode, 'simple');
  assert.equal(vocals.duration_seconds, undefined);
  for (const durationSeconds of [60, 120, 180]) {
    const request = sunoDescribeQuoteRequest({ model, prompt: 'Harbour song', instrumental: true, title: '', durationSeconds });
    const parsed = parseCrunMusicQuote(request); assert.equal(parsed.ok, true); assert.equal(parsed.providerMode, 'custom'); assert.equal(parsed.durationSeconds, durationSeconds);
  }
  const basic = { id: 'ace-step', ...crunEntitlement({ id: 'ace-step' }) };
  const request = sunoDescribeQuoteRequest({ model: basic, prompt: 'Harbour instrumental', instrumental: true, title: 'Unsupported title', durationSeconds: 120 });
  assert.equal(parseCrunMusicQuote(request).ok, true); assert.equal(request.title, undefined); assert.equal(request.duration_seconds, undefined);
});
test('a page reload restores the unknown confirmation, so the retry reuses its quote and key', async () => {
  const store = new Map();
  const previous = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  try {
    const first = serverHarness(true, { keepStorage: true });
    await first.render().reviewQuote({ mode: 'simple' });
    first.setOutcome(Object.assign(Error('network_error'), { code: 'network_error' }));
    await first.render().confirmQuote();
    const sent = first.posts.find(p => p.path === '/music/generations');
    assert.ok(store.has(confirmation.MUSIC_PENDING_KEY), 'the unresolved confirmation is kept for the next page load');
    const reloaded = serverHarness(true, { keepStorage: true });
    reloaded.render(); await new Promise(resolve => setTimeout(resolve, 0)); reloaded.render();
    assert.equal(reloaded.render().pendingConfirmation?.key, sent.idempotency_key);
    assert.equal(reloaded.render().quote?.quote_id, 'q1');
    assert.equal(await reloaded.render().reviewQuote({ mode: 'simple' }), null, 'no fresh quote while the first request is unresolved');
    reloaded.setOutcome({ generation_id: 'done', balance_after: 82, state: 'queued' });
    await reloaded.render().confirmQuote();
    const retry = reloaded.posts.find(p => p.path === '/music/generations');
    assert.deepEqual({ quote_id: retry.quote_id, idempotency_key: retry.idempotency_key }, { quote_id: sent.quote_id, idempotency_key: sent.idempotency_key });
    assert.equal(store.has(confirmation.MUSIC_PENDING_KEY), false, 'a valid receipt clears the saved record');
  } finally { globalThis.sessionStorage = previous; }
});
test('a malformed saved confirmation is ignored', () => {
  const storage = { getItem: () => '{"key":"k","userId":"u","quoteId":"q1","quote":{"quote_id":"other"}}' };
  assert.equal(confirmation.loadPendingConfirmation(storage), null);
  assert.equal(confirmation.loadPendingConfirmation({ getItem: () => 'not json' }), null);
});
test('if the retry record cannot be saved, no paid request is sent', async () => {
  const previous = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem() {} };
  try {
    const h = serverHarness(true, { keepStorage: true });
    await h.render().reviewQuote({ mode: 'simple' });
    h.setOutcome({ generation_id: 'never', balance_after: 82, state: 'queued' });
    assert.equal(await h.render().confirmQuote(), null);
    assert.equal(h.posts.filter(p => p.path === '/music/generations').length, 0, 'nothing is charged without a durable key');
    assert.equal(h.render().errorCode, 'storage_unavailable');
    assert.equal(h.render().pendingConfirmation, null);
    assert.match(h.render().error, /nothing was charged/);
  } finally { globalThis.sessionStorage = previous; }
});
test('savePendingConfirmation reports whether the record was kept', () => {
  const store = new Map();
  const ok = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  assert.equal(confirmation.savePendingConfirmation(ok, { key: 'k' }), true);
  assert.equal(confirmation.savePendingConfirmation({ setItem() { throw new Error('full'); } }, { key: 'k' }), false);
  assert.equal(confirmation.savePendingConfirmation({ setItem() {}, getItem: () => null }, { key: 'k' }), false);
  assert.equal(confirmation.savePendingConfirmation(undefined, { key: 'k' }), false);
});
