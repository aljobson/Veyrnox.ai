import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import {
  MUSIC_DISCOVER_BEATS,
  MUSIC_SAMPLE_DIRECTION_MAX,
  buildMusicSamplePrompt,
  getMusicDiscoverSeed,
  normalizeMusicSampleMix,
} from '../lib/musicDiscover.js';

const discoverUrl = new URL('../app/veyrnox/_components/music/MusicDiscover.jsx', import.meta.url);
const createUrl = new URL('../app/veyrnox/_components/music/MusicServerStudio.jsx', import.meta.url);
const createPageUrl = new URL('../app/veyrnox/app/music/create/page.js', import.meta.url);
const navUrl = new URL('../app/veyrnox/_components/music/MusicPreviewShell.jsx', import.meta.url);

test('the discovery library exposes one hundred unique original seed recipes with thumbnails', async () => {
  assert.equal(MUSIC_DISCOVER_BEATS.length, 100);
  assert.equal(new Set(MUSIC_DISCOVER_BEATS.map((beat) => beat.id)).size, MUSIC_DISCOVER_BEATS.length);
  assert.equal(new Set(MUSIC_DISCOVER_BEATS.map((beat) => beat.section)).size, 5);
  assert.equal(new Set(MUSIC_DISCOVER_BEATS.map((beat) => beat.mood)).size, 20);
  for (const beat of MUSIC_DISCOVER_BEATS) {
    assert.match(beat.id, /^[a-z0-9-]+$/);
    assert.match(beat.artwork, /^\/music-discover\/samples\/[a-z0-9-]+\.svg$/);
    assert.ok(beat.recipe.length > 80 && beat.recipe.length < 260);
    assert.ok(beat.bpm >= 76 && beat.bpm <= 144);
    await access(new URL(`../public${beat.artwork}`, import.meta.url));
  }
});

test('sample handoff is allowlisted and always remains inside the 500-character quote boundary', () => {
  const seed = getMusicDiscoverSeed('neon-rain');
  assert.equal(seed.title, 'Neon Rain');
  assert.equal(getMusicDiscoverSeed('unknown-seed'), null);
  assert.equal(getMusicDiscoverSeed(['neon-rain']), null);
  assert.equal(buildMusicSamplePrompt({ id: 'unknown-seed' }, 'copy anything'), '');
  const prompt = buildMusicSamplePrompt({ id: seed.id }, 'x'.repeat(MUSIC_SAMPLE_DIRECTION_MAX + 40));
  assert.ok(prompt.length <= 500);
  assert.match(prompt, /New direction: x{200}$/);
  assert.match(buildMusicSamplePrompt(seed), /fresh instrumental variation/);
});

test('sample mix handoff clamps controls and adds an explicit production direction', () => {
  const seed = getMusicDiscoverSeed('neon-rain');
  const mix = normalizeMusicSampleMix({ tempo: 4, drums: -20, bass: 65.4, melody: '40' });
  assert.deepEqual(mix, { tempo: 1.25, drums: 0, bass: 65, melody: 40 });
  const prompt = buildMusicSamplePrompt(seed, 'keep the chorus spacious', mix);
  assert.match(prompt, /125% speed, drums 0%, bass 65%, melody 40%/);
  assert.match(prompt, /New direction: keep the chorus spacious$/);
  assert.ok(prompt.length <= 500);
});

test('discover provides playable cards, filters, cover art and a transparent recipe handoff', async () => {
  const source = await readFile(discoverUrl, 'utf8');
  assert.match(source, /musicDiscover\.sample/);
  assert.match(source, /startMusicSamplePreview/);
  assert.match(source, /Listen · 12 sec/);
  assert.match(source, /Mix &amp; tempo/);
  assert.match(source, /Listen to this mix/);
  assert.match(source, /Show \{Math\.min\(PAGE_SIZE/);
  assert.match(source, /musicDiscover\.searchPlaceholder/);
  assert.match(source, /musicDiscover\.note/);
  assert.match(source, /<Image src=\{beat\.artwork\}/);
  assert.match(source, /h-16 w-16/);
  assert.match(source, /sm:h-20 sm:w-20/);
  assert.match(source, /sizes="80px"/);
  assert.doesNotMatch(source, /aspect-square/);
});

test('create resolves only known sample ids and keeps the new direction separate from the seed card', async () => {
  const [page, create] = await Promise.all([readFile(createPageUrl, 'utf8'), readFile(createUrl, 'utf8')]);
  assert.match(page, /getMusicDiscoverSeed\(sampleId\)/);
  assert.match(page, /normalizeMusicSampleMix/);
  assert.match(page, /sampleMix=\{sampleMix\}/);
  assert.match(page, /sampleSeed=\{sampleSeed\}/);
  const simple = await readFile(new URL('../app/veyrnox/_components/music/MusicSimpleFields.jsx', import.meta.url), 'utf8');
  const suno = await readFile(new URL('../app/veyrnox/_components/music/SunoSimpleFields.jsx', import.meta.url), 'utf8');
  assert.match(simple, /MusicSampleSeedCard seed=\{activeSeed\} mix=\{activeMix\}/);
  assert.match(create, /<SunoSimpleFields[^>]*sampleSeed=\{activeSeed\} sampleMix=\{activeMix\} onRemoveSample=/);
  assert.match(suno, /<MusicSampleSeedCard seed=\{sampleSeed\} mix=\{sampleMix\} onRemove=\{onRemoveSample\}/);
  assert.match(create, /buildMusicSamplePrompt\(activeSeed, description, activeMix\)/);
  assert.match(simple, /<MusicPromptBox value=\{description\}/);
  assert.match(simple, /<MusicCreateAction request=\{request\}/);
});

test('Music navigation keeps Discover out of the primary creation workflow', async () => {
  const source = await readFile(navUrl, 'utf8');
  assert.doesNotMatch(source, /href: '\/app\/music\/discover', label: 'Discover'/);
});

test('every Discover string is translated in all eleven languages', async () => {
  const { default: en } = await import('../lib/i18n/messages/en.mjs');
  const keys = Object.keys(en).filter((key) => key.startsWith('musicDiscover.'));
  assert.ok(keys.length >= 50);
  for (const locale of ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const { default: catalog } = await import(`../lib/i18n/messages/${locale}.mjs`);
    for (const key of keys) {
      assert.equal(typeof catalog[key], 'string', `${locale} ${key}`);
      const slots = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
      assert.equal(slots(catalog[key]), slots(en[key]), `${locale} ${key} slots`);
    }
  }
});

test('preview clips resolve only known starts, each with a served file and a 48-bar waveform', async () => {
  const { MUSIC_PREVIEW_CLIPS, musicPreviewClipFor } = await import('../lib/musicPreviewClips.js');
  assert.equal(musicPreviewClipFor('../etc/passwd'), null);
  assert.equal(musicPreviewClipFor(['neon-rain']), null);
  assert.equal(musicPreviewClipFor('toString'), null);
  for (const [id, clip] of Object.entries(MUSIC_PREVIEW_CLIPS)) {
    assert.ok(getMusicDiscoverSeed(id), `${id} is a Discover start`);
    assert.equal(clip.src, `/music-discover/previews/${id}.mp3`);
    assert.ok(clip.seconds > 0 && clip.seconds <= 30);
    assert.equal(clip.peaks.length, 48);
    assert.ok(clip.peaks.every((peak) => peak >= 0 && peak <= 1));
    await access(new URL(`../public${clip.src}`, import.meta.url));
  }
});

test('every start in a genre has its own sound, not one sentence with the tempo changed', () => {
  const styles = MUSIC_DISCOVER_BEATS.map((beat) => beat.recipe.split('. Instrumental,')[0]);
  assert.equal(new Set(styles).size, MUSIC_DISCOVER_BEATS.length);
  for (const beat of MUSIC_DISCOVER_BEATS) assert.match(beat.recipe, new RegExp(`Instrumental, ${beat.bpm} BPM, ${beat.musicalKey}$`));
});

test('the mixer names its tempo slider by the visible label and promises only what Listen plays', async () => {
  const source = await readFile(discoverUrl, 'utf8');
  assert.match(source, /id="sample-tempo" label="Sample tempo" value/);
  assert.doesNotMatch(source, /Fine tempo|Hear every change/);
  assert.match(source, /recorded \? 'Press Listen to hear a tempo change\. Drums, bass and melody changes apply when you Create\.' : 'Change the mix, then press Listen to hear it before you Create\.'/);
});
