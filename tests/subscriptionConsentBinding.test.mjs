// PR-3275 Pass 3. CWE-841: a subscription consent belongs to the account and sign-in session it was given in. A switch
// to another account during a token refresh, or a replay of that consent under another account or a replacement
// session, starts no checkout and hands nobody to Stripe until consent is given again. CWE-367: a start refused for
// changed terms leaves the plans and the change notice on show, so the person can agree again at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { subscriptionHandler, SUBSCRIPTION_CONSENT_VERSION } from '../lib/subscriptions/api.js';
import { apiErrorDetails } from '../app/lib/apiErrorDetails.js';
import * as plans from '../app/veyrnox/_lib/subscriptionPlans.js';
import * as paidOffer from '../app/veyrnox/_lib/paidOffer.mjs';
import * as ui from '../app/veyrnox/_lib/creditSubscriptionUi.js';
import * as locales from '../lib/i18n/locales.mjs';
import * as translate from '../lib/i18n/translate.mjs';
import { messagesFor } from '../lib/i18n/catalogs.mjs';
import appEnglish from '../lib/i18n/messages/app/en.mjs';
import { offerFor, signedIn } from './helpers/creditOfferQuote.mjs';

const require = createRequire(import.meta.url);
const ACCOUNT_A = '2c6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const ACCOUNT_B = '3d6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const SESSION_A = '6a1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const SESSION_REPLACED = '7b1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const ROW = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const STARTER = { id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900, credits: 270 };
const env = () => Object.assign(process.env, { SUBSCRIPTIONS_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_WEBHOOK_SECRET: 'whsec_credit_subscription_test', PUBLIC_HOST: 'https://veyrnox.test', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' });

// ── server: the quote names the account and the sign-in session ─────────────────────────────────────────────────
function startServer() {
  const seen = { starts: 0, pages: 0 };
  const handler = subscriptionHandler({ action: 'start',
    checkout: async () => { seen.pages += 1; return { ok: true, url: 'https://checkout.stripe.com/c/pay/bound' }; },
    rpcCall: async (fn) => {
      if (fn === 'consume_account_read_request') return { ok: true };
      if (fn === 'list_credit_subscription_plans') return [STARTER];
      if (fn === 'start_credit_subscription_at_terms') {
        seen.starts += 1;
        return { ok: true, idempotent: false, status: 'pending', subscription_id: ROW, ...STARTER, plan_id: STARTER.id };
      }
      throw new Error(`unexpected ${fn}`);
    } });
  const send = (offer, auth, session) => handler(new Request('https://veyrnox.test/api/v1/subscriptions/checkout', { method: 'POST',
    headers: { 'content-type': 'application/json', ...signedIn(auth, session) },
    body: JSON.stringify({ plan_id: STARTER.id, idempotency_key: 'bound-consent-key', consent: true, consent_version: SUBSCRIPTION_CONSENT_VERSION, offer }) }));
  return { send, seen };
}

test("A's consent replayed under B or under a replacement session starts nothing until a fresh consent", async () => {
  env();
  const { send, seen } = startServer();
  const consentA = await offerFor(STARTER, { auth: ACCOUNT_A, session: SESSION_A });
  for (const [name, auth, session] of [['account B', ACCOUNT_B, SESSION_A], ['account B, own session', ACCOUNT_B, SESSION_REPLACED],
    ['replacement session', ACCOUNT_A, SESSION_REPLACED], ['no session', ACCOUNT_A, '']]) {
    const res = await send(consentA, auth, session);
    assert.deepEqual([res.status, (await res.json()).error], [409, 'offer_changed'], name);
  }
  assert.deepEqual(seen, { starts: 0, pages: 0 }, 'no checkout row and no Stripe page');
  // A quote shown in the replacement session is a fresh consent there.
  const fresh = await send(await offerFor(STARTER, { auth: ACCOUNT_A, session: SESSION_REPLACED }), ACCOUNT_A, SESSION_REPLACED);
  assert.equal(fresh.status, 200);
  assert.deepEqual(seen, { starts: 1, pages: 1 });
});

// ── gateway: the asking account is read before the token refresh ────────────────────────────────────────────────
function gateway() {
  const source = readFileSync(new URL('../app/veyrnox/_lib/gateway.js', import.meta.url), 'utf8').replace(/^import .*;$/gm, '').replace(/^export /gm, '');
  let session = { access_token: 'token-a', user: { id: ACCOUNT_A } };
  const requests = [];
  const stubs = {
    // The refresh lands on another account: B signed in elsewhere in the browser while A's token was renewed.
    getFreshAccessToken: async () => { session = { access_token: 'token-b', user: { id: ACCOUNT_B } }; return session.access_token; },
    getSession: () => session,
    clearSession: () => { session = null; },
    waitForStepUp: async () => {},
    getSelectedSocialBrand: () => null, setSelectedSocialBrand() {}, assertSocialBrandSnapshot() {},
    captureOperationalError() {}, normaliseGatewayPath: (p) => p, apiErrorDetails,
    window: { dispatchEvent() {}, addEventListener() {} },
    fetch: async (url, init) => { requests.push({ url, init }); return Response.json({ checkout_url: 'https://checkout.stripe.com/c/pay/b' }); },
  };
  const { gatewayFetch } = new Function(...Object.keys(stubs), `${source}\nreturn { gatewayFetch };`)(...Object.values(stubs));
  return { gatewayFetch, requests };
}

test('a token refresh that switches A to B sends nothing', async () => {
  const { gatewayFetch, requests } = gateway();
  await assert.rejects(gatewayFetch('/subscriptions/checkout', { method: 'POST', body: '{}' }),
    (error) => error.name === 'GatewayError' && error.code === 'account_changed' && error.status === 409);
  assert.equal(requests.length, 0);
});

// ── page: Billing driven through its own handlers ───────────────────────────────────────────────────────────────
const t = translate.translator('en', { ...messagesFor('en'), ...appEnglish });
const CATALOG = { plans: [STARTER, { id: 'lite-monthly', billing_interval: 'month', price_usd_cents: 1000, credits: 150 }],
  consent_version: SUBSCRIPTION_CONSENT_VERSION, consent_version_yearly: 'y', trial_days: 0 };

function transpile(file, mocks) {
  const js = ts.transpileModule(readFileSync(file, 'utf8') + (file.endsWith('CreditSubscriptions.js') ? '\nexport { Billing };' : ''),
    { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} };
  new Function('require', 'module', 'exports', js)((id) => mocks[id] ?? require(id), output, output.exports);
  return output.exports;
}

/**
 * Billing with persistent hook slots: its own state and refs survive between calls, so load() and checkout() run as
 * they do on the page. Children are drawn statically. `world` holds the session, the server answers and the hand-offs.
 */
function page(world) {
  const slots = [];
  let index = 0, live = false;
  const hooks = {
    ...React,
    useState: (initial) => {
      if (!live) return [initial, () => {}];
      const slot = slots[index] ??= { value: initial };
      index += 1;
      return [slot.value, (next) => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
    },
    useRef: (current) => {
      if (!live) return { current };
      const slot = slots[index] ??= { current };
      index += 1;
      return slot;
    },
    useCallback: (f) => f, useEffect: () => {},
  };
  const shared = { '../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) } };
  const COMPONENTS = 'app/veyrnox/_components';
  const header = transpile(path.join(COMPONENTS, 'OfferHeader.jsx'), shared);
  const mocks = {
    ...shared, react: hooks,
    '../_lib/subscriptionPlans': plans, '../_lib/paidOffer.mjs': paidOffer,
    '../../../lib/i18n/locales.mjs': locales, '../../../lib/i18n/translate.mjs': translate,
    '../../../lib/i18n/rich': { rich: (_t, key) => key },
    '../_lib/creditSubscriptionUi': { ...ui, canCheckCoolingOffRefund: () => false },
    './VeyCardPeek': { VeyCardPeek: () => null }, './Skeleton': { Bones: () => null },
    './OfferExample': { OfferExample: () => null, useOfferCatalog: () => null },
    './OfferHeader': header,
    './OfferSummary': transpile(path.join(COMPONENTS, 'OfferSummary.jsx'), { ...shared, './OfferHeader': header }),
    '../../lib/authClient': { getSession: () => world.session, onSessionChange: () => () => {} },
    '../_lib/celebrateWin': { celebrateWin() {} },
    '../_lib/gateway': { gatewayFetch: (p, init) => world.gateway(p, init), notifyBalanceChanged() {} },
  };
  for (const id of ['next/link', '../../../components/LegalLink', '../../../components/BindingText']) {
    mocks[id] = { __esModule: true, default: ({ children }) => React.createElement('span', null, children) };
  }
  const { Billing } = transpile(path.join(COMPONENTS, 'CreditSubscriptions.js'), mocks);
  const callbacks = [];
  hooks.useCallback = (f) => { if (live) callbacks.push(f); return f; };
  const draw = () => {
    index = 0; live = true; callbacks.length = 0;
    const tree = Billing({ account: ACCOUNT_A, recovery: null, setRecovery: () => {} });
    live = false;
    return tree;
  };
  const find = (node, match, out = []) => {
    if (Array.isArray(node)) node.forEach((child) => find(child, match, out));
    else if (React.isValidElement(node)) {
      if (match(node)) out.push(node);
      for (const value of Object.values(node.props || {})) find(value, match, out);
    }
    return out;
  };
  return {
    load: async () => { draw(); await callbacks[0](); },
    html: () => renderToStaticMarkup(draw()),
    tick: () => find(draw(), (n) => n.type === 'input' && n.props.type === 'checkbox')[0].props.onChange({ target: { checked: true } }),
    submit: () => find(draw(), (n) => typeof n.props?.onCheckout === 'function')[0].props.onCheckout(),
    ctaDisabled: () => find(draw(), (n) => 'ctaDisabled' in (n.props || {}))[0].props.ctaDisabled,
  };
}

function world({ catalog = CATALOG, own = null } = {}) {
  const w = { session: { user: { id: ACCOUNT_A } }, catalog, own, starts: [], handoffs: [], onStart: null };
  w.gateway = async (p, init) => {
    if (p === '/subscriptions') return { subscription: w.own };
    if (p === '/subscriptions/plans') return { ...w.catalog, quotes: Object.fromEntries(w.catalog.plans.map((x) => [x.id, `quote-${x.price_usd_cents}`])) };
    if (p === '/subscriptions/checkout') { w.starts.push(JSON.parse(init.body)); return w.onStart(); }
    throw new Error(`unexpected ${p}`);
  };
  return w;
}

async function withBrowser(w, run) {
  const realFetch = globalThis.fetch, realWindow = globalThis.window;
  globalThis.fetch = async (url) => (String(url).includes('credit-packs') ? Response.json({ packs: [] }) : Response.json(w.catalog));
  globalThis.window = { location: { assign: (url) => w.handoffs.push(url) }, dispatchEvent() {} };
  try { return await run(); } finally { globalThis.fetch = realFetch; globalThis.window = realWindow; }
}

test('the page sends nothing when B is signed in by the time A presses checkout', async () => {
  const w = world();
  await withBrowser(w, async () => {
    const billing = page(w);
    await billing.load();
    billing.tick();
    assert.equal(billing.ctaDisabled(), false);
    w.session = { user: { id: ACCOUNT_B } };
    await billing.submit();
    assert.deepEqual([w.starts.length, w.handoffs.length], [0, 0]);
    assert.equal(billing.ctaDisabled(), true, "A's tick is gone");
  });
});

test('the page never hands B to a checkout page opened while A was signed in', async () => {
  const w = world();
  w.onStart = () => { w.session = { user: { id: ACCOUNT_B } }; return { checkout_url: 'https://checkout.stripe.com/c/pay/a' }; };
  await withBrowser(w, async () => {
    const billing = page(w);
    await billing.load();
    billing.tick();
    await billing.submit();
    assert.equal(w.starts.length, 1);
    assert.equal(w.handoffs.length, 0, 'no Stripe hand-off');
  });
});

test('a price change between listing and write keeps the plans and the change notice up for an immediate new consent', async () => {
  const w = world();
  w.onStart = () => {
    // The price moved after the plans were read; the row written in between is what the next read returns.
    w.catalog = { ...CATALOG, plans: CATALOG.plans.map((p) => (p.id === STARTER.id ? { ...p, price_usd_cents: 2100 } : p)) };
    w.own = { id: ROW, plan_id: STARTER.id, status: 'pending', price_usd_cents: 2100, credits: 270, checkout_wait_seconds: 7500 };
    throw Object.assign(new Error('offer changed'), { code: 'offer_changed', status: 409, body: { error: 'offer_changed', unpaid_subscription_id: ROW } });
  };
  await withBrowser(w, async () => {
    const billing = page(w);
    await billing.load();
    billing.tick();
    await billing.submit();
    assert.deepEqual([w.starts.length, w.handoffs.length], [1, 0], 'one refused start and no provider hand-off');
    const html = billing.html();
    assert.ok(html.includes(t('app.paywall.offerChanged')), 'the change notice is on show');
    assert.match(html, /role="radiogroup"/, 'the plans are on show, not an unfinished checkout');
    assert.doesNotMatch(html, new RegExp(t('app.credits.subscription.unfinished.title')));
    assert.match(html, /\$21/, 'the new price is the one on show');
    assert.equal(billing.ctaDisabled(), true, 'the old tick does not carry over');
    billing.tick();
    assert.equal(billing.ctaDisabled(), false, 'a new tick can be given at once');
    assert.doesNotMatch(billing.html(), new RegExp(t('app.paywall.offerChanged')), 'the notice clears with the new tick');
  });
});

test('a pending checkout the server did not refuse still holds the plans back', async () => {
  const w = world({ own: { id: ROW, plan_id: STARTER.id, status: 'pending', price_usd_cents: 1900, credits: 270, checkout_wait_seconds: 7500 } });
  await withBrowser(w, async () => {
    const billing = page(w);
    await billing.load();
    const html = billing.html();
    assert.doesNotMatch(html, /role="radiogroup"/, 'an existing attempt that may still be paid is never cleared');
    assert.ok(html.includes(t('app.credits.subscription.unfinished.title')));
  });
});
