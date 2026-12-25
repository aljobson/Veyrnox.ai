import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { createElement } from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { translator, pluralKey } from '../lib/i18n/translate.mjs';
import wins from '../lib/i18n/messages/app/en/wins.mjs';
import * as EDITOR_TIMELINE from '../app/veyrnox/_lib/editorTimeline.mjs';
import * as EDITOR_HISTORY from '../app/veyrnox/_lib/editorHistory.mjs';
import * as EDITOR_RENDER from '../app/veyrnox/_lib/editorRender.mjs';
import * as charts from '../app/veyrnox/_lib/winsCharts.mjs';

const t = translator('en', { ...wins, 'label.Create': 'Create', 'publishWins.title': 'Publishing wins', 'publishWins.chartSummary': '{count} posts published in the last {days} days.' });
const i18n = { useI18n: () => ({ t, locale: 'en' }) };
const creations = { total: 12, by_type: { image: 7, video: 3, audio: 2, other: 0 } };
const period = { creations, video_seconds: 13, credits_used: 30, posts: 1, views: null };
const winsData = { ok: true, week: { ...period, creations: { total: 1, by_type: { image: 1, video: 0, audio: 0, other: 0 } } }, all: period, milestones: [] };
const Link = { __esModule: true, default: ({ children, ...props }) => createElement('a', props, children) };

/** Loads a JSX module. With `fill`, an import that is not stubbed becomes a set of components that render nothing. */
function load(source, stubs, fill = false) {
    const code = ts.transpileModule(readFileSync(source, 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
    const exports = {};
    const blank = new Proxy({ __esModule: true }, { get: (target, key) => key === '__esModule' ? true : () => null });
    new Function('require', 'exports', code)(name => {
        assert.ok(fill || name in stubs, name);
        return stubs[name] ?? blank;
    }, exports);
    return exports;
}
const chart = (react = React) => load('app/veyrnox/_components/WinsMixChart.jsx', {
    react, 'react/jsx-runtime': jsx, 'next/link': Link, '../../../components/I18nProvider': i18n, '../_lib/winsCharts.mjs': charts,
});
const panel = read => load('app/veyrnox/_components/WinsMixPanel.jsx', {
    react: React, 'react/jsx-runtime': jsx, 'next/link': Link, '../../../components/I18nProvider': i18n,
    '../_lib/yourWins': { useYourWins: read }, './WinsMixChart': chart(),
});
const publishingPanel = read => load('app/veyrnox/_components/PublishingWinsPanel.jsx', {
    react: React, 'react/jsx-runtime': jsx, 'next/link': Link, '../../../components/I18nProvider': i18n,
    '../../../lib/i18n/locales.mjs': { localeTag: locale => locale }, '../_lib/yourWins': { useYourWins: read },
    '../app/publish/NetworkLogo': { __esModule: true, default: ({ network }) => createElement('i', null, network) },
});
const html = (type, props) => renderToStaticMarkup(createElement(type, props));

test('the mix keeps the fixed order, hides an empty Other and never rounds a part up to the whole', () => {
    const mix = charts.winsMix(creations);
    assert.deepEqual(mix.parts.map(p => [p.key, p.count]), [['image', 7], ['video', 3], ['audio', 2]]);
    assert.equal(mix.valid, true);
    assert.deepEqual(charts.winsMix({ total: 1, by_type: { image: 0, video: 0, audio: 0, other: 1 } }).parts.map(p => p.key), ['image', 'video', 'audio', 'other']);
    assert.equal(charts.shareLabel(7, 12, 'en'), '58.3%');
    assert.equal(charts.shareLabel(1, 400, 'en'), '<1%');
    assert.equal(charts.shareLabel(99999, 100000, 'en'), '99.9%');
    assert.equal(charts.shareLabel(5, 5, 'en'), '100%');
    assert.equal(charts.shareLabel(0, 5, 'en'), '0%');
});
test('counts that do not add up or are not whole numbers give no breakdown', () => {
    for (const bad of [{ total: 13, by_type: creations.by_type }, { total: 1, by_type: { image: 1.5, video: -0.5, audio: 0, other: 0 } }, { total: 1, by_type: { image: '1', video: 0, audio: 0, other: 0 } }, { total: 12 }, undefined])
        assert.equal(charts.winsMix(bad).valid, false);
});
test('the ring starts at 12 o’clock, draws only positive parts and uses one full ring for a single type', () => {
    const arcs = charts.mixArcs(charts.winsMix(creations).parts, 12);
    assert.deepEqual(arcs.map(a => a.key), ['image', 'video', 'audio']);
    assert.match(arcs[0].d, /^M 9[23](\.\d+)? 15/);
    assert.match(arcs[0].d, /A 77 77 0 1 1/, 'more than half uses the large arc');
    const one = charts.mixArcs(charts.winsMix({ total: 4, by_type: { image: 4, video: 0, audio: 0, other: 0 } }).parts, 4);
    assert.deepEqual(one, [{ key: 'image', d: null }]);
    assert.ok(charts.mixArcs([{ key: 'image', count: 1 }, { key: 'video', count: 100000 }], 100001).every(a => !/NaN/.test(a.d)));
});
test('the chart shows each type with its exact figure and share, readable without the drawing', () => {
    const out = html(chart().WinsMixChart, { creations, period: 'All time' });
    for (const text of ['Images', 'Videos', 'Voice and music', '>7<', '>3<', '>2<', '58.3%', '25%', '16.7%', '>12<', 'Creations']) assert.ok(out.includes(text), text);
    assert.match(out, /<svg[^>]*aria-hidden="true"/);
    assert.equal(out.match(/<button/g).length, 3);
    assert.match(out, /role="group" aria-label="Creations by type"/);
    assert.doesNotMatch(out, /Other|\bMake\b/);
});

/** Calls the component with stored state, so a test can press and hover without a browser. */
function drive(props) {
    const slots = []; let at = 0;
    const react = { ...React, useId: () => ':r1:', useState: initial => { const i = at++; if (!(i in slots)) slots[i] = initial; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v; }]; } };
    const { WinsMixChart } = chart(react);
    const tree = () => { at = 0; return WinsMixChart(props); };
    const find = (node, match) => {
        if (Array.isArray(node)) return node.flatMap(child => find(child, match));
        if (!node?.props) return [];
        return [...(match(node) ? [node] : []), ...find(node.props.children, match)];
    };
    return {
        row: key => find(tree(), n => n.type === 'button' && n.props['data-mix'] === key)[0].props,
        slice: key => find(tree(), n => n.type === 'g' && n.props['data-slice'] === key)[0].props,
        root: () => tree().props,
        detail: () => renderToStaticMarkup(find(tree(), n => n.props['data-testid'] === 'wins-mix-detail')[0]),
        status: () => renderToStaticMarkup(find(tree(), n => n.props.role === 'status')[0]),
    };
}
test('hover, focus and tap show the exact figure; tap keeps it and Escape clears it', () => {
    const ui = drive({ creations, period: 'All time' });
    const images = /Images · 7 of 12 · 58\.3% · All time/, videos = /Videos · 3 of 12 · 25% · All time/;
    assert.doesNotMatch(ui.detail(), /of 12/);
    ui.slice('image').onPointerEnter(); assert.match(ui.detail(), images); assert.doesNotMatch(ui.status(), images, 'hover is not announced');
    ui.slice('image').onPointerLeave(); assert.doesNotMatch(ui.detail(), /of 12/);
    ui.row('video').onFocus(); assert.match(ui.detail(), videos); ui.row('video').onBlur();
    ui.slice('image').onClick(); assert.match(ui.detail(), images); assert.match(ui.status(), images); assert.equal(ui.row('image')['aria-pressed'], true);
    ui.row('video').onClick(); assert.match(ui.detail(), videos); assert.equal(ui.row('image')['aria-pressed'], false);
    ui.root().onKeyDown({ key: 'Escape' }); assert.doesNotMatch(ui.detail(), /of 12/); assert.equal(ui.row('video')['aria-pressed'], false);
    ui.row('video').onClick(); ui.row('video').onClick(); assert.equal(ui.row('video')['aria-pressed'], false);
});
test('an empty period says so and offers Create; a broken breakdown keeps the counts and drops the shares', () => {
    const none = { total: 0, by_type: { image: 0, video: 0, audio: 0, other: 0 } };
    const empty = html(chart().WinsMixChart, { creations: none, period: 'This week' });
    assert.match(empty, />0</); assert.match(empty, /No finished creations in this period yet/);
    assert.match(empty, /<a href="\/app\/create"[^>]*>Create<\/a>/); assert.doesNotMatch(empty, /<button|%|\bMake\b/);
    const broken = html(chart().WinsMixChart, { creations: { ...creations, total: 13 }, period: 'All time' });
    assert.match(broken, /Breakdown unavailable/); assert.match(broken, />13</); assert.match(broken, />7</); assert.doesNotMatch(broken, /<button|%/);
});
test('a missing or partial total shows the loaded counts and says so, never a zero', () => {
    const six = { image: 6, video: 4, audio: 0, other: 0 };
    for (const total of [undefined, null, 0, 4, '10']) {
        const out = html(chart().WinsMixChart, { creations: { total, by_type: six }, period: 'All time' });
        assert.match(out, /Total unavailable/, String(total)); assert.match(out, />6</); assert.match(out, />4</);
        assert.doesNotMatch(out, /text-3xl|Breakdown unavailable|No finished creations|<button|%/, String(total));
    }
    const partial = html(chart().WinsMixChart, { creations: { total: 0, by_type: { image: 6, video: 4 } }, period: 'All time' });
    assert.match(partial, /Total unavailable/); assert.match(partial, />6</); assert.match(partial, /Breakdown unavailable/); assert.doesNotMatch(partial, /text-3xl/);
    for (const creations of [undefined, { total: 0 }, { total: 0, by_type: { image: 0 } }]) {
        const out = html(chart().WinsMixChart, { creations, period: 'All time' });
        assert.match(out, /Total unavailable/); assert.doesNotMatch(out, /text-3xl|No finished creations/, 'a zero nobody confirmed is not shown');
    }
});
test('the shared panel reads the detail figures, shows all time and stays hidden without data', () => {
    const asked = [];
    const { WinsMixPanel } = panel(options => { asked.push(options); return { data: winsData }; });
    const out = html(WinsMixPanel);
    assert.deepEqual(asked, [{ detail: true }]);
    assert.match(out, /Your wins/); assert.match(out, /All time/); assert.match(out, />12</); assert.match(out, /href="\/app\/account\/wins"/);
    assert.equal(html(panel(() => ({ data: null })).WinsMixPanel), '');
});

const real = { react: React, 'react/jsx-runtime': jsx, 'next/link': Link, '../../../../components/I18nProvider': i18n, '../../_components/WinsMixPanel': panel(() => ({ data: winsData })), '../../_components/PublishingWinsPanel': publishingPanel(() => ({ data: winsData })), '../../_components/Main': { Main: ({ children }) => createElement('main', null, children) } };
for (const [name, enabled] of [['multitrack', true], ['simple', false]]) test(`the ${name} editor shows the Wins chart`, () => {
    const marker = { MultitrackWorkspace: ({ idlePanel }) => createElement('i', null, 'workspace', idlePanel) };
    const { default: Page } = load('app/veyrnox/app/editor/page.js', { ...real, '../../_components/editor/MultitrackFlag': { useMultitrackEnabled: () => enabled }, '../../_components/editor/MultitrackWorkspace': marker,
        ...(enabled ? {} : { '../../_lib/editorTimeline.mjs': EDITOR_TIMELINE, '../../_lib/editorHistory.mjs': EDITOR_HISTORY, '../../_lib/editorRender.mjs': EDITOR_RENDER, '../../../../lib/i18n/translate.mjs': { tOr: (_t, _key, fallback) => fallback }, '../../../../lib/i18n/locales.mjs': { localeTag: l => l } }) }, true);
    const out = html(Page);
    assert.match(out, /data-testid="wins-mix"/); assert.match(out, /58\.3%/);
    if (enabled) assert.match(out, /<i>workspace.*data-testid="wins-mix".*<\/i>/s, 'the full-screen editor covers the page, so the chart sits inside it');
});
test('the full editor keeps the chart in its side panel while no clip is selected', async () => {
    const { fixture } = await import('./helpers/publicSiteRender.mjs');
    const { appMessagesFor } = await import('../lib/i18n/appMessages.mjs');
    const f = fixture('en', '/app/editor', { messages: await appMessagesFor('en'), signedIn: true });
    const { MultitrackWorkspace } = f.load('app/veyrnox/_components/editor/MultitrackWorkspace.js');
    const out = f.render(createElement(MultitrackWorkspace, { onCredits() {}, idlePanel: createElement('b', null, 'wins here') }));
    assert.match(out, /<aside aria-label="Inspector"(?:(?!<\/aside>).)*<b>wins here<\/b>/s);
});
test('the publish screen shows publishing Wins after the publishing tools', () => {
    const source = load('app/veyrnox/app/publish/page.js', { ...real, '../../../lib/socialConnectClient': { NETWORKS: [], CATALOGUE_NETWORKS: [] }, '../../../../lib/i18n/translate.mjs': { tOr: (_t, _key, fallback) => fallback } }, true);
    const out = html(source.default);
    assert.match(out, /data-testid="publishing-wins"/); assert.match(out, /Publishing wins/);
    assert.ok(out.indexOf('app.publish.signIn') < out.indexOf('publishing-wins'));
});
test('the Wins page draws the chosen period with the same chart', () => {
    const asked = [];
    const { default: Page } = load('app/veyrnox/app/account/wins/page.js', {
        react: React, 'react/jsx-runtime': jsx, '../../../../../components/I18nProvider': i18n, '../../../../../lib/i18n/translate.mjs': { pluralKey },
        '../../../_components/NavBar': { AppNav: () => null }, '../../../_components/Main': real['../../_components/Main'],
        '../../../_components/YourWinsCelebration': { YourWinsCelebration: () => null }, '../../../_components/WinsMixChart': chart(),
        '../../../_components/wins/WinsHero': { WinsHero: ({ value, period }) => createElement('i', null, `hero ${period} ${value.creations.total}`) }, '../../../_components/wins/WinsHighlights': { WinsHighlights: () => null },
        '../../../_components/wins/WinsTimeline': { WinsTimeline: () => null }, '../../../_components/wins/WinsModels': { WinsModels: () => null }, '../../../_components/wins/WinsPanels': { WinsEditing: () => null, WinsSocial: () => null },
        '../../../_components/recap/RecapLink': { RecapLink: () => null },
        '../../../_lib/yourWins': { useYourWins: options => { asked.push(options); return { owner: 'a', data: winsData, loading: false }; } },
    });
    const out = html(Page);
    assert.deepEqual(asked, [{ detail: true }]);
    assert.match(out, /hero All time 12/); assert.match(out, />12</); assert.match(out, /58\.3%/);
});
test('every language has the new chart words and none is left in English', async () => {
    const keys = ['wins.mix', 'wins.mixDetail', 'wins.mixHint', 'wins.mixEmpty', 'wins.mixUnavailable', 'wins.totalUnavailable'];
    for (const locale of ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
        const { default: copy } = await import(`../lib/i18n/messages/app/${locale}/wins.mjs`);
        for (const key of keys) { assert.ok(copy[key], `${locale} ${key}`); assert.notEqual(copy[key], wins[key], `${locale} ${key}`); }
        for (const slot of ['{count}', '{total}', '{share}']) assert.ok(copy['wins.mixDetail'].includes(slot), `${locale} ${slot}`);
    }
});
