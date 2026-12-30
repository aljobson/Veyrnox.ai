import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { resolveI18nSource } from '../scripts/lib/vey-knowledge-i18n.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REFERRAL_KEY, REFERRAL_TTL_MS, rememberReferral, recallReferral, forgetReferral, attachIsFinal } from '../app/veyrnox/_lib/referralCapture.js';

const CODE = '2345679ABC';
const memory = (seed = {}) => {
    const data = { ...seed };
    return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } };
};
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('rememberReferral keeps a good code, upper-cased, and returns the address without it', () => {
    const store = memory();
    const seen = rememberReferral(store, `?utm_source=x&ref=${CODE.toLowerCase()}&a=1`, 1000);
    assert.deepEqual(seen, { code: CODE, search: 'utm_source=x&a=1' });
    assert.deepEqual(JSON.parse(store.data[REFERRAL_KEY]), { code: CODE, at: 1000 });
});

test('rememberReferral stores nothing for a missing or malformed ref, but still tidies the address', () => {
    for (const bad of ['?ref=', '?ref=short', '?ref=IIIIIIIIII', '?ref=2345679AB1']) {
        const store = memory();
        assert.deepEqual(rememberReferral(store, bad, 1000), { code: null, search: '' }, bad);
        assert.equal(store.getItem(REFERRAL_KEY), null);
    }
    const store = memory();
    assert.equal(rememberReferral(store, '?a=1', 1000), null);
    assert.equal(rememberReferral(store, '', 1000), null);
    assert.equal(store.getItem(REFERRAL_KEY), null);
});

test('rememberReferral survives storage that refuses to write', () => {
    const blocked = { setItem() { throw new Error('blocked'); }, getItem() { return null; }, removeItem() {} };
    assert.deepEqual(rememberReferral(blocked, `?ref=${CODE}`, 1), { code: CODE, search: '' });
});

test('recallReferral returns a fresh code, and removes an expired, future-dated or broken record', () => {
    const at = 1_000_000;
    assert.equal(recallReferral(memory({ [REFERRAL_KEY]: JSON.stringify({ code: CODE, at }) }), at + REFERRAL_TTL_MS), CODE);
    for (const raw of [
        JSON.stringify({ code: CODE, at }), // expired below
        JSON.stringify({ code: 'nope', at }), '{', 'null', '[]', JSON.stringify({ code: CODE }), JSON.stringify({ code: CODE, at: 'x' }),
    ]) {
        const store = memory({ [REFERRAL_KEY]: raw });
        const now = raw.includes('"at":1000000') ? at + REFERRAL_TTL_MS + 1 : at;
        assert.equal(recallReferral(store, now), null, raw);
        assert.equal(store.getItem(REFERRAL_KEY), null, `removed: ${raw}`);
    }
    const future = memory({ [REFERRAL_KEY]: JSON.stringify({ code: CODE, at: at + 10 * REFERRAL_TTL_MS }) });
    assert.equal(recallReferral(future, at), null);
    assert.equal(recallReferral(memory(), at), null);
});

test('forgetReferral removes the record and tolerates blocked storage', () => {
    const store = memory({ [REFERRAL_KEY]: '{}' });
    forgetReferral(store);
    assert.equal(store.getItem(REFERRAL_KEY), null);
    forgetReferral({ removeItem() { throw new Error('blocked'); } });
});

test('attachIsFinal: an answer about the code or account is final; sign-in, limits, outages and an unprovisioned account are retried', () => {
    for (const [status, code] of [[404, 'not_found'], [400, 'invalid_code'], [400, 'self_referral'], [409, 'not_new'], [409, 'already_attached']]) assert.equal(attachIsFinal({ status, code }), true, `${status} ${code}`);
    for (const e of [{ status: 409, code: 'user_not_provisioned' }, { status: 401 }, { status: 429 }, { status: 502 }, { status: 503 }, { status: undefined }, new Error('network'), null]) assert.equal(attachIsFinal(e), false, JSON.stringify(e));
});

test('the disclosure cannot drift from the storage: the notice, the privacy policy, the Terms and the refund policy all say it', () => {
    const chrome = read('../app/veyrnox/_components/SiteChrome.js');
    assert.match(chrome, /<ReferralBridge \/>/);
    assert.match(chrome, /t\('chrome.storageBody'\)/);
    assert.match(read('../lib/i18n/messages/en.mjs'), /referral code for up to three days/);
    const privacy = read('../lib/i18n/messages/legal/en/privacy.mjs');
    assert.match(privacy, /referral link[\s\S]{0,80}local storage for up to three days/);
    assert.match(privacy, /"Referrals"/);
    assert.match(read('../lib/i18n/messages/legal/en/terms.mjs'), /Referral rewards:[\s\S]{0,200}a share of the credits they receive/);
    assert.match(read('../lib/i18n/messages/legal/en/refund.mjs'), /reverses any referral reward/);
    assert.equal(REFERRAL_TTL_MS, 3 * 24 * 60 * 60 * 1000, 'three days, as the copy says');
});

test('the panel promises Credits only, never money, and the account page mounts it', () => {
    const panel = resolveI18nSource(read('../app/veyrnox/_components/ReferralPanel.js'));
    assert.match(panel, /Nothing is paid out as money/);
    assert.doesNotMatch(panel, /\bwallet\b|\bfunds\b|withdraw|payout|earnings/i);
    assert.match(read('../app/veyrnox/app/account/page.js'), /<ReferralPanel \/>/);
});

test('/app/account#refer jumps to the panel once it has loaded and stays on it while the page grows, and never moves a reader who has scrolled', async () => {
    const saved = globalThis.window;
    const LANDING = 80;
    for (const [hash, startY, moves] of [['#refer', 0, true], ['#refer', 300, false], ['#passkeys', 0, false], ['', 0, false]]) {
        const where = `${hash || 'no hash'} at ${startY}`;
        let info = null; let panelTop = 1966; let scrollY = startY; let resized = () => {}; const jumps = []; const effects = [];
        const target = { getBoundingClientRect: () => ({ top: panelTop - scrollY }), scrollIntoView: (options) => { jumps.push(options); scrollY = panelTop - LANDING; } };
        const hooks = { ...React, useState: () => [info, (value) => { info = value; }], useRef: () => ({ current: target }), useEffect: (run) => { effects.push(run); } };
        globalThis.window = {
            location: { origin: 'https://v.test', hash }, innerHeight: 900, get scrollY() { return scrollY; },
            document: { body: {}, documentElement: {}, getElementById: () => target }, getComputedStyle: () => ({ scrollPaddingTop: `${LANDING}px` }),
            ResizeObserver: class { constructor(run) { resized = run; } observe() {} disconnect() { resized = () => {}; } },
            addEventListener() {}, removeEventListener() {}, setTimeout: () => 1, clearTimeout() {},
        };
        try {
            const { ReferralPanel } = fixture('en', '/app/account', { moduleMocks: { react: hooks, '../../../components/I18nProvider': { useI18n: () => ({ t: Object.assign((key) => key, { messages: {} }), locale: 'en' }) }, '../_lib/gateway': { gatewayFetch: async () => ({ enabled: true, code: 'ABCDEFGHJK' }) } } }).load('app/veyrnox/_components/ReferralPanel.js');
            assert.equal(ReferralPanel(), null);
            effects.splice(0).forEach((run) => run());
            assert.equal(jumps.length, 0, 'nothing to go to before the panel exists');
            await new Promise((done) => { setImmediate(done); });
            assert.ok(ReferralPanel());
            effects.at(-1)();
            assert.equal(scrollY, moves ? 1966 - LANDING : startY, where);
            panelTop += 600; resized();
            assert.equal(scrollY, moves ? 2566 - LANDING : startY, `${where}, after the sections above load`);
            assert.ok(jumps.every((options) => options.behavior === 'instant'), 'a smooth glide is cut short while the page loads');
        } finally { globalThis.window = saved; }
    }
});

test('the panel links to the page that explains the rules only while the rewards run and the page is open', async () => {
    const saved = globalThis.window;
    const terms = { percent: 15, months: 12 };
    const hrefs = (node) => (Array.isArray(node) ? node.flatMap(hrefs) : node?.props ? [node.props.href, ...hrefs(node.props.children)].filter(Boolean) : []);
    for (const [program, guide, shown] of [[terms, true, ['/referral-program']], [terms, false, []], [null, true, []], [terms, undefined, []]]) {
        let info = null; const effects = [];
        const hooks = { ...React, useState: () => [info, (value) => { info = value; }], useRef: () => ({ current: null }), useEffect: (run) => { effects.push(run); } };
        globalThis.window = { location: { origin: 'https://v.test', hash: '' }, scrollY: 0 };
        try {
            const { ReferralPanel } = fixture('en', '/app/account', { moduleMocks: { react: hooks, '../../../components/I18nProvider': { useI18n: () => ({ t: Object.assign((key) => key, { messages: {} }), locale: 'en' }) }, '../_lib/gateway': { gatewayFetch: async () => ({ enabled: true, code: 'ABCDEFGHJK', program, guide }) } } }).load('app/veyrnox/_components/ReferralPanel.js');
            ReferralPanel(); effects.splice(0).forEach((run) => run());
            await new Promise((done) => { setImmediate(done); });
            assert.deepEqual(hrefs(ReferralPanel()), shown, JSON.stringify({ program, guide }));
        } finally { globalThis.window = saved; }
    }
});

test('the storage notice is re-prompted once when it gains an item: the acknowledgement value is versioned, not the old "ack"', () => {
  const chrome = read('../app/veyrnox/_components/SiteChrome.js');
  assert.match(chrome, /const NOTICE_ACK = 'ack-2026-10-referral'/);
  assert.match(chrome, /getItem\(NOTICE_KEY\) !== NOTICE_ACK/);
  assert.match(chrome, /setItem\(NOTICE_KEY, NOTICE_ACK\)/);
  assert.doesNotMatch(chrome, /!== 'ack'/, 'an old "ack" no longer counts as having seen the referral wording');
});
