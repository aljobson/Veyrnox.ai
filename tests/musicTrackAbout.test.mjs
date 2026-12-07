import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trackAbout, formatTrackLength } from '../app/veyrnox/_lib/music/trackAbout.mjs';
import en from '../lib/i18n/messages/app/en/music-suno.mjs';

const t = (key, vars = {}) => {
  const text = en[key];
  if (typeof text !== 'string') throw new Error(`missing key ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
};

test('a generated track reads as its style plus vocals, tempo, key and length', () => {
  const about = { style: 'lo-fi chill beat with soft piano', instrumental: true, bpm: 92, key_scale: 'A Minor', duration_seconds: 61, operation: 'generation' };
  assert.deepEqual(trackAbout(about, t), { style: 'lo-fi chill beat with soft piano', facts: ['Instrumental', '92 BPM', 'A minor', '1:01'] });
  assert.deepEqual(trackAbout({ instrumental: false, key_scale: 'F# Major' }, t).facts, ['Vocals', 'F# major']);
});

test('a beat editor mix has no prompt, so it names where it came from', () => {
  assert.deepEqual(trackAbout({ operation: 'studio_mixdown', duration_seconds: 45 }, t), { style: null, facts: ['Beat editor mix', '0:45'] });
});

test('missing or malformed facts are left out instead of shown wrong', () => {
  assert.deepEqual(trackAbout(undefined, t), { style: null, facts: [] });
  assert.deepEqual(trackAbout({ style: '   ', bpm: 'fast', key_scale: 'H Minor', duration_seconds: 0 }, t), { style: null, facts: [] });
  assert.equal(formatTrackLength(125.4), '2:05');
  assert.equal(formatTrackLength(null), null);
});

test('the Library row renders the description', () => {
  const source = readFileSync(new URL('../app/veyrnox/_components/music/MusicServerLibrary.jsx', import.meta.url), 'utf8');
  assert.match(source, /<TrackAbout about=\{song\.about\} workspaceName=\{song\.workspace_name\} \/>/);
});
