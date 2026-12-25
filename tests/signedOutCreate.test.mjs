import { promptCount } from './helpers/promptCount.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGNED_OUT_RETURN_PATH, signedOutModel, signedOutQuote, startSignUp, usesSignedOutCreate } from '../app/veyrnox/_lib/signedOutCreate.mjs';
import { FIRST_RUN_HANDOVER_STORAGE } from '../lib/firstRunHandover.js';
import * as handover from '../lib/firstRunHandover.js';
import * as decisions from '../app/veyrnox/_lib/signedOutCreate.mjs';
import * as landing from '../app/veyrnox/_lib/landingDraft.js';
import * as tokens from '../app/veyrnox/_lib/tokens.js';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';

// ADR-0380 phase 2: a signed-out person sees Create and the price, and signs up at Generate.
const open = search => usesSignedOutCreate({ enabled: true, account: '', search });

test('only a signed-out visitor with the switch on gets the signed-out screen', () => {
  assert.equal(open(''), true);
  assert.equal(usesSignedOutCreate({ enabled: false, account: '', search: '' }), false);
  assert.equal(usesSignedOutCreate({ enabled: true, account: 'alice', search: '' }), false);
});

test('arrivals that carry more than words keep the full studio', () => {
  assert.equal(open('?model=wan&duration=5s&auth=sign_up&utm_source=x&ref=abc'), true);
  for (const key of ['preset', 'template', 'template_id', 'swap', 'recipe', 'continue', 'passport', 'oddlingPhoto', 'anything']) {
    assert.equal(open(`?${key}=1`), false, key);
  }
});

test('a link with any length other than 5s keeps the earlier studio', () => {
  for (const suffix of ['', '&duration=5s']) assert.equal(open(`?model=clip${suffix}`), true);
  for (const duration of ['10s', '8s', '', '5', '05s', '5s&duration=10s', '10s&duration=5s']) {
    assert.equal(open(`?model=clip&duration=${duration}`), false, duration);
  }
});

test('a chosen landing length bypasses signed-out Create without consuming its words', () => {
  const s = screenHarness('clip');
  landing.writeStudioDraft(s.storage, { model: 'clip', prompt: 'Landing words' });
  const before = s.storage.getItem(landing.LANDING_DRAFT_KEY);
  const { Choose } = s.h.load('app/veyrnox/_components/SignedOutCreateGate.js', {
    '../../lib/authClient': { getStoredUserId: () => '', onSessionChange() {} },
    'next/navigation': { useSearchParams: () => new URLSearchParams('model=clip&duration=10s') },
    '../../../lib/publicModelIds.js': { internalModelId: x => x },
    '../_lib/signedOutCreate.mjs': decisions,
    './SignedOutCreate': { SignedOutCreate: 'signed-out' },
  }, ['Choose']);
  assert.equal(s.h.render(Choose, { children: 'full studio' }), 'full studio');
  assert.equal(s.storage.getItem(landing.LANDING_DRAFT_KEY), before);
  s.h.dispose();
});

const models = [
  { id: 'cheap-image', name: 'A', kind: 'image', credits: 2 },
  { id: 'other-image', name: 'B', kind: 'image', credits: 6 },
  { id: 'clip', name: 'C', kind: 'video', credits: 20, durations: [5, 10] },
  { id: 'long-clip', name: 'D', kind: 'video', credits: 30, durations: [8] },
  { id: 'needs-photo', name: 'E', kind: 'image', credits: 1, media: { image: { required: true } } },
  { id: 'tune', name: 'F', kind: 'audio', credits: 3 },
  { id: 'closed', name: 'G', kind: 'image', credits: 1, gated: true },
];

test('the model is the cheapest prompt-only one of the kind, or the one the link names', () => {
  assert.equal(signedOutModel(models, { kind: 'image' }).id, 'cheap-image');
  assert.equal(signedOutModel(models, { kind: 'video' }).id, 'clip');
  assert.equal(signedOutModel(models, { kind: 'image', wanted: 'long-clip' }).id, 'long-clip');
  for (const wanted of ['needs-photo', 'tune', 'closed', 'missing']) assert.equal(signedOutModel(models, { kind: 'image', wanted }), null, wanted);
});

test('the price is the catalog price for the length Create will start on', () => {
  assert.deepEqual(signedOutQuote(models[0]), { credits: 2, seconds: null });
  assert.deepEqual(signedOutQuote(models[2]), { credits: 20, seconds: 5 });
  assert.deepEqual(signedOutQuote(models[3]), { credits: 60, seconds: 8 }); // clipCredits, as the signed-in button does
});

test('Generate stores the words, then asks for sign-up with an internal return path, and submits nothing', () => {
  const values = new Map();
  const storage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
  const events = [];
  const stored = startSignUp({ kind: 'image', modelId: 'cheap-image', prompt: 'A red kite' }, { storage, dispatch: detail => events.push([values.size, detail]) });
  assert.equal(stored, true);
  assert.deepEqual(events, [[1, { mode: 'sign_up', returnTo: SIGNED_OUT_RETURN_PATH }]]);
  assert.equal(SIGNED_OUT_RETURN_PATH, '/app/create');
  assert.equal(JSON.parse(values.get(FIRST_RUN_HANDOVER_STORAGE)).prompt, 'A red kite');
});

test('blocked storage requires acknowledgement before sign-up', () => {
  const events = [];
  const blocked = { setItem() { throw Error(); } };
  assert.equal(startSignUp({ kind: 'image', modelId: 'cheap-image', prompt: 'A red kite' }, { storage: blocked, dispatch: d => events.push(d) }), false);
  assert.equal(events.length, 0);
  assert.equal(startSignUp({ kind: 'image', modelId: 'cheap-image', prompt: 'A red kite' }, { storage: blocked, allowUnstored: true, dispatch: d => events.push(d) }), false);
  assert.equal(events.length, 1);
});

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the screen calls no signed-in API, submits nothing and keeps the words out of analytics and URLs', () => {
  for (const path of ['app/veyrnox/_components/SignedOutCreate.js', 'app/veyrnox/_components/SignedOutCreateGate.js', 'app/veyrnox/_lib/signedOutCreate.mjs']) {
    assert.doesNotMatch(source(path), /gatewayFetch|\/api\/v1|\/generations|idempotency|console\.|router\.push|useRouter/, path);
  }
  assert.match(source('app/veyrnox/_components/SignedOutCreate.js'), /<textarea[^>]*ph-no-capture/s);
});

test('the Create layout wraps the page in the gate, inside the switch', () => {
  assert.match(source('app/veyrnox/app/create/layout.js'), /<FirstRunFlagProvider enabled=\{appRuntimeFlag\('firstRun'\)\}><OneCreateBoxProvider enabled=\{appRuntimeFlag\('oneCreateBox'\)\}><SignedOutCreateGate>\{children\}<\/SignedOutCreateGate><\/OneCreateBoxProvider><\/FirstRunFlagProvider>/);
});

test('the new strings are in every language', async () => {
  const english = (await import('../lib/i18n/messages/app/en/create.mjs')).default;
  for (const locale of ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const messages = (await import(`../lib/i18n/messages/app/${locale}/create.mjs`)).default;
    for (const key of ['app.create.signedOut.next', 'app.create.signedOut.storageBlocked', 'app.create.signedOut.changeModel', 'app.create.signedOut.models', 'app.create.signedOut.fastest']) {
      assert.ok(messages[key] && messages[key] !== english[key], `${locale} ${key}`);
    }
  }
});

function screenHarness(wanted = '') {
  const values = new Map(), events = [], retries = [];
  const storage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
  const browser = { sessionStorage: storage, location: { reload() { throw Error('must retry in place'); } }, dispatchEvent: event => events.push(event) };
  let catalog = { models, live: false, loading: true };
  let handoverStorage;
  const h = hookHarness({ browser });
  const { SignedOutCreate } = h.load('app/veyrnox/_components/SignedOutCreate.js', {
    '../../../components/I18nProvider': { useI18n: () => ({ t: (key, values) => values?.count === undefined ? key : `${key}:${values.count}`, locale: 'en' }) },
    '../../../lib/i18n/translate.mjs': { tOr: (_t, _key, fallback) => fallback, pluralKey: () => 'credits' },
    '../../../lib/i18n/locales.mjs': { localeTag: () => 'en' },
    './PromptCount': promptCount,
    '../../../lib/firstRunHandover.js': { ...handover, deviceStorage: () => handoverStorage ?? handover.deviceStorage() },
    '../_lib/landingDraft': landing,
    '../_lib/starterModels': { CREATE_GOALS: [{ id: 'image' }, { id: 'video' }] },
    '../_lib/signedOutCreate.mjs': decisions,
    '../_lib/chatMedia': { outputDurationLabel: () => '5s' },
    '../_lib/useCatalog': { useCatalog: retry => { retries.push(retry); return catalog; } },
    '../_lib/useOnlineStatus': { useOnlineStatus: () => true },
    './NavBar': { AppNav: 'nav' }, './Main': { Main: 'main' },
    './CreateArtwork': { CreateArtwork: 'artwork' }, './CreateReceipt': { CreateReceipt: 'receipt' },
  });
  return { h, storage, browser, events, retries, catalog: value => { catalog = value; },
    keepHandover: () => { handoverStorage = storage; },
    render: (nextWanted = wanted) => {
      wanted = nextWanted;
      return h.render(SignedOutCreate, { wanted, children: 'full studio' });
    } };
}

function assertShownModel(tree, id) {
  const model = models.find(model => model.id === id);
  const quote = signedOutQuote(model);
  const receipts = nodes(tree).filter(n => n.type === 'receipt');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].props.item, [model.name, quote.seconds && '5s'].filter(Boolean).join(' · '), `show ${id}`);
  assert.equal(receipts[0].props.price, `app.create.cost:${quote.credits}`, `price ${id}`);
  assert.ok(!nodes(tree).some(n => n.type !== 'receipt' && n.props?.children === `app.create.cost:${quote.credits}`), 'the price is shown once');
  assert.match(nodes(tree).find(n => n.type === 'button' && n.props.type === 'submit').props['aria-label'], /generatePaid/);
  assert.equal(nodes(tree).find(n => n.type === 'artwork').props.kind, model.kind);
  assert.equal(nodes(tree).find(n => n.props?.['data-testid'] === `create-goal-${model.kind}`).props['aria-pressed'], true);
}

test('model URL changes without remount update the shown model, price and handover while keeping typed words', () => {
  for (const [from, to, expected] of [
    ['cheap-image', 'other-image', 'other-image'],
    ['other-image', 'clip', 'clip'],
    ['', 'other-image', 'other-image'],
    ['other-image', '', 'cheap-image'],
  ]) {
    const s = screenHarness(from);
    s.keepHandover();
    s.catalog({ models, live: true, loading: false });
    nodes(s.render()).find(n => n.type === 'textarea').props.onChange({ target: { value: 'My own words' } });
    const tree = s.render(to);
    assertShownModel(tree, expected);
    assert.equal(nodes(tree).find(n => n.type === 'textarea').props.value, 'My own words');
    nodes(tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.deepEqual(handover.readFirstRunHandover(s.storage, 'alice'), {
      kind: models.find(model => model.id === expected).kind, modelId: expected, prompt: 'My own words',
    });
    assert.equal(s.events.length, 1);
    s.h.dispose();
  }
});

test('Image and Video choices still override a link until the wanted model changes again', () => {
  const s = screenHarness('other-image');
  s.catalog({ models, live: true, loading: false });
  s.render();
  let tree = s.render('clip');
  assertShownModel(tree, 'clip');
  for (const [kind, id] of [['image', 'cheap-image'], ['video', 'clip']]) {
    nodes(tree).find(n => n.props?.['data-testid'] === `create-goal-${kind}`).props.onClick();
    tree = s.render();
    assertShownModel(tree, id);
    assertShownModel(s.render(), id);
  }
  assertShownModel(s.render('other-image'), 'other-image');
  assertShownModel(s.render('clip'), 'clip');
  s.h.dispose();
});

test('an unsupported model URL falls back without taking its draft and preserves words on return', () => {
  for (const wanted of ['needs-photo', 'tune', 'closed', 'missing']) {
    const s = screenHarness('cheap-image');
    s.catalog({ models, live: true, loading: false });
    nodes(s.render()).find(n => n.type === 'textarea').props.onChange({ target: { value: 'Keep these words' } });
    landing.writeStudioDraft(s.storage, { model: wanted, prompt: 'Landing words' });
    const before = s.storage.getItem(landing.LANDING_DRAFT_KEY);
    assert.equal(s.render(wanted), 'full studio');
    assert.equal(s.storage.getItem(landing.LANDING_DRAFT_KEY), before);
    const tree = s.render('other-image');
    assertShownModel(tree, 'other-image');
    assert.equal(nodes(tree).find(n => n.type === 'textarea').props.value, 'Keep these words');
    s.h.dispose();
  }
});

test('a changed model takes only its matching landing draft after pricing loads and never overwrites typing', () => {
  for (const typed of [null, 'My newer words', '']) {
    const s = screenHarness('cheap-image');
    s.catalog({ models, live: true, loading: false });
    const tree = s.render();
    if (typed !== null) nodes(tree).find(n => n.type === 'textarea').props.onChange({ target: { value: typed } });
    landing.writeStudioDraft(s.storage, { model: 'other-image', prompt: 'New landing words' });
    const before = s.storage.getItem(landing.LANDING_DRAFT_KEY);
    s.catalog({ models, live: false, loading: true });
    s.render('other-image');
    assert.equal(s.storage.getItem(landing.LANDING_DRAFT_KEY), before);
    s.catalog({ models, live: true, loading: false });
    assertShownModel(s.render(), 'other-image');
    assert.equal(nodes(s.render()).find(n => n.type === 'textarea').props.value, typed ?? 'New landing words');
    assert.equal(s.storage.getItem(landing.LANDING_DRAFT_KEY), typed === null ? null : before);
    s.h.dispose();
  }
});

test('a manual kind choice cannot consume landing words for the model still in the URL', () => {
  const s = screenHarness('other-image');
  s.catalog({ models, live: true, loading: false });
  nodes(s.render()).find(n => n.props?.['data-testid'] === 'create-goal-video').props.onClick();
  landing.writeStudioDraft(s.storage, { model: 'other-image', prompt: 'Image words' });
  const before = s.storage.getItem(landing.LANDING_DRAFT_KEY);
  assertShownModel(s.render(), 'clip');
  assert.equal(s.storage.getItem(landing.LANDING_DRAFT_KEY), before);
  s.h.dispose();
});

test('B2: landing words stay untouched until a live supported model is known', () => {
  for (const wanted of ['needs-photo', 'tune', 'closed', 'missing']) {
    const s = screenHarness(wanted);
    landing.writeStudioDraft(s.storage, { model: wanted, prompt: 'Landing words' });
    s.render();
    assert.ok(s.storage.getItem(landing.LANDING_DRAFT_KEY), 'loading must not consume');
    s.catalog({ models, live: true, loading: false });
    assert.equal(s.render(), 'full studio');
    assert.equal(landing.takeStudioDraft(s.storage, wanted).prompt, 'Landing words');
    s.h.dispose();
  }
});

test('B2: a supported landing prompt applies once and never overwrites typing during catalog loading', () => {
  for (const typed of [null, 'My newer words', '']) {
    const s = screenHarness('cheap-image');
    landing.writeStudioDraft(s.storage, { model: 'cheap-image', prompt: 'Landing words' });
    const tree = s.render();
    if (typed !== null) nodes(tree).find(n => n.type === 'textarea').props.onChange({ target: { value: typed } });
    s.catalog({ models, live: true, loading: false });
    s.render();
    assert.equal(nodes(s.render()).find(n => n.type === 'textarea').props.value, typed ?? 'Landing words');
    s.h.dispose();
  }
});

test('B3: the same document keeps the full studio after an account leaves, including remount', () => {
  let user = '';
  const h = hookHarness();
  const { Choose } = h.load('app/veyrnox/_components/SignedOutCreateGate.js', {
    '../../lib/authClient': { getStoredUserId: () => user, onSessionChange() {} },
    'next/navigation': { useSearchParams: () => new URLSearchParams() },
    '../../../lib/publicModelIds.js': { internalModelId: x => x },
    '../_lib/signedOutCreate.mjs': decisions,
    './SignedOutCreate': { SignedOutCreate: 'signed-out' },
  }, ['Choose']);
  assert.equal(h.render(Choose, { children: 'studio' }).type, 'signed-out');
  user = 'alice';
  assert.equal(h.render(Choose, { children: 'studio' }), 'studio');
  h.dispose(); // AccountBoundary discards the subtree, not the module.
  user = '';
  assert.equal(h.render(Choose, { children: 'studio' }), 'studio');
});

test('B4: retry refetches in place while preserving the chosen kind and typed words', () => {
  const s = screenHarness();
  s.catalog({ models, live: false, loading: false });
  let tree = s.render();
  nodes(tree).find(n => n.type === 'textarea').props.onChange({ target: { value: 'My video' } });
  nodes(tree).find(n => n.props?.['data-testid'] === 'create-goal-video').props.onClick();
  tree = s.render();
  const before = s.retries.at(-1);
  nodes(tree).find(n => n.type === 'button' && n.props.children === 'app.hardPaywall.retry').props.onClick();
  s.render();
  assert.equal(s.retries.at(-1), before + 1);
  s.catalog({ models, live: true, loading: false });
  tree = s.render();
  assert.equal(nodes(tree).find(n => n.type === 'textarea').props.value, 'My video');
  assert.equal(nodes(tree).find(n => n.props?.['data-testid'] === 'create-goal-video').props['aria-pressed'], true);
  s.h.dispose();
});

test('B4: useCatalog reruns on retry input and reports loading during the new request', async t => {
  const pending = [];
  t.mock.method(globalThis, 'fetch', () => new Promise(resolve => pending.push(resolve)));
  const h = hookHarness();
  const { useCatalog } = h.load('app/veyrnox/_lib/useCatalog.js', {
    './tokens.js': tokens, '../../../lib/fallbackModelCapabilities.js': { fallbackCapabilitiesFor: () => null },
    './PromptCount': promptCount,
    '../../../lib/publicModelIds.js': { internalModelId: x => x },
  });
  const render = retry => h.render(() => useCatalog(retry));
  render(0);
  pending.shift()({ ok: false, status: 503 });
  await new Promise(setImmediate);
  assert.equal(render(0).loading, false);
  render(1);
  assert.equal(pending.length, 1);
  assert.equal(render(1).loading, true);
  pending.shift()({ ok: true, json: async () => ({ models: [{ id: 'cheap-image', modality: 'image', credits: 2 }] }) });
  await new Promise(setImmediate);
  assert.equal(render(1).live, true);
  h.dispose();
});

test('B5: a throwing localStorage property shows the notice before a second press opens signup', t => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('SecurityError'); } });
  t.after(() => { if (before) Object.defineProperty(globalThis, 'localStorage', before); else delete globalThis.localStorage; });
  const s = screenHarness();
  Object.defineProperty(s.browser, 'localStorage', { get() { throw Error('SecurityError'); } });
  s.catalog({ models, live: true, loading: false });
  nodes(s.render()).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(s.events.length, 0);
  assert.ok(nodes(s.render()).some(n => n.props?.children === 'app.create.signedOut.storageBlocked'));
  nodes(s.render()).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(s.events.length, 1);
  assert.equal(s.events[0].detail.returnTo, '/app/create');
  assert.ok(nodes(s.render()).some(n => n.props?.children === 'app.create.signedOut.storageBlocked'));
  s.h.dispose();
});

for (const change of ['words', 'model', 'words reverted', 'model reverted', 'storage recovers']) {
  test(`a storage notice applies only until words or model change: ${change}`, t => {
    const s = screenHarness('cheap-image');
    t.after(() => s.h.dispose());
    s.keepHandover();
    const setItem = s.storage.setItem;
    s.storage.setItem = () => { throw Error('QuotaExceededError'); };
    s.catalog({ models, live: true, loading: false });
    const submit = () => nodes(s.render()).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
    const type = value => nodes(s.render()).find(n => n.type === 'textarea').props.onChange({ target: { value } });
    type('Original words');
    submit();
    assert.equal(s.events.length, 0);
    assert.ok(nodes(s.render()).some(n => n.props?.children === 'app.create.signedOut.storageBlocked'));
    if (change.startsWith('words')) {
      type('Changed words'); s.render();
      if (change.endsWith('reverted')) type('Original words');
    } else if (change.startsWith('model')) {
      s.render('other-image');
      if (change.endsWith('reverted')) s.render('cheap-image');
    } else s.storage.setItem = setItem;
    submit();
    assert.equal(s.events.length, change === 'storage recovers' ? 1 : 0);
    if (change !== 'storage recovers') {
      assert.ok(nodes(s.render()).some(n => n.props?.children === 'app.create.signedOut.storageBlocked'));
      submit();
      assert.equal(s.events.length, 1);
    } else assert.ok(!nodes(s.render()).some(n => n.props?.children === 'app.create.signedOut.storageBlocked'));
  });
}

// Fastest by default, with the price shown, and a cheaper model one press away (owner rule; mobile try-create parity).
const pick = (tree, id) => nodes(tree).find(n => n.props?.['data-testid'] === id);

test('the switcher lists eligible prompt-only models of the kind, fastest (the default) first', () => {
  const measured = [...models, { id: 'flux-2-pro', name: 'Fast', kind: 'image', credits: 9 }];
  assert.deepEqual(decisions.signedOutCandidates(measured, 'image').map(m => m.id), ['flux-2-pro', 'cheap-image', 'other-image']);
  assert.equal(signedOutModel(measured, { kind: 'image' }).id, 'flux-2-pro');
  assert.deepEqual(decisions.signedOutCandidates(models, 'video').map(m => m.id), ['clip', 'long-clip']);
});

test('the switcher opens, shows each name and price, and switches model without losing the words', () => {
  const s = screenHarness();
  s.keepHandover();
  s.catalog({ models, live: true, loading: false });
  nodes(s.render()).find(n => n.type === 'textarea').props.onChange({ target: { value: 'My own words' } });
  let tree = s.render();
  assertShownModel(tree, 'cheap-image');
  const toggle = pick(tree, 'signed-out-model-change');
  assert.equal(toggle.props['aria-expanded'], false);
  assert.equal(pick(tree, 'signed-out-model-other-image'), undefined);
  toggle.props.onClick();
  tree = s.render();
  assert.equal(pick(tree, 'signed-out-model-change').props['aria-expanded'], true);
  for (const id of ['cheap-image', 'other-image']) {
    const option = pick(tree, `signed-out-model-${id}`);
    assert.equal(option.props['aria-pressed'], id === 'cheap-image');
    const text = nodes(option).map(n => (typeof n.props?.children === 'string' ? n.props.children : '')).join('|');
    assert.match(text, new RegExp(models.find(m => m.id === id).name));
    assert.match(text, new RegExp(`app.create.cost:${signedOutQuote(models.find(m => m.id === id)).credits}`));
  }
  assert.equal(pick(tree, 'signed-out-model-needs-photo'), undefined);
  assert.equal(pick(tree, 'signed-out-model-closed'), undefined);
  pick(tree, 'signed-out-model-other-image').props.onClick();
  tree = s.render();
  assertShownModel(tree, 'other-image');
  assert.equal(pick(tree, 'signed-out-model-change').props['aria-expanded'], false);
  assert.equal(nodes(tree).find(n => n.type === 'textarea').props.value, 'My own words');
  nodes(tree).find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.deepEqual(handover.readFirstRunHandover(s.storage, 'alice'), { kind: 'image', modelId: 'other-image', prompt: 'My own words' });
  assert.equal(s.events.length, 1);
  s.h.dispose();
});

test('switching goals drops the picked model and returns to the fastest one', () => {
  const s = screenHarness();
  s.catalog({ models, live: true, loading: false });
  pick(s.render(), 'signed-out-model-change').props.onClick();
  pick(s.render(), 'signed-out-model-other-image').props.onClick();
  assertShownModel(s.render(), 'other-image');
  pick(s.render(), 'create-goal-video').props.onClick();
  assertShownModel(s.render(), 'clip');
  pick(s.render(), 'signed-out-model-change').props.onClick();
  pick(s.render(), 'signed-out-model-long-clip').props.onClick();
  assertShownModel(s.render(), 'long-clip');
  pick(s.render(), 'create-goal-image').props.onClick();
  assertShownModel(s.render(), 'cheap-image');
  s.h.dispose();
});

test('a deep-linked model is marked in the switcher and the visitor can still pick another', () => {
  const s = screenHarness('other-image');
  s.catalog({ models, live: true, loading: false });
  pick(s.render(), 'signed-out-model-change').props.onClick();
  const tree = s.render();
  assert.equal(pick(tree, 'signed-out-model-other-image').props['aria-pressed'], true);
  pick(tree, 'signed-out-model-cheap-image').props.onClick();
  assertShownModel(s.render(), 'cheap-image');
  assertShownModel(s.render('clip'), 'clip');
  s.h.dispose();
});

test('with one eligible model there is no switcher', () => {
  const s = screenHarness();
  s.catalog({ models: models.filter(m => m.id !== 'other-image'), live: true, loading: false });
  assert.equal(pick(s.render(), 'signed-out-model-change'), undefined);
  s.h.dispose();
});
