import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { musicRouteRedirect } from '../lib/musicRouteRedirects.mjs';
import { musicAlbumsEnabled, musicBeatEditorEnabled, musicUiEnabled } from '../lib/musicBackend.js';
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
  { MUSIC_RUNTIME_FLAGS: '{"ui":true,"schema":true,"library":true,"distribution":true,"publication":true,"playlists":true,"albums":true}' },
  { MUSIC_RUNTIME_FLAGS: '{"ui":true,"schema":true,"library":true,"distribution":true,"publication":true,"playlists":true}' },
  { MUSIC_RUNTIME_FLAGS: '{"schema":true,"library":true,"distribution":true,"publication":true,"playlists":true,"albums":true}' },
  { MUSIC_RUNTIME_FLAGS: '{"ui":true,"schema":true,"library":true,"distribution":true,"publication":true,"playlists":true,"albums":true}', MUSIC_PLAYLISTS_ENABLED: 'false' },
];

test('music routes redirect on exactly the switches their pages redirect on', () => {
  for (const env of ENVS) {
    const label = JSON.stringify(env);
    assert.deepEqual(musicRouteRedirect('/app/music/studio', env),
      musicBeatEditorEnabled(env) ? { pathname: '/app/music/beats', status: 307 } : null, label);
    assert.deepEqual(musicRouteRedirect('/app/music/voices', env),
      musicVoicesSchemaReady(env) ? null : { pathname: '/app/music/library', status: 307 }, label);
    assert.deepEqual(musicRouteRedirect('/app/music/workspaces/', env), { pathname: '/app/music/library', status: 308 }, label);
    assert.deepEqual(musicRouteRedirect('/app/music/albums', env),
      musicUiEnabled(env) && musicAlbumsEnabled(env) ? null : { pathname: '/app/music/library', status: 307 }, label);
    assert.deepEqual(musicRouteRedirect('/app/music/studio/song-1', env),
      musicBeatEditorEnabled(env) ? { pathname: '/app/music/beats/new', search: '?song=song-1', status: 307 } : null, label);
  }
});

test('a studio song id is decoded once and only ever lands in the query', () => {
  const env = { MUSIC_UI_ENABLED: 'true', MUSIC_BEAT_EDITOR_ENABLED: 'true' };
  assert.deepEqual(musicRouteRedirect('/app/music/studio/a%20b%26c%3D1', env), { pathname: '/app/music/beats/new', search: '?song=a%20b%26c%3D1', status: 307 });
  assert.deepEqual(musicRouteRedirect('/app/music/studio/%2F%2Fevil.com/', env), { pathname: '/app/music/beats/new', search: '?song=%2F%2Fevil.com', status: 307 });
  // A malformed escape is left to the page, which answers it as before.
  assert.equal(musicRouteRedirect('/app/music/studio/%E0%A4%A', env), null);
  assert.equal(musicRouteRedirect('/app/music/studio/a/b', env), null);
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
      ['/app/music/albums?x=1', 'https://veyrnox.ai/app/music/library?x=1', 307],
      ['/app/music/studio/s%201?x=1', 'https://veyrnox.ai/app/music/beats/new?song=s%201', 307],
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
