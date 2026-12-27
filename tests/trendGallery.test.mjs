import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { publicTemplateCards } from '../lib/clientTemplates.js';
import { catalogue, homeRows, videoRows } from '../app/veyrnox/_lib/studioShelves.js';
import { readyTemplateCatalog } from '../app/veyrnox/_lib/templateCatalogReady.js';
import { trendCards } from '../lib/trendCards.js';
import { GET } from '../app/api/v1/trends/[id]/draft/route.js';
import DECEMBER_TREND_RECORDS from '../app/veyrnox/_lib/decemberTrendRecords.json' with { type: 'json' };
import trendPreviews from '../app/veyrnox/_lib/trendPreviews.json' with { type: 'json' };
import { browseTrends, trendDraft, trendModel } from '../app/veyrnox/_lib/trends.js';
import { writeStudioDraft, takeStudioDraft } from '../app/veyrnox/_lib/landingDraft.js';

const audit = JSON.parse(readFileSync(new URL('../docs/product/source-audit/syntx-trends-2026-12-26.json', import.meta.url)));
const hash = value => createHash('sha256').update(value).digest('hex');
const asset = path => readFileSync(new URL('../public' + path, import.meta.url));
const models = ['seedance-2.0-photo-kie', 'seedance-2.6-flash-photo'].map((id, i) => ({
  id, kind: 'video', media: { image: { required: true } }, durations: i ? [5, 10, 15, 20, 30] : [5, 10],
  aspects: i ? null : ['9:16', '16:9'], takesPrompt: true, promptMax: i ? 30000 : 20000,
}));
const browse = filters => browseTrends({ cards: [], previews: trendPreviews, popularIds: [], category: 'all',
  kind: 'all', sort: 'featured', ready: false, query: '', models, ...filters });

test('Trends sends resolved media without internal source keys', () => {
  const all = publicTemplateCards();
  const cards = trendCards();
  assert.ok(all.some(card => card.clipKey));
  assert.deepEqual(cards.map(card => [card.id, card.clip]), all.map(card => [card.id, card.clip]));
  assert.ok(cards.every(card => !Object.hasOwn(card, 'clipKey')));
  assert.doesNotMatch(JSON.stringify(cards), /syntx/i);
});

test('Home and Video show each Trends preview once without repeating tested or motion videos', () => {
  const ready = readyTemplateCatalog().kling;
  const drafted = trendPreviews.filter(item => item.playable);
  const expected = [...drafted, ...catalogue, ...ready].map(item => item.id).sort();
  for (const rows of [homeRows, videoRows]) {
    const [[heading, trends]] = rows;
    assert.equal(heading, 'trending');
    assert.deepEqual(trends.map(card => card.trend?.id).sort(), drafted.map(item => item.id).sort());
    for (const card of trends) {
      assert.equal(card.src, '/trends/' + card.trend.id + '.mp4');
      assert.equal(card.poster, '/trends/' + card.trend.id + '.webp');
      assert.equal(card.href, undefined);
    }
    const all = rows.flatMap(([, cards]) => cards).concat(ready);
    assert.deepEqual(all.map(card => card.id).sort(), expected);
    assert.equal(new Set(all.map(card => card.id)).size, all.length);
    assert.equal(new Set(all.map(card => card.src || card.video)).size, all.length);
    assert.doesNotMatch(JSON.stringify(trends), /syntx|"prompt":/i);
  }
  assert.equal(new Set(audit.videos.map(row => row.videoSha256)).size, drafted.length);
});

test('every imported trend is paired with the audited artwork and draft metadata', () => {
  assert.doesNotMatch(JSON.stringify([trendPreviews, DECEMBER_TREND_RECORDS]), /syntx/i);
  assert.equal(audit.records.length, 54);
  assert.equal(audit.videos.length, 122);
  assert.equal(new Set(trendPreviews.map(item => item.id)).size, 122);
  for (const row of audit.records) {
    assert.equal(hash(asset(row.previewPath)), row.localPreviewSha256, row.id);
    assert.equal(hash(DECEMBER_TREND_RECORDS[row.id].prompt), row.sourcePromptSha256, row.id);
  }
  for (const row of audit.videos) {
    const item = trendPreviews.find(preview => preview.id === row.id);
    assert.equal(hash(asset('/trends/' + row.id + '.webp')), row.posterSha256, row.id);
    assert.equal(item.playable, true, row.id);
    const video = asset('/trends/' + row.id + '.mp4');
    assert.equal(hash(video), row.videoSha256, row.id);
    assert.notEqual(row.videoSha256, row.excludedClipSha256, row.id);
    assert.equal(video.toString('ascii', 4, 8), 'ftyp', row.id);
    if (item.previewSeconds != null || row.previewOrigin) {
      assert.ok(['silent-excerpt', 'archived-excerpt'].includes(row.previewOrigin), row.id);
      assert.equal(item.previewSeconds, 4, row.id);
      assert.equal(item.previewSeconds, row.previewSeconds, row.id);
      assert.equal(!!row.videoUrl, row.previewOrigin === 'silent-excerpt', row.id);
      assert.equal(row.previewSourceTrend, undefined, row.id);
      if (row.previewOrigin === 'archived-excerpt') {
        assert.match(row.previewSourceCommit, /^[a-f0-9]{40}$/, row.id);
        assert.match(row.excludedClipSha256, /^[a-f0-9]{64}$/, row.id);
      }
      if (row.posterOrigin) {
        assert.equal(row.posterOrigin, 'preview-frame', row.id);
        assert.ok(row.posterSeconds >= 0 && row.posterSeconds < item.previewSeconds, row.id);
      }
    }
    assert.equal('prompt' in item, false);
  }
});

const canProbe = spawnSync('ffprobe', ['-version']).status === 0;
test('Trends previews have one silent H.264 track and short clips match their badge', {
  skip: !canProbe && !process.env.CI ? 'Requires ffprobe' : false,
}, () => {
  for (const item of trendPreviews) {
    const file = fileURLToPath(new URL('../public/trends/' + item.id + '.mp4', import.meta.url));
    const { streams, format } = JSON.parse(execFileSync('ffprobe', [
      '-v', 'error', '-show_entries', 'stream=codec_type,codec_name:format=duration', '-of', 'json', file,
    ], { encoding: 'utf8' }));
    assert.equal(streams.length, 1, item.id);
    assert.equal(streams[0].codec_type, 'video', item.id);
    assert.equal(streams[0].codec_name, 'h264', item.id);
    assert.ok(Number(format.duration) > 0, item.id);
    if (item.previewSeconds != null) {
      assert.ok(Math.abs(Number(format.duration) - item.previewSeconds) < 0.1, item.id);
    }
  }
});

test('search, categories, kind and live availability combine without promoting previews', () => {
  assert.equal(browse({ ready: true }).length, 122);
  assert.equal(trendPreviews.filter(x => x.adapted).length, 113);
  assert.deepEqual(browse({ ready: true, models: [] }), []);
  assert.deepEqual(browse({ ready: true, models: models.map(m => ({ ...m, gated: true })) }), []);
  assert.deepEqual(browse({ category: 'christmas', query: 'RIDE night', kind: 'video' }).map(x => x.id), ['unwrapped-night-ride']);
  assert.deepEqual(browse({ category: 'christmas', query: 'RIDE night', kind: 'image' }), []);
  const [burning] = browse({ ready: true, query: 'burning last year' });
  assert.equal(burning.id, 'burning-last-year');
  assert.equal(burning.seconds, 13);
  assert.equal(burning.draftSeconds, 15);
  for (const override of [{ durations: [10] }, { promptMax: 10 }, { takesPrompt: false },
    { media: { image: { required: true }, video: { required: true } } }]) {
    assert.equal(trendModel(burning, [{ ...models[1], ...override }]), undefined);
  }
  const recent = browse({ sort: 'new' });
  assert.ok(recent.every((item, i) => !i || item.published <= recent[i - 1].published));
});

test('skipped videos have no Trends cards, hosted previews or authenticated drafts', async () => {
  for (const id of Object.keys(audit.skippedVideos)) {
    assert.ok(!trendPreviews.some(item => item.id === id), id);
    for (const ext of ['mp4', 'webp']) {
      assert.throws(() => asset('/trends/' + id + '.' + ext), { code: 'ENOENT' }, id);
    }
    const response = await GET({ headers: new Headers({ 'x-veyrnox-auth-id': 'test' }) }, { params: { id } });
    assert.equal(response.status, 404, id);
  }
});

test('all 122 authenticated drafts arrive in Studio with one image slot and no paid preset', async () => {
  const get = (id, signedIn = true) => GET({ headers: new Headers(signedIn ? { 'x-veyrnox-auth-id': 'test' } : {}) }, { params: { id } });
  assert.equal((await get('burning-last-year', false)).status, 401);
  assert.equal((await get('__proto__')).status, 404);
  for (const item of trendPreviews) {
    const response = await get(item.id);
    const model = trendModel(item, models);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.ok(model, item.id);
    assert.equal(response.status, 200, item.id);
    const { prompt } = await response.json();
    assert.doesNotMatch(prompt, /syntx/i, item.id);
    assert.equal(prompt.length, item.promptLength);
    const row = audit.videos.find(row => row.id === item.id);
    assert.equal(hash(prompt), row.promptSha256);
    assert.equal(!!item.adapted, row.promptOrigin === 'single-image-adaptation');
    if (item.adapted) {
      assert.equal(row.draftSeconds, item.draftSeconds);
      assert.notEqual(row.sourcePromptSha256, row.promptSha256);
      assert.deepEqual(prompt.match(/@\w+/g), ['@image1']);
    }
    assert.equal(trendDraft(item, model, prompt.slice(1)), null);
    const handoff = trendDraft(item, model, prompt);
    assert.equal(handoff.model, model.id);
    assert.deepEqual(Object.keys(handoff).sort(), ['aspect', 'durationSeconds', 'model', 'prompt']);
    const map = new Map();
    const storage = { setItem: map.set.bind(map), getItem: map.get.bind(map), removeItem: map.delete.bind(map) };
    assert.ok(writeStudioDraft(storage, handoff));
    const draft = takeStudioDraft(storage, model.id);
    assert.equal(draft.prompt, prompt);
    assert.equal(draft.durationSeconds, item.draftSeconds);
    assert.equal(draft.aspect, model.aspects ? item.aspect : null);
    assert.equal(draft.templateId, undefined);
    assert.equal(takeStudioDraft(storage, model.id), null);
  }
});
