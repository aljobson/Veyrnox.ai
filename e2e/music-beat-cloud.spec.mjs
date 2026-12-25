// Staging proof of beat cloud saving (ADR-0345): two signed-in browsers, one account.
// Writes only beats it creates itself and removes them at the end. Never prints a token.
import { test, expect } from '@playwright/test';
import { BASE_URL, HAS_ACCOUNT } from './env.mjs';
import { signedIn, declineOffer } from './session.mjs';

const BEAT_CLIENT_VERSION = 5;
const SYNC_TIMEOUT = 30_000;
const RUN = `Cloud proof ${Date.now()}`;
const created = new Set();
const headersByPage = new WeakMap();

function watchToken(page) {
  page.on('request', request => {
    const header = request.headers().authorization;
    if (header?.startsWith('Bearer ') && request.url().startsWith(`${BASE_URL}/api/v1/`)) headersByPage.set(page, header);
  });
}
async function api(page, path, init = {}) {
  await expect.poll(() => headersByPage.has(page), { timeout: SYNC_TIMEOUT }).toBe(true);
  const response = await page.request.fetch(`${BASE_URL}/api/v1${path}`, { method: init.method || 'GET',
    headers: { authorization: headersByPage.get(page), 'content-type': 'application/json' }, data: init.body });
  return { status: response.status(), body: await response.json().catch(() => ({})) };
}
const beatIdOf = page => new URL(page.url()).pathname.split('/').pop();
const account = page => page.getByRole('region', { name: 'Account save' });
const title = page => page.getByRole('textbox', { name: 'Title', exact: true });
const saved = page => expect(account(page).getByText('Saved to your account', { exact: true })).toBeVisible({ timeout: SYNC_TIMEOUT });
async function serverTitle(page, id, expected) {
  await expect.poll(async () => (await api(page, `/music/beat-projects/${id}`)).body.project?.title,
    { timeout: SYNC_TIMEOUT, intervals: [2000] }).toBe(expected);
}
async function newBeat(page) {
  await page.goto('/app/music/beats');
  await page.getByRole('button', { name: 'New beat', exact: true }).click();
  await page.getByRole('dialog', { name: 'Choose a beat template' }).getByRole('button', { name: /^Blank\b/ }).click();
  await expect(page).toHaveURL(/\/app\/music\/beats\/[0-9a-f-]{36}$/);
  const id = beatIdOf(page);
  created.add(id);
  return id;
}
async function versionsShow(page, text) {
  await account(page).getByRole('button', { name: 'Versions', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Versions' });
  await expect(dialog.getByText(text).first()).toBeVisible({ timeout: SYNC_TIMEOUT });
  return dialog;
}

test.describe.configure({ mode: 'serial', retries: 0 });
test.describe('beat cloud saving on staging', () => {
  test.skip(!HAS_ACCOUNT, 'E2E_EMAIL / E2E_PASSWORD not set');
  test.setTimeout(180_000);
  let first, second;

  test.beforeAll(async ({ browser }) => {
    first = await (await browser.newContext({ baseURL: BASE_URL })).newPage();
    second = await (await browser.newContext({ baseURL: BASE_URL })).newPage();
    for (const page of [first, second]) { watchToken(page); await declineOffer(page); await signedIn(page); }
  });
  test.afterAll(async () => {
    const left = [];
    for (const id of created) {
      const found = await api(first, `/music/beat-projects/${id}`);
      if (found.status === 404) continue;
      const removed = await api(first, `/music/beat-projects/${id}`, { method: 'DELETE',
        body: { expected_revision: found.body.project?.revision, client_beat_version: BEAT_CLIENT_VERSION } });
      if (removed.status !== 200) left.push(`${id} (${removed.status})`);
    }
    await first.context().close(); await second.context().close();
    expect(left, 'test beats left on staging').toEqual([]);
  });

  test('a beat made before sign-in is saved with "Save to your account"', async ({ browser }) => {
    const page = await (await browser.newContext({ baseURL: BASE_URL })).newPage();
    await declineOffer(page);
    const id = await newBeat(page);
    await expect(account(page).getByRole('link', { name: 'Sign in' })).toBeVisible();
    watchToken(page); await signedIn(page); await page.reload();
    await account(page).getByRole('button', { name: 'Save to your account' }).click();
    await saved(page);
    expect((await api(page, `/music/beat-projects/${id}`)).status).toBe(200);
    await page.context().close();
  });

  test('a second browser opens the saved beat, and later edits sync', async () => {
    const id = await newBeat(first);
    await title(first).fill(`${RUN} one`);
    await serverTitle(first, id, `${RUN} one`);
    await saved(first);
    await second.goto('/app/music/beats');
    const row = second.getByRole('region', { name: 'Account beats' }).getByRole('listitem').filter({ hasText: `${RUN} one` });
    await row.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(title(second)).toHaveValue(`${RUN} one`);
    await saved(second);
    await title(second).fill(`${RUN} two`);
    await serverTitle(second, id, `${RUN} two`);
  });

  test('a conflict offers both beats, and neither choice loses work', async () => {
    const id = beatIdOf(second);
    // `first` still holds "one" while the account holds "two".
    await title(first).fill(`${RUN} mine`);
    let conflict = first.getByRole('dialog', { name: 'Choose which beat to keep open' });
    await expect(conflict).toBeVisible({ timeout: SYNC_TIMEOUT });
    await conflict.getByRole('button', { name: 'Keep mine' }).click();
    await expect(conflict).toBeHidden({ timeout: SYNC_TIMEOUT });
    await serverTitle(first, id, `${RUN} mine`);
    let versions = await versionsShow(first, /Earlier account version/);
    await versions.getByRole('button', { name: 'Close', exact: true }).click();

    await title(second).fill(`${RUN} discarded`);
    conflict = second.getByRole('dialog', { name: 'Choose which beat to keep open' });
    await expect(conflict).toBeVisible({ timeout: SYNC_TIMEOUT });
    await conflict.getByRole('button', { name: 'Load theirs' }).click();
    await expect(title(second)).toHaveValue(`${RUN} mine`, { timeout: SYNC_TIMEOUT });
    versions = await versionsShow(second, /Your changes kept when you chose Load theirs/);
    await versions.getByRole('listitem').filter({ hasText: `${RUN} discarded` }).first()
      .getByRole('button', { name: 'Restore' }).click();
    await expect(title(second)).toHaveValue(`${RUN} discarded`, { timeout: SYNC_TIMEOUT });
    await serverTitle(second, id, `${RUN} discarded`);
  });

  test('a recording uploads from the browser and plays back byte for byte', async () => {
    const id = beatIdOf(second), size = 44 + 48_000 * 2;
    const reserved = await api(second, `/music/beat-projects/${id}/takes`, { method: 'POST',
      body: { take_ref: `proof-${Date.now()}`, byte_size: size, duration_sec: 1 } });
    expect(reserved.status).toBe(200);
    // Sent by the page itself, so the browser's content policy and storage CORS are part of the proof.
    const put = await second.evaluate(async ({ url, headers, bytes }) => {
      const wav = new DataView(new ArrayBuffer(bytes));
      const text = (at, value) => [...value].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
      text(0, 'RIFF'); wav.setUint32(4, bytes - 8, true); text(8, 'WAVEfmt '); wav.setUint32(16, 16, true);
      wav.setUint16(20, 1, true); wav.setUint16(22, 1, true); wav.setUint32(24, 48000, true);
      wav.setUint32(28, 96000, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true);
      text(36, 'data'); wav.setUint32(40, bytes - 44, true);
      return (await fetch(url, { method: 'PUT', headers, body: wav.buffer, credentials: 'omit' })).status;
    }, { url: reserved.body.upload_url, headers: reserved.body.upload_headers, bytes: size });
    expect(put).toBe(200);
    const path = `/music/beat-projects/${id}/takes/${reserved.body.take_id}`;
    expect((await api(second, path, { method: 'POST', body: {} })).status).toBe(200);
    const link = await api(first, path);
    expect(link.status).toBe(200);
    const read = await first.evaluate(async url => {
      const bytes = new Uint8Array(await (await fetch(url, { credentials: 'omit' })).arrayBuffer());
      return { length: bytes.length, head: String.fromCharCode(...bytes.slice(0, 4)) };
    }, link.body.url);
    expect(read).toEqual({ length: size, head: 'RIFF' });
  });

  test('the data export returns every section, with this beat, its versions and its recording', async () => {
    const id = beatIdOf(second);
    const started = await api(second, '/account/export', { method: 'POST' });
    expect(started.status, `export start: ${started.body.error || 'ok'}`).toBe(200);
    expect(started.body.sections).toEqual(expect.arrayContaining(['music_beats', 'music_beat_versions']));
    const read = async section => {
      const rows = [];
      for (let cursor = null, pages = 0; pages < 200; pages++) {
        const query = new URLSearchParams({ section, ...(cursor ? { after: cursor.after, key: cursor.key } : {}) });
        const page = await api(second, `/account/export/${started.body.export_id}?${query}`);
        if (page.status === 429) { await second.waitForTimeout(Math.min(60, page.body.retry_after_seconds || 5) * 1000); continue; }
        expect(page.status, `${section}: ${page.body.error || 'ok'}`).toBe(200);
        rows.push(...page.body.rows);
        cursor = page.body.next;
        if (!cursor) return rows;
      }
      throw new Error(`${section} did not finish`);
    };
    const counts = {};
    let beats, versions;
    for (const section of started.body.sections) {
      const rows = await read(section);
      counts[section] = rows.length;
      if (section === 'music_beats') beats = rows;
      if (section === 'music_beat_versions') versions = rows;
    }
    console.log('export rows by section', JSON.stringify(counts));
    const beat = beats.find(row => row.beat_id === id);
    expect(beat?.title).toBe(`${RUN} discarded`);
    expect(beat.takes.map(take => take.status)).toEqual(['ready']);
    expect(versions.filter(row => row.project_id === beat.id).length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify([beats, versions])).not.toMatch(/r2_key|idempotency|user_id/);
  });

  test('removing from the account keeps the copy on the device', async () => {
    const id = beatIdOf(second);
    await saved(second);
    await second.goto('/app/music/beats');
    second.once('dialog', dialog => dialog.accept());
    await second.getByRole('listitem').filter({ hasText: `${RUN} discarded` })
      .getByRole('button', { name: 'Remove from account' }).click();
    await expect(second.getByText('Removed from your account. Device copies stay on their devices.')).toBeVisible({ timeout: SYNC_TIMEOUT });
    expect((await api(second, `/music/beat-projects/${id}`)).status).toBe(404);
    await expect(second.getByRole('heading', { name: `${RUN} discarded` })).toBeVisible();
  });
});
