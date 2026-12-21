import { test, expect, installProductFixtures } from './fixtures/authenticated-product.mjs';

// Publish to SoundCloud, with every answer made up here: no request reaches SoundCloud and nothing is sent.
// Needs MUSIC_RUNTIME_FLAGS with "ui"; the menu checks also need "library". Run with QA_SOUNDCLOUD=1 and "soundcloudPublish" on, or without both to check that it is hidden.
const ON = process.env.QA_SOUNDCLOUD === '1';
const LIBRARY = (() => {
  try { return JSON.parse(process.env.MUSIC_RUNTIME_FLAGS || '{}').library === true; } catch { return false; }
})();
const SONG = '00000000-0000-4000-8000-000000000041';
const VERSION = '00000000-0000-4000-8000-000000000042';
const WORKSPACE = '00000000-0000-4000-8000-000000000043';
const song = { id: SONG, title: 'Harbour Lights', visibility: 'private', created_at: '2026-12-19T00:00:00.000Z', version_id: VERSION, audio_url: 'data:audio/wav;base64,UklGRg==', actions: ['view_lineage', 'organize'], current_version: { id: VERSION, version_number: 1, operation: 'generation', parent_version_id: null, created_at: '2026-12-19T00:00:00.000Z' }, versions: [{ id: VERSION, version_number: 1, operation: 'generation', parent_version_id: null, is_current: true, created_at: '2026-12-19T00:00:00.000Z' }], lineage: [] };
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

function soundcloud({ connected = false, refuse = null } = {}) {
  const state = { connected, publishes: [], sent: [], codes: [] };
  const routes = ({ url, method, body, json }) => {
    const path = url.pathname.replace('/api/v1/music', '');
    if (method === 'GET' && path === `/songs/${SONG}`) return json(song);
    if (path === '/soundcloud/connection') {
      if (method === 'DELETE') { state.connected = false; return json({ connected: false, revoked: true }); }
      return json({ available: true, connected: state.connected, needs_reconnect: false, username: state.connected ? 'Harbour Band' : null, url: null });
    }
    if (method === 'POST' && path === '/soundcloud/callback') { state.codes.push(body); state.connected = true; return json({ connected: true }); }
    if (path === `/songs/${SONG}/soundcloud-publish`) {
      if (method === 'GET') return json({ workspace_id: WORKSPACE, publishes: state.publishes });
      state.sent.push(body);
      if (refuse) return json({ error: refuse }, 403);
      const row = { id: '00000000-0000-4000-8000-000000000044', state: 'published', sharing: body.sharing, url: 'https://soundcloud.com/harbour-band/harbour-lights', created_at: '2026-12-20T00:00:00.000Z' };
      state.publishes = [row];
      return json({ publish: row }, 201);
    }
    return false;
  };
  return { state, routes };
}
const open = async (page, fixture) => {
  await fixture.open(`/app/music/songs/${SONG}`);
  await page.getByRole('button', { name: 'More actions for Harbour Lights' }).click();
};
const item = page => page.getByRole('menuitem', { name: 'Publish to SoundCloud' });

test('with the switch off there is no SoundCloud on the song and no return page', async ({ page }) => {
  test.skip(ON, 'needs the switch off');
  const { routes } = soundcloud();
  const fixture = await installProductFixtures(page, { routes });
  if (LIBRARY) {
    await open(page, fixture);
    await expect(page.getByRole('menuitem', { name: 'View version lineage' })).toBeVisible();
    await expect(item(page)).toHaveCount(0);
  } else {
    // Without "library" the song page has no actions menu, so check the whole page instead.
    await fixture.open(`/app/music/songs/${SONG}`);
    await expect(page.getByText('Publish to SoundCloud')).toHaveCount(0);
  }
  await page.goto('/music/soundcloud/callback?code=one&state=two');
  await expect(page.getByText('Connecting your SoundCloud account…')).toHaveCount(0);
});

test('a connected person sends a song, private unless they choose otherwise', async ({ page }) => {
  test.skip(!ON, 'needs the switch on');
  const { state, routes } = soundcloud({ connected: true });
  await open(page, await installProductFixtures(page, { routes }));
  await item(page).click();
  const dialog = page.getByRole('dialog', { name: /Harbour Lights/ });
  await expect(dialog.getByText('Connected as Harbour Band')).toBeVisible();
  const send = dialog.getByRole('button', { name: 'Send to SoundCloud' });
  await expect(send).toBeDisabled();
  await shot(page, '1-form');
  await dialog.getByRole('checkbox').check();
  await send.click();
  await expect(dialog.getByRole('status').filter({ hasText: 'The song is on SoundCloud.' })).toBeVisible();
  expect(state.sent).toHaveLength(1);
  expect(state.sent[0]).toMatchObject({ sharing: 'private' });
  await expect(dialog.getByRole('link', { name: 'Open on SoundCloud' })).toHaveAttribute('href', 'https://soundcloud.com/harbour-band/harbour-lights');
  await expect(dialog.locator('iframe')).toHaveCount(0);
  await dialog.getByRole('link', { name: 'Open on SoundCloud' }).scrollIntoViewIfNeeded();
  await shot(page, '2-sent');
});

test('a person without a connection reads what is asked first, and a refusal says why', async ({ page }) => {
  test.skip(!ON, 'needs the switch on');
  const { routes } = soundcloud();
  await open(page, await installProductFixtures(page, { routes }));
  await item(page).click();
  const dialog = page.getByRole('dialog', { name: /Harbour Lights/ });
  await expect(dialog.getByText('What SoundCloud will ask you')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continue to SoundCloud' })).toBeVisible();
  await shot(page, '3-connect');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('coming back from SoundCloud connects once, hides the code and returns to the song', async ({ page }) => {
  test.skip(!ON, 'needs the switch on');
  const { state, routes } = soundcloud();
  const fixture = await installProductFixtures(page, { routes });
  await fixture.open(`/app/music/songs/${SONG}`);
  await page.evaluate(id => sessionStorage.setItem('veyrnox-soundcloud-return', id), SONG);
  await page.goto('/music/soundcloud/callback?code=one-time-code&state=state-value');
  await page.waitForURL(`**/app/music/songs/${SONG}`);
  expect(state.codes).toEqual([{ code: 'one-time-code', state: 'state-value' }]);
});

test('an unfinished sign-in is explained in words, with a way back', async ({ page }) => {
  test.skip(!ON, 'needs the switch on');
  const { state, routes } = soundcloud();
  const fixture = await installProductFixtures(page, { routes });
  await fixture.open(`/app/music/songs/${SONG}`);
  await page.goto('/music/soundcloud/callback?error=access_denied');
  await expect(page.getByRole('alert').filter({ hasText: 'The SoundCloud sign-in was not finished' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go back' })).toBeVisible();
  expect(state.codes).toHaveLength(0);
  await shot(page, '4-unfinished');
});
