// ADR-0407: the recap's switch, route, words and share image. The figures themselves are proved in scripts/test-user-recap.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createElement } from 'react';
import { cleanTimeZone, finishedPeriod, recapAllowed, recapProjection, recapSwitchedOff } from '../lib/recap.js';
import { publicProductInventory } from '../lib/productKnowledge.js';
import { translator } from '../lib/i18n/translate.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { recapCards, periodName } from '../app/veyrnox/_lib/recapCards.mjs';
import { APP_NAME, IMAGE_WIDTH, SAFE_BOTTOM, SAFE_TOP, drawRecapImage, fitText, imageLayout, wrapLines } from '../app/veyrnox/_lib/recapImage.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
const { POST } = await import('../app/api/v1/recap/route.js');
const wins = await import('../app/api/v1/wins/route.js');

const LOCALES = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
const auth = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
const flag = recap => ({ APP_RUNTIME_FLAGS: JSON.stringify(recap === undefined ? {} : { recap }) });
const FIGURES = { total: 107, favourite: { kind: 'video', count: 69 }, best: { kind: 'day', count: 14, date: '2026-11-17' }, type: 'night_owl' };
const PERIOD = { start: '2026-11-01', end: '2026-12-01' };
const request = (body = { time_zone: 'Europe/London' }, id = auth) => new Request('https://v.test/api/v1/recap', { method: 'POST', headers: id ? { 'x-veyrnox-auth-id': id } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) });

async function setup(recap, fn) {
    const saved = { ...process.env }, fetch = globalThis.fetch, log = console.error, calls = [], logs = [];
    const replies = { users: [{ is_admin: true }], consume_account_read_request: { ok: true }, build_user_recap: { ok: true, status: 'ready', figures: FIGURES } };
    Object.assign(process.env, { ...flag(recap), SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service', ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true', YOUR_WINS_ENABLED: 'true' });
    console.error = (...args) => logs.push(args.join(' '));
    globalThis.fetch = async (url, init) => {
        const name = new URL(url).pathname.split('/').at(-1);
        calls.push({ name, url: String(url), body: init?.body ? JSON.parse(init.body) : null });
        if (replies[name] instanceof Error) throw replies[name];
        return Response.json(replies[name]);
    };
    try { await fn({ calls, logs, replies }); } finally {
        globalThis.fetch = fetch; console.error = log;
        for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
        Object.assign(process.env, saved);
    }
}
const answer = async (...args) => { const r = await POST(request(...args)); assert.equal(r.headers.get('Cache-Control'), 'no-store'); return [r.status, await r.json()]; };

test('the switch: off by default, "owner" is administrators only, true is everyone', async () => {
    for (const value of [undefined, false, 'true', 'Owner', 1, null, {}]) assert.equal(recapSwitchedOff(flag(value)), true, String(value));
    const never = async () => { throw new Error('no read is needed'); };
    assert.equal(await recapAllowed(auth, {}, { env: flag(), read: never }), false);
    assert.equal(await recapAllowed(auth, {}, { env: flag(true), read: never }), true);
    for (const [rows, expected] of [[[{ is_admin: true }], true], [[{ is_admin: false }], false], [[{ is_admin: 'true' }], false], [[], false], [null, false]]) {
        assert.equal(await recapAllowed(auth, {}, { env: flag('owner'), read: async () => rows }), expected);
    }
});
test('nobody gets in signed out, while it is off, or without being an administrator; the figures are never read', async () => {
    for (const id of [null, '', 'nope']) assert.equal((await answer(undefined, id))[0], 401);
    await setup(undefined, async ({ calls }) => { assert.deepEqual(await answer(), [404, { error: 'not_found' }]); assert.equal(calls.length, 0); });
    await setup('owner', async ({ calls, replies }) => {
        replies.users = [{ is_admin: false }];
        assert.deepEqual(await answer(), [404, { error: 'not_found' }]);
        assert.ok(!calls.some(c => c.name === 'build_user_recap'));
    });
});
test('the account is the verified one; an id in the body or address changes nothing', () => setup('owner', async ({ calls }) => {
    const [status, body] = await answer({ time_zone: 'Europe/London', user_id: other, p_auth_id: other, auth_id: other, start: '2020-01-01', p_start: '2020-01-01' });
    assert.equal(status, 200); assert.equal(body.status, 'ready'); assert.deepEqual(body.figures, FIGURES);
    const call = calls.find(c => c.name === 'build_user_recap').body;
    assert.deepEqual(Object.keys(call).sort(), ['p_auth_id', 'p_end', 'p_start', 'p_time_zone']);
    assert.equal(call.p_auth_id, auth); assert.notEqual(call.p_start, '2020-01-01');
    assert.ok(!JSON.stringify(calls).includes(other));
}));
test('bad input and failures are typed, and nothing upstream is shown or logged', () => setup(true, async ({ replies, logs }) => {
    for (const [body, error] of [['{', 'body_invalid'], ['null', 'body_invalid'], [{}, 'invalid_time_zone'], [{ time_zone: 'Mars/Olympus' }, 'invalid_time_zone'], [{ time_zone: 5 }, 'invalid_time_zone']]) assert.deepEqual(await answer(body), [400, { error }]);
    for (const [reply, status, error] of [[{ ok: false, code: 'ACCOUNT_UNAVAILABLE' }, 403, 'account_unavailable'], [{ ok: false, code: 'INVALID_TIME_ZONE' }, 400, 'invalid_time_zone'], [{ ok: false, code: 'secret' }, 502, 'recap_unavailable'], [new Error('secret'), 502, 'recap_unavailable']]) {
        replies.build_user_recap = reply; assert.deepEqual(await answer(), [status, { error }]);
    }
    replies.build_user_recap = { ok: true, status: 'not_enough', secret: 1 };
    const [, early] = await answer(); assert.deepEqual(Object.keys(early), ['ok', 'status', 'period']);
    replies.consume_account_read_request = { ok: false, code: 'RATE_LIMITED', retry_after_seconds: 9 };
    assert.equal((await answer())[0], 429);
    assert.ok(logs.every(line => line === '[recap] request failed'));
}));
test('Your wins says whether to offer it, only on the detail view, and survives a failed check', async () => {
    const zero = { creations: { total: 0, by_type: { image: 0, video: 0, audio: 0, other: 0 } }, video_seconds: 0, credits_used: 0, posts: 0, views: null };
    const read = async view => (await wins.GET(new Request(`https://v.test/api/v1/wins${view}`, { headers: { 'x-veyrnox-auth-id': auth } }))).json();
    for (const [value, admin, expected] of [[undefined, true, undefined], ['owner', true, true], ['owner', false, undefined], [true, false, true]]) await setup(value, async ({ replies, calls }) => {
        replies.read_your_wins = replies.read_your_wins_detail = { ok: true, week_start: 'x', week: zero, all: zero, streak: null, milestones: [] };
        replies.users = [{ is_admin: admin }];
        const body = await read('?view=detail');
        assert.equal(body.ok, true); assert.equal(body.recap, expected);
        assert.equal(calls.some(c => c.name === 'users'), value === 'owner', 'no extra read unless the switch needs one');
        assert.ok(!('recap' in await read('')));
        replies.users = new Error('down');
        if (value === 'owner') { const again = await read('?view=detail'); assert.equal(again.ok, true); assert.ok(!('recap' in again)); }
    });
});
test('the period is the last finished month where the person is, and the whole year in January', () => {
    const at = (iso, zone) => finishedPeriod(new Date(iso), zone);
    assert.deepEqual(at('2026-12-25T12:00:00Z', 'Europe/London'), { start: '2026-11-01', end: '2026-12-01' });
    assert.deepEqual(at('2027-01-01T00:30:00Z', 'Europe/London'), { start: '2026-01-01', end: '2027-01-01' });
    assert.deepEqual(at('2027-01-01T00:30:00Z', 'America/New_York'), { start: '2026-11-01', end: '2026-12-01' }, 'still December there');
    assert.deepEqual(at('2026-12-31T11:30:00Z', 'Pacific/Auckland'), { start: '2026-01-01', end: '2027-01-01' }, 'already January there');
    assert.deepEqual(at('2027-02-10T12:00:00Z', 'UTC'), { start: '2027-01-01', end: '2027-02-01' });
    for (const zone of ['UTC', 'Asia/Kolkata', 'America/Argentina/Buenos_Aires']) assert.equal(cleanTimeZone(zone), zone);
    for (const zone of [undefined, null, '', '+05:30', 'Nowhere/Here', 'x'.repeat(65), {}]) assert.equal(cleanTimeZone(zone), null);
});
test('the projection passes documented figures only and drops what it does not understand', () => {
    assert.deepEqual(recapProjection({ ...FIGURES, email: 'x', best: { ...FIGURES.best, prompt: 'x' } }), FIGURES);
    assert.deepEqual(recapProjection({ total: 0, favourite: { kind: 'other', count: 3 }, best: { kind: 'day', count: 2, date: 'x' }, type: 'loser' }), { total: null, favourite: null, best: null, type: null });
    assert.deepEqual(recapProjection(null), { total: null, favourite: null, best: null, type: null });
});

const TYPES = ['night_owl', 'early_bird', 'weekender', 'regular', 'all_rounder', 'specialist'];
const everyRecap = [...['image', 'video', 'audio', 'tie'].flatMap(kind => [{ kind: 'run', count: 31 }, { kind: 'day', count: 12345, date: '2026-09-23' }].map(best => ({ favourite: { kind, count: 12345 }, best, type: 'regular' }))), ...TYPES.map(type => ({ favourite: null, best: null, type }))]
    .map(figures => ({ period: { start: '2026-09-01', end: '2026-10-01' }, figures: { total: 123456, ...figures } }));
const words = async locale => ({ t: translator(locale, await appMessagesFor(locale)), locale });

test('a missing figure means no card, never a zero', async () => {
    const say = await words('en');
    assert.deepEqual(recapCards({ period: PERIOD, figures: FIGURES }, say).map(c => [c.key, c.figure, c.headline, c.line]), [
        ['favourite', '69', 'Video was my go-to', 'Out of 107 in all'], ['best', '14', 'My biggest day of creating', 'November 17, 2026'], ['type', null, 'The Night Owl', 'A lot of my creating happens late at night.']]);
    assert.deepEqual(recapCards({ period: PERIOD, figures: { ...FIGURES, best: null, favourite: null } }, say).map(c => c.key), ['type']);
    for (const empty of [null, {}, { period: PERIOD, status: 'not_enough' }]) assert.deepEqual(recapCards(empty, say), []);
    assert.equal(periodName(PERIOD, 'en'), 'November 2026');
    assert.equal(periodName({ start: '2026-01-01', end: '2027-01-01' }, 'en'), '2026');
});
test('every language has its own words, and headlines stay at eight words or fewer in English', async () => {
    const en = (await import('../lib/i18n/messages/app/en/recap.mjs')).default;
    for (const locale of LOCALES) {
        const copy = (await import(`../lib/i18n/messages/app/${locale}/recap.mjs`)).default;
        assert.deepEqual(Object.keys(copy), Object.keys(en), locale);
        for (const [key, text] of Object.entries(copy)) {
            assert.deepEqual(text.match(/\{\w+\}/g), en[key].match(/\{\w+\}/g), `${locale} ${key}`);
            if (locale !== 'en') assert.notEqual(text, en[key], `${locale} ${key}`);
        }
        for (const recap of everyRecap) for (const card of recapCards(recap, await words(locale))) assert.doesNotMatch(`${card.headline}${card.line}${card.period}`, /recap\.|undefined|NaN|\{/, locale);
    }
    for (const recap of everyRecap) for (const card of recapCards(recap, await words('en'))) assert.ok(card.headline.split(' ').length <= 8, card.headline);
});
test('on the picture every line stays inside the safe area and the width, in every language', async () => {
    // Wider than the real font, so passing here leaves room.
    const measureAt = (weight, px, value) => [...value].reduce((sum, ch) => sum + (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 1.02 : 0.66) * px, 0);
    for (const locale of LOCALES) for (const recap of everyRecap) for (const card of recapCards(recap, await words(locale))) {
        const lines = imageLayout(card, { measureAt, locale });
        assert.equal(lines.at(-1).text, APP_NAME);
        for (const [i, line] of lines.entries()) {
            const where = `${locale} ${card.key} "${line.text}"`;
            assert.ok(measureAt(line.weight, line.size, line.text) <= IMAGE_WIDTH - 192, `too wide: ${where}`);
            assert.ok(line.y - line.size * 0.8 >= SAFE_TOP && line.y + line.size * 0.25 <= SAFE_BOTTOM, `outside the safe area: ${where}`);
            if (i) assert.ok(line.y - line.size * 0.8 >= lines[i - 1].y + lines[i - 1].size * 0.1, `overlaps the line above: ${where}`);
        }
    }
});
test('lines break between words, keep punctuation, and lose nothing', () => {
    const measure = value => value.length;
    assert.deepEqual(wrapLines('The All-Rounder', 11, measure, 'en'), ['The', 'All-Rounder']);
    const { lines } = fitText('A lot of my creating happens late at night.', { sizes: [1], maxLines: 3, width: 38, measureAt: (size, value) => value.length, locale: 'en' });
    assert.equal(lines.length, 2); assert.ok(lines[1].length > 12, `no word is left alone: ${lines}`); assert.equal(lines.join(' '), 'A lot of my creating happens late at night.');
    assert.deepEqual(wrapLines('Pictures, video and sound: all three.', 16, measure, 'en'), ['Pictures, video', 'and sound: all', 'three.']);
    assert.equal(wrapLines('毎日欠かさず何かを作りました。', 6, measure, 'ja').join(''), '毎日欠かさず何かを作りました。');
    assert.ok(wrapLines('毎日欠かさず何かを作りました。', 6, measure, 'ja').every(line => !line.startsWith('。')));
});

test('the picture asks for the fonts of every word on it, and is still drawn when the stand-in font is missing', async t => {
    const samples = [], before = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle };
    t.after(() => Object.assign(globalThis, before));
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => '0 0 0', fontFamily: 'Test', direction: 'rtl' });
    globalThis.document = { fonts: { load: async (font, sample) => { samples.push(sample); throw new DOMException('no Arial here', 'NetworkError'); } }, createElement: () => { throw new Error('fonts are loaded'); } };
    const card = { figure: '٦٩', headline: 'صور', line: 'من أصل ١٠٧', period: 'نوفمبر ٢٠٢٦', hue: 'accent' };
    await assert.rejects(drawRecapImage(card, { scope: {}, locale: 'ar' }), /fonts are loaded/);
    assert.equal(samples.length, 3);
    for (const sample of samples) for (const words of [card.figure, card.headline, card.line, card.period, APP_NAME]) assert.ok(sample.includes(words), words);
});

async function page(locale, state) {
    const f = fixture(locale, '/app/account/recap', { messages: await appMessagesFor(locale), signedIn: true, moduleMocks: {
        '../../../_lib/recap': { useRecap: () => ({ signedOut: false, data: null, failed: false, missing: false, retry() {}, ...state }) },
        'next/navigation': { notFound: () => { throw new Error('not found page'); }, usePathname: () => '/', useSearchParams: () => new URLSearchParams(), useRouter: () => ({}) } } });
    return f.render(createElement(f.load('app/veyrnox/app/account/recap/page.js').default));
}
test('the page: first card with Share, the friendly early message, a retry, and not-found when switched off', async () => {
    const open = await page('en', { data: { status: 'ready', period: PERIOD, figures: FIGURES } });
    for (const part of ['Video was my go-to', '>69<', 'November 2026', '>Share<', '>Next<', 'Close the recap']) assert.ok(open.includes(part), part);
    assert.doesNotMatch(open, /Night Owl/, 'one card at a time');
    assert.match(await page('en', { data: { status: 'not_enough', period: PERIOD } }), /November 2026: no recap yet/);
    assert.match(await page('en', { failed: true }), /Try again/);
    assert.match(await page('en', {}), /Putting your recap together/);
    const out = await page('en', { signedOut: true });
    assert.match(out, /Sign in to see your recap/); assert.doesNotMatch(out, /Putting your recap together/);
    assert.match(open, /aria-describedby="[^"]*-figure [^"]*-line [^"]*-position"/); assert.ok(open.includes('Card 1 of 3'));
    await assert.rejects(page('en', { failed: true, missing: true }), /not found page/);
});
test('Vey names the page only when it is open to everyone', () => {
    const named = env => publicProductInventory(env).some(entry => entry.route === '/app/account/recap');
    assert.equal(named(flag()), false); assert.equal(named(flag('owner')), false); assert.equal(named(flag(true)), true);
});
