import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness } from './helpers/editorRoundHarness.mjs';
import { hardPaywallState, isHardPaywallExempt, isOnboardingExempt } from '../app/veyrnox/_lib/hardPaywall.mjs';
import { runPaidPress } from '../app/veyrnox/_lib/paywallPrompt.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));

function gate({ stored, answer = async () => ({ balance: 0, subscription: null }), hydrate = false }) {
  const calls = [], events = [];
  const h = hookHarness({ hydrate, browser: { addEventListener() {}, removeEventListener() {}, dispatchEvent: event => events.push(event.type) } });
  const loaded = h.load('app/veyrnox/_components/HardPaywallGate.jsx', {
    'next/navigation': { usePathname: () => '/app/music/discover' },
    '../../lib/authClient': { getStoredUserId: () => stored.current, onSessionChange: () => () => {} },
    '../_lib/gateway': { gatewayFetch: path => { calls.push(path); return answer(path); } },
    '../_lib/hardPaywall.mjs': { hardPaywallState, isHardPaywallExempt, isOnboardingExempt },
    '../_lib/paywallPrompt.mjs': { runPaidPress },
    './HardPaywallFlag': { HardPaywallFlagProvider: 'flag', PaidAction: { Provider: 'provider' } },
  }, ['Plans']);
  return { h, calls, events, ...loaded };
}

async function withEmptyStorage(work) {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
  try { await work(); } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage;
  }
}

test('reading the stored account after hydration keeps the same page mounted', () => {
  const { h, HardPaywallGate } = gate({ stored: { current: 'alice' }, hydrate: true });
  const plans = () => h.render(HardPaywallGate, { onboarding: true, children: 'page' }).props.children;
  const hydrating = plans(), read = plans();
  assert.equal(hydrating.props.account, null, 'not read yet is not the same as signed out');
  assert.equal(read.props.account, 'alice');
  assert.equal(read.type, hydrating.type);
  assert.equal(read.key, hydrating.key);
  h.dispose();
});

test('the press check handed to the page is one function for as long as the page is up', () => {
  const { h, Plans } = gate({ stored: { current: 'alice' } });
  const handed = account => h.render(Plans, { account, children: 'page' }).props.value;
  assert.equal(handed(null), handed('alice'));
  h.dispose();
});

test('until the account is read nothing is fetched and nobody is offered a plan', () => withEmptyStorage(async () => {
  const stored = { current: 'alice' };
  const { h, calls, Plans } = gate({ stored, answer: async () => ({ balance: 25, subscription: null }) });
  const view = account => { h.render(Plans, { account, onboarding: true, children: 'page' }); return h.render(Plans, { account, onboarding: true, children: 'page' }).props.children; };
  assert.deepEqual(view(null), ['page', null]);
  assert.deepEqual(calls, []);
  view('alice');
  await settle();
  assert.deepEqual(calls, ['/balance', '/subscriptions', '/social/plan']);
  assert.deepEqual(view('alice'), ['page', null], 'a person with credits never sees the first-visit offer');
  h.dispose();

  const visitor = gate({ stored: { current: null } });
  const signedOut = account => { visitor.h.render(visitor.Plans, { account, onboarding: true, children: 'page' }); return visitor.h.render(visitor.Plans, { account, onboarding: true, children: 'page' }).props.children; };
  assert.deepEqual(signedOut(null), ['page', null]);
  assert.ok(signedOut('')[1], 'a signed-out first visit still gets the offer');
  visitor.h.dispose();
}));

test('a press kept from one account is never judged by that account once another signs in', async () => {
  const stored = { current: 'alice' };
  let pending = false, sent = 0;
  const { h, events, Plans } = gate({ stored, answer: path => pending ? new Promise(() => {}) : Promise.resolve(path === '/balance' ? { balance: 5 } : {}) });
  const view = account => h.render(Plans, { account, children: 'page' }).props;
  const press = view('alice').value;
  await settle();
  press({ price: 5 }, () => sent++);
  assert.equal(sent, 1);
  stored.current = 'bob';
  press({ price: 5 }, () => sent++);
  assert.deepEqual(events, ['veyrnox:auth-required'], 'the stored account moved on before the page did');
  pending = true;
  view('bob');
  press({ price: 5 }, () => sent++);
  assert.equal(sent, 1, 'bob waits for his own balance');
  assert.equal(view('bob').children[1]?.props.unknown, true);
  h.dispose();
});
