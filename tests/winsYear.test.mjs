import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import * as year from '../app/veyrnox/_lib/winsYear.mjs';
import { winsProjection } from '../lib/yourWins.js';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { readFileSync } from 'node:fs';

const day = (date, creations = 0, credits_net = 0, more = {}) => ({ date, creations, credits_net, ...more });
// 2026-11-30 is a Monday, so these 14 days are two whole weeks.
const daily = Array.from({ length: 14 }, (_, i) => day(new Date(Date.UTC(2026, 10, 30 + i)).toISOString().slice(0, 10), i === 2 ? 5 : i === 9 ? 3 : i === 10 ? 4 : 0, i === 2 ? 90 : i === 9 ? -20 : 0));
const model = (model_id, creations, credits_net, name = model_id) => ({ model_id, name, kind: 'video', creations, credits_net });
const models = [model('lite', 30, 400, 'Veo Lite'), model('nano', 12, 60, 'Nano'), model('kling', 5, 900, 'Kling'), model('other', 3, 10, 'Other models')];
const network = (key, posts, first_at, last_at) => ({ network: key, posts, first_at, last_at });
const networks = [network('instagram', 2, '2026-12-02T10:00:00Z', '2026-12-09T10:00:00Z'), network('tiktok', 3, '2026-12-01T10:00:00Z', '2026-12-08T10:00:00Z')];
const period = { creations: { total: 50, by_type: { image: 20, video: 30, audio: 0, other: 0 } }, video_seconds: 95, credits_used: 1370, posts: 4, views: null };
const editing = { projects_edited: null, exports_rendered: 6, exported_ms: 125000, pauses_trimmed_ms: null };

test('days: metrics, bars and the opening day come only from known figures', () => {
    assert.deepEqual(year.winsDays([{ date: 'x' }, null, ...daily]).length, 14);
    assert.deepEqual(year.winsDays(undefined), []);
    assert.deepEqual(year.dayMetrics(daily), ['creations', 'credits_net'], 'posts are not offered while no day carries them');
    assert.deepEqual(year.dayMetrics([day('2026-12-01', 1, 1, { posts: 0 })]), ['creations', 'credits_net', 'posts']);
    assert.equal(year.barShare(daily, 'creations', 5), 1);
    assert.equal(year.barShare(daily, 'credits_net', -20), 0);
    assert.equal(year.barShare(daily, 'creations', null), 0);
    assert.equal(year.openingDay(daily), '2026-12-10');
    assert.equal(year.openingDay([day('2026-12-01'), day('2026-12-02')]), '2026-12-02');
    assert.equal(year.openingDay([]), null);
});
test('the most used model and the biggest spend are real, and silent when they are not certain', () => {
    assert.equal(year.favouriteModel(models).model_id, 'lite');
    assert.equal(year.biggestSpend(models).model_id, 'kling');
    assert.equal(year.biggestSpend([model('a', 5, 10), model('other', 4, 11)]), null, 'an unnamed model may have spent more');
    assert.equal(year.biggestSpend([model('a', 5, 0)]), null);
    assert.equal(year.favouriteModel(undefined), null);
    assert.deepEqual(models.map(m => year.usageLevel(m.creations, models)), [3, 2, 1, 1]);
});
test('bubbles follow credits by area, never overlap and stay inside the picture', () => {
    assert.deepEqual(year.constellation([]), { ratio: 1, bubbles: [] });
    const many = Array.from({ length: 11 }, (_, i) => model(`m${i}`, 20 - i, (i * 37) % 300 - 20));
    for (const set of [models, many, [models[0]], [model('free', 2, 0)]]) {
        const { ratio, bubbles } = year.constellation(set);
        assert.equal(bubbles.length, set.length);
        for (const b of bubbles) {
            assert.ok(b.x - b.size / 2 >= -1e-9 && b.x + b.size / 2 <= 1 + 1e-9);
            assert.ok(b.y - b.size * ratio / 2 >= -1e-9 && b.y + b.size * ratio / 2 <= 1 + 1e-9);
        }
        bubbles.forEach((a, i) => bubbles.slice(i + 1).forEach(b => assert.ok(Math.hypot(a.x - b.x, (a.y - b.y) / ratio) >= (a.size + b.size) / 2)));
    }
    const size = Object.fromEntries(year.constellation(models).bubbles.map(b => [b.model.model_id, b.size]));
    assert.ok(Math.abs((size.lite / size.kling) ** 2 - 400 / 900) < 1e-9);
});
test('the biggest week uses whole Monday weeks with every day known', () => {
    assert.deepEqual(year.biggestWeek(daily), { monday: '2026-12-07', creations: 7 });
    assert.deepEqual(year.biggestWeek(daily.slice(1)), { monday: '2026-12-07', creations: 7 });
    assert.deepEqual(year.biggestWeek([...daily.slice(1, 3), day('2026-12-07', 1)]), { monday: '2026-12-07', creations: 1 }, 'a cut-off first week is left out');
    assert.equal(year.biggestWeek(daily.map(d => ({ ...d, creations: null }))), null);
    assert.equal(year.busiestDay(daily).date, '2026-12-02');
});
test('highlights are built from data that exists and nothing else', () => {
    assert.deepEqual(year.winsHighlights({ all: {}, milestones: [] }), []);
    const full = year.winsHighlights({ all: { by_model: models, posts_by_network: networks }, daily, milestones: [{ key: 'first_post', reached_at: '2026-12-01T10:00:00Z' }] });
    assert.deepEqual(full.map(h => h.key), ['favourite', 'biggestSpend', 'biggestWeek', 'busiestDay', 'firstOn', 'firstOn']);
    assert.deepEqual(full.slice(4).map(h => [h.network, h.date]), [['tiktok', '2026-12-01'], ['instagram', '2026-12-02']]);
    assert.deepEqual(year.winsHighlights({ all: {}, milestones: [{ key: 'first_post', reached_at: '2026-12-01T10:00:00Z' }] }), [{ key: 'first_post', date: '2026-12-01' }]);
});
test('networks: absent is not the same as none', () => {
    assert.equal(year.networkRows(undefined), null);
    assert.deepEqual(year.networkRows([]), []);
    assert.deepEqual(year.networkRows(networks).map(n => n.network), ['tiktok', 'instagram']);
});
test('a day shows only its own finished results and reads from just before the next day', () => {
    const job = (job_id, created_at, more = {}) => ({ job_id, created_at, state: 'succeeded', has_asset: true, ...more });
    const jobs = [job('a', '2026-12-02T23:59:59.999Z'), job('b', '2026-12-03T00:00:00Z'), job('c', '2026-12-02T01:00:00Z', { held: true }), job('d', '2026-12-02T01:00:00Z', { state: 'failed' }), job('e', '2026-12-02T01:00:00Z', { has_asset: false })];
    assert.deepEqual(year.onDay(year.previewable(jobs), '2026-12-02').map(j => j.job_id), ['a']);
    assert.match(year.dayJobsPath('2026-12-31'), /before=2027-01-01T00:00:00\.000Z&/);
    assert.deepEqual(year.previewable([job('s', '2026-12-02T01:00:00Z', { music_song: { id: 'x', trashed: true } })]), []);
    assert.deepEqual(year.previewable(undefined), []);
});

const raw = () => ({ ok: true, week_start: '2026-12-07T00:00:00Z', week: { ...period, editing: { ...editing, projects_edited: 2 }, by_model: [] }, all: { ...period, editing: { ...editing, secret: 1 }, by_model: models.map(m => ({ ...m, secret: 1 })) }, daily: daily.map(d => ({ ...d, editing, secret: 1 })), milestones: [] });
test('the projection passes the detail figures through an allowlist and only when asked', () => {
    const plain = winsProjection(raw(), {});
    assert.ok(!('daily' in plain) && !('by_model' in plain.all) && !('editing' in plain.all));
    const detail = winsProjection(raw(), {}, { detail: true });
    assert.doesNotMatch(JSON.stringify(detail), /secret/);
    assert.deepEqual(detail.all.by_model, models);
    assert.deepEqual(detail.all.editing, editing, 'an unknown figure stays null');
    assert.equal(detail.daily.length, 14);
    assert.ok(!('posts' in detail.daily[0]) && !('posts_by_network' in detail.all), 'a part the database does not return stays absent');
    const value = raw(); value.all.posts_by_network = networks.map(n => ({ ...n, secret: 1 })); value.daily[0].posts = 1;
    const later = winsProjection(value, {}, { detail: true });
    assert.deepEqual(later.all.posts_by_network, networks); assert.equal(later.daily[0].posts, 1); assert.doesNotMatch(JSON.stringify(later), /secret/);
});

async function render(locale, data) {
    const f = fixture(locale, '/app/account/wins', { messages: await appMessagesFor(locale), signedIn: true, moduleMocks: { '../../../_lib/yourWins': { useYourWins: () => ({ owner: 'a', data, loading: false }) }, '../../../_components/YourWinsCelebration': { YourWinsCelebration: () => null } } });
    return f.render(createElement(f.load('app/veyrnox/app/account/wins/page.js').default));
}
const plainText = html => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
test('the page shows totals, days, models, editing and honest gaps before the network figures exist', async () => {
    const html = await render('en', winsProjection(raw(), {}, { detail: true })), text = plainText(html);
    for (const part of ['1,370', 'Video created', 'Favourite model Veo Lite', 'Biggest spend Kling', 'Biggest week Week of Dec 7, 2026', 'Busiest day Dec 2, 2026', 'Thursday, December 10', 'Creations: 5 · Credits spent: 900', 'Exports finished 6', 'Exported video length 2 min 5 sec', 'Projects edited Shown for this week only', 'Pauses removed Not measured', 'Time spent editing Not measured yet', 'Posts published 4', 'Figures for each network are not available yet.'])
        assert.ok(text.includes(part), part);
    assert.equal(html.match(/data-day="/g).length, 14);
    assert.equal(html.match(/data-day="[^"]+" aria-pressed="true" tabindex="0"/g).length, 1, 'one day is chosen and is the only tab stop');
    assert.match(html, /aria-label="Wednesday, December 2 · Creations: 5"/);
    assert.doesNotMatch(text, /\bMake\b|undefined|NaN|First post on/);
});
test('network rows show posts and last date, and explain why they can add up to more', async () => {
    const value = raw(); value.all.posts_by_network = networks;
    const text = plainText(await render('en', winsProjection(value, {}, { detail: true })));
    for (const part of ['TikTok Last post Dec 8, 2026 3', 'Instagram Last post Dec 9, 2026 2', 'the rows can add up to more than the total', 'First post on TikTok Dec 1, 2026']) assert.ok(text.includes(part), part);
    value.all.posts_by_network = []; value.all.posts = 0;
    assert.ok(plainText(await render('en', winsProjection(value, {}, { detail: true }))).includes('No posts in this period yet.'));
});
test('the older reader without detail figures still gives a page that says what is missing', async () => {
    const value = raw(); delete value.daily; for (const key of ['week', 'all']) { delete value[key].by_model; delete value[key].editing; }
    const text = plainText(await render('en', winsProjection(value, {}, { detail: true })));
    assert.equal(text.match(/Not available yet/g).length, 3); assert.doesNotMatch(text, /Highlights/);
});
test('every language carries the new words, and the page draws in a right-to-left one', async () => {
    const en = (await import('../lib/i18n/messages/app/en/wins.mjs')).default;
    const used = ['WinsHero', 'WinsHighlights', 'WinsTimeline', 'WinsModels', 'WinsPanels'].flatMap(name => [...readFileSync(`app/veyrnox/_components/wins/${name}.jsx`, 'utf8').matchAll(/'(wins\.\w+)'/g)].map(m => m[1]));
    for (const locale of ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
        const copy = (await import(`../lib/i18n/messages/app/${locale}/wins.mjs`)).default;
        assert.deepEqual(Object.keys(copy).sort(), Object.keys(en).sort(), locale);
        for (const key of used) assert.ok(copy[key], `${locale} ${key}`);
        assert.notEqual(copy['wins.socialNote'], en['wins.socialNote'], locale);
    }
    assert.match(await render('ar', winsProjection(raw(), {}, { detail: true })), /يومًا بيوم/);
});
