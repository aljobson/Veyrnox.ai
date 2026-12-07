#!/usr/bin/env node
// Turns full Suno takes of Discover starts into short preview clips and rewrites lib/musicPreviewClips.js.
//
//   node scripts/music-preview-clips.mjs <folder of <start-id>.mp3 files>
//
// For each take it finds the loudest 12-second stretch (skipping quiet intros), cuts it with short fades to
// public/music-discover/previews/<id>.mp3 at 128 kbps, and records 48 waveform peaks. Existing clips not in the
// folder are kept. Needs ffmpeg on PATH. Spends nothing: the takes are made beforehand.
import { execFileSync } from 'node:child_process';
import { readdirSync, mkdirSync, existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, basename, resolve } from 'node:path';
import { getMusicDiscoverSeed } from '../lib/musicDiscover.js';
import { MUSIC_PREVIEW_CLIPS } from '../lib/musicPreviewClips.js';

const CLIP_SECONDS = 12;
const PEAK_COUNT = 48;
const ANALYSIS_RATE = 8000;
const root = resolve(new URL('..', import.meta.url).pathname);
const outDir = join(root, 'public/music-discover/previews');
const manifestPath = join(root, 'lib/musicPreviewClips.js');

function decodeMono(file, rate, start = 0, seconds = 0) {
  const args = ['-v', 'error'];
  if (start) args.push('-ss', String(start));
  args.push('-i', file);
  if (seconds) args.push('-t', String(seconds));
  args.push('-ac', '1', '-ar', String(rate), '-f', 'f32le', '-');
  const raw = execFileSync('ffmpeg', args, { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
}

function loudestStart(samples, rate) {
  const perSecond = [];
  for (let at = 0; at + rate <= samples.length; at += rate) {
    let sum = 0;
    for (let index = at; index < at + rate; index += 1) sum += samples[index] * samples[index];
    perSecond.push(sum);
  }
  if (perSecond.length <= CLIP_SECONDS) return 0;
  let best = 0;
  let bestEnergy = -1;
  for (let second = 0; second + CLIP_SECONDS <= perSecond.length; second += 1) {
    const energy = perSecond.slice(second, second + CLIP_SECONDS).reduce((total, value) => total + value, 0);
    if (energy > bestEnergy) {
      bestEnergy = energy;
      best = second;
    }
  }
  return best;
}

function peaksOf(samples) {
  const size = Math.floor(samples.length / PEAK_COUNT);
  const raw = Array.from({ length: PEAK_COUNT }, (_, bar) => {
    let max = 0;
    for (let index = bar * size; index < (bar + 1) * size; index += 1) max = Math.max(max, Math.abs(samples[index]));
    return max;
  });
  const top = Math.max(...raw) || 1;
  return raw.map((value) => Math.round((value / top) * 100) / 100);
}

function makeClip(file, id) {
  const start = loudestStart(decodeMono(file, ANALYSIS_RATE), ANALYSIS_RATE);
  const target = join(outDir, `${id}.mp3`);
  const fadeOut = CLIP_SECONDS - 0.6;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(start), '-i', file, '-t', String(CLIP_SECONDS),
    '-af', `afade=t=in:d=0.3,afade=t=out:st=${fadeOut}:d=0.6`, '-ac', '2', '-b:a', '128k', '-map_metadata', '-1', target]);
  const peaks = peaksOf(decodeMono(target, ANALYSIS_RATE));
  return { src: `/music-discover/previews/${id}.mp3`, seconds: CLIP_SECONDS, peaks };
}

const folder = process.argv[2];
if (!folder || !existsSync(folder)) {
  console.error('Usage: node scripts/music-preview-clips.mjs <folder of <start-id>.mp3 files>');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const clips = { ...MUSIC_PREVIEW_CLIPS };
for (const name of readdirSync(folder).filter((entry) => entry.endsWith('.mp3')).sort()) {
  const id = basename(name, '.mp3');
  if (!getMusicDiscoverSeed(id)) {
    console.error(`skip ${name}: not a Discover start id`);
    continue;
  }
  clips[id] = makeClip(join(folder, name), id);
  console.error(`clip ${id}`);
}

const entries = Object.keys(clips).sort().map((id) => {
  const { src, seconds, peaks } = clips[id];
  return `  '${id}': Object.freeze({ src: '${src}', seconds: ${seconds}, peaks: Object.freeze([${peaks.join(', ')}]) }),`;
});
const source = await import('node:fs/promises').then(({ readFile }) => readFile(manifestPath, 'utf8'));
const next = source.replace(/export const MUSIC_PREVIEW_CLIPS = Object\.freeze\(\{[\s\S]*?\n?\}\);/,
  `export const MUSIC_PREVIEW_CLIPS = Object.freeze({\n${entries.join('\n')}\n});`);
await writeFile(manifestPath, next);
console.error(`${entries.length} clips in lib/musicPreviewClips.js`);
