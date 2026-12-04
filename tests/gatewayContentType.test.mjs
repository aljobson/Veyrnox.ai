import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { apiErrorDetails } from '../app/lib/apiErrorDetails.js';

// Runs the real gatewayFetch with auth, fetch and window injected.
const source = readFileSync(new URL('../app/veyrnox/_lib/gateway.js', import.meta.url), 'utf8').replace(/^import .*;$/gm, '').replace(/^export /gm, '');

function load({ respond = () => Response.json({ error: 'unauthenticated' }, { status: 401 }), signedIn = true, brand = null } = {}) {
  let session = signedIn ? { access_token: 'test', user: { id: 'alice' } } : null;
  const events = [], cleared = [], requests = [];
  let selected = brand;
  const stubs = {
    getFreshAccessToken: async () => session?.access_token,
    getSession: () => session,
    clearSession: reason => { cleared.push(reason); session = null; },
    waitForStepUp: async () => {},
    getSelectedSocialBrand: () => selected,
    setSelectedSocialBrand: next => { selected = next || null; },
    assertSocialBrandSnapshot() {}, captureOperationalError() {}, normaliseGatewayPath: p => p,
    apiErrorDetails,
    window: { dispatchEvent: event => events.push(event.type), addEventListener() {} },
    fetch: async (url, init) => { requests.push({ url, init }); return respond(requests.length); },
  };
  const gateway = new Function(...Object.keys(stubs), source + '\nreturn { gatewayFetch, gatewayDownload, GatewayError };')(...Object.values(stubs));
  return { ...gateway, events, cleared, requests, signIn: (token) => { session = { access_token: token, user: { id: 'alice' } }; } };
}


test('a caller-supplied Content-Type is not duplicated by a lowercase one', async () => {
  for (const [headers, expected] of [[{ 'Content-Type': 'application/json' }, ['Content-Type']], [{ 'content-type': 'application/json' }, ['content-type']], [{}, ['content-type']]]) {
    const g = load({ respond: () => Response.json({}) });
    await g.gatewayFetch('/editor/speech-analyses', { method: 'POST', headers, body: '{}' });
    const names = Object.keys(g.requests[0].init.headers).filter((name) => name.toLowerCase() === 'content-type');
    assert.deepEqual(names, expected);
  }
});
