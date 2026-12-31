// ADR-0380 phase 7: Home, Create, Music, Editor, Library, with everything else under More.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as nav from '../app/veyrnox/_lib/studioNavigation.js';
import { NAV_CATEGORIES, navHref } from '../app/veyrnox/_lib/tokens.js';
import * as toolIcons from '../app/veyrnox/_lib/toolIcons.mjs';
import { PHOSPHOR } from '../app/veyrnox/_components/phosphorIcons.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import site from '../lib/i18n/messages/en.mjs';
import { appRuntimeFlag } from '../lib/appRuntime.js';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { visibleHubStudios } from '../app/veyrnox/_lib/audioStudios.mjs';

const { WEB_MENU_TOOL_KEY_SET } = toolIcons;
const en = await appMessagesFor('en');
const t = Object.assign((key, vars = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (slot, name) => vars[name] ?? slot), { label: (name) => site[`label.${name}`] ?? name });
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
// Written from main at 69f17b779, before this phase: what every menu showed for each flag combination.
const OFF = JSON.parse(read('tests/fixtures/studioMenusOff.json'));
const flagsFor = (i) => ({ projects: !!(i & 1), publish: !!(i & 2), editor: !!(i & 4) });
const combos = [...Array(8).keys()].map((i) => [i, flagsFor(i)]);
const all = flagsFor(7);

test('off: Canvas is added and every earlier sidebar, phone-menu and active row stays unchanged', () => {
  for (const [i, f] of combos) {
    const sidebar = nav.studioSidebarSections(t, f);
    assert.equal(sidebar.flatMap(section => section.items).filter(item => item.href === '/app/canvas').length, 1);
    assert.deepEqual(sidebar.map((s) => ({ id: s.id, label: s.label, items: s.items.filter(x => x.href !== '/app/canvas').map((x) => [x.key, x.href, x.label, x.icon, x.hint ?? null]) })), OFF[i].sidebar);
    assert.deepEqual(nav.studioMenuItems(t, f).filter(x => x.href !== '/app/canvas').map((x) => [x.href, x.label]), OFF[i].menu);
    assert.deepEqual(nav.studioActiveCandidates(f).filter(x => x.href !== '/app/canvas').map((x) => [x.key, x.href]), OFF[i].active);
  }
});

test('off: NavBar asks the original functions and the original active rule', () => {
  const src = read('app/veyrnox/_components/NavBar.js');
  assert.match(src, /sharedNav \? sharedActiveKey\(active, pathname, activeCandidates\) : active \?\? activeStudioDestination\(pathname, activeCandidates\)/);
  assert.match(src, /sharedNav \? sharedSidebarSections\(t, flags\) : studioSidebarSections\(t, flags\)/);
  assert.match(src, /sharedNav \? sharedMenuItems\(t, flags, APP_BROWSE_CATEGORIES\) : /);
});

test('on: the main list is Create, Music, Editor, Library after Home, and the rest is More', () => {
  const [main, more] = nav.sharedSidebarSections(t, all);
  assert.deepEqual(main.items.map((x) => [x.label, x.href]), [
    ['Create', '/app/create'], ['Tools', '/app/tools'], ['Music', '/app/audio'], ['Editor', '/app/editor'], ['Library', '/app/library'],
  ]);
  assert.equal(main.fixed, true, 'the main list has no heading, so it cannot be collapsed');
  assert.deepEqual(more.items.map((x) => x.key), ['canvas', 'publish', 'features', 'smartCut', 'cinema', 'templates', 'brandKit', 'credits', 'chat']);
  assert.equal(more.label, 'More');
  assert.ok(!['tools', 'assets'].includes(more.id), 'a saved collapse of the old groups cannot hide anything here');
});

test('on: every destination either menu has today is still there, in every flag combination', () => {
  for (const [i, f] of combos) {
    const side = new Set(['/app', ...nav.sharedSidebarSections(t, f).flatMap((s) => s.items.map((x) => x.href))]);
    for (const row of OFF[i].sidebar.flatMap((s) => s.items)) assert.ok(side.has(row[1]), `sidebar ${i} keeps ${row[1]}`);
    assert.equal(side.size, 2 + OFF[i].sidebar.flatMap((s) => s.items).length, 'Canvas is the only added destination and nothing is repeated');
    const browse = NAV_CATEGORIES.filter((item) => !item.href.startsWith('/app/') && !item.studioHref);
    const menu = nav.sharedMenuItems(t, f, browse).map((x) => x.href);
    for (const [href] of OFF[i].menu) assert.ok(menu.includes(href), `menu ${i} keeps ${href}`);
    for (const { href } of browse) assert.ok(menu.includes(href), `menu ${i} keeps ${href}`);
    assert.equal(new Set(menu).size, menu.length, 'no destination is listed twice');
  }
});

test('on: the flags still gate the same rows', () => {
  const keys = (f) => nav.sharedSidebarSections(t, f).flatMap((s) => s.items.map((x) => x.key));
  for (const [flag, key] of [['editor', 'editor'], ['publish', 'publish'], ['projects', 'brandKit']]) {
    assert.ok(keys(all).includes(key));
    assert.ok(!keys({ ...all, [flag]: false }).includes(key));
  }
});

test('on: the phone menu is in the same order, Home first, with named groups', () => {
  const items = nav.sharedMenuItems(t, all, []);
  assert.deepEqual(items.slice(0, 6).map((x) => x.label), ['Home', 'Create', 'Tools', 'Music', 'Editor', 'Library']);
  assert.deepEqual([...new Set(items.map((x) => x.group))], ['Studio', 'More']);
});

test('on: both editors are named, with a description each', () => {
  const rows = nav.sharedSidebarSections(t, all).flatMap((s) => s.items);
  assert.deepEqual(rows.filter((x) => ['editor', 'smartCut'].includes(x.key)).map((x) => [x.label, x.hint]),
    [['Editor', 'Full timeline editor'], ['Smart Cut', 'Pick clips, it cuts pauses and ums']]);
});

test('on: every Music page lights Music, whatever the page passes', () => {
  const candidates = nav.studioActiveCandidates(all);
  for (const [active, path] of [['music', '/app/music/create'], ['create', '/app/text-to-speech'], ['performance', '/app/dialogue'],
    ['performance', '/app/performance'], [undefined, '/app/lip-sync'], ['audio', '/app/audio'], ['music', '/veyrnox/app/music/videos/x']]) {
    assert.equal(nav.sharedActiveKey(active, path, candidates), 'audio', path);
  }
  for (const [active, path, key] of [['explore', '/app', 'explore'], ['library', '/app/library', 'library'], ['create', '/app/faceless-reel', 'create'],
    [undefined, '/app/publish/calendar', 'publish'], [undefined, '/app/admin', null]]) {
    assert.equal(nav.sharedActiveKey(active, path, candidates), key, path);
  }
});

test('the switch is the sharedNav runtime key alone: first run neither turns it on nor needs it', () => {
  const env = (o) => ({ APP_RUNTIME_FLAGS: JSON.stringify(o) });
  assert.equal(appRuntimeFlag('sharedNav', env({ firstRun: true })), false);
  assert.equal(appRuntimeFlag('firstRun', env({ sharedNav: true })), false);
  assert.equal(appRuntimeFlag('sharedNav', env({ sharedNav: 'true' })), false);
  assert.match(read('app/veyrnox/layout.js'), /<SharedNavProvider enabled=\{appRuntimeFlag\('sharedNav'\)\} music=\{musicUiEnabled\(\)\} refer=\{referralProgramOpen\(\) \? REFERRAL_PROGRAM_TERMS\.steps\.at\(-1\)\.percent : 0\}>/);
  assert.doesNotMatch(read('wrangler.jsonc'), /sharedNav/, 'this phase turns nothing on');
});

test('the hub drops every Music page card only with the switch on and Music off', () => {
  const studios = ['studio', 'music', 'sounds', 'speech', 'dub'].map((id) => ({ id, modelIds: [id] }));
  const models = studios.map(({ id }) => ({ id }));
  const ids = (nav_) => visibleHubStudios(studios, models, true, nav_).map((s) => s.id);
  assert.deepEqual(ids({ enabled: false, music: false }), ['studio', 'music', 'sounds', 'speech', 'dub']);
  assert.deepEqual(ids({ enabled: true, music: true }), ['studio', 'music', 'sounds', 'speech', 'dub']);
  assert.deepEqual(ids({ enabled: true, music: false }), ['speech', 'dub']);
});

test('every locale has the new words, and none is left in English', async () => {
  for (const locale of ['es', 'zh', 'hi', 'ar', 'fr', 'pt', 'ru', 'ja', 'de', 'ko']) {
    const m = await appMessagesFor(locale);
    for (const key of ['app.nav.side.more', 'app.nav.editor', 'app.nav.musicHint', 'app.audio.empty', 'app.audio.song.title']) {
      assert.ok(m[key]?.trim(), `${locale} ${key}`);
      if (!['app.nav.editor', 'app.audio.song.title'].includes(key)) assert.notEqual(m[key], en[key], `${locale} ${key}`);
    }
  }
});

test('the assistant still knows the hub by its own name, not by a helper\u2019s heading', async () => {
  const { AUTO_PRODUCT_INVENTORY } = await import('../lib/generatedProductInventory.js');
  const hub = AUTO_PRODUCT_INVENTORY.find((entry) => entry.route === '/app/audio');
  assert.equal(hub.title, 'Audio');
  assert.ok(hub.headings.includes('Music'), 'and by the name it has with the switch on');
});

// The real components, rendered with the switch on and off.
const require = createRequire(import.meta.url);
function load(path, mocks) {
  const js = ts.transpileModule(read(path), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} };
  new Function('require', 'module', 'exports', js)((id) => mocks[id] ?? (id.startsWith('.') ? new Proxy({}, { get: (_, k) => (k === '__esModule' ? true : () => null) }) : require(id)), output, output.exports);
  return output.exports;
}
const { IconCard } = load('app/veyrnox/_components/Icon.js', { './phosphorIcons.mjs': { PHOSPHOR } });
// MobileMenu opened, with useState answering true for `open` only.
function renderMenu(props) {
  let calls = 0;
  const { MobileMenu } = load('app/veyrnox/_components/MobileMenu.js', {
    react: { ...React, useState: (initial) => React.useState(calls++ === 0 ? true : initial) },
    'next/link': { __esModule: true, default: ({ href, children, ...p }) => React.createElement('a', { href, ...p }, children) },
    'next/navigation': { usePathname: () => '/app/library' },
    './Icon': { Icon: ({ name }) => React.createElement('i', { 'data-icon': name }), IconCard },
    './ToolIcon': { ToolIcon: ({ name }) => React.createElement('i', { 'data-tool': name }) },
    './OddlingsPublicFlag': { useOddlingsPublic: () => true },
    '../_lib/tokens': { navHref, SUPPORT_EMAIL: 'support@example.test' },
    '../_lib/feedbackLinks.mjs': { feedbackLinks: () => [] },
    '../_lib/toolIcons.mjs': toolIcons,
    '../../../lib/i18n/localeCookie.mjs': { isAppLocalePath: () => true },
    '../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en', href: (h) => h }) },
  });
  return renderToStaticMarkup(React.createElement(MobileMenu, props));
}
function renderNav(value, pathname = '/app/music/create', active = 'music', bar = 'AppNav') {
  const flag = load('app/veyrnox/_components/FirstRunFlag.js', {});
  let menu;
  const { [bar]: Bar } = load('app/veyrnox/_components/NavBar.js', {
    'next/link': { __esModule: true, default: ({ href, children, ...p }) => React.createElement('a', { href, ...p }, children) },
    'next/navigation': { usePathname: () => pathname },
    './FirstRunFlag': flag,
    './Icon': { Icon: () => null, IconCard },
    './ProjectsFlag': { useProjectsEnabled: () => true }, './PublishFlag': { usePublishEnabled: () => true }, './EditorFlag': { useEditorEnabled: () => true },
    './MobileMenu': { MobileMenu: (props) => { menu = props; return null; } },
    '../_lib/tokens': { NAV_CATEGORIES, PRIMARY_NAV_CATEGORIES: [] },
    '../_lib/studioNavigation': nav,
    '../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en', href: (h) => h }) },
    '../../../lib/i18n/locales.mjs': { localeTag: () => 'en-US' }, '../../../lib/i18n/translate.mjs': { pluralKey: () => 'app.nav.asset.other' },
    '../_lib/gateway': { gatewayFetch: async () => ({}), GatewayError: class extends Error {} },
    '../../lib/authClient': { getStoredSession: () => null, onSessionChange: () => () => {} }, '../_lib/account': { accountLabel: () => null },
  });
  const html = renderToStaticMarkup(React.createElement(flag.SharedNavProvider, value, React.createElement(Bar, { active })));
  const aside = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
  return { aside, menu, hrefs: [...aside.matchAll(/<a href="([^"]+)"/g)].map((m) => m[1]).slice(1), current: [...aside.matchAll(/<a href="([^"]+)"[^>]*aria-current="page"/g)].map((m) => m[1]) };
}

test('rendered on: one heading, More; Music is current on a Music page; the phone menu is grouped', () => {
  const { aside, menu, hrefs, current } = renderNav({ enabled: true, music: true });
  assert.deepEqual(hrefs, ['/app', '/app/create', '/app/tools', '/app/audio', '/app/editor', '/app/library', '/app/canvas', '/app/publish', '/app/features', '/app/library#smart-cut',
    '/social-cinema', '/app/templates', '/app/brand-kit', '/app/credits', '/app/chat']);
  assert.deepEqual([...aside.matchAll(/aria-controls="vx-side-(\w+)"/g)].map((m) => m[1]), ['more']);
  assert.deepEqual(current, ['/app/audio']);
  assert.equal(menu.grouped, true);
  assert.equal(menu.activeHref, '/app/audio');
  assert.notEqual(menu.navLabel, menu.items[0].group, 'the menu and its first group do not share a name');
});

test('rendered off: the old sidebar groups in the old order, and a phone menu under headings', () => {
  for (const value of [{ enabled: false, music: true }, { enabled: 'true', music: true }, {}]) {
    const { aside, menu, hrefs, current } = renderNav(value);
    assert.deepEqual(hrefs.filter(href => href !== '/app/canvas'), ['/app', ...OFF[7].sidebar.flatMap((s) => s.items.map((x) => x[1]))]);
    assert.ok(hrefs.includes('/app/canvas'));
    assert.deepEqual([...aside.matchAll(/aria-controls="vx-side-(\w+)"/g)].map((m) => m[1]), ['tools', 'assets']);
    assert.deepEqual(current, []);
    assert.equal(menu.sharedNav, false);
    // The same rows in the same order; only the first one is renamed, to match the sidebar and the phone app.
    const [first, ...rest] = OFF[7].menu;
    assert.deepEqual(menu.items.filter(x => x.href !== '/app/canvas').slice(0, OFF[7].menu.length).map((x) => [x.href, t.label(x.label)]), [[first[0], 'Home'], ...rest]);
  }
});

const BROWSE = NAV_CATEGORIES.filter((item) => !item.href.startsWith('/app/') && !item.studioHref);

test('off: the phone menu names no destination twice, and keeps a public page whose studio row is switched off', () => {
  for (const [i, f] of combos) {
    const items = nav.studioPhoneMenu(t, f, BROWSE);
    const names = items.map((x) => t.label(x.label));
    assert.equal(new Set(names).size, names.length, `menu ${i} repeats a name: ${names}`);
    assert.equal(new Set(items.map((x) => x.href)).size, items.length);
    assert.equal(items.some((x) => x.href === '/publish'), !f.publish);
    for (const [href] of OFF[i].menu) assert.ok(items.some((x) => x.href === href), `menu ${i} keeps ${href}`);
    for (const href of ['/models', '/editors', '/pricing', '/guides', '/benchmark', '/mcp', '/developers', '/#faq']) assert.ok(items.some((x) => x.href === href), `menu ${i} keeps ${href}`);
  }
});

test('off: the phone menu starts with Home on its own, then your pages under Assets and the public site under Browse', () => {
  const items = nav.studioPhoneMenu(t, all, BROWSE);
  assert.deepEqual([...new Set(items.map((x) => x.group))], [undefined, 'Studio', 'Assets', 'Browse']);
  assert.deepEqual(items.filter((x) => !x.group).map((x) => x.href), ['/app']);
  assert.deepEqual(items.filter((x) => x.group === 'Assets').map((x) => x.key), ['library', 'brandKit', 'credits', 'chat', 'templates']);
  assert.deepEqual(items.filter((x) => x.group === 'Browse').map((x) => x.href), ['/models', '/editors', '/pricing', '/guides', '/benchmark', '/mcp', '/developers', '/#faq']);
});

test('off: a studio row without a key hides none of the public pages', () => {
  const publicPages = () => nav.studioPhoneMenu(t, all, BROWSE).filter((x) => x.group === 'Browse').map((x) => x.href);
  const before = publicPages();
  nav.STUDIO_DESTINATIONS.push({ section: 'tools', href: '/app/keyless', labelKey: 'label.Tools', icon: 'tools' });
  try {
    assert.deepEqual(publicPages(), before);
  } finally {
    nav.STUDIO_DESTINATIONS.pop();
  }
});

test('every phone menu row has an icon, with the switch on or off', () => {
  for (const enabled of [true, false]) {
    for (const path of ['/app/library', '/app/music/create']) {
      const { menu } = renderNav({ enabled, music: true }, path);
      assert.equal(menu.grouped, true);
      for (const item of menu.items) assert.ok(PHOSPHOR[item.glyph], `${item.href} has no icon (${item.glyph})`);
    }
  }
});

test('on the creation pages Home stays first and Video and Image sit in its group', () => {
  for (const enabled of [true, false]) {
    const { menu } = renderNav({ enabled, music: true }, '/app/create', 'create');
    assert.deepEqual(menu.items.slice(0, 3).map((x) => x.href), ['/app', '/app?studio=video', '/app?studio=image']);
    assert.equal(new Set(menu.items.slice(0, 3).map((x) => x.group)).size, 1);
  }
});

test('the open phone menu draws the headings, a glyph on every row and no repeated name', () => {
  const { menu } = renderNav({ enabled: false, music: true }, '/app/library', 'library');
  const html = renderMenu(menu);
  assert.deepEqual([...html.matchAll(/data-menu-group="([^"]*)"/g)].map((m) => m[1]), ['', 'Assets', 'Browse']);
  const rows = [...html.matchAll(/data-menu-row="[^"]*"[\s\S]*?<\/a>/g)].map((m) => m[0]);
  assert.equal(rows.length, menu.items.filter((x) => !WEB_MENU_TOOL_KEY_SET.has(x.key)).length);
  for (const row of rows) assert.match(row, /<i data-icon="\w+"/);
});

test('the public site menu keeps its rows and headings and draws a different icon on every row', () => {
  const { menu } = renderNav({}, '/pricing', undefined, 'MarketingNav');
  assert.deepEqual(menu.items.map(({ href, label, group, studioHref }) => ({ href, label, group, studioHref })),
    NAV_CATEGORIES.map(({ href, label, group, studioHref }) => ({ href, label, group, studioHref })));
  const html = renderMenu(menu);
  assert.deepEqual([...html.matchAll(/data-menu-group="([^"]*)"/g)].map((m) => m[1]), ['Discover', 'Product', 'Learn', 'Build']);
  const rows = [...html.matchAll(/data-menu-row="([^"]*)"[\s\S]*?<\/a>/g)];
  assert.equal(rows.length, new Set(NAV_CATEGORIES.map((x) => x.href)).size);
  const icons = rows.map(([row, href]) => [href, row.match(/<i data-icon="(\w+)"/)?.[1]]);
  for (const [href, icon] of icons) assert.ok(PHOSPHOR[icon], `${href} has no icon`);
  assert.equal(new Set(icons.map(([, icon]) => icon)).size, icons.length, `an icon is used twice: ${icons}`);
});

test('a page listed in both phone menus has the same icon in each', () => {
  const site = new Map(renderNav({}, '/pricing', undefined, 'MarketingNav').menu.items.map((x) => [x.href, x.glyph]));
  const studio = renderNav({ enabled: false, music: true }, '/app/library', 'library').menu.items.filter((x) => site.has(x.href));
  assert.ok(studio.length > 8);
  for (const { href, glyph } of studio) assert.equal(site.get(href), glyph, href);
});

test('Refer & Earn: one card in the sidebar and one in the phone menu, only while the programme is open', () => {
  for (const enabled of [true, false]) {
    const { aside, menu } = renderNav({ enabled, music: true, refer: 15 });
    const cards = [...aside.matchAll(/<a href="([^"]+)"[^>]*data-refer-card[^>]*>(.*?)<\/a>/g)];
    assert.deepEqual(cards.map((m) => m[1]), ['/app/account#refer']);
    assert.match(cards[0][2], /Refer &amp; Earn/);
    assert.match(cards[0][2], /Earn up to 15% in Credits/);
    const phone = renderMenu(menu);
    assert.equal(phone.match(/data-refer-card/g).length, 1);
    assert.match(phone, /href="\/app\/account#refer"[^>]*data-refer-card/);
    assert.match(phone, /Earn up to 15% in Credits/);
  }
  for (const refer of [0, undefined, '15']) {
    const { aside, menu } = renderNav({ enabled: true, music: true, refer });
    assert.doesNotMatch(aside, /data-refer-card/);
    assert.equal(menu.refer, null);
    assert.doesNotMatch(renderMenu(menu), /data-refer-card/);
  }
});
