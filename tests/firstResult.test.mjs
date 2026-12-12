import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hookHarness } from './helpers/editorRoundHarness.mjs';
import { cleanSince, firstResultState, firstRunSince } from '../lib/firstResult.js';

const SINCE = '2026-12-10';
const NEW = '2026-12-11T09:00:00Z';
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const env = (flags) => ({ APP_RUNTIME_FLAGS: JSON.stringify(flags) });

test('the wait needs firstRun on and a usable date; anything else leaves every account as today', () => {
  assert.equal(firstRunSince(env({ firstRun: true, firstRunSince: SINCE })), SINCE);
  assert.equal(firstRunSince(env({ firstRun: true, firstRunSince: '2026-12-10T08:30:00Z' })), '2026-12-10T08:30:00Z');
  for (const flags of [{}, { firstRun: true }, { firstRunSince: SINCE }, { firstRun: false, firstRunSince: SINCE }, { firstRun: 'true', firstRunSince: SINCE }])
    assert.equal(firstRunSince(env(flags)), null, JSON.stringify(flags));
  for (const value of [true, 5, '', 'soon', '10/12/2026', '2026-13-40', '2026-12-10T08:30:00', null]) assert.equal(cleanSince(value), null, String(value));
  assert.equal(firstRunSince({}), null);
});

test('a new account is held until it has a stored result; an older account never is', () => {
  assert.equal(firstResultState({ created_at: NEW, assets: 0 }, SINCE), 'held');
  assert.equal(firstResultState({ created_at: NEW, assets: 1 }, SINCE), 'made');
  assert.equal(firstResultState({ created_at: '2026-12-09T23:59:59Z', assets: 0 }, SINCE), 'older');
  assert.equal(firstResultState({ created_at: '2026-12-09T23:59:59Z', assets: null }, SINCE), 'older');
});

test('a missing or failed count is unknown, never a result', () => {
  for (const account of [null, undefined, {}, { created_at: null, assets: 3 }, { created_at: NEW }, { created_at: NEW, assets: null }, { created_at: NEW, assets: '2' }, { created_at: NEW, assets: -1 }])
    assert.equal(firstResultState(account, SINCE), 'unknown', JSON.stringify(account));
});

test('a deployed firstRun must name its date, so accounts made before the switch keep their prompts', () => {
  for (const line of read('wrangler.jsonc').matchAll(/"APP_RUNTIME_FLAGS":\s*("(?:[^"\\]|\\.)*")/g)) {
    const flags = JSON.parse(JSON.parse(line[1]));
    if (flags.firstRun === true) assert.ok(cleanSince(flags.firstRunSince), 'set firstRunSince to the day firstRun goes on');
  }
  for (const [name, { env: vars = {} }] of Object.entries(JSON.parse(read('apps/mobile/eas.json')).build))
    if (vars.EXPO_PUBLIC_FIRST_RUN_ENABLED === 'true') assert.ok(cleanSince(vars.EXPO_PUBLIC_FIRST_RUN_SINCE), `${name}: set EXPO_PUBLIC_FIRST_RUN_SINCE`);
});

const flush = () => new Promise(setImmediate);
function store(t, { owner = 'alice', since = SINCE, saved = {} } = {}) {
  const h = hookHarness();
  const values = new Map(Object.entries(saved));
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) } });
  t.after(() => { h.dispose(); if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = { owner, since, path: '/app', calls: 0, values, answer: async () => ({ created_at: NEW, assets: 0 }), session: new Set() };
  const { useOptionalPromptsHeld, RETRY_MS, READ_MS } = h.load('app/veyrnox/_lib/optionalPrompts.js', {
    'next/navigation': { usePathname: () => s.path },
    '../../../lib/firstResult.js': { firstResultState },
    '../../lib/authClient': { getStoredUserId: () => s.owner, onSessionChange: (fn) => { s.session.add(fn); return () => s.session.delete(fn); } },
    '../_components/FirstRunSince': { useFirstRunSince: () => s.since },
    './gateway': { gatewayFetch: (path, init) => { s.signal = init?.signal; assert.equal(path, '/account'); s.calls++; return s.answer(); } },
  });
  s.RETRY_MS = RETRY_MS; s.READ_MS = READ_MS;
  s.held = () => h.render(useOptionalPromptsHeld);
  s.go = async (path) => { s.path = path; s.held(); await flush(); return s.held(); };
  return s;
}

test('switched off: nothing is held and the account is not read', async (t) => {
  const s = store(t, { since: null });
  assert.equal(s.held(), false); await flush(); assert.equal(s.held(), false); assert.equal(s.calls, 0);
});

test('a new account is held from the first frame and released on the page after its result', async (t) => {
  const s = store(t);
  assert.equal(s.held(), true);
  assert.equal(await s.go('/app/create'), true);
  s.answer = async () => ({ created_at: NEW, assets: 1 });
  const calls = s.calls;
  assert.equal(await s.go('/app/create'), true, 'the page showing the result stays clear');
  assert.equal(s.calls, calls, 'no read without a page change');
  assert.equal(await s.go('/app/library'), false);
  assert.equal(s.values.get('veyrnox_prompts_open_alice'), '1');
  s.answer = async () => ({ created_at: NEW, assets: 0 });
  assert.equal(await s.go('/app'), false, 'deleting the creation does not bring the wait back');
  assert.equal(s.calls, calls + 1);
});

test('an account released on this device is never read again; an older account needs one read', async (t) => {
  const s = store(t, { saved: { veyrnox_prompts_open_alice: '1' } });
  assert.equal(s.held(), false); await flush(); assert.equal(s.calls, 0);
  s.owner = 'old'; s.answer = async () => ({ created_at: '2026-01-01T00:00:00Z', assets: 0 });
  assert.equal(await s.go('/app'), false); assert.equal(s.calls, 1);
});

test('slow and failed reads show nothing, retry three times, then ask again on the next page', async (t) => {
  const s = store(t);
  s.answer = async () => { throw new Error('offline'); };
  assert.equal(await s.go('/app'), true);
  for (const ms of s.RETRY_MS) { t.mock.timers.tick(ms); await flush(); }
  t.mock.timers.tick(600_000); await flush();
  assert.equal(s.calls, 4); assert.equal(s.held(), true);
  s.answer = async () => ({ created_at: NEW, assets: 2 });
  assert.equal(await s.go('/app/library'), false);
});

test('a late answer for the account that left never opens the one that is here', async (t) => {
  const s = store(t); let release;
  s.answer = () => new Promise((resolve) => { release = resolve; });
  s.held(); const first = release;
  s.owner = 'bob'; s.held(); const second = release;
  first({ created_at: NEW, assets: 9 }); await flush();
  assert.equal(s.held(), true); assert.equal(s.values.size, 0);
  second({ created_at: NEW, assets: 0 }); await flush(); assert.equal(s.held(), true);
  s.owner = null; assert.equal(s.held(), true, 'signed out opens nothing');
});

test('a retry that finds the first result waits for the next page; an older account is released by it', async (t) => {
  for (const [created_at, stillHeld] of [[NEW, true], ['2026-01-01T00:00:00Z', false]]) await t.test(created_at, async (t) => {
    const s = store(t);
    s.answer = async () => { throw new Error('offline'); };
    await s.go('/app/create');
    s.answer = async () => ({ created_at, assets: 1 });
    t.mock.timers.tick(s.RETRY_MS[0]); await flush();
    assert.equal(s.held(), stillHeld);
    t.mock.timers.tick(600_000); await flush(); assert.equal(s.calls, 2);
    assert.equal(await s.go('/app/library'), false);
  });
});

test('an earlier page\'s slow answer does not release a new account over the page it is on now', async (t) => {
  const s = store(t); let release;
  s.answer = () => new Promise((resolve) => { release = resolve; });
  s.path = '/app'; s.held(); const first = release;
  s.answer = async () => ({ created_at: NEW, assets: 0 });
  await s.go('/app/create');
  first({ created_at: NEW, assets: 1 }); await flush();
  assert.equal(s.held(), true); assert.equal(s.values.size, 0);
});

test('a stalled read is cut off and asked again with a new request of its own', async (t) => {
  const s = store(t);
  s.answer = () => new Promise(() => {});
  s.held(); const first = s.signal;
  t.mock.timers.tick(s.READ_MS); await flush();
  assert.equal(first.aborted, true);
  s.answer = async () => ({ created_at: '2026-01-01T00:00:00Z', assets: 0 });
  t.mock.timers.tick(s.RETRY_MS[0]); await flush();
  assert.equal(s.calls, 2); assert.notEqual(s.signal, first); assert.equal(s.held(), false);
});

test('a retry does not run for an account that has left', async (t) => {
  const s = store(t);
  s.answer = async () => { throw new Error('offline'); };
  await s.go('/app'); s.owner = null;
  t.mock.timers.tick(60_000); await flush(); assert.equal(s.calls, 1);
});

test('blocked storage: the answer is kept for this page load', async (t) => {
  const s = store(t);
  globalThis.localStorage.getItem = globalThis.localStorage.setItem = () => { throw new Error('blocked'); };
  s.answer = async () => ({ created_at: NEW, assets: 1 });
  assert.equal(await s.go('/app'), false);
});

const status = { ok: true, claimed_today: false, streak: 0, next_day: 1, next_credits: 1, rewards: [1, 1, 2, 2, 2, 3] };
function checkin(held) {
  const listeners = new Map(), sent = [];
  const h = hookHarness({ browser: { addEventListener: (n, fn) => listeners.set(n, fn), removeEventListener() {}, dispatchEvent: (e) => sent.push(e) } });
  const CheckInDialog = () => null, s = { held };
  let value = null, due = false;
  s.poll = async (next) => { value = next; due = true; listeners.get('focus')(); await flush(); due = false; };
  const mod = h.load('app/veyrnox/_components/CheckInHost.js', {
    '../../lib/authClient': { getStoredUserId: () => 'alice', onSessionChange: () => () => {} },
    '../_lib/gateway': {}, '../_lib/optionalPrompts': { useOptionalPromptsHeld: () => s.held },
    '../_lib/checkinStatus': { checkinStatusReader: () => ({ read: async () => (value ??= status), due: () => due, peek: () => value, update() {}, stop() {} }) },
    './CheckInDialog': { CheckInDialog }, '../../../components/I18nProvider': { useI18n: () => ({ t: (k) => k }) },
  }, ['CheckInForUser']);
  s.render = () => h.render(mod.CheckInForUser, { user: 'alice' });
  s.shown = async () => { s.render(); await flush(); return s.render()?.type === CheckInDialog; };
  s.fire = async (name) => { listeners.get(name)(); await flush(); };
  s.sent = sent;
  return s;
}

test('check-in: the invitation waits, the entry is still told it can open, and opening by hand works', async () => {
  const s = checkin(true);
  assert.equal(await s.shown(), false);
  assert.ok(s.sent.some((e) => e.type === 'veyrnox:checkin-status' && e.detail.status), 'the Credits page entry stays available');
  await s.fire('veyrnox:checkin-open');
  assert.equal(await s.shown(), true);
  await s.fire('focus');
  assert.equal(await s.shown(), true, 'a focus does not close it');
  s.render().props.onClose(); assert.equal(await s.shown(), false);
});

test('check-in: a dialog opened by hand and then closed by a poll does not let the next day\'s invitation through', async () => {
  const s = checkin(true);
  await s.shown(); await s.fire('veyrnox:checkin-open'); assert.equal(await s.shown(), true);
  await s.poll({ ...status, claimed_today: true }); assert.equal(await s.shown(), false);
  await s.poll(status); assert.equal(await s.shown(), false);
});

test('check-in: released, today\'s invitation appears as it does now', async () => {
  const s = checkin(true);
  assert.equal(await s.shown(), false);
  s.held = false; assert.equal(await s.shown(), true);
  assert.equal(await checkin(false).shown(), true);
});

test('pack prompt: held, it neither shows nor spends its one showing; released, it shows', (t) => {
  const writes = [], storage = { getItem: () => null, setItem: (key) => writes.push(key), removeItem() {} };
  const h = hookHarness({ browser: { localStorage: storage, sessionStorage: storage } });
  let held = true;
  const { PaywallPrompt } = h.load('app/veyrnox/_components/PaywallPrompt.js', {
    'next/navigation': { usePathname: () => '/app' }, '../../lib/authClient': { getStoredUserId: () => 'alice', onSessionChange: () => () => {} },
    '../_lib/paywallPrompt.mjs': { paywallReason: ({ seenFirst }) => (seenFirst ? null : 'first') }, './HardPaywallFlag': { useHardPaywallEnabled: () => false },
    '../_lib/optionalPrompts': { useOptionalPromptsHeld: () => held }, './Modal': {}, './Button': {}, './TopUpPacks': {},
  });
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  const props = { credits: 100, createdAt: NEW };
  assert.equal(h.render(PaywallPrompt, props), null);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(writes, []);
  held = false;
  assert.equal(h.render(PaywallPrompt, props)?.props.reason, 'first');
  assert.ok(writes.includes('veyrnox_paywall_seen_alice'));
});

test('page tours never open by themselves, only when the person asks', async () => {
  const source = read('app/veyrnox/_components/FeatureTour.jsx');
  assert.match(source, /useTourDiscovery\(pathname, replay > 0 \? userId : null, replay, reset, setRun\)/);
  assert.match(source, /return asked\.pathname === pathname \? asked\.count : 0;/);
});

test('the screens that must not wait do not read the wait', () => {
  for (const file of ['app/veyrnox/_components/AgeConfirmationGate.jsx', 'app/veyrnox/_components/HardPaywallGate.jsx', 'app/veyrnox/_components/CheckInDialog.js',
    'app/veyrnox/app/template.js', 'apps/mobile/src/components/HardPaywallGate.tsx', 'apps/mobile/src/components/FirstRunGate.tsx',
    'apps/mobile/src/components/account/MfaGate.tsx', 'apps/mobile/src/components/account/AgeConfirmationGate.tsx',
    'apps/mobile/src/components/AiConsentHost.tsx', 'apps/mobile/src/components/credits/CheckInEntry.tsx'])
    assert.doesNotMatch(read(file), /optionalPrompts|firstResult/, file);
});

test('the one layout that holds every page supplies the date', () => {
  assert.match(read('app/veyrnox/layout.js'), /<FirstRunSinceProvider since=\{firstRunSince\(\)\}>/);
});

test('web and mobile agree on the rule', () => {
  const mobile = read('apps/mobile/src/lib/firstResult.ts'), web = read('lib/firstResult.js');
  const regex = (s) => s.match(/const ISO_DATE = (.*);/)[1];
  assert.equal(regex(mobile), regex(web));
});
