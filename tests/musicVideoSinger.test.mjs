import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildProductionLook, buildStoryboard, CHARACTER_MAX, LOOK_MAX, songSinger, textProblem } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { parseMusicVideoQuote } from '../lib/musicVideoInput.js';
import { translator } from '../lib/i18n/translate.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const ID = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const words = async (locale) => translator(locale, { ...(await appMessagesFor(locale)), ...(await import(`../lib/i18n/messages/app/${locale}.mjs`)).default });
const t = await words('en');
const twoShots = { durationMs: 60000, startMs: 0, lengthSeconds: 15 };

test('the singer comes from the song itself: its style words and its Instrumental flag', () => {
  assert.equal(songSinger({ style: 'folk, [Smart direction: Voice: Female vocal]', instrumental: false }), 'female');
  assert.equal(songSinger({ style: 'grunge with male vocals' }), 'male');
  assert.equal(songSinger({ style: 'soft female voice, woman singing' }), 'female', '"female" is not read as "male"');
  assert.equal(songSinger({ style: 'duet, male and female vocals' }), null, 'two singers name no single performer');
  assert.equal(songSinger({ style: 'Female vocal', instrumental: true }), null, 'an instrumental has no singer');
  assert.equal(songSinger({ style: 'lo-fi piano' }), null);
  assert.equal(songSinger(undefined), null);
});

test('a female-vocal song pins the same female singer in every shot of a singing video', () => {
  for (const mode of ['sing', 'sing-story']) {
    const look = buildProductionLook({ mode, character: '', style: 'y'.repeat(79), singer: 'female' });
    assert.match(look, /Same female singer each shot: dark hair, jacket/);
    assert.equal(textProblem(look, LOOK_MAX), null, `${mode} must fit the server look limit`);
    assert.match(buildProductionLook({ mode, character: '', style: 'Noir', singer: 'male' }), /Same male singer each shot/);
  }
  assert.doesNotMatch(buildProductionLook({ mode: 'story', character: '', style: 'Noir', singer: 'female' }), /singer/);
  // A typed character replaces the default performer in the look; the character itself goes into every shot (promptRules).
  const typed = buildProductionLook({ mode: 'sing', character: 'x'.repeat(CHARACTER_MAX), style: 'y'.repeat(79), singer: 'female' });
  assert.doesNotMatch(typed, /Same female singer/, 'a typed character still wins over the default performer');
  assert.doesNotMatch(typed, /Main character/, 'the character is not put in the look');
  assert.match(buildProductionLook({ mode: 'sing', character: '', style: 'Noir' }), /Same performer in every shot/, 'unknown singer keeps the neutral default');
});

test('Sing + Story mixes performance and story shots, so its storyboard differs from Story', () => {
  const lyrics = 'first line\nsecond line\nthird line\nfourth line';
  const story = buildStoryboard(t, { lyrics, part: twoShots, mode: 'story' });
  const mixed = buildStoryboard(t, { lyrics, part: twoShots, mode: 'sing-story' });
  const sing = buildStoryboard(t, { lyrics, part: twoShots, mode: 'sing' });
  assert.equal(story.length, 2);
  assert.notDeepEqual(mixed, story);
  assert.ok(story.every((shot) => !shot.includes('The singer')));
  assert.match(mixed[0], /The singer/);
  assert.equal(mixed[1], story[1], 'the story half keeps the Story shot');
  assert.ok(sing.every((shot) => shot.includes('The singer')));
  assert.deepEqual(buildStoryboard(t, { lyrics, part: twoShots }), story, 'no mode is Story, as before');
  assert.ok(buildStoryboard(t, { lyrics: null, part: twoShots, mode: 'sing' }).every((shot) => shot.includes('The singer')));
});

test('every mode builds a storyboard the quote route accepts, in every language', async () => {
  for (const { code: locale } of LOCALES) {
    const tr = await words(locale);
    for (const mode of ['story', 'sing-story', 'sing', 'scenery']) {
      for (const lyrics of [null, 'a line\n'.repeat(30)]) {
        const shots = buildStoryboard(tr, { lyrics, part: { ...twoShots, lengthSeconds: 30 }, mode });
        assert.ok(shots.every((shot) => !/app\.music\.video/.test(shot)), `${locale} ${mode} has every key`);
        assert.equal(parseMusicVideoQuote({ version_id: ID(1), start_ms: 0, length_seconds: 30, aspect: '9:16', resolution: '720p', look: 'own', shots }).ok, true, `${locale} ${mode}`);
      }
    }
  }
});

test('the web form sends the song singer and rebuilds untouched boxes when the mode changes', () => {
  const source = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8');
  const rules = readFileSync(new URL('../app/veyrnox/_lib/music/video/promptRules.mjs', import.meta.url), 'utf8');
  assert.match(source, /singer: song\.singer \?\? null/);
  assert.match(rules, /buildProductionLook\(\{ mode: mvMode, style, character, singer \}\)/);
  assert.match(source, /buildStoryboard\(t, \{ lyrics: useLyrics \? nextSong\.lyrics : null, part: \{ \.\.\.nextPart, durationMs: nextSong\.durationMs \}, mode: nextMode, templateId: template, shotSeconds: modelOf\(id, nextPart\.aspect\)\.shotSeconds \}\)/);
  assert.match(source, /singer: songSinger\(picked\.about\) \?\? picked\.singer \?\? null/);
  assert.match(source, /const changeMode = \(value\) => \{ setMvMode\(value\); setBoard\(\(current\) => \(song && current \? refit\(song, part, current, lyricGuide, value, templateId, modelId\) : current\)\); \};/);
  assert.match(source, /const chooseIdea = \(idea\) => \{ changeMode\(idea\.mode\);/);
  assert.doesNotMatch(source, /onClick=\{\(\) => form\.setMvMode\(/);
});

test('the finished video on its page shows a first frame, not a black 0:00 box, before play', () => {
  const clip = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoClip.jsx', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoDetail.jsx', import.meta.url), 'utf8');
  assert.match(clip, /export function VideoClip\(\{ jobId, label, aspect, modelId = 'veo-3\.1-lite-kie', preload = 'metadata', canDelete = false, onDeleted \}\)/);
  assert.match(clip, /<video controls playsInline preload=\{preload\}/);
  assert.match(clip, /onLoadedMetadata=\{showFirstFrame\}/);
  assert.match(clip, /const showFirstFrame = \(event\) => \{ const video = event\.currentTarget; if \(video\.paused && video\.currentTime === 0\) video\.currentTime = FIRST_FRAME_SECONDS; \};/);
  assert.match(detail, /<VideoClip jobId=\{video\.join\.job_id\} modelId="editor-server-render" preload="auto"/);
});
