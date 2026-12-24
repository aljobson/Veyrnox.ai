import test from 'node:test';
import assert from 'node:assert/strict';
import { runPaidPress } from '../app/veyrnox/_lib/paywallPrompt.mjs';
import { exampleCredits, offerValues } from '../app/veyrnox/_lib/paidOffer.mjs';
for (const kind of ['image','video','song','music-video','speech','agent']) {
  test(kind + ' gates before sending and never replays a dismissed press', t => {
    const network = t.mock.method(globalThis, 'fetch', () => {});
    const offers = [];
    const press = options => runPaidPress({kind, price: 8, balance: 0, state:'locked', ...options},
      reason => offers.push(reason), () => fetch('/create'));
    press({});
    press({enabled:false});
    press({balance:3,state:'open'});
    press({state:'unknown'});
    press({state:'checking'});
    assert.deepEqual(offers,['plans','plans','credits','unknown','unknown']);
    assert.equal(network.mock.callCount(),0);
    press({balance:8,state:'open'});
    assert.equal(network.mock.callCount(),1);
  });
}
test('Music Pro requires a pass even with credits, independent of any flag', () => {
  const actions = [];
  for (const planRequired of [true,false]) runPaidPress({state:'open',balance:10,price:2,planRequired},
    action => actions.push(action), () => actions.push('send'));
  assert.deepEqual(actions,['plans','send']);
});
test('live counts exclude special tools, missing inputs and stale snapshots', () => {
  const row = (modality,credits,inputs={},media={},extra={}) => ({modality,credits,name:'Model',capabilities:{inputs,media},...extra});
  const models = [row('text-to-image',4),row('text-to-video',7),row('text-to-audio',5,{lyrics:{}}),
    row('text-to-image',1,{}, {image:{required:true}}),row('text-to-video',1,{plan_id:{}}),row('text-to-audio',1)];
  const { images, clips, songs } = offerValues({models},23);
  assert.deepEqual([images, clips, songs],[5,3,4]);
  assert.equal(offerValues({models,stale:true},23),null);
  assert.equal(offerValues({models:models.slice(1)},23),null);
  assert.equal(offerValues(null,23),null);
});

test('the video example names the model, clip length and real charge, and what a 30 s video takes', () => {
  const row = (modality, credits, extra = {}) => ({ modality, credits, capabilities: { inputs: { lyrics: {} } }, ...extra });
  const others = [row('text-to-image', 4), row('text-to-audio', 5)];
  const veo = row('text-to-video', 23, { id: 'veo-3.1-lite-a1', name: 'Veo 3.1 Lite (8s)', durations: [8],
    capabilities: { presentation: { fixedDurationLabel: '8s' } } });
  const hailuo = row('text-to-video', 20, { id: 'hailuo-02-a1', name: 'MiniMax Hailuo 02', durations: [5],
    capabilities: { presentation: { durationByOption: { 5: '6' } } } });
  const long = row('text-to-video', 15, { id: 'long', name: 'Long', durations: [10] });
  const unknown = row('text-to-video', 1, { id: 'x', name: 'X', durations: [5], capabilities: { presentation: { fixedDurationLabel: 'about 32s' } } });
  const plan = offerValues({ models: [...others, veo, unknown] }, 157);
  assert.deepEqual(plan.clip, { model: 'Veo 3.1 Lite', seconds: 8, credits: 23 });
  assert.equal(plan.clips, 6);
  assert.deepEqual(plan.finished, { seconds: 30, clips: 4, credits: 92 });
  // The cheapest clip a person can buy wins, at what that clip is charged: a 10 s length costs two units.
  assert.deepEqual(offerValues({ models: [...others, veo, hailuo, long] }, 157).clip, { model: 'MiniMax Hailuo 02', seconds: 6, credits: 20 });
  assert.equal(offerValues({ models: [...others, unknown] }, 157), null, 'no length, no promise');
});

test('an invalid price cannot send even if the balance is sufficient', () => {
  for (const price of [undefined, NaN, -1]) {
    assert.equal(runPaidPress({ price, balance: 100 }, reason => reason, assert.fail), 'unknown');
  }
});

test('real gate keeps the studio mounted, never sends on open, close or focus, and requires a new press', async () => {
  const { hookHarness } = await import('./helpers/editorRoundHarness.mjs');
  const { hardPaywallState } = await import('../app/veyrnox/_lib/hardPaywall.mjs');
  const calls = [], listeners = new Map();
  const h = hookHarness({ browser: {
    addEventListener: (event, fn) => listeners.set(event, fn),
    removeEventListener: event => listeners.delete(event),
  } });
  const gatewayFetch = async path => { calls.push(path); return { balance: 0 }; };
  const { Plans } = h.load('app/veyrnox/_components/HardPaywallGate.jsx', {
    '../../lib/authClient': { getStoredUserId: () => 'one' },
    '../_lib/gateway': { gatewayFetch },
    '../_lib/hardPaywall.mjs': { hardPaywallState },
    '../_lib/paywallPrompt.mjs': { runPaidPress },
    './HardPaywallFlag': { PaidAction: { Provider: 'provider' } },
  }, ['Plans']);
  const view = () => h.render(Plans, { account:'one', children:'studio' }).props;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const press = (balance, keepIdea) => view().value({ balance, price:5, kind:'image', keepIdea }, () => gatewayFetch('/create'));
  assert.deepEqual(view().children, ['studio', null]);
  await settle();
  assert.deepEqual(calls, ['/balance','/subscriptions','/social/plan']);
  calls.length = 0;
  press(0, () => true);
  const [studio, dialog] = view().children;
  assert.equal(studio, 'studio');
  assert.equal(dialog.props.saved, true);
  assert.equal(dialog.props.kind, 'image');
  assert.equal(dialog.props.unknown, false);
  dialog.props.onClose();
  assert.deepEqual(calls, []);
  listeners.get('focus')();
  await settle();
  assert.deepEqual(view().children, ['studio', null]);
  assert.equal(calls.includes('/create'), false);
  calls.length = 0;
  press(0, () => 'private words');
  assert.equal(view().children[1].props.saved, false);
  assert.ok(!JSON.stringify(view().children[1].props).includes('private words'));
  view().children[1].props.onClose();
  assert.deepEqual(calls, []);
  press(5);
  assert.deepEqual(calls, ['/create']);
  h.dispose();
});

test('example prices use the exact live offers, never a similarly named model', () => {
  const models = [
    { id: 'nano-banana-pro-a2', credits: 11 },
    { id: 'nano-banana-pro-edit-a2', credits: 13 },
    { id: 'nano-banana-pro-edit', credits: 47 },
    { id: 'kling-3.0-i2v', credits: 107 },
  ];
  assert.equal(exampleCredits({ models }, 'image'), 11);
  assert.equal(exampleCredits({ models }, 'video'), 120);
  assert.equal(exampleCredits({ models: models.slice(2) }, 'video'), null);
  assert.equal(exampleCredits({ models, stale: true }, 'video'), null);
});

test('failed access cannot be replaced by a cached five-credit quote, retry needs another press', async () => {
  const { hookHarness } = await import('./helpers/editorRoundHarness.mjs');
  const { hardPaywallState } = await import('../app/veyrnox/_lib/hardPaywall.mjs');
  const h = hookHarness({ browser: { addEventListener() {}, removeEventListener() {} } });
  let offline = true, sends = 0;
  const gatewayFetch = async path => {
    if (offline || path === '/social/plan') throw Error('offline');
    return { balance: 5 };
  };
  const { Plans } = h.load('app/veyrnox/_components/HardPaywallGate.jsx', {
    '../../lib/authClient': { getStoredUserId: () => 'one' },
    '../_lib/gateway': { gatewayFetch },
    '../_lib/hardPaywall.mjs': { hardPaywallState },
    '../_lib/paywallPrompt.mjs': { runPaidPress },
    './HardPaywallFlag': { PaidAction: { Provider: 'provider' } },
  }, ['Plans']);
  const view = () => h.render(Plans, { account:'one', children:'studio' }).props;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const press = () => view().value({ balance:5, price:5 }, () => sends++);
  view();
  await settle();
  press();
  assert.equal(sends, 0);
  assert.equal(view().children[1].props.unknown, true);
  offline = false;
  view().children[1].props.onRetry();
  await settle();
  assert.equal(sends, 0);
  press();
  assert.equal(sends, 1);
  h.dispose();
});

test('focus invalidates funded access while subscription fails and Publish is still pending', async () => {
  const { hookHarness } = await import('./helpers/editorRoundHarness.mjs');
  const { hardPaywallState } = await import('../app/veyrnox/_lib/hardPaywall.mjs');
  const events = new Map();
  const h = hookHarness({ browser: { addEventListener: (key, fn) => events.set(key, fn), removeEventListener() {} } });
  const stale = Promise.withResolvers();
  const publish = Promise.withResolvers();
  let refreshing = false, failed = false, sends = 0;
  const gatewayFetch = async path => {
    if (path === '/social/plan') return refreshing ? publish.promise : stale.promise;
    if (failed && path === '/subscriptions') throw Error('offline');
    return { balance: 5 };
  };
  const { Plans } = h.load('app/veyrnox/_components/HardPaywallGate.jsx', {
    '../../lib/authClient': { getStoredUserId: () => 'one' },
    '../_lib/gateway': { gatewayFetch },
    '../_lib/hardPaywall.mjs': { hardPaywallState },
    '../_lib/paywallPrompt.mjs': { runPaidPress },
    './HardPaywallFlag': { PaidAction: { Provider: 'provider' } },
  }, ['Plans']);
  const view = () => h.render(Plans, { account:'one', children:'studio' }).props;
  const settle = () => new Promise(resolve => setImmediate(resolve));
  view();
  await settle();
  const cached = view().value;
  const press = (guard = view().value) => guard({ balance:5, price:5 }, () => sends++);
  refreshing = failed = true;
  events.get('focus')();
  await settle();
  press();
  assert.equal(sends, 0);
  assert.equal(view().children[1].props.unknown, true);
  failed = false;
  view().children[1].props.onRetry();
  press(cached);
  assert.equal(sends, 0, 'even an existing callback must wait for the new reads');
  await settle();
  view().children[1].props.onClose();
  press();
  assert.equal(sends, 1, 'Publish must not hold up a successful access check');
  publish.resolve({});
  await settle();
  stale.resolve({ entitlement: { subscription: { status: 'active' } } });
  await settle();
  view().value({ balance:0, price:5 }, () => sends++);
  assert.equal(view().children[1].props.unknown, false, 'the older Publish response cannot reopen access');
  assert.equal(sends, 1);
  h.dispose();
});

test('first-visit onboarding paywall opens closably on signed-out and unpaid visits, grants nothing on close, and returns on Create', async () => {
  const { hookHarness } = await import('./helpers/editorRoundHarness.mjs');
  const { hardPaywallState } = await import('../app/veyrnox/_lib/hardPaywall.mjs');
  const storage = new Map();
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k),
  };
  try {
    const calls = [];
    const gatewayFetch = async path => { calls.push(path); return { balance: 0, subscription: null }; };
    const h = hookHarness({ browser: { addEventListener() {}, removeEventListener() {} } });
    const { Plans } = h.load('app/veyrnox/_components/HardPaywallGate.jsx', {
      '../../lib/authClient': { getStoredUserId: () => 'one' },
      '../_lib/gateway': { gatewayFetch },
      '../_lib/hardPaywall.mjs': { hardPaywallState },
      '../_lib/paywallPrompt.mjs': { runPaidPress },
      './HardPaywallFlag': { PaidAction: { Provider: 'provider' } },
    }, ['Plans']);
    const settle = () => new Promise(resolve => setImmediate(resolve));

    // 1. Signed-out first visit sees the closable onboarding paywall; closing marks it seen and sends nothing.
    const signedOutView = () => h.render(Plans, { account: '', onboarding: true, children: 'studio' }).props;
    assert.equal(signedOutView().children[0], 'studio');
    assert.ok(signedOutView().children[1], 'signed-out first visit opens onboarding dialog');
    assert.equal(signedOutView().children[1].props.unknown, false);
    signedOutView().children[1].props.onClose();
    assert.equal(storage.get('vx:onboarding-paywall-seen'), '1');
    assert.deepEqual(signedOutView().children, ['studio', null]);
    assert.deepEqual(calls, [], 'closing onboarding makes zero network calls and grants nothing');
    h.dispose();

    // 2. Signed-in first visit (fresh device, no plan, 0 balance) sees onboarding; closing lets user browse, and Create brings the paywall back.
    storage.clear();
    const h2 = hookHarness({ browser: { addEventListener() {}, removeEventListener() {} } });
    const { Plans: Plans2 } = h2.load('app/veyrnox/_components/HardPaywallGate.jsx', {
      '../../lib/authClient': { getStoredUserId: () => 'one' },
      '../_lib/gateway': { gatewayFetch },
      '../_lib/hardPaywall.mjs': { hardPaywallState },
      '../_lib/paywallPrompt.mjs': { runPaidPress },
      './HardPaywallFlag': { PaidAction: { Provider: 'provider' } },
    }, ['Plans']);
    const signedInView = () => h2.render(Plans2, { account: 'one', onboarding: true, children: 'studio' }).props;
    signedInView();
    await settle();
    assert.ok(signedInView().children[1], 'unpaid signed-in first visit opens onboarding dialog');
    signedInView().children[1].props.onClose();
    assert.equal(storage.get('vx:onboarding-paywall-seen'), '1');
    assert.deepEqual(signedInView().children, ['studio', null]);
    calls.length = 0;
    signedInView().value({ balance: 0, price: 5, kind: 'image' }, () => calls.push('/create'));
    assert.deepEqual(calls, [], 'Create without access never sends');
    assert.ok(signedInView().children[1], 'paywall returns when Create is pressed without access');
    assert.equal(signedInView().children[1].props.kind, 'image');
    h2.dispose();

    // 3. Signed-in funded user on fresh device does NOT see the onboarding paywall.
    storage.clear();
    const h3 = hookHarness({ browser: { addEventListener() {}, removeEventListener() {} } });
    const { Plans: Plans3 } = h3.load('app/veyrnox/_components/HardPaywallGate.jsx', {
      '../../lib/authClient': { getStoredUserId: () => 'funded' },
      '../_lib/gateway': { gatewayFetch: async () => ({ balance: 25, subscription: null }) },
      '../_lib/hardPaywall.mjs': { hardPaywallState },
      '../_lib/paywallPrompt.mjs': { runPaidPress },
      './HardPaywallFlag': { PaidAction: { Provider: 'provider' } },
    }, ['Plans']);
    const fundedView = () => h3.render(Plans3, { account: 'funded', onboarding: true, children: 'studio' }).props;
    fundedView();
    await settle();
    assert.deepEqual(fundedView().children, ['studio', null], 'funded account is not interrupted by onboarding');
    h3.dispose();
  } finally {
    globalThis.localStorage = prevStorage;
  }
});
