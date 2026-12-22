import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// UAT 22 Dec L-5: /app/music/create showed English to es/fr (heading, upload text, quote note).
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
const KEYS = ['heading', 'modeGroup', 'modeDescribe', 'modeLyrics', 'attachAudio', 'changeAudio', 'attachHint', 'attachedHint',
  'attachedNotice', 'yourTrack', 'currentCreation', 'private', 'landsHere', 'quoteNote'].map((k) => `app.music.suno.create.${k}`);

test('L-5: every Music Create string exists in every language, translated outside English', async () => {
  const { default: en } = await import('../lib/i18n/messages/app/en/music-suno.mjs');
  for (const locale of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${locale}/music-suno.mjs`);
    for (const key of KEYS) {
      assert.ok(messages[key], `${locale} ${key}`);
      if (locale !== 'en' && key !== 'app.music.suno.create.modeDescribe') assert.notEqual(messages[key], en[key], `${locale} ${key} is still English`);
    }
  }
});

test('L-5: the heading, mode tabs, upload text and quote note read the keys', () => {
  const dir = 'app/veyrnox/_components/music/';
  const all = ['MusicServerStudio.jsx', 'MusicCreationModeTabs.jsx', 'MusicSourceUploadPanel.jsx', 'MusicCreateResults.jsx'].map((f) => read(dir + f)).join('\n');
  for (const key of KEYS) assert.ok(all.includes(`t('${key}')`), key);
  for (const english of ['>Create a Song<', 'aria-label="Music creation mode"', "'Attach your audio'", 'Your track will land here.', 'Reviewing a quote does not create']) {
    assert.ok(!all.includes(english), english);
  }
  assert.match(read(dir + 'MusicCreationModeTabs.jsx'), /const \{ t \} = useI18n\(\);/);
  assert.match(read(dir + 'MusicSourceUploadPanel.jsx'), /const \{ t \} = useI18n\(\);/);
});

// Follow-up (QA I-4): Lyrics mode and the open upload panel were still English.
const MORE = ['upload', 'lyricsMode'];

test('L-5: Lyrics mode and upload panel strings exist in every language, translated outside English', async () => {
  const { default: en } = await import('../lib/i18n/messages/app/en/music-suno.mjs');
  const keys = Object.keys(en).filter((key) => MORE.some((part) => key.startsWith(`app.music.suno.${part}.`)));
  assert.ok(keys.length >= 85, `${keys.length} keys`);
  const holes = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
  for (const locale of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${locale}/music-suno.mjs`);
    for (const key of keys) {
      assert.ok(messages[key], `${locale} ${key}`);
      assert.equal(holes(messages[key]), holes(en[key]), `${locale} ${key} placeholders`);
      if (locale !== 'en') assert.notEqual(messages[key], en[key], `${locale} ${key} is still English`);
    }
  }
});

test('L-5: Lyrics mode and the upload panel read the keys, not English', async () => {
  const { default: en } = await import('../lib/i18n/messages/app/en/music-suno.mjs');
  const dir = 'app/veyrnox/_components/music/';
  const files = ['MusicSourceUploadPanel.jsx', 'MusicCreateResults.jsx', 'useMusicLyricsAssistant.jsx', 'SunoCustomDraftFields.jsx'];
  const all = files.map((f) => read(dir + f)).join('\n');
  for (const [key, english] of Object.entries(en)) {
    if (!MORE.some((part) => key.startsWith(`app.music.suno.${part}.`))) continue;
    if (english.length > 12) assert.ok(!all.includes(english), `${key}: "${english}" is still typed in the page`);
  }
  for (const english of ['>Remove<', '>Discard<', '>Generation<', "label: 'Upload'", "'Untitled sound draft'"]) assert.ok(!all.includes(english), english);
  assert.match(read(dir + 'useMusicLyricsAssistant.jsx'), /const \{ t \} = useI18n\(\);/);
});
