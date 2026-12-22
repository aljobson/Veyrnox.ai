// UAT 22 Dec info batch: what the Music video form says up front about open videos and the final quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
const messages = async (locale, file) => (await import(`../lib/i18n/messages/app/${locale}/${file}.mjs`)).default;

test('I-14: the form and the 409 both say two music videos may be open at a time, as the database enforces', async () => {
  const en = await messages('en', 'music-video');
  assert.equal(en['app.music.video.limit.open'], 'Up to 2 music videos in progress at a time.');
  assert.equal(en['app.music.video.err.too_many_open'], 'Up to 2 music videos in progress at a time. Wait for one to end. Nothing was charged.');
  for (const locale of LOCALES) {
    const m = await messages(locale, 'music-video');
    assert.ok(m['app.music.video.err.too_many_open'].startsWith(m['app.music.video.limit.open']), locale);
    // Arabic says "two" with the dual form (فيديوهين), not a digit.
    assert.match(m['app.music.video.limit.open'], locale === 'ar' ? /فيديوهين/ : /2/, locale);
  }
  assert.match(read('packages/db/schema/supabase/0727_crun_hailuo_wan_first.sql'), /status IN \('debited','joining'\)\)>=2 THEN RETURN jsonb_build_object\('ok',false,'code','TOO_MANY_OPEN'\)/);
  assert.match(read('app/veyrnox/_components/music/video/VideoNew.jsx'), /data-testid="music-video-open-limit"[^>]*>\{t\('app\.music\.video\.limit\.open'\)\}/);
});

test('I-15: a 1080p-shot model at 720p says the final video is 720p, in the popover and in the settings line', async () => {
  const form = read('app/veyrnox/_components/music/video/VideoNew.jsx');
  assert.match(form, /const joinedDown = part\.resolution === '720p' && model\.shotResolution === '1080p';/);
  assert.equal((form.match(/joinedDown \? <[a-z]+ [^>]*>\{t\('app\.music\.video\.quality\.finalBelowShots', \{ model: model\.name \}\)\}/g) || []).length, 2);
  const { MUSIC_VIDEO_MODELS } = await import('../app/veyrnox/_lib/music/video/model.mjs');
  const big = MUSIC_VIDEO_MODELS.filter((m) => m.shotResolution === '1080p').map((m) => m.id).sort();
  assert.deepEqual(big, ['kling-2.6-pro-kie', 'magi-2']);
  for (const locale of LOCALES) {
    const text = (await messages(locale, 'music-video'))['app.music.video.quality.finalBelowShots'];
    assert.ok(text?.includes('{model}') && text.includes('720p') && text.includes('1080p'), locale);
  }
  assert.match((await messages('en', 'music-video'))['app.music.video.quality.finalBelowShots'], /^Final video: 720p\./);
});

test('I-10: an export the browser cannot encode says which browsers work, as a status the screen reader hears', async () => {
  const { helperEnglish } = await import('../lib/helperMessages.mjs');
  const english = helperEnglish('this_browser_cannot_encode_aac_audio_use_desktop');
  assert.match(english, /^This browser cannot encode AAC audio/);
  assert.match(english, /Google Chrome on a Mac or Windows computer/);
  assert.match(english, /Firefox and Chrome on Linux cannot encode AAC/);
  for (const locale of LOCALES) {
    const text = (await messages(locale, 'helper-messages'))['app.helpers.message.this_browser_cannot_encode_aac_audio_use_desktop'];
    assert.ok(text.includes('Google Chrome') && text.includes('Firefox') && text.includes('Linux'), locale);
  }
  assert.match(read('app/veyrnox/_components/editor/ExportPanel.js'), /\{blocker && <p role="status" data-testid="editor-export-blocker"[^>]*>\{helperCopy\(t, locale, blocker\)\}/);
  // Safari's own AAC check says the same thing, not a bare English error.
  assert.match(read('app/veyrnox/_lib/editorSafariAudio.mjs'), /throw new Error\(helperEnglish\('this_browser_cannot_encode_aac_audio_use_desktop'\)\)/);
});

test('I-11: a failed job at a tier the model no longer offers says Try again runs at the base tier', async () => {
  const { retryTierChange } = await import('../app/veyrnox/_lib/libraryRetry.mjs');
  const veo = { id: 'veo-3.1-lite-kie', resolutionTiers: { base: '720p', options: [{ id: '720p', multiplier: 1 }, { id: '1080p', multiplier: 1.5 }] } };
  assert.deepEqual(retryTierChange({ requested_resolution: '4k' }, veo), { from: '4K', to: '720p' });
  assert.equal(retryTierChange({ requested_resolution: '1080p' }, veo), null, 'a tier still sold re-runs as it was');
  assert.equal(retryTierChange({ requested_resolution: '720p' }, veo), null);
  assert.equal(retryTierChange({}, veo), null, 'no tier known: no note');
  assert.equal(retryTierChange({ requested_resolution: '4k' }, { id: 'x' }), null, 'a model without tiers: no note');
  assert.equal(retryTierChange({ requested_resolution: '4k' }, undefined), null);

  const en = await messages('en', 'library');
  assert.equal(en['app.library.retryTier'], 'Re-runs at {to} because {from} is paused.');
  for (const locale of LOCALES) {
    const text = (await messages(locale, 'library'))['app.library.retryTier'];
    assert.ok(text?.includes('{to}') && text.includes('{from}'), locale);
  }
  const card = read('app/veyrnox/_components/LibraryJobCard.js');
  assert.match(card, /const tierChange = row\.state === 'failed' \? retryTierChange\(row, model\) : null;/);
  assert.match(card, /\{retryHref && tierChange \? <p data-testid="library-retry-tier"[^>]*>\{t\('app\.library\.retryTier', tierChange\)\}<\/p> : null\}/);
  assert.match(read('app/veyrnox/_lib/libraryRows.js'), /\.\.\.\(j\.requested_resolution \? \{ requested_resolution: j\.requested_resolution \} : \{\}\)/);
  const route = read('app/api/v1/jobs/route.js');
  assert.match(route, /failedJobResolutions\(row\.jobs\.filter\(\(j\) => mapState\(j\.state\) === 'failed' && !j\.music_video\)\.map\(\(j\) => j\.job_id\), cfg\)/);
  assert.match(route, /\.\.\.\(failedTiers\.has\(j\.job_id\) \? \{ requested_resolution: failedTiers\.get\(j\.job_id\) \} : \{\}\)/);
});

test('I-11: the server reads only the asked tier of the failed jobs it is given, and a failed read costs nothing', async () => {
  const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'service-role-test' };
  const { failedJobResolutions } = await import('../lib/jobRetryTier.js');
  const saved = globalThis.fetch;
  const calls = [];
  const quiet = console.error;
  try {
    globalThis.fetch = async (input) => {
      const url = new URL(input);
      calls.push(url);
      return Response.json([{ id: 'a', resolution: '4k' }, { id: 'b', resolution: null }, { id: 'c', resolution: '8k' }]);
    };
    const tiers = await failedJobResolutions(['a', 'b', 'c'], cfg);
    assert.deepEqual([...tiers], [['a', '4k']], 'only known tier ids');
    assert.equal(calls.length, 1);
    assert.ok(calls[0].pathname.endsWith('/jobs'));
    assert.equal(calls[0].searchParams.get('select'), 'id,resolution:inputs->>resolution');
    assert.equal(calls[0].searchParams.get('id'), 'in.(a,b,c)');

    calls.length = 0;
    assert.equal((await failedJobResolutions([], cfg)).size, 0);
    assert.equal(calls.length, 0, 'no failed job: no read');

    console.error = () => {};
    globalThis.fetch = async () => { throw new Error('offline'); };
    assert.equal((await failedJobResolutions(['a'], cfg)).size, 0);
  } finally {
    globalThis.fetch = saved;
    console.error = quiet;
  }
});
