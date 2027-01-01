// What the website says about itself: no wrong count, no error where nothing is wrong, no words meant for our own team.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { ENGLISH } from '../lib/i18n/translate.mjs';
import { emptyBrandKit } from '../lib/editorShared.js';

const LOCALE_CODES = LOCALES.map(({ code }) => code);
const catalog = async (locale) => ({ ...ENGLISH, ...CATALOGS[locale], ...await appMessagesFor(locale) });
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

test('the song list on a phone has no number: the songs under it come from the account, not only from this visit', async () => {
  const f = fixture('en', '/app/audio', { messages: await appMessagesFor('en'), moduleMocks: {
    './MusicRecentSongs': { MusicRecentSongs: () => null }, './MusicServerCandidate': { MusicServerCandidate: () => null },
  } });
  const { MusicCreateResults } = f.load('app/veyrnox/_components/music/MusicCreateResults.jsx');
  const html = f.render(React.createElement(MusicCreateResults, { mode: 'simple', generations: [] }));
  assert.match(html, /<button[^>]*aria-controls="music-results"[^>]*>Your songs<\/button>/);
  for (const locale of LOCALE_CODES) assert.doesNotMatch((await catalog(locale))['app.music.suno.yourSongs'], /[{}\d()（）]/, locale);
});

test('an empty tool list says there are no tools yet; only a list that could not be read says it is unavailable', async () => {
  const draw = (locale, live) => {
    const f = fixture(locale, '/app/tools?source=video', { moduleMocks: { '../../_lib/useCatalog': { useCatalog: () => ({ models: [], loading: false, live, reload() {} }) } } });
    return words(f.render(React.createElement(f.load('app/veyrnox/app/tools/ToolsDirectory.js').ToolsDirectory, { source: 'video' })));
  };
  assert.match(draw('en', true), /There are no tools for this yet\./);
  assert.doesNotMatch(draw('en', true), /unavailable|Try again|Retry/i);
  assert.match(draw('en', false), /The tool list is unavailable right now/);
  for (const locale of LOCALE_CODES) {
    const { 'tools.none': none, 'tools.empty': empty } = await catalog(locale);
    assert.ok(none.includes('{studio}') && none !== empty, locale);
    if (locale !== 'en') assert.notEqual(none, ENGLISH['tools.none'], locale);
  }
});

test('Refresh prices keeps the choice of Yearly', async () => {
  // The real components with a small hook store for each, so a press and the next draw are the real ones.
  const stores = { section: [], plans: [] };
  let slots; let at;
  const hooks = { ...React, useEffect() {}, useId: () => 'plans',
    useState(initial) { const mine = slots; const i = at++; if (!(i in mine)) mine[i] = initial; return [mine[i], (next) => { mine[i] = next; }]; },
    useRef() { return slots[at++] ??= { current: true }; } };
  const plans = ['month', 'year'].map((interval) => ({ id: `plus-${interval}ly`, billing_interval: interval, price_usd_cents: 1900, credits: 1000 }));
  const f = fixture('en', '/pricing', { moduleMocks: { react: hooks,
    '../../../components/I18nProvider': { useI18n: () => ({ t: (key) => key, locale: 'en' }) },
    '../_lib/subscriptionPlans': { saleablePlans: (list) => list, isRecommendedPlan() {}, isRecommendedTier() {}, defaultCadence: () => 'year', linkedPlanId: () => '', selectionAfterRead: (id) => id, subscriptionSavingPercent() {}, yearlySaving() {}, ownedSubscriptionInterval() {} } } });
  const { CreditSubscriptionOffer, Plans } = f.load('app/veyrnox/_components/CreditSubscriptions.js');
  const find = (node, match) => Array.isArray(node) ? node.map((each) => find(each, match)).find(Boolean)
    : node?.props ? (match(node) ? node : find(node.props.children, match)) : undefined;
  const draw = (store, component, props) => { slots = stores[store]; at = 0; return component(props); };
  const shown = () => find(draw('section', CreditSubscriptionOffer), (node) => node.type === Plans)?.props;
  const refresh = () => find(draw('section', CreditSubscriptionOffer), (node) => node.type === 'button').props.onClick();
  const before = globalThis.fetch;
  globalThis.fetch = async (url) => Response.json(url.includes('packs') ? { packs: [] } : { plans, trial_days: 0 });
  try {
    draw('section', CreditSubscriptionOffer);
    stores.section[0] = { phase: 'open', catalog: { plans }, packs: [] };
    // The press on Yearly, inside the plans.
    find(draw('plans', Plans, shown()), (node) => node.type === 'label' && node.key === 'year').props.children[0].props.onChange();
    const reading = refresh();
    assert.equal(shown(), undefined, 'the plans leave the page while prices are read');
    await reading;
    // The plans come back as new: they start from what the section hands them.
    stores.plans = [];
    const yearly = find(draw('plans', Plans, shown()), (node) => node.type === 'label' && node.key === 'year');
    assert.equal(yearly.props.children[0].props.checked, true);
  } finally { globalThis.fetch = before; }
});

test('the Brand kit page offers no button that can never work there, and no words of our own', async () => {
  const messages = await appMessagesFor('en');
  const resource = { data: { kit: emptyBrandKit(), version: 1, canEdit: true } };
  const f = fixture('en', '/app/brand-kit', { messages, moduleMocks: {
    './useEditorResource': { useEditorResource: () => resource }, './BrandAssetPicker': { BrandAssetPicker: () => null },
  } });
  const { BrandKitPanel } = f.load('app/veyrnox/_components/editor/BrandKitPanel.js');
  const draw = (props) => f.render(React.createElement(BrandKitPanel, { project: { workspaceId: 'workspace' }, ...props }));
  const save = messages['app.editor.brand.saveStyle'];
  assert.ok(!draw({}).includes(save) && !draw({}).includes(messages['app.editor.brand.styleName']));
  assert.ok(draw({ apply() {}, item: { text: 'Hello' } }).includes(save), 'the editor keeps it');
  for (const key of ['failed', 'browse', 'empty', 'latest']) assert.doesNotMatch(messages[`app.editor.brandAssets.${key}`], /inspected|workspace|rollout|gate|asset/i, key);
});

test('Performance and Faceless Reel speak to the customer, in every language', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../app/veyrnox/app/performance/PerformanceStudioClient.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /clean-room|competitor|preview flag|first slice/i);
  const f = fixture('en', '/app/performance', { messages: await appMessagesFor('en'), expose: { 'app/veyrnox/app/performance/PerformanceStudioClient.js': ['PreviewGate'] } });
  const html = words(f.render(React.createElement(f.load('app/veyrnox/app/performance/PerformanceStudioClient.js').PreviewGate)));
  assert.match(html, /Performance Studio is an early preview\./);
  assert.match(html, /You see the price before anything is created\./);
  const english = await catalog('en');
  const keys = [...['badge', 'title', 'body', 'start', 'models'].map((key) => `app.performance.preview.${key}`), 'app.facelessReel.contractTitle', 'app.facelessReel.contract'];
  for (const key of keys) assert.doesNotMatch(english[key], /contract|clean-room|flag|ledger|MMAudio/i, key);
  for (const locale of LOCALE_CODES.filter((code) => code !== 'en')) {
    const own = await catalog(locale);
    for (const key of keys) assert.ok(own[key] && own[key] !== english[key], `${locale} ${key}`);
  }
});
