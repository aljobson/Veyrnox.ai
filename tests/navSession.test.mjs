import test from 'node:test';
import assert from 'node:assert/strict';
import { watchNavSession, NAV_SESSION_DEADLINE_MS } from '../app/veyrnox/_lib/navSession.mjs';
import { readFileSync } from 'node:fs';
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(getPendingRestore, stored = null, settled = false) {
  let listener, timer, cancelled = false;
  const values = [];
  const stop = watchNavSession({ read: () => stored, getRestoreState: () => ({ settled, promise: getPendingRestore() || new Promise(() => {}) }), onChange: value => values.push(value),
    subscribe: cb => { listener = cb; return () => { listener = null; }; },
    setTimer: (cb, ms) => { assert.equal(ms, NAV_SESSION_DEADLINE_MS); timer = cb; return 1; },
    clearTimer: () => { cancelled = true; },
  });
  return { values, stop, deadline: () => { if (!cancelled) timer(); }, event: value => { stored = value; listener?.(value); }, store: value => { stored = value; } };
}
test('an unknown session stays neutral until the independent deadline even if restore never settles', async () => {
  const s = setup(() => new Promise(() => {}));
  await flush(); assert.deepEqual(s.values, []);
  s.deadline(); assert.deepEqual(s.values, [null]); s.stop();
});
test('without an existing restore the deadline stays active and later session events still publish', async () => {
  const s = setup(() => null);
  await flush(); assert.deepEqual(s.values, []);
  assert.equal(NAV_SESSION_DEADLINE_MS, 2500);
  s.deadline(); assert.deepEqual(s.values, [null]);
  const session = { user: { id: 'hydrated-later' } };
  s.event(session); assert.deepEqual(s.values, [null, session]); s.stop();
});
test('a successful existing restore publishes stored identity before the deadline', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const s = setup(() => pending);
  const session = { user: { id: 'restored' } };
  s.store(session); finish(); await flush(); s.deadline();
  assert.deepEqual(s.values, [session]); s.stop();
});
for (const signedOut of [false, true]) test(`NavBar session observation starts no cookie request (logout marker: ${signedOut})`, async t => {
  const store = new Map(signedOut ? [['veyrnox_session_signed_out', '1']] : []);
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key),
  } });
  t.after(() => { if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage); else delete globalThis.localStorage; });
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('display must not fetch'); });
  const auth = await import(`../app/lib/authClient.js?nav-observation-${signedOut}`);
  let deadline;
  const values = [];
  const stop = watchNavSession({ read: auth.getStoredSession, subscribe: auth.onSessionChange,
    getRestoreState: auth.getSessionRestoreState, onChange: value => values.push(value),
    setTimer: cb => { deadline = cb; return 1; }, clearTimer() {},
  });
  t.after(stop);
  await flush(); assert.deepEqual(values, []);
  deadline(); assert.deepEqual(values, [null]);
  assert.equal(fetch.mock.callCount(), 0);
});
test('a late successful restore replaces the deadline sign-in state', async () => {
  let finish;
  const s = setup(() => new Promise(resolve => { finish = resolve; }));
  await flush(); s.deadline();
  const session = { user: { id: 'late' } };
  s.event(session); finish(); await flush();
  assert.deepEqual(s.values, [null, session]); s.stop();
});
test('a failed restore resolves signed out without waiting for the deadline', async () => {
  const s = setup(() => Promise.reject(new Error('offline')));
  await flush(); assert.deepEqual(s.values, [null]); s.stop();
});
test('stored identity renders immediately and new session events beat stale completion', async () => {
  const session = { user: { id: 'known' } };
  const known = setup(() => assert.fail('display metadata needs no restore'), session);
  assert.deepEqual(known.values, [session]); known.stop();
  let finish;
  const s = setup(() => new Promise(resolve => { finish = resolve; }));
  await flush(); s.event(session); s.store(null); finish(); await flush(); s.deadline();
  assert.deepEqual(s.values, [session]); s.stop();
});
test('unmount removes the subscription and prevents later completion from publishing', async () => {
  let finish;
  const s = setup(() => new Promise(resolve => { finish = resolve; }));
  await flush(); s.stop(); finish(); await flush(); s.deadline();
  assert.deepEqual(s.values, []);
});
test('NavBar distinguishes unknown from signed-out and keeps its neutral placeholder decorative', () => {
  const source = readFileSync('app/veyrnox/_components/NavBar.js', 'utf8');
  assert.match(source, /\[session, setSession\] = useState\(undefined\)/);
  assert.match(source, /getRestoreState: getSessionRestoreState/);
  assert.doesNotMatch(source, /getFreshAccessToken/);
  assert.match(source, /session === undefined \? \(\s*<span aria-hidden="true"/);
});

test('a settled first restore publishes signed out synchronously', () => {
  const s = setup(() => Promise.resolve(), null, true);
  assert.deepEqual(s.values, [null]); s.stop();
});
for (const signedOut of [false, true]) test(`hydration after nav mount settles without a session event (logout marker: ${signedOut})`, async t => {
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => signedOut && key === 'veyrnox_session_signed_out' ? '1' : null } });
  t.after(() => { if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage); else delete globalThis.localStorage; });
  let finish;
  const fetch = t.mock.method(globalThis, 'fetch', () => new Promise(resolve => { finish = resolve; }));
  const auth = await import(`../app/lib/authClient.js?nav-hydration-${signedOut}`);
  const values = [], events = [];
  const unsubscribe = auth.onSessionChange(value => events.push(value));
  t.after(unsubscribe);
  const stop = watchNavSession({ read: auth.getStoredSession, subscribe: auth.onSessionChange,
    getRestoreState: auth.getSessionRestoreState, onChange: value => values.push(value),
    setTimer: () => 1, clearTimer() {},
  });
  t.after(stop);
  assert.equal(auth.getSessionRestoreState().settled, false);
  assert.equal(fetch.mock.callCount(), 0);
  const hydration = auth.getFreshAccessToken();
  await flush();
  assert.deepEqual(values, []);
  finish(new Response(JSON.stringify({ error: 'no_session' }), { status: 401 }));
  await hydration; await flush();
  assert.deepEqual(values, [null]);
  assert.deepEqual(events, []);
  assert.equal(auth.getSessionRestoreState().settled, true);
  assert.equal(fetch.mock.callCount(), 1);
  const remount = [];
  const stopRemount = watchNavSession({ read: auth.getStoredSession, subscribe: auth.onSessionChange,
    getRestoreState: auth.getSessionRestoreState, onChange: value => remount.push(value),
    setTimer: () => 1, clearTimer() {},
  });
  assert.deepEqual(remount, [null]); stopRemount();
  assert.equal(fetch.mock.callCount(), 1);
});
