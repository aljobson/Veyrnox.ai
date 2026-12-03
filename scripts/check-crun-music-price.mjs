#!/usr/bin/env node
/**
 * Estimate only: never creates a task or runs music generation.
 * Compare an exact Suno v6 estimate with the recorded 12 Crun credits.
 * CRUN_BALANCE_API_KEY is Actions-only; neither keys nor vendor text are logged.
 * Exit 0 exact and equal, 1 exact and different, 2 unreadable/unverified/unconfigured.
 * Response shape is from the docs (host confirmed 2026-11-30), not live-probed:
 * https://docs.crun.ai/common-api/estimate-task-credits.md
 * EstimateCreditsResult requires numeric credits and boolean estimated.
 * A weekly "could not verify", including Suno always returning estimated:true,
 * is an unverified reading, not price drift.
 */
import { fileURLToPath } from 'node:url';
import { TIMEOUT_MS } from './lib/provider-balances.mjs';

const ESTIMATE_URL = 'https://api.crun.ai/api/v1/client/job/estimate-credits';
const RECORDED_CREDITS = 12;
const MAX_BODY_BYTES = 64 * 1024;

export async function checkCrunMusicPrice(key, fetcher = fetch, log = console.log) {
    const unverified = () => {
        log('COULD NOT VERIFY Crun music price: no exact reading. This is not a pass.');
        return 2;
    };
    if (typeof key !== 'string' || !key.trim()) return unverified();
    let data;
    try {
        const res = await fetcher(ESTIMATE_URL, {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-API-KEY': key.trim() },
            redirect: 'manual',
            signal: AbortSignal.timeout(TIMEOUT_MS),
            body: JSON.stringify({
                model: 'suno/music-generate',
                input: { mode: 'simple', model: 'v6', instrumental: true, prompt: 'A calm instrumental melody.' },
            }),
        });
        if (res.status !== 200) return unverified();
        const text = await res.text();
        if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return unverified();
        data = JSON.parse(text);
    } catch {
        return unverified();
    }
    const credits = data?.data?.credits;
    if (data?.code !== 200 || typeof credits !== 'number' || !Number.isFinite(credits) || data?.data?.estimated !== false) return unverified();
    if (credits !== RECORDED_CREDITS) {
        log(`Crun music price differs: exact ${credits} credits; recorded ${RECORDED_CREDITS} credits.`);
        return 1;
    }
    log(`Crun music price is exact and unchanged: ${RECORDED_CREDITS} credits.`);
    return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    process.exitCode = await checkCrunMusicPrice(process.env.CRUN_BALANCE_API_KEY);
}
