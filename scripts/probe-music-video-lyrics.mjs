#!/usr/bin/env node
/**
 * Paid probe for lyric timing in music videos: can server speech-to-text time sung lyrics, and does Crun's vocal split
 * make it better? One Crun Suno song with known lyrics, its vocal split, then ElevenLabs Scribe v2 (fal) on the full
 * mix and on the vocal stem. Each transcript is lined up against the known lyrics with the same aligner the music
 * video uses (app/veyrnox/_lib/music/video/captions.mjs), and the two results are printed side by side.
 *
 * CRUN KEY + FAL KEY, REAL MONEY: one Suno song (two takes), one vocal split, two Scribe calls on a 45 s song.
 * The staging fal key is enough. Read the charges in crun.ai/logs and the fal dashboard afterwards.
 *
 *   node scripts/probe-music-video-lyrics.mjs --keep <empty folder> --yes
 *   (run it in a real terminal and type each key when it asks; typing is hidden and no key is stored)
 *
 * It does not touch Veyrnox: no database, no jobs, no ledger. Files written under the folder: mix.mp3, vocal.mp3,
 * result.json (the words each transcript heard and the captions placed from them).
 */
import { submitTask, fetchTask } from '../packages/adapters/crun.js';
import { alignCaptions } from '../app/veyrnox/_lib/music/video/captions.mjs';
import { promptHidden } from './probe-crun.mjs';
import { readdir, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const SONG_ENDPOINT = 'crun:suno/music-generate';
export const SPLIT_ENDPOINT = 'crun:suno/vocal-separatio';
export const SCRIBE_URL = 'https://fal.run/fal-ai/elevenlabs/speech-to-text/scribe-v2';
export const SONG_SECONDS = 45;
// Written for this probe; plain words, one idea per line, so a miss is the recogniser's and not the lyric's.
export const LYRICS = [
    'Streetlights humming on the corner',
    'I can hear the city breathe',
    'Every window tells a story',
    'Every story finds the sea',
    'Hold on, hold on to the morning',
    'Hold on till the sky turns gold',
    'We were never meant for sleeping',
    'We were made to be told',
];
const POLL_MS = 5000;
const TIMEOUT_MS = 10 * 60 * 1000;
const DOWNLOAD_MAX = 30 * 1024 * 1024;

export function readArgs(argv) {
    const at = argv.indexOf('--keep');
    const dir = at >= 0 ? argv[at + 1] : undefined;
    if (!dir || dir.startsWith('--')) return { ok: false, error: 'add --keep <empty folder> so the audio and transcripts can be looked at' };
    if (!argv.includes('--yes')) return { ok: false, error: 'this spends on the Crun and fal keys; add --yes to run it' };
    return { ok: true, dir };
}

/** Scribe's words (seconds) as the aligner's words (milliseconds); spacing and audio events are dropped. */
export function scribeWords(result) {
    const words = Array.isArray(result?.words) ? result.words : [];
    return words
        .filter((w) => w && (w.type === undefined || w.type === 'word') && typeof w.text === 'string' && w.text.trim()
            && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start)
        .map((w) => ({ text: w.text.trim(), startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000) }));
}

/** Lines placed out of the lyric lines; the aligner keeps at most ten captions, which covers these eight. */
export function placement(lines, words, lengthMs) {
    const aligned = alignCaptions(lines, words, lengthMs);
    return { placed: aligned ? aligned.placed : 0, lines: lines.length, captions: aligned ? aligned.captions : [] };
}

async function emptyOrMissing(dir) {
    try { return (await readdir(dir)).length === 0; } catch (err) { return err.code === 'ENOENT'; }
}

async function runCrun(label, endpoint, inputs, kind, apiKey) {
    const started = Date.now();
    const sub = await submitTask({ job_id: `probe-${label}-${started}`, provider_endpoint: endpoint, inputs }, { apiKey });
    if (!sub.ok) throw new Error(`${label}: submit failed: ${sub.outcome} ${sub.error}`);
    console.log(`${label}: Crun task id ${sub.providerJobId}`);
    while (Date.now() - started < TIMEOUT_MS) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        const t = await fetchTask(sub.providerJobId, { apiKey, kind });
        if (!t.ok) continue;
        if (t.state === 'fail') throw new Error(`${label}: failed: ${t.errorCode}`);
        if (t.state === 'success') {
            console.log(`${label}: done in ${Math.round((Date.now() - started) / 1000)} s`);
            return { taskId: sub.providerJobId, ...t };
        }
    }
    throw new Error(`${label}: timed out; read crun.ai/logs for its state`);
}

/** A supplier output link we will fetch: https on a named public host, never an address or a local name. */
export function safeOutputUrl(value) {
    let url;
    try { url = new URL(value); } catch { return false; }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    if (/^[\d.]+$/.test(host) || host.includes(':') || host.startsWith('[')) return false;
    if (!host.includes('.') || /(^|\.)(localhost|local|internal|localdomain)$/.test(host)) return false;
    return true;
}

/** True for MP3 (an ID3 tag or an MPEG frame sync), WAV or M4A bytes: the probe writes nothing else to disk. */
export function isAudio(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 12) return false;
    const ascii = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
    return ascii(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
        || (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') || ascii(4, 8) === 'ftyp';
}

async function download(url, file) {
    if (!safeOutputUrl(url)) throw new Error('output link is not a public https host');
    const res = await fetch(url, { redirect: 'error' });
    if (!res.ok) throw new Error(`download ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > DOWNLOAD_MAX) throw new Error('download too large');
    if (!isAudio(bytes)) throw new Error('download is not audio');
    await writeFile(file, bytes);
    console.log('saved:', file);
}

async function scribe(label, audioUrl, falKey) {
    const started = Date.now();
    const res = await fetch(SCRIBE_URL, {
        method: 'POST',
        headers: { Authorization: `Key ${falKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ audio_url: audioUrl, tag_audio_events: false }),
    });
    if (!res.ok) throw new Error(`${label}: Scribe answered ${res.status}`);
    const body = await res.json();
    const words = scribeWords(body);
    console.log(`${label}: Scribe heard ${words.length} words in ${Math.round((Date.now() - started) / 1000)} s`);
    return { text: typeof body.text === 'string' ? body.text : '', words };
}

async function readKey(envName, question) {
    let key = process.env[envName];
    if (!key && process.stdin.isTTY) key = await promptHidden(question);
    if (!key || /^<.*>$/.test(key)) throw new Error(`no ${envName} (type it when asked, in a real terminal; not a placeholder)`);
    return key;
}

async function main() {
    const args = readArgs(process.argv.slice(2));
    if (!args.ok) { console.error(args.error); process.exit(2); }
    if (!(await emptyOrMissing(args.dir))) { console.error('the --keep folder must be new or empty'); process.exit(2); }
    const crunKey = await readKey('CRUN_API_KEY', 'Crun key (typing is hidden): ');
    const falKey = await readKey('FAL_KEY', 'fal key, staging is fine (typing is hidden): ');
    await mkdir(args.dir, { recursive: true });

    const song = await runCrun('song', SONG_ENDPOINT, {
        mode: 'custom', instrumental: false, suno_model: 'v6', title: 'Probe Morning',
        tags: 'warm indie pop, clear female vocal, steady drums', lyrics: LYRICS.join('\n'), duration: SONG_SECONDS,
    }, 'audio', crunKey);
    const track = song.tracks?.[0];
    if (!track?.supplier_track_id || !track.audio_url) throw new Error('song: no Suno track id or audio in the result');
    const split = await runCrun('split', SPLIT_ENDPOINT, { task_id: song.taskId, suno_id: track.supplier_track_id }, 'stems', crunKey);
    await download(track.audio_url, join(args.dir, 'mix.mp3'));
    await download(split.stems.vocal_url, join(args.dir, 'vocal.mp3'));

    const lengthMs = Math.round((track.duration_seconds || SONG_SECONDS) * 1000);
    const mix = await scribe('mix', track.audio_url, falKey);
    const vocal = await scribe('vocal', split.stems.vocal_url, falKey);
    const result = { lengthMs, lyrics: LYRICS, mix: { ...mix, ...placement(LYRICS, mix.words, lengthMs) }, vocal: { ...vocal, ...placement(LYRICS, vocal.words, lengthMs) } };
    await writeFile(join(args.dir, 'result.json'), JSON.stringify(result, null, 2));

    console.log(`\nLines placed: full mix ${result.mix.placed}/${LYRICS.length}, vocal stem ${result.vocal.placed}/${LYRICS.length}`);
    for (const c of result.vocal.captions) console.log(`  vocal ${(c.start_ms / 1000).toFixed(2)}-${(c.end_ms / 1000).toFixed(2)} s  ${c.text}`);
    console.log(`Listen to ${args.dir}/mix.mp3 against those times, then read the charges in crun.ai/logs and on fal.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
    try { await main(); } catch (err) { console.error(err && err.message); process.exit(1); }
}
