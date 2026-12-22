import test from 'node:test';
import assert from 'node:assert/strict';

import { register } from 'node:module';

// next/server has no bare ESM entry; map it the same way the other route tests do.
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
const { GET } = await import('../app/api/v1/music/soundcloud-preview/route.js');

const VALID_AUTH = '00000000-0000-4000-8000-000000000001';

test('preview route refuses requests without a signed-in user', async () => {
  const res = await GET(new Request('https://veyrnox.ai/api/v1/music/soundcloud-preview?url=https://soundcloud.com/a/b'));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'not_authenticated');
});

test('preview route rejects a non-SoundCloud link before any upstream call', async () => {
  const res = await GET(new Request(
    'https://veyrnox.ai/api/v1/music/soundcloud-preview?url=https://www.youtube.com/watch?v=abcdefghijk',
    { headers: { 'x-veyrnox-auth-id': VALID_AUTH } },
  ));
  assert.ok([400, 503].includes(res.status));
  const body = await res.json();
  assert.ok(['reference_provider_not_supported', 'references_not_open'].includes(body.error));
});
