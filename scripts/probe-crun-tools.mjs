#!/usr/bin/env node
/**
 * Paid quality and price test of three Crun tools: Upscale Pro (high and ultra), Image Expand and Video Enhance.
 * CRUN PROD KEY, REAL MONEY: about 30 Crun credits ($0.15) for all four at list price (crun.ai/pricing, read 2026-11-29).
 *
 *   node scripts/probe-crun-tools.mjs                     # prints the plan, spends nothing
 *   node scripts/probe-crun-tools.mjs --run               # asks for the key (typing is hidden), runs all four
 *   node scripts/probe-crun-tools.mjs --run --only expand # one step
 *
 * The inputs are our own public showcase files. Each step is submitted once and never retried; the run stops at the
 * first failure, and fails if Crun charged more than CREDIT_CAP. The key is read from the environment or the hidden
 * prompt, never from an argument, and is never printed. Outputs are saved to a new folder in your home directory.
 *
 * Contracts: docs.crun.ai/ai-tools/{image-upscale-pro,image-expand,video-enhance}.md and common-api/get-account-credits.
 * It does not touch Veyrnox: no database, no jobs, no ledger.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { realpathSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imageKind, isMp4, promptHidden } from './probe-crun.mjs';
import { readBoundedBody } from '../lib/boundedBody.js';

const API = 'https://api.crun.ai/api/v1/client';
const IMAGE = 'https://veyrnox.ai/showcase/creator-armored-knight.jpg'; // 540x720
const VIDEO = 'https://veyrnox.ai/showcase/creator-blow-and-throw.mp4'; // 406x720, 30 fps, 9 s
// Crun credits per US dollar at the owner's top-up rate (0599).
const CREDITS_PER_USD = 206;
export const CREDIT_CAP = 36;
const POLL_MS = 5000;
const MAX_POLLS = 120;
const MAX_BYTES = 60 * 1024 * 1024;

export const STEPS = Object.freeze([
    { name: 'upscale-high', listCredits: 6, model: 'image-upscale-pro', input: { img_urls: [IMAGE], clarity: 'high', output_format: 'png' } },
    { name: 'upscale-ultra', listCredits: 7.5, model: 'image-upscale-pro', input: { img_urls: [IMAGE], clarity: 'ultra', output_format: 'png' } },
    { name: 'expand', listCredits: 7.5, model: 'image-expand', input: { img_urls: [IMAGE], left: 0.25, right: 0.25, output_format: 'png' } },
    { name: 'video-enhance', listCredits: 9, model: 'video-enhance', video: true, input: { video_url: VIDEO, mode: 'std', strength: 'mild', scene: 'aigc', resolution: '1080p' } },
]);

export function chooseSteps(argv) {
    let run = false;
    let only;
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--run') run = true;
        else if (argv[i] === '--only') only = argv[i += 1] ?? '';
        else return { ok: false, error: `unknown argument: ${argv[i]}` };
    }
    const steps = only === undefined ? [...STEPS] : STEPS.filter((s) => s.name === only);
    if (!steps.length) return { ok: false, error: `--only takes one of: ${STEPS.map((s) => s.name).join(', ')}` };
    return { ok: true, run, steps };
}

async function call(fetchImpl, apiKey, path, body) {
    const res = await fetchImpl(`${API}${path}`, {
        method: body ? 'POST' : 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(30000),
        headers: { 'X-API-KEY': apiKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, code: json?.code, message: String(json?.message ?? '').slice(0, 160), data: json?.data };
}

const accepted = (r) => r.status === 200 && r.code === 200;

async function readBalance(fetchImpl, apiKey, log) {
    const r = await call(fetchImpl, apiKey, '/account/balance').catch(() => null);
    log('account balance:', r && accepted(r) ? String(r.data?.balance) : 'not read');
}

async function waitForTask(taskId, { apiKey, fetch: fetchImpl, sleep, log }) {
    for (let i = 0; i < MAX_POLLS; i += 1) {
        await sleep(POLL_MS);
        const r = await call(fetchImpl, apiKey, `/job/TaskInfo?task_id=${encodeURIComponent(taskId)}`).catch(() => null);
        if (!r || !accepted(r)) { log('  poll error, trying again'); continue; }
        if (r.data?.status === 'success' || r.data?.status === 'failed') return r.data;
    }
    return null;
}

// Crun does not publish its output host, so it cannot be pinned. A public https host name is required: no IP address,
// no local or single-label name. Redirects are not followed, so the answer cannot move the request somewhere else.
function isPublicHttps(value) {
    let url;
    try { url = new URL(value); } catch { return false; }
    const host = url.hostname.replace(/\.$/, '');
    return url.protocol === 'https:' && host.includes('.') && !host.startsWith('[') && !/^[\d.]+$/.test(host)
        && !/\.(local|localhost|internal|lan|home\.arpa)$/.test(host);
}

async function saveOutput(step, url, { fetch: fetchImpl, outDir }) {
    if (typeof url !== 'string' || !isPublicHttps(url)) throw new Error('the output is not on a public https host');
    const signal = AbortSignal.timeout(120000);
    const res = await fetchImpl(url, { redirect: 'manual', signal });
    if (!res.ok) throw new Error(`download ${res.status}`);
    const bytes = Buffer.from(await readBoundedBody(res.body, MAX_BYTES, signal));
    const ext = step.video ? (isMp4(bytes) ? 'mp4' : null) : imageKind(bytes);
    if (!ext) throw new Error('the download is not the expected image or MP4; nothing was written');
    const file = join(outDir, `${step.name}.${ext}`);
    await writeFile(file, bytes);
    return { file, bytes: bytes.length };
}

async function runStep(step, deps) {
    const { apiKey, fetch: fetchImpl, log, measure } = deps;
    const started = Date.now();
    const sub = await call(fetchImpl, apiKey, '/job/CreateTask', { model: step.model, input: step.input });
    const taskId = sub.data?.task_id;
    if (!accepted(sub) || !taskId) {
        log(`  submit refused: http ${sub.status}, code ${sub.code}, ${sub.message}`);
        return { ok: false, credits: 0 };
    }
    log('  task id:', String(taskId));
    const task = await waitForTask(taskId, deps);
    if (!task) { log('  timed out; read crun.ai/logs for the state and charge'); return { ok: false, credits: 0 }; }
    const credits = Number(task.credits) || 0;
    log(`  ${task.status} after ${Math.round((Date.now() - started) / 1000)} s; charged ${credits} credits (list ${step.listCredits})`);
    if (task.status !== 'success') return { ok: false, credits };
    try {
        const saved = await saveOutput(step, task.result?.media_urls?.[0], deps);
        log(`  saved: ${saved.file} (${saved.bytes} bytes) ${await measure(saved.file)}`);
    } catch (err) {
        log('  could not save the output:', err.message);
        return { ok: false, credits };
    }
    return { ok: true, credits };
}

export async function runSteps(steps, deps) {
    const { apiKey, fetch: fetchImpl, log } = deps;
    let charged = 0;
    let ok = true;
    await readBalance(fetchImpl, apiKey, log);
    for (const step of steps) {
        if (charged + step.listCredits > CREDIT_CAP) { log(`stopped before ${step.name}: it would pass the ${CREDIT_CAP} credit cap`); ok = false; break; }
        log(`${step.name} (${step.model})`);
        const result = await runStep(step, deps).catch((err) => {
            log('  request failed, outcome unknown; check crun.ai/logs before running again:', err.name);
            return { ok: false, credits: 0 };
        });
        charged += result.credits;
        if (!result.ok) { ok = false; break; }
    }
    await readBalance(fetchImpl, apiKey, log);
    if (charged > CREDIT_CAP) { log(`Crun charged over the ${CREDIT_CAP} credit cap; check crun.ai/logs`); ok = false; }
    log(`charged in total: ${charged} credits, about $${(charged / CREDITS_PER_USD).toFixed(3)}`);
    return { ok, charged };
}

async function measureFile(file) {
    try {
        const { stdout } = await promisify(execFile)('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'compact=p=0:nk=0', file]);
        return stdout.trim().replaceAll('\n', ' ');
    } catch { return '(ffprobe not available)'; }
}

async function main() {
    const chosen = chooseSteps(process.argv.slice(2));
    if (!chosen.ok) { console.error(chosen.error); process.exit(2); }
    const list = chosen.steps.reduce((sum, s) => sum + s.listCredits, 0);
    console.log(`${chosen.steps.map((s) => `${s.name} ${s.listCredits}`).join(', ')}: ${list} credits, about $${(list / CREDITS_PER_USD).toFixed(3)} on the CRUN PROD key`);
    if (!chosen.run) { console.log('Dry run: nothing was sent. Add --run to spend.'); return; }
    const apiKey = process.env.CRUN_API_KEY || await promptHidden('Crun key (typing is hidden): ');
    if (!apiKey || /^<.*>$/.test(apiKey)) { console.error('no key: run this in a terminal and type it when asked'); process.exit(2); }
    const outDir = await mkdtemp(join(homedir(), 'crun-tools-probe-'));
    console.log('inputs:', IMAGE, VIDEO);
    console.log('outputs folder:', outDir);
    const result = await runSteps(chosen.steps, { apiKey, fetch, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), log: console.log, outDir, measure: measureFile });
    if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
