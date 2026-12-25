#!/usr/bin/env node
/**
 * One paid probe of Crun (ADR-0256 phase 5), through the same adapter the
 * Worker would use. PROD KEY, REAL MONEY: each run spends the price shown.
 *
 *   (run it in a real terminal and type the key when it asks; typing is hidden and the key is never stored)
 *   or: read -s "CRUN_API_KEY?Crun key: "; export CRUN_API_KEY
 *   node scripts/probe-crun.mjs veo-lite          # about $0.067
 *   node scripts/probe-crun.mjs veo-fast          # about $0.134
 *   node scripts/probe-crun.mjs seedance-fast     # about $0.29
 *   node scripts/probe-crun.mjs seedance-mini-person  # about $0.25, 8 s, a cartoon of a public figure (ADR-0029)
 *   node scripts/probe-crun.mjs magi-2        # about $0.41, 5 s 1080p with sound
 *   node scripts/probe-crun.mjs happywan      # about $0.31, 5 s 720P with sound
 *   node scripts/probe-crun.mjs kling-2-6         # about $0.27
 *   node scripts/probe-crun.mjs kling-3 --image <https url>   # about $0.44, 1080p image to video
 *   node scripts/probe-crun.mjs nano-banana-3     # about $0.014, one 2K image
 *   node scripts/probe-crun.mjs nano-banana-3-edit --image <https url>   # about $0.014, one 2K edit
 *   node scripts/probe-crun.mjs seedance-2-6-flash     # about $0.32, 5 s 720p with sound
 *   node scripts/probe-crun.mjs seedance-2-6-flash-photo --image <https url>   # about $0.32, 5 s 720p from a photo
 *   node scripts/probe-crun.mjs seedance-2-6-flash-max --yes   # about $3.79, 30 s 1080p: does it fit the 60 MB copy limit?
 *   node scripts/probe-crun.mjs veo --yes         # about $1.00, needs --yes
 *   unset CRUN_API_KEY
 *
 * The key is read from the environment only, never from an argument, and is
 * never printed. The script prints what the parity record needs: the task id,
 * the status words Crun used, the credits it charged, the time taken, and the
 * output's host, type and size. It does not download or keep the video.
 *
 * With --keep <empty folder> it also downloads the clip (https only, 60 MB cap) into that folder, measures it
 * with ffprobe (duration, size, codec, audio) and writes three frames as JPEGs, so a parity record can say what
 * the clip actually is. The folder must not exist or be empty; the script never runs anything from it.
 *
 * It does not touch Veyrnox: no database, no jobs, no ledger.
 */
import { CRUN_API_BASE, submitTask, fetchTask, parseEndpoint } from '../packages/adapters/crun.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const run = promisify(execFile);
const KEEP_MAX_BYTES = 60 * 1024 * 1024;

const PROBES = {
    'veo-lite': { endpoint: 'crun:google/veo3-1-lite-t2v', usd: 0.067, inputs: { duration_seconds: 8 } },
    'veo-fast': { endpoint: 'crun:google/veo3-1-fast-t2v', usd: 0.134, inputs: { duration_seconds: 8 } },
    'seedance-fast': { endpoint: 'crun:bytedance/seedance2-0-fast-t2v', usd: 0.29, inputs: { duration_seconds: 5 } },
    'nano-banana': { endpoint: 'crun:google/nano-banana', usd: 0.015, image: true, inputs: {} },
    'nano-banana-2-1': { endpoint: 'crun:google/nano-banana-2-1', usd: 0.015, image: true, inputs: {} },
    'nano-banana-3': { endpoint: 'crun:google/nano-banana-3', usd: 0.014, image: true, inputs: {} },
    'nano-banana-3-edit': { endpoint: 'crun:google/nano-banana-3-edit', usd: 0.014, image: true, needsImage: true,
        inputs: { prompt: 'Keep the main subject exactly as it is. Change only the background to a white marble table in soft morning light.' } },
    seedream: { endpoint: 'crun:bytedance/seedream-4', usd: 0.015, image: true, inputs: {} },
    veo: { endpoint: 'crun:google/veo3-1-t2v', usd: 1.0, inputs: { duration_seconds: 8 }, needsYes: true },
    'kling-2-6': { endpoint: 'crun:kling/v2-6', usd: 0.27, inputs: { duration_seconds: 5 } },
    'magi-2': { endpoint: 'crun:sandai/magi-2-t2v', usd: 0.41, inputs: { duration_seconds: 5 } },
    happywan: { endpoint: 'crun:happywan-t2v', usd: 0.3125, inputs: { duration_seconds: 5 } },
    'seedance-2-6-flash': { endpoint: 'crun:bytedance/seedance2-6-flash-t2v', usd: 0.32, inputs: { duration_seconds: 5 } },
    'seedance-2-6-flash-photo': { endpoint: 'crun:bytedance/seedance2-6-flash-i2v', usd: 0.32, needsImage: true,
        inputs: { duration_seconds: 5, prompt: 'The camera moves slowly closer while soft light shifts across the scene.' } },
    'seedance-2-6-flash-max': { endpoint: 'crun:bytedance/seedance2-6-flash-t2v', usd: 3.79, needsYes: true, inputs: { duration_seconds: 30, resolution: '1080p' } },
    'kling-3': { endpoint: 'crun:kling/v3', usd: 0.44, inputs: { duration_seconds: 5 }, needsImage: true },
};
// Scene 2 of a staging Auto Short, word for word; its first try failed on Veo 3.1 Lite on 2026-12-23.
PROBES['seedance-mini-person'] = {
    endpoint: 'crun:bytedance/seedance2-0-mini-t2v', usd: 0.25,
    inputs: {
        aspect_ratio: '9:16',
        prompt: 'Cartoon Tom Hanks pulling fresh bread from an oven, smiling proudly. The bread immediately floats upward in slow motion. Soft oven light casting warm shadows. Camera follows the bread rising. Vertical framing.',
    },
};
const POLL_MS = 5000;
const TIMEOUT_MS = 20 * 60 * 1000; // A 30 s 1080p clip can take longer than ten minutes.

export function chooseProbe(argv) {
    const keepAt = argv.indexOf('--keep');
    const imageAt = argv.indexOf('--image');
    const name = argv.find((a, i) => !a.startsWith('--') && !(keepAt >= 0 && i === keepAt + 1) && !(imageAt >= 0 && i === imageAt + 1));
    const probe = PROBES[name];
    if (!probe) return { ok: false, error: `choose one of: ${Object.keys(PROBES).join(', ')}` };
    const imageUrl = imageAt >= 0 ? argv[imageAt + 1] : undefined;
    if (probe.needsImage && !/^https:\/\/\S+$/.test(imageUrl || '')) return { ok: false, error: `${name} needs a start frame: add --image <https url of a PNG or JPEG>` };
    if (probe.needsYes && !argv.includes('--yes')) return { ok: false, error: `${name} costs about $${probe.usd.toFixed(2)}; add --yes to run it` };
    return { ok: true, name, probe: imageUrl ? { ...probe, inputs: { ...probe.inputs, image_url: imageUrl } } : probe };
}

/** What a parity record needs from ffprobe's JSON: duration, video size and codec, whether there is an audio stream. */
export function summariseStreams(probe) {
    const streams = Array.isArray(probe && probe.streams) ? probe.streams : [];
    const v = streams.find((x) => x.codec_type === 'video');
    return {
        durationSeconds: Number((probe && probe.format && probe.format.duration) || 0),
        width: v ? v.width : null, height: v ? v.height : null, videoCodec: v ? v.codec_name : null,
        hasAudio: streams.some((x) => x.codec_type === 'audio'),
    };
}

/** True when the bytes start like an MP4: an 'ftyp' box at offset 4. */
export function isMp4(bytes) {
    return bytes.length > 12 && bytes.subarray(4, 8).toString('latin1') === 'ftyp';
}

/** 'png', 'jpg' or 'webp' when the bytes start like one of those, else null. */
export function imageKind(bytes) {
    if (bytes.length > 12 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (bytes.length > 12 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
    if (bytes.length > 12 && bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
    return null;
}

async function keepImage(outputUrl, dir) {
    if (!/^https:\/\//.test(outputUrl)) throw new Error('output is not https');
    const res = await fetch(outputUrl);
    if (!res.ok) throw new Error(`download ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > 20 * 1024 * 1024) throw new Error('image is over 20 MB');
    const kind = imageKind(bytes);
    if (!kind) throw new Error('the download is not a PNG, JPEG or WebP; nothing was written');
    await mkdir(dir, { recursive: true });
    const file = join(dir, `probe.${kind}`);
    await writeFile(file, bytes);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', file]);
    const v = (JSON.parse(stdout).streams || [])[0] || {};
    console.log('image:', JSON.stringify({ kind, bytes: bytes.length, width: v.width, height: v.height }));
    console.log('saved:', file);
}

async function keepClip(outputUrl, dir) {
    if (!/^https:\/\//.test(outputUrl)) throw new Error('output is not https');
    const res = await fetch(outputUrl);
    if (!res.ok) throw new Error(`download ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > KEEP_MAX_BYTES) throw new Error('clip is over 60 MB');
    // Only an MP4 is written: the ISO base media 'ftyp' box sits at bytes 4 to 8. Anything else is refused, not saved.
    if (!isMp4(bytes)) throw new Error('the download is not an MP4; nothing was written');
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'probe.mp4');
    await writeFile(file, bytes);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
    const info = summariseStreams(JSON.parse(stdout));
    console.log('clip:', JSON.stringify(info));
    const frames = [0.15, 0.5, 0.85].map((f) => Math.max(0, Math.floor(info.durationSeconds * f)));
    for (let i = 0; i < frames.length; i += 1) {
        await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(frames[i]), '-i', file, '-frames:v', '1', join(dir, `frame-${i + 1}.jpg`)]);
    }
    console.log('saved:', file, 'and frame-1.jpg to frame-3.jpg in', dir);
}

/** Reads one line from the terminal without echoing it. Ctrl-C aborts. Returns '' when stdin is not a terminal. */
export function promptHidden(question) {
    if (!process.stdin.isTTY) return Promise.resolve('');
    return new Promise((resolve) => {
        process.stdout.write(question);
        const stdin = process.stdin;
        let value = '';
        stdin.setRawMode(true);
        stdin.resume();
        stdin.setEncoding('utf8');
        const done = (result) => {
            stdin.removeListener('data', onData);
            stdin.setRawMode(false);
            stdin.pause();
            process.stdout.write('\n');
            resolve(result);
        };
        const onData = (chunk) => {
            for (const ch of chunk) {
                if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
                if (ch === '\r' || ch === '\n') return done(value.trim());
                if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
                else value += ch;
            }
        };
        stdin.on('data', onData);
    });
}

/** The code and message Crun gave for a failed task, cut short; fetchTask keeps only the code. */
export function failureReason(data) {
    const result = data?.data?.result;
    const text = result && typeof result === 'object' ? JSON.stringify(result) : String(result ?? data?.message ?? 'none given');
    return text.slice(0, 600);
}

async function printFailureReason(taskId, apiKey) {
    const url = new URL('/api/v1/client/job/TaskInfo', CRUN_API_BASE);
    url.searchParams.set('task_id', taskId);
    try {
        const res = await fetch(url, { headers: { 'X-API-KEY': apiKey }, redirect: 'manual' });
        console.log('reason from Crun:', failureReason(await res.json()));
    } catch (err) {
        console.error('could not read the reason:', err && err.message);
    }
}

async function main() {
    const chosen = chooseProbe(process.argv.slice(2));
    if (!chosen.ok) { console.error(chosen.error); process.exit(2); }
    let apiKey = process.env.CRUN_API_KEY;
    // No key in the environment: in a real terminal, ask for it with the typing hidden. It is held in memory only.
    if (!apiKey && process.stdin.isTTY) apiKey = await promptHidden('Crun key (typing is hidden): ');
    if (!apiKey || /^<.*>$/.test(apiKey)) { console.error('CRUN_API_KEY is not set (run this in a terminal and type the key when asked, or use the silent prompt in the header; not a placeholder)'); process.exit(2); }
    const { name, probe } = chosen;
    if (!parseEndpoint(probe.endpoint)) { console.error('endpoint no longer parses'); process.exit(2); }

    console.log(`probe ${name}: about $${probe.usd.toFixed(3)} on the PROD Crun key`);
    const started = Date.now();
    const sub = await submitTask({ job_id: `probe-${Date.now()}`, provider_endpoint: probe.endpoint, inputs: { prompt: 'a red paper boat drifting on calm water at dawn, soft light', ...probe.inputs } }, { apiKey });
    if (!sub.ok) { console.error('submit failed:', sub.outcome, sub.error, sub.httpStatus ? `(HTTP ${sub.httpStatus})` : ''); process.exit(1); }
    console.log('task id:', sub.providerJobId);

    const seen = new Set();
    while (Date.now() - started < TIMEOUT_MS) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        const t = await fetchTask(sub.providerJobId, { apiKey });
        if (!t.ok) { console.log('poll error:', t.error); continue; }
        if (!seen.has(t.state)) { seen.add(t.state); console.log(`state ${t.state} after ${Math.round((Date.now() - started) / 1000)} s`); }
        if (t.state === 'fail') { console.log('failed:', t.errorCode); await printFailureReason(sub.providerJobId, apiKey); process.exit(1); }
        if (t.state === 'success') {
            const u = new URL(t.outputUrl);
            const head = await fetch(t.outputUrl, { method: 'HEAD' }).catch(() => null);
            console.log('output host:', u.host);
            console.log('output type:', head && head.headers.get('content-type'), 'bytes:', head && head.headers.get('content-length'));
            const keepAt = process.argv.indexOf('--keep');
            if (keepAt > 0) {
                try { await (probe.image ? keepImage : keepClip)(t.outputUrl, process.argv[keepAt + 1]); }
                catch (err) { console.error('could not keep or measure the clip:', err && err.message); }
            }
            console.log(`total ${Math.round((Date.now() - started) / 1000)} s. Now read the charge in crun.ai/logs and compare it with the table.`);
            return;
        }
    }
    console.error('timed out waiting for the task; read crun.ai/logs for its state');
    process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
