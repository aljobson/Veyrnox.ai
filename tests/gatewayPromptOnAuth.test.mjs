import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { apiErrorDetails } from '../app/lib/apiErrorDetails.js';

// Runs the real gatewayFetch with auth, fetch and window injected.
const source = readFileSync(new URL('../app/veyrnox/_lib/gateway.js', import.meta.url), 'utf8').replace(/^import .*;$/gm, '').replace(/^export /gm, '');

function load({ respond = () => Response.json({ error: 'unauthenticated' }, { status: 401 }), signedIn = true, brand = null } = {}) {
  const session = signedIn ? { access_token: 'test', user: { id: 'alice' } } : null;
  const events = [], cleared = [], requests = [];
  let selected = brand;
  const stubs = {
    getFreshAccessToken: async () => session?.access_token,
    getSession: () => session,
    clearSession: reason => cleared.push(reason),
    waitForStepUp: async () => {},
    getSelectedSocialBrand: () => selected,
    setSelectedSocialBrand: next => { selected = next || null; },
    assertSocialBrandSnapshot() {}, captureOperationalError() {}, normaliseGatewayPath: p => p,
    apiErrorDetails,
    window: { dispatchEvent: event => events.push(event.type), addEventListener() {} },
    fetch: async (url, init) => { requests.push({ url, init }); return respond(requests.length); },
  };
  const gateway = new Function(...Object.keys(stubs), source + '\nreturn { gatewayFetch, GatewayError };')(...Object.values(stubs));
  return { ...gateway, events, cleared, requests };
}

const refused = (code) => (error) => error.name === 'GatewayError' && error.status === 401 && error.code === code;

test('a missing token prompts sign-in unless the caller passes promptOnAuth: false', async () => {
  for (const [init, expected] of [[undefined, 1], [{}, 1], [{ promptOnAuth: true }, 1], [{ promptOnAuth: false }, 0]]) {
    const g = load({ signedIn: false });
    await assert.rejects(g.gatewayFetch('/music/entitlements', init), refused('no_token'));
    assert.equal(g.events.length, expected, JSON.stringify(init));
    assert.equal(g.requests.length, 0);
  }
});

test('a rejected token always clears the session and prompts only when allowed', async () => {
  for (const [init, expected] of [[undefined, 1], [{ promptOnAuth: true }, 1], [{ promptOnAuth: false }, 0]]) {
    const g = load();
    await assert.rejects(g.gatewayFetch('/music/entitlements', init), refused('unauthenticated'));
    assert.deepEqual(g.cleared, ['expired']);
    assert.deepEqual(g.events, expected ? ['veyrnox:auth-required'] : []);
  }
});

test('promptOnAuth is not handed to fetch', async () => {
  const g = load({ respond: () => Response.json({ ok: true }) });
  await g.gatewayFetch('/music/comments', { method: 'POST', body: '{}', promptOnAuth: false });
  assert.equal('promptOnAuth' in g.requests[0].init, false);
  assert.equal(g.requests[0].init.method, 'POST');
});

test('promptOnAuth: false survives the step-up and brand retries', async () => {
  for (const [path, brand, first] of [
    ['/music/songs', null, [403, 'mfa_required']],
    ['/social/posts', 'brand-1', [404, 'brand_not_found']],
  ]) {
    const [status, error] = first;
    const g = load({ brand, respond: n => n === 1 ? Response.json({ error }, { status }) : Response.json({ error: 'unauthenticated' }, { status: 401 }) });
    await assert.rejects(g.gatewayFetch(path, { promptOnAuth: false }), refused('unauthenticated'));
    assert.equal(g.requests.length, 2, path);
    assert.deepEqual(g.events, [], path);
  }
});

test('a silent read never makes a concurrent default read silent', async () => {
  const g = load({ signedIn: false });
  const results = await Promise.allSettled([
    g.gatewayFetch('/music/playlists', { promptOnAuth: false }),
    g.gatewayFetch('/music/playlists'),
  ]);
  assert.deepEqual(results.map(result => result.status), ['rejected', 'rejected']);
  assert.equal(g.events.length, 1);
});
