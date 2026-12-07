import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { musicRouteRedirect } from '../lib/musicRouteRedirects.mjs';
import { musicBeatEditorEnabled } from '../lib/musicBackend.js';
import { musicVoicesSchemaReady } from '../lib/musicVoices.js';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c);}`));
const { middleware } = await import('../middleware.js');

const ENVS = [
  {},
  { MUSIC_UI_ENABLED: 'true' },
  { MUSIC_UI_ENABLED: 'true', MUSIC_BEAT_EDITOR_ENABLED: 'true' },
  { MUSIC_RUNTIME_FLAGS: '{"ui":true,"beatEditor":true}' },
  { MUSIC_RUNTIME_FLAGS: '{"ui":true,"beatEditor":true}', MUSIC_BEAT_EDITOR_ENABLED: 'false' },
  { MUSIC_VOICES_SCHEMA_ENABLED: 'true' },
  { MUSIC_VOICES_SCHEMA_ENABLED: 'false', MUSIC_RUNTIME_FLAGS: 'not json' },
];

test('studio and voices redirect on exactly the switches their pages redirect on', () => {
  for (const env of ENVS) {
    const label = JSON.stringify(env);
    assert.deepEqual(musicRouteRedirect('/app/music/studio', env),
      musicBeatEditorEnabled(env) ? { pathname: '/app/music/beats', status: 307 } : null, label);
    assert.deepEqual(musicRouteRedirect('/app/music/voices', env),
      musicVoicesSchemaReady(env) ? null : { pathname: '/app/music/library', status: 307 }, label);
    assert.deepEqual(musicRouteRedirect('/app/music/workspaces/', env), { pathname: '/app/music/library', status: 308 }, label);
  }
});

test('only the exact music routes redirect', () => {
  for (const path of ['/app/music/studio/abc', '/app/music/voicesx', '/app/music', '/es/app/music/voices', '/app/music/library', '/']) {
    assert.equal(musicRouteRedirect(path, {}), null, path);
  }
});

test('middleware answers a real redirect before the page streams a 200', async () => {
  const saved = { ...process.env };
  try {
    delete process.env.MUSIC_VOICES_SCHEMA_ENABLED;
    process.env.MUSIC_UI_ENABLED = 'true';
    process.env.MUSIC_BEAT_EDITOR_ENABLED = 'true';
    for (const [path, location, status] of [
      ['/app/music/voices?x=1', 'https://veyrnox.ai/app/music/library?x=1', 307],
      ['/app/music/studio', 'https://veyrnox.ai/app/music/beats', 307],
      ['/app/music/workspaces', 'https://veyrnox.ai/app/music/library', 308],
    ]) {
      const res = await middleware(new Request(`https://veyrnox.ai${path}`, { headers: { host: 'veyrnox.ai' } }));
      assert.equal(res.status, status, path);
      assert.equal(res.headers.get('location'), location, path);
      assert.equal(res.headers.get('cache-control'), 'private, no-store, max-age=0', path);
    }
    process.env.MUSIC_VOICES_SCHEMA_ENABLED = 'true';
    const page = await middleware(new Request('https://veyrnox.ai/app/music/voices', { headers: { host: 'veyrnox.ai' } }));
    assert.equal(page.headers.get('location'), null);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
    Object.assign(process.env, saved);
  }
});
