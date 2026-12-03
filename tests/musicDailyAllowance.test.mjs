import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { musicDailyCreditsEnabled } from '../lib/musicBackend.js';
import { POST as createMusicQuote } from '../app/api/v1/music/generation-quotes/route.js';

const migration = new URL('../packages/db/schema/supabase/0601_music_daily_allowance.sql', import.meta.url);

test('the retired daily-credit schema remains dark by default', async () => {
  assert.equal(musicDailyCreditsEnabled({}), false);
  const sql = await readFile(migration, 'utf8');
  assert.match(sql, /VALUES\(true,false,10,100\)/);
});

test('web Music routes never advertise or call a free allowance', async () => {
  const [entitlements, quotes, generations, state, studio] = await Promise.all([
    readFile(new URL('../app/api/v1/music/entitlements/route.js', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/v1/music/generation-quotes/route.js', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/v1/music/generations/route.js', import.meta.url), 'utf8'),
    readFile(new URL('../app/veyrnox/_components/music/useMusicServerState.js', import.meta.url), 'utf8'),
    readFile(new URL('../app/veyrnox/_components/music/MusicServerStudio.jsx', import.meta.url), 'utf8'),
  ]);
  for (const source of [entitlements, quotes, generations, state, studio]) {
    assert.doesNotMatch(source, /daily_allowance|dailyAllowance|daily_free_candidates|dailyCovered/);
  }
  assert.match(quotes, /rpc\('music_create_quote'/);
  assert.match(quotes, /rpc\('music_create_custom_quote'/);
  assert.doesNotMatch(quotes, /music_create_quote_with_daily_allowance/);
  assert.doesNotMatch(quotes, /music_create_custom_quote_with_daily_allowance/);
});

test('a legacy capability bit cannot turn a paid quote into a free quote', async (t) => {
  const original = {
    flags: process.env.MUSIC_RUNTIME_FLAGS,
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  t.after(() => {
    if (original.flags === undefined) delete process.env.MUSIC_RUNTIME_FLAGS;
    else process.env.MUSIC_RUNTIME_FLAGS = original.flags;
    if (original.url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = original.url;
    if (original.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = original.key;
  });
  process.env.SUPABASE_URL = 'https://paid-route.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role';
  process.env.MUSIC_RUNTIME_FLAGS = JSON.stringify({ schema: true, generation: true, dispatch: true, dailyCredits: true });
  const rpcNames = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/rest/v1/model_catalog') return Response.json([{
      active: true, id: 'ace-step', name: 'ACE-Step', modality: 'audio', credits_5s: 4,
      gated_flag: false, provider: 'crun', provider_endpoint: 'crun:suno/music-generate',
      updated_at: '2099-01-01T00:00:00Z',
    }]);
    rpcNames.push(url.pathname.split('/').pop());
    return Response.json({
      ok: true, quote_id: '00000000-0000-4000-8000-000000000010', mode: 'simple',
      model_id: 'ace-step', provider_contract: 'crun-suno-v1', unit_credits: 4,
      total_credits: 8, balance: 20, balance_after: 12, affordable: true,
      expires_at: '2099-01-01T00:10:00Z',
    });
  });
  const response = await createMusicQuote(new Request('https://veyrnox.test/api/v1/music/generation-quotes', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': '00000000-0000-4000-8000-000000000001' },
    body: JSON.stringify({
      mode: 'simple', provider_contract: 'crun-suno-v1', model_id: 'ace-step',
      prompt: 'harbour pop', instrumental: true, suno_model: 'v6', daily_allowance_capable: true,
    }),
  }));
  assert.equal(response.status, 201);
  assert.equal(rpcNames.at(-1), 'music_create_quote');
  const body = await response.json();
  assert.equal(body.total_credits, 8);
  assert.equal(body.balance_after, 12);
  assert.equal('daily_free_candidates' in body, false);
  assert.equal('list_credits' in body, false);
});

test('historical allowance claims remain in the classified privacy export', async () => {
  const [route, privacy] = await Promise.all([
    readFile(new URL('../app/api/v1/account/export/[exportId]/route.js', import.meta.url), 'utf8'),
    readFile(new URL('../lib/privacyExport.js', import.meta.url), 'utf8'),
  ]);
  assert.match(privacy, /'music_daily_allowance'/);
  assert.match(route, /read_music_daily_allowance_export_page/);
});
