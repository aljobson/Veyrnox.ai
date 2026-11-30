import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// ADR-0380: the first account that signs in claims the handover, sign-out deletes it, and an emailed
// confirmation returns to the page that asked for sign-up.
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://abcdefgh.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
const tab = new Map(); // the PKCE verifier; not a global on every Node version
globalThis.sessionStorage = {
  getItem: k => (tab.has(k) ? tab.get(k) : null),
  setItem: (k, v) => tab.set(k, String(v)),
  removeItem: k => tab.delete(k),
};
globalThis.window = { location: { origin: 'https://veyrnox.test' }, addEventListener() {}, removeEventListener() {} };
const calls = [];
globalThis.fetch = async (url, init) => {
  calls.push(String(url));
  return new Response(JSON.stringify({}), { status: 200, headers: { 'content-type': 'application/json' } });
};

const { adoptSession, clearSession, signUp, resendSignupEmail } = await import('../app/lib/authClient.js');
const { readFirstRunHandover, writeFirstRunHandover } = await import('../lib/firstRunHandover.js');
const draft = { kind: 'image', modelId: 'flux-schnell', prompt: 'A lighthouse at dusk.' };
const session = id => ({ access_token: `token-${id}`, expires_in: 3600, user: { id } });

test('signing in claims it for that account only', () => {
  writeFirstRunHandover(localStorage, draft);
  adoptSession(session('alice'));
  assert.equal(readFirstRunHandover(localStorage, 'bob'), null);
});

test('a session that expires keeps it; signing out deletes it', () => {
  writeFirstRunHandover(localStorage, draft);
  adoptSession(session('alice'));
  clearSession('expired');
  assert.deepEqual(readFirstRunHandover(localStorage, 'alice'), draft);
  adoptSession(session('alice'));
  clearSession();
  assert.equal(readFirstRunHandover(localStorage, 'alice'), null);
});

test('sign-out clears application evidence even after the handover is gone', () => {
  adoptSession(session('alice'));
  const key = 'veyrnox_first_run_handover_applied_v1';
  localStorage.setItem(key, JSON.stringify({ owner: 'alice', at: Date.now() }));
  clearSession();
  assert.equal(localStorage.getItem(key), null);
});

test('sign-up and its resend send the return address to Auth, and default to the plain callback', async () => {
  const back = 'https://veyrnox.test/auth/callback?next=%2Fapp%2Fcreate';
  calls.length = 0;
  await signUp('new@example.test', 'password-123', null, back);
  await resendSignupEmail('new@example.test', null, back);
  await signUp('new@example.test', 'password-123', null);
  const redirects = calls.filter(url => url.includes('/auth/v1/')).map(url => new URL(url).searchParams.get('redirect_to'));
  assert.deepEqual(redirects, [back, back, 'https://veyrnox.test/auth/callback']);
});

test('the dialog passes the same internal return path to sign-up and resend', () => {
  const gate = readFileSync(new URL('../components/AuthGate.jsx', import.meta.url), 'utf8');
  assert.match(gate, /signUp\(email, password, captcha, authCallbackUrl\(returnTo\.current, window\.location\.origin\)\)/);
  const resend = readFileSync(new URL('../components/useEmailResend.js', import.meta.url), 'utf8');
  assert.match(resend, /resendSignupEmail\(current\.email, captcha, redirectTo\(\)\)/);
});
