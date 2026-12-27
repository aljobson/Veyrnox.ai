// Manual, calculation-only snapshot. Never changes a price or opens a model.
// https://docs.crun.ai/common-api/estimate-task-credits
import { pathToFileURL } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';

const endpoint = 'https://api.crun.ai/api/v1/client/job/estimate-credits';
const prompt = 'Sunlight falls across a glazed ceramic jug.';
const image = 'https://veyrnox.ai/motion-previews/ornament.jpg';
const frames = 'https://veyrnox.ai/motion-previews/';
const lengths = [5, 10, 15, 20, 25, 30];

export function* samples() {
    // The case of each resolution and audio field is part of its model's API.
    for (const [model, resolution, durations, options] of [
        ['happywan-t2v', '720P', [...lengths, 35, 40, 45], { audio: true }],
        ['happywan-prime-t2v', '720P', [5, 15, 30, 45], { audio: true }],
        ['sandai/magi-2-t2v', '1080p', lengths, { generate_audio: true }],
        ['muse-video-2-t2v', '720p', [5, 15, 30], { generate_audio: true }],
        ['kling/4-5-preview-t2v', '480p', [5, 15, 30, 45], {}],
        ['kling/4-5-preview-t2v', '1080p', [5, 45], {}],
        ['bytedance/seedance2-6-t2v', '720p', [5, 15, 30], { audio: true }],
        ['bytedance/seedance2-5-t2v', '720p', [5, 15, 30], { audio: true }],
    ]) {
        for (const duration of durations) {
            yield { model, input: { prompt, resolution, duration, aspect_ratio: '16:9', ...options } };
        }
    }
    for (const count of [0, 1, 2]) {
        const model = count ? 'bytedance/seedance2-6-flash-i2v' : 'bytedance/seedance2-6-flash-t2v';
        const input = count ? { aspect_ratio: 'auto', img_urls: [image, frames + 'architecture.jpg'].slice(0, count) }
            : { aspect_ratio: '16:9' };
        for (const [resolution, audio, durations] of [
            ['720p', true, lengths], ['720p', false, [5, 30]], ['480p', true, [5, 30]],
        ]) {
            for (const duration of durations) yield { model, input: { prompt, ...input, resolution, audio, duration } };
        }
    }
    for (const model of ['openai/gpt-image-2-5', 'openai/gpt-image-2-6', 'bytedance/seedream-5-5', 'bytedance/seedream-5-pro']) {
        const gpt = model.startsWith('openai/');
        for (const resolution of gpt ? ['1k', '2k', '4k'] : ['1K', '1.5K', '2K']) {
            yield { model, input: { prompt, resolution, aspect_ratio: '1:1', ...(gpt ? { model_variant: 'flare', n: 1 } : {}) } };
        }
    }
}

// Migration 0740. Apply both the 1.5x conversion and a 50% gross margin
// at $0.00649 per retail credit. Never round a fractional quote down.
export function minimumRetail(credits) {
    if (typeof credits !== 'number' || !Number.isFinite(credits) || credits <= 0 || credits > 1e7) return null;
    const parts = /^(\d+)(?:\.(\d{1,8}))?$/.exec(String(credits));
    if (!parts) return null;
    const [, whole, fraction = ''] = parts;
    const amount = BigInt(whole + fraction), scale = 10n ** BigInt(fraction.length);
    const ceil = (n, d) => Number((n + d - 1n) / d);
    return Math.max(ceil(3n * amount, 2n * scale), ceil(amount * 1000000n, 206n * 3245n * scale));
}

export async function report(key, request = fetch, log = console.log, wait = pause) {
    if (!key?.trim()) return 1;
    let incomplete = false;
    for (const sample of samples()) {
        const { model, input } = sample;
        const row = { model, resolution: input.resolution, seconds: input.duration ?? null,
            images: input.img_urls?.length ?? 0, audio: input.audio ?? input.generate_audio ?? null };
        let response;
        try {
            response = await request(endpoint, {
                method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
                headers: { 'Content-Type': 'application/json', 'X-API-KEY': key.trim() },
                body: JSON.stringify(sample),
            });
            if ([401, 403, 429].includes(response.status) || response.status >= 500) return 1;
            if (response.status === 200) {
                const body = await response.text();
                if (Buffer.byteLength(body) > 16384) return 1;
                const data = JSON.parse(body);
                const credits = data?.data?.credits;
                const minimum = minimumRetail(credits);
                if (data?.code === 200 && data?.data?.estimated === false && minimum !== null) {
                    Object.assign(row, { credits, minimum });
                }
            }
        } catch { return 1; }
        if (!row.minimum) incomplete = true;
        log('media-quote ' + JSON.stringify(row));
        await wait(600);
    }
    return incomplete ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    process.exitCode = await report(process.env.CRUN_BALANCE_API_KEY);
}
