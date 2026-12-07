import test from 'node:test';
import assert from 'node:assert/strict';
import { createRefreshPacer, REFRESH_LIMIT_PER_BROWSER } from '../e2e/refreshPacer.mjs';

// Supabase Auth refills refreshes at 30 a minute per address with a burst of about 30, and a page
// QA runner sweeps with two signed-in browsers in turn (run 47662171993 was refused after ~100 in
// ~2.5 minutes under a 70-per-5-minutes pacer).
test('one browser stays below the refill rate and two overlapping stay within a minute\'s allowance', async () => {
  const { REFRESH_WINDOW_MS } = await import('../e2e/refreshPacer.mjs');
  const perMinute = REFRESH_LIMIT_PER_BROWSER * 60_000 / REFRESH_WINDOW_MS;
  assert.ok(perMinute <= 30 * 2 / 3);
  assert.ok(perMinute * 2 <= 30 + 30 - 10);
});

test('waits only when the browser has used its refreshes for the window', async () => {
  let clock = 0;
  const slept = [];
  const pacer = createRefreshPacer({ limit: 3, windowMs: 1000, now: () => clock,
    sleep: async (ms) => { slept.push(ms); clock += ms; } });
  for (const at of [0, 100, 200]) { clock = at; pacer.record(); }
  clock = 300;
  await pacer.waitForRoom();
  assert.deepEqual(slept, [700], 'waits until the oldest refresh leaves the window');
  pacer.record();
  clock = 1050;
  await pacer.waitForRoom();
  assert.deepEqual(slept, [700, 50]);
});

test('does not wait while under the limit', async () => {
  const pacer = createRefreshPacer({ limit: 2, windowMs: 1000, now: () => 0, sleep: async () => assert.fail('slept') });
  pacer.record();
  await pacer.waitForRoom();
});
