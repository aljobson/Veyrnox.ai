import { test, expect, installProductFixtures } from './fixtures/authenticated-product.mjs';
import { readFileSync } from 'node:fs';

// AI Music Video takes the prompt length Create a Video takes for the same model, and any model can be picked after any other.
// Needs the server to run with APP_RUNTIME_FLAGS='{"musicVideo":true,"musicVideoModels":true}' and
// MUSIC_RUNTIME_FLAGS='{"ui":true}'. Every request is answered here:
// nothing is generated or charged, and the quote is a synthetic one made from the catalog's prices.
const models = JSON.parse(readFileSync(new URL('../tests/fixtures/createPickerCatalog.json', import.meta.url), 'utf8'));
const SONG = { id: '00000000-0000-4000-8000-000000000031', version_id: '00000000-0000-4000-8000-000000000032', title: 'Harbour Lights', audio_url: '/api/v1/jobs/00000000-0000-4000-8000-000000000033/asset', job_id: '00000000-0000-4000-8000-000000000033', created_at: '2026-12-19T00:00:00.000Z' };
// Veo 3.1 and Veo 3.1 Fast are off sale (0724, UAT C-3), so they are not choices.
const OFFERED = [['Veo 3.1 Lite', 3500, 23], ['Kling 2.6 Pro', 2500, 83], ['Seedance 2.0 Fast', 30000, 101], ['MAGI-2', 15000, 128], ['MiniMax Hailuo 02', 1500, 47], ['Wan 2.5', 800, 93]];
const credits = Object.fromEntries(OFFERED.map(([name, , price]) => [name, price]));
const byModel = { undefined: 'Veo 3.1 Lite', 'veo-3.1-lite-kie': 'Veo 3.1 Lite', 'veo-3.1-fast-kie': 'Veo 3.1 Fast', 'veo-3.1-kie': 'Veo 3.1', 'kling-2.6-pro-kie': 'Kling 2.6 Pro', 'seedance-2.0-fast': 'Seedance 2.0 Fast', 'magi-2': 'MAGI-2', 'hailuo-02-kie': 'MiniMax Hailuo 02', 'wan-2.5-kie': 'Wan 2.5' };

const routes = ({ url, method, body, json }) => {
  if (method === 'GET' && url.pathname === '/api/v1/music/songs') return json({ songs: [SONG], next: null });
  if (method === 'GET' && url.pathname === '/api/v1/music/videos/song') return json({ duration_ms: 60000, lyrics: null });
  if (method === 'GET' && url.pathname === '/api/v1/music/videos') return json({ videos: [], next: null });
  if (method === 'POST' && url.pathname === '/api/v1/music/videos/quote') {
    const each = credits[byModel[body.model]], total = each * body.shots.length;
    return json({ quote_id: '00000000-0000-4000-8000-000000000034', total_credits: total, balance: 5000, affordable: true, reused: [], lines: body.shots.map((_, i) => ({ kind: 'shot', ordinal: i + 1, credits: each })) });
  }
  return false;
};
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const prompt = page => page.locator('#video-look');
const chip = page => page.getByRole('button', { name: /^Model/ }).first();
const list = page => page.getByRole('group', { name: 'Model', exact: true });
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
// 'Veo 3.1' is also the start of 'Veo 3.1 Lite' and 'Veo 3.1 Fast', so a name must not run on into another model's name.
const named = name => new RegExp(`^${name.replace('.', '\\.')}(?! (Lite|Fast)\\b)`);
async function pick(page, name) {
  await chip(page).click();
  await list(page).getByRole('button', { name: named(name) }).click();
  await page.keyboard.press('Escape');
  await expect(list(page)).toBeHidden();
  await expect(chip(page)).toContainText(name);
}

test('AI Music Video: every model can be picked and takes its own Create a Video prompt length', async ({ page }) => {
  test.setTimeout(180000);
  const fixture = await installProductFixtures(page, { models, routes });
  await fixture.open('/app/music/videos/new');
  await expect(page.getByTestId('music-video-song-reference')).toContainText('0:00');
  // Every model makes landscape, so the whole list can be picked from.
  await page.getByRole('button', { name: /^Shape/ }).first().click();
  await page.getByRole('button', { name: '16:9', exact: true }).click();
  await page.keyboard.press('Escape');

  await chip(page).click();
  await expect(list(page).getByRole('button')).toHaveCount(OFFERED.length);
  for (const button of await list(page).getByRole('button').all()) await expect(button).toBeEnabled();
  for (const [name, , price] of OFFERED) await expect(list(page).getByRole('button', { name: named(name) })).toContainText(String(price));
  await shot(page, '1-model-list');
  await page.keyboard.press('Escape');

  const words = 'A singer walks along a wet harbour wall at dawn while gulls turn overhead. '.repeat(5).slice(0, 320).replace(/\s$/, 'x');
  const totals = {};
  for (const [name, max] of OFFERED) {
    await pick(page, name);
    await prompt(page).fill('');
    await prompt(page).pressSequentially(words.slice(0, 5));
    await prompt(page).fill(words);
    await expect(prompt(page)).toHaveValue(words);
    const count = page.locator('#video-look-count');
    await expect(count).toContainText('320');
    await expect(count).toContainText(max.toLocaleString('en'));
    await expect(prompt(page)).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#video-look-problem')).toHaveCount(0);
    const press = page.getByTestId('video-press');
    await expect(press).toBeEnabled({ timeout: 15000 });
    totals[name] = await press.innerText();
    const last = fixture.requests.filter(row => row.path === '/api/v1/music/videos/quote').at(-1).body;
    expect(byModel[last.model]).toBe(name);
    for (const text of last.shots) expect(text).toContain(words);
    await shot(page, `2-prompt-${slug(name)}`);
    await prompt(page).fill('p'.repeat(max + 1));
    await expect(prompt(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#video-look-problem')).toBeVisible();
  }
  expect(new Set(Object.values(totals)).size).toBe(OFFERED.length);

  await prompt(page).fill(words);
  await pick(page, 'Kling 2.6 Pro');
  await expect(page.getByTestId('video-press')).toBeEnabled({ timeout: 15000 });
  await shot(page, '3-switch-a-kling');
  await pick(page, 'Veo 3.1 Lite');
  await expect(page.getByTestId('video-press')).toBeEnabled({ timeout: 15000 });
  await expect(prompt(page)).toHaveValue(words);
  await shot(page, '3-switch-b-veo');

  // The server takes 800 characters for one shot, the prompt included: a longer prompt is kept, and the box says what is over.
  await prompt(page).fill('p'.repeat(1200));
  await expect(page.getByTestId('music-video-prompt-overflow')).toContainText('800');
  await expect(page.getByTestId('video-press')).toHaveCount(0);
  await expect(prompt(page)).toBeFocused();
  await shot(page, '4-over-the-shot-limit');
  expect(fixture.requests.filter(row => row.method === 'POST' && row.path === '/api/v1/music/videos')).toEqual([]);
});
