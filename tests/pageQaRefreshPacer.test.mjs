import test from 'node:test';
import assert from 'node:assert/strict';
import { createRefreshPacer, REFRESH_LIMIT_PER_BROWSER } from '../e2e/refreshPacer.mjs';

// Supabase Auth allows 150 token refreshes per 5 minutes per address, and a page QA runner
// sweeps with two signed-in browsers from one address (run 47660961910 lost a session).
test('two browsers on one runner stay under the refresh limit with room for setup', () => {
  assert.ok(REFRESH_LIMIT_PER_BROWSER * 2 <= 150 - 10);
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
