import test from 'node:test';
import assert from 'node:assert/strict';
import { watchNavSession, NAV_SESSION_DEADLINE_MS } from '../app/veyrnox/_lib/navSession.mjs';
import { readFileSync } from 'node:fs';
const flush = () => new Promise(resolve => setImmediate(resolve));
function setup(restore, stored = null) {
  let listener, timer, cancelled = false;
  const values = [];
  const stop = watchNavSession({ read: () => stored, restore, onChange: value => values.push(value),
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
  assert.match(source, /restore: getFreshAccessToken/);
  assert.match(source, /session === undefined \? \(\s*<span aria-hidden="true"/);
});
