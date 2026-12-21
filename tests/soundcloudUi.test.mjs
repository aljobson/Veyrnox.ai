import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { playerUrl, publishBody, returnPath, sendUnclear, signInUrl, soundcloudErrorKey, splitTags } from '../app/veyrnox/_components/music/musicSoundcloudForm.js';
import { parsePublish } from '../lib/music/soundcloudPublish.js';
import { refusal } from '../lib/music/soundcloudRoute.js';
import { musicRuntimeFlag, MUSIC_RUNTIME_FLAG_NAMES } from '../lib/musicRuntime.js';
import { LOCALES } from '../lib/i18n/locales.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const SONG = '11111111-1111-4111-8111-111111111111';
const english = (await import('../lib/i18n/messages/app/en/music-soundcloud.mjs')).default;

test('the switch exists and is off until somebody turns it on', () => {
  assert.ok(MUSIC_RUNTIME_FLAG_NAMES.includes('soundcloudPublish'));
  assert.equal(musicRuntimeFlag('soundcloudPublish', {}), false);
  assert.equal(musicRuntimeFlag('soundcloudPublish', { MUSIC_RUNTIME_FLAGS: '{"soundcloudPublish":true}' }), true);
  assert.match(read('wrangler.jsonc'), /"MUSIC_RUNTIME_FLAGS": "[^\n]*\\"soundcloudPublish\\":true/);
});

test('the menu item and the dialog follow the switch', () => {
  assert.match(read('app/veyrnox/app/music/songs/[id]/page.js'), /soundcloud=\{soundcloudPublishEnabled\(\)\}/);
  assert.match(read('app/veyrnox/_components/music/MusicServerSongDetail.jsx'), /onSoundcloud=\{soundcloud \? /);
  assert.match(read('app/veyrnox/_components/music/MusicSongActions.jsx'), /typeof onSoundcloud === 'function' \? /);
  assert.match(read('app/veyrnox/music/soundcloud/callback/layout.js'), /if \(!soundcloudPublishEnabled\(\)\) notFound\(\)/);
});

test('what the form sends is what the server accepts, and it is private unless public was picked', () => {
  const body = publishBody({ versionId: SONG, title: ' Night ', description: '', tags: 'lo fi, "house", house,,', sharing: undefined, rights: true });
  assert.deepEqual(body.tags, ['lo fi', 'house']);
  assert.equal(body.sharing, 'private');
  const parsed = parsePublish({ ...body, idempotency_key: 'soundcloud.12345678' });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.title, 'Night');
  assert.equal(parsed.tagList, '"lo fi" house');
  assert.equal(parsePublish({ ...publishBody({ versionId: SONG, title: 'x', description: '', tags: '', sharing: 'public', rights: false }), idempotency_key: 'soundcloud.12345678' }).error, 'rights_confirmation_required');
  assert.equal(splitTags('a,'.repeat(5)).length, 1);
});

test('a lost answer is never called a failure, and a clear refusal is never called unknown', () => {
  for (const error of [undefined, new Error('x'), { code: 'network_error' }, { code: 'temporarily_unavailable', status: 502 }]) assert.equal(sendUnclear(error), true);
  for (const error of [{ code: 'soundcloud_verification_unavailable', status: 503 }, { code: 'song_on_hold', status: 403 }, { code: 'title_invalid', status: 400 }]) assert.equal(sendUnclear(error), false);
});

test('only SoundCloud’s own sign-in page can be opened', () => {
  assert.ok(signInUrl('https://secure.soundcloud.com/authorize?client_id=x'));
  for (const url of ['https://secure.soundcloud.com.evil.test/authorize', 'http://secure.soundcloud.com/authorize', 'javascript:alert(1)', 'https://secure.soundcloud.com/other', undefined]) assert.equal(signInUrl(url), null);
});

test('the player is SoundCloud’s own and only for a public, finished song', () => {
  const row = { state: 'published', sharing: 'public', url: 'https://soundcloud.com/a/b' };
  assert.equal(playerUrl(row), 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fa%2Fb&auto_play=false&show_comments=false');
  for (const change of [{ sharing: 'private' }, { state: 'unknown_outcome' }, { url: null }]) assert.equal(playerUrl({ ...row, ...change }), null);
});

test('after signing in the person goes to their song or the library, never to another address', () => {
  assert.equal(returnPath(SONG), `/app/music/songs/${SONG}`);
  for (const value of [null, '//evil.test', '../x']) assert.equal(returnPath(value), '/app/music/library');
});

test('the one-time code leaves the address bar before anything is sent', () => {
  const page = read('app/veyrnox/music/soundcloud/callback/page.js');
  assert.ok(page.indexOf('history.replaceState') > 0 && page.indexOf('history.replaceState') < page.indexOf("gatewayFetch('/music"));
  assert.match(read('app/veyrnox/music/soundcloud/callback/layout.js'), /index: false, follow: false \}, referrer: 'no-referrer'/);
});

test('every server refusal has its own words', async () => {
  for (const code of ['PAID_PLAN_REQUIRED', 'SOUNDCLOUD_SUBSCRIPTION_REQUIRED', 'SOUNDCLOUD_QUOTA_EXHAUSTED', 'SOUNDCLOUD_RECONNECT_REQUIRED', 'SOUNDCLOUD_PUBLISH_CONFLICT', 'RIGHTS_OR_MODERATION_HOLD', 'SOUNDCLOUD_FILE_TOO_LARGE', 'SOUNDCLOUD_FILE_UNSUPPORTED', 'PUBLICATION_NOT_ALLOWED', 'OAUTH_ATTEMPT_EXPIRED', 'SONG_NOT_FOUND']) {
    const { error } = await refusal(code).json();
    const key = soundcloudErrorKey(error);
    assert.notEqual(key, 'app.music.soundcloud.error.other', code);
    assert.ok(english[key], code);
  }
});

test('every language has every line, with the same placeholders and no em dash', async () => {
  const marks = text => (text.match(/\{\w+\}/g) || []).sort().join();
  for (const { code } of LOCALES) {
    const messages = (await import(`../lib/i18n/messages/app/${code}/music-soundcloud.mjs`)).default;
    assert.deepEqual(Object.keys(messages), Object.keys(english), code);
    for (const [key, value] of Object.entries(messages)) {
      assert.ok(value.trim() && !value.includes('—'), `${code} ${key}`);
      assert.equal(marks(value), marks(english[key]), `${code} ${key}`);
    }
    if (code !== 'en') assert.notEqual(messages['app.music.soundcloud.connect'], english['app.music.soundcloud.connect'], code);
  }
});

test('the page SoundCloud returns to brings its own words, because it sits outside the app', () => {
  const layout = read('app/veyrnox/music/soundcloud/callback/layout.js');
  assert.match(layout, /<I18nProvider locale=\{locale\}[^>]+messages=\{messages\}>/);
  assert.match(layout, /key\.startsWith\('app\.music\.soundcloud\.'\)/);
  for (const key of read('app/veyrnox/music/soundcloud/callback/page.js').match(/'app\.[^']+'/g)) assert.ok(english[key.slice(1, -1)]?.length && key.startsWith("'app.music.soundcloud."), key);
});
