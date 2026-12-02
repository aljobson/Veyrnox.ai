// A fresh tab holds only the session metadata until the cookie refresh answers. The ordinary account-draft read ran before
// that and found "unavailable" without asking the server, so the account's words never reached the form (seen with the
// first-run switch on and off). Recovery now waits for the fresh access token before it reads, signed in or not a handover.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as recovery from '../lib/createDraftRecovery.js';
import { setup, flush } from './helpers/firstRunRecoveryHarness.mjs';

const applies = s => s.events.filter(e => Array.isArray(e) && e[0] === 'apply');
const account = recovery.toSharedDraft({ modelId: 'flux-schnell', prompt: 'Account words', goal: 'image' });

for (const enabled of [true, false]) {
  test(`a fresh tab reads the account draft only after the access token is ready (first run ${enabled ? 'on' : 'off'})`, async t => {
    const s = setup(t, { handover: false, enabled });
    s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
    let ready = false;
    s.token(async () => { s.events.push('token-ready'); ready = true; return 'fresh'; });
    s.remote(() => (ready ? { kind: 'ok', draft: account } : { kind: 'unavailable' }));
    s.render(); await flush(); await flush();
    assert.deepEqual(applies(s).map(e => e[1]), ['Account words']);
    assert.ok(s.events.indexOf('token-ready') < s.events.indexOf('fetch'), 'token first, then the read');
  });
}

test('a signed-out visitor never asks for a token', async t => {
  const s = setup(t, { handover: false });
  s.actor('signed-out');
  s.remote({ kind: 'unavailable' });
  s.render(); await flush();
  assert.equal(s.events.includes('token'), false);
});

test('a page that arrived with its own draft (incoming) does not read the account or ask for a token', async t => {
  const s = setup(t, { handover: false, incoming: true });
  s.render(); await flush();
  assert.equal(s.events.includes('token'), false);
  assert.equal(s.events.includes('fetch'), false);
});

test('a refresh that never answers does not hold the form in "restoring" for good; the read is then tried as it was before', async t => {
  const s = setup(t, { handover: false });
  const stalled = new Promise(() => {});
  s.token(() => stalled);
  // The real read goes through gatewayFetch, which waits on the same token again: it must not be started once the wait gave up.
  s.remote(() => stalled);
  s.render(); await flush();
  assert.equal(s.render().restoring, true, 'still waiting for the token');
  t.mock.timers.tick(10000); await flush();
  assert.equal(s.render().restoring, false);
  assert.deepEqual(applies(s).map(e => e[1]), ['Old tab words'], 'the tab keeps its own draft');
});
