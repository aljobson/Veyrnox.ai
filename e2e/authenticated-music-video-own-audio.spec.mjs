import { test, expect, installProductFixtures } from './fixtures/authenticated-product.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// The person's own audio in AI Music Video (musicVideoOwnAudio, ADR-0397), with real files decoded by the browser.
// Runs only with MUSIC_VIDEO_OWN_AUDIO_QA=1. Needs ffmpeg, and the server to run with APP_RUNTIME_FLAGS='{"musicVideo":true,"musicVideoModels":true,"musicVideoOwnAudio":true}' and
// MUSIC_RUNTIME_FLAGS='{"ui":true,"sources":true}'. Every request is answered here: nothing is stored, generated or charged.
const models = JSON.parse(readFileSync(new URL('../tests/fixtures/createPickerCatalog.json', import.meta.url), 'utf8'));
const S = '44444444-4444-4444-8444-444444444444';
const SECONDS = 40;
const FORMATS = [['mp3', ['-c:a', 'libmp3lame']], ['m4a', ['-c:a', 'aac']], ['wav', []], ['flac', []], ['ogg', ['-c:a', 'libopus', '-ar', '48000']]];

test('a file in each common format is cut to a WAV, uploaded once and quoted by its source id', async ({ page }) => {
  test.skip(process.env.MUSIC_VIDEO_OWN_AUDIO_QA !== '1', 'the shared QA server runs with the switch off, as production does');
  test.setTimeout(180000);
  const uploads = [], quotes = [], reserved = [];
  let songRefusals = 1;
  const source = { id: S, filename: 'Harbour take.wav', mime_type: 'audio/wav', size_bytes: 1, duration_seconds: 30, status: 'ready' };
  const routes = ({ url, method, body, json }) => {
    if (method === 'GET' && url.pathname === '/api/v1/music/songs') return json({ songs: [], next: null });
    if (method === 'GET' && url.pathname === '/api/v1/music/sources') return json({ sources: [] });
    if (method === 'POST' && url.pathname === '/api/v1/music/sources') {
      if (body.action === 'complete') return json({ source });
      reserved.push(body);
      return json({ id: S, upload_url: `${url.origin}/test-upload`, content_type: 'audio/wav', headers: {}, idempotent: false });
    }
    if (method === 'GET' && url.pathname === '/api/v1/music/videos/song' && songRefusals-- > 0) return json({ error: 'rate_limited' }, 429);
    if (method === 'GET' && url.pathname === '/api/v1/music/videos/song') return json({ duration_ms: 30000, lyrics: null, url: `${url.origin}/none.wav` });
    if (method === 'GET' && url.pathname === '/api/v1/music/videos') return json({ videos: [], next: null });
    if (method === 'POST' && url.pathname === '/api/v1/music/videos/quote') {
      quotes.push(body);
      return json({ quote_id: '00000000-0000-4000-8000-000000000034', total_credits: 200, balance: 5000, affordable: true, reused: [], lines: body.shots.map((_, i) => ({ kind: 'shot', ordinal: i + 1, credits: 23 })) });
    }
    return false;
  };
  const fixture = await installProductFixtures(page, { models, routes });
  await page.route('**/test-upload', route => { uploads.push(route.request().postDataBuffer()); return route.fulfill({ status: 200, body: '' }); });
  // The dev server's own overlay: its font is not a product request, and its badge covers buttons at phone width.
  await page.route('**/__nextjs_font/**', route => route.fulfill({ status: 200, contentType: 'font/woff2', body: '' }));
  await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('nextjs-portal { display: none }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }));
  await fixture.open('/app/music/videos/new');
  const panel = page.getByTestId('music-video-own-audio');
  await expect(panel).toBeVisible();
  const use = panel.getByRole('button', { name: 'Use this part' });

  for (const [ending, codec] of FORMATS) {
    const file = test.info().outputPath(`Harbour take.${ending}`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${SECONDS}`, '-ac', '2', ...codec, file]);
    await page.getByTestId('music-video-own-audio-file').setInputFiles(file);
    await expect(use, ending).toBeVisible({ timeout: 20000 });
    await expect(use, ending).toBeDisabled();
  }
  await page.screenshot({ path: test.info().outputPath('1-choose-part.png'), fullPage: true });

  await page.getByTestId('music-video-own-audio-file').setInputFiles({ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('not audio') });
  await expect(panel.getByRole('alert')).toContainText('could not be read');
  await expect(use).toHaveCount(0);

  await page.getByTestId('music-video-own-audio-file').setInputFiles(test.info().outputPath('Harbour take.m4a'));
  await expect(use).toBeVisible();
  await panel.getByTestId('video-start').fill('5000');
  await panel.getByRole('checkbox').check();
  await use.click();
  await expect(use).toHaveCount(0);
  // The upload is kept when choosing it is refused: the form says so and offers a retry.
  await expect(panel.getByRole('alert')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Attach your audio' })).toBeFocused();
  await panel.getByRole('alert').getByRole('button').click();
  await expect(panel.getByRole('status')).toHaveText('Song reference: Harbour take');
  await expect(panel.getByRole('alert')).toHaveCount(0);
  expect(reserved).toHaveLength(1);
  expect(reserved[0]).toMatchObject({ content_type: 'audio/wav', filename: 'Harbour take.wav', rights_confirmed: true });
  expect(uploads).toHaveLength(1);
  expect(uploads[0].length).toBe(reserved[0].size_bytes);
  expect(uploads[0].subarray(0, 4).toString()).toBe('RIFF');
  expect(uploads[0].readUInt32LE(40) / uploads[0].readUInt32LE(28)).toBe(30);

  await expect(page.getByTestId('music-video-settings')).toContainText('30');
  await page.locator('#video-look').fill('A singer walks along a harbour wall');
  await expect.poll(() => quotes.length, { timeout: 15000 }).toBeGreaterThan(0);
  expect(quotes.at(-1)).toMatchObject({ source_id: S, start_ms: 0, length_seconds: 30 });
  expect(quotes.at(-1)).not.toHaveProperty('version_id');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: test.info().outputPath('2-phone-width.png'), fullPage: true });
});
