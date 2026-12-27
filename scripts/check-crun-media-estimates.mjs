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
    // Check the paused 4K tier and additional modes without creating jobs or publishing prices.
    for (const duration of [4, 6, 8]) {
        yield { model: 'google/veo3-1-lite-t2v', input: { prompt, duration, resolution: '4k', aspect_ratio: '16:9' } };
        for (const resolution of ['720p', '1080p', '4k']) yield { model: 'google/veo3-1-lite-i2v',
            input: { prompt, duration, resolution, aspect_ratio: 'auto', img_urls: [image] } };
    }
    for (const duration of [6, 10]) yield { model: 'minimax/hailuo-02',
        input: { prompt, resolution: '1080P', duration, prompt_optimizer: false } };
    for (const resolution of ['480P', '720P', '1080P']) {
        for (const duration of [5, 10]) yield { model: 'wan/2-5-preview-t2v',
            input: { prompt, duration, resolution, aspect_ratio: '16:9', prompt_extend: true, shot_type: 'multi' } };
    }
    for (const model of ['openai/gpt-image-2-5', 'openai/gpt-image-2-6', 'bytedance/seedream-5-5', 'bytedance/seedream-5-pro']) {
        const gpt = model.startsWith('openai/');
        for (const resolution of gpt ? ['1k', '2k', '4k'] : ['1K', '1.5K', '2K']) {
            yield { model, input: { prompt, resolution, aspect_ratio: '1:1', ...(gpt ? { model_variant: 'flare', n: 1 } : {}) } };
        }
    }
}

// A separate bounded sweep of production models. Never include customer sources.
export function* nativeSamples() {
    const pair = [image, frames + 'autumn.jpg'];
    for (const mode of ['std', 'pro', '4K']) {
        for (const duration of [5, 10, 15]) {
            for (const audio of [false, true]) {
                for (const img_urls of [[image], pair]) {
                    yield { model: 'kling/v3', input: { mode, prompt, duration, audio, img_urls, multi_shots: false } };
                }
            }
        }
    }
    for (const model of ['google/nano-banana-3', 'google/nano-banana-pro']) {
        const pro = model.endsWith('pro');
        for (const resolution of pro ? ['1K', '2K', '4K'] : ['1K', '2K', '4K', '8K']) {
            for (const edit of [false, true]) yield { model, input: { prompt, resolution, aspect_ratio: 'auto',
                ...(pro ? { output_format: 'png' } : {}), ...(edit ? { img_urls: [image] } : {}) } };
        }
    }
    for (const duration of [...lengths, 35, 40, 45]) {
        for (const resolution of ['480P', '720P', '1080P']) {
            yield { model: 'happywan-t2v', input: { prompt, duration, resolution, aspect_ratio: '16:9', audio: resolution !== '720P' } };
        }
    }
    for (const duration of lengths) {
        yield { model: 'sandai/magi-2-t2v', input: { prompt, duration, resolution: '1080p', aspect_ratio: '16:9', generate_audio: false } };
    }
    for (const resolution of ['480P', '720P', '1080P']) {
        for (const duration of [5, 10]) yield { model: 'wan/2-5-preview-t2v',
            input: { prompt, duration, resolution, aspect_ratio: '16:9', prompt_extend: false, shot_type: 'single' } };
    }
    for (const resolution of ['720p', '1080p']) {
        for (const duration of [4, 6, 8]) yield { model: 'google/veo3-1-lite-t2v',
            input: { prompt, duration, resolution, aspect_ratio: '16:9' } };
    }
    for (const duration of [6, 10]) {
        for (const resolution of ['512P', '768P']) yield { model: 'minimax/hailuo-02',
            input: { prompt, resolution, duration, prompt_optimizer: false } };
    }
}

// Exercise each supported input mode without sending any customer data.
// An upscale from a draft requires a real, recent, billed task. Never fake one.
export function* seedSamples() {
    for (const version of ['2-6', '2-5']) {
        const model = 'bytedance/seedance' + version;
        const sizes = version === '2-5' ? ['480p', '720p', '1080p', '4k'] : ['720p', '1080p', '4k'];
        for (const resolution of sizes) {
            for (const duration of [4, 5, 15, 30]) {
                for (const audio of [false, true]) {
                    yield { model: model + '-t2v', input: { prompt, resolution, duration, aspect_ratio: '16:9', audio } };
                }
            }
        }
        const base = { prompt, resolution: '720p', duration: 5, aspect_ratio: 'auto', audio: true };
        yield { model: model + '-t2v', input: { ...base, aspect_ratio: '9:16', output_format: 'mov', return_last_frame: true } };
        if (version === '2-5') yield { model: model + '-t2v', input: { ...base, resolution: '480p', draft: true } };
        for (const img_urls of [[image], [image, frames + 'autumn.jpg']]) {
            yield { model: model + '-i2v', input: { ...base, img_urls } };
        }
        yield { model: model + '-r2v', input: { ...base, task_type: 'reference', reference_images: [image] } };
        for (const task_type of ['edit', 'extend']) {
            yield { model: model + '-r2v', input: { ...base, task_type, reference_videos: [frames + 'ornament.mp4'],
                duration: task_type === 'edit' ? -1 : 5 } };
        }
    }
    for (const model of ['bytedance/seedream-5-5', 'bytedance/seedream-5-pro']) {
        for (const resolution of ['1K', '1.5K', '2K']) {
            for (const count of [0, 1, 2]) {
                const refs = count ? { img_urls: [image, frames + 'autumn.jpg'].slice(0, count) } : {};
                yield { model, input: { prompt, resolution, aspect_ratio: '1:1', ...refs } };
            }
        }
        const layers = { prompt, resolution: '1K', img_urls: [image], layer_decomposition: true, output_format: 'png' };
        if (model === 'bytedance/seedream-5-5') {
            yield { model, input: { prompt, resolution: '1K', background: 'transparent', output_format: 'png' } };
            yield { model, input: { ...layers, max_images: 2, text_recognition: true } };
        } else yield { model, input: layers };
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

export async function report(key, request = fetch, log = console.log, wait = pause, coverage = 'standard') {
    if (!key?.trim()) return 1;
    let incomplete = false;
    const batch = coverage === 'seed' ? seedSamples() : coverage === 'native' || coverage === true ? nativeSamples() : samples();
    for (const sample of batch) {
        const { model, input } = sample;
        const row = { model, resolution: input.resolution, mode: input.mode, seconds: input.duration ?? null,
            ...(input.shot_type ? { shotType: input.shot_type, expand: input.prompt_extend } : {}),
            ...(coverage === 'seed' ? { aspect: input.aspect_ratio, task: input.task_type, videos: input.reference_videos?.length ?? 0,
                draft: input.draft, lastFrame: input.return_last_frame, format: input.output_format, background: input.background,
                layers: input.layer_decomposition, maxImages: input.max_images, textRecognition: input.text_recognition } : {}),
            images: input.img_urls?.length ?? input.reference_images?.length ?? 0, audio: input.audio ?? input.generate_audio ?? null };
        // Record only controlled categories and status numbers. Never print
        // supplier messages, unconfirmed amounts, keys, URLs or prompts.
        const gap = (reason, status) => {
            incomplete = true;
            const http = Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined;
            log('media-quote ' + JSON.stringify({ ...row, reason, http }));
        };
        let response;
        try {
            response = await request(endpoint, {
                method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
                headers: { 'Content-Type': 'application/json', 'X-API-KEY': key.trim() },
                body: JSON.stringify(sample),
            });
            if ([401, 403, 429].includes(response.status) || response.status >= 500) {
                gap('http', response.status);
                return 1;
            }
            if (response.status === 200) {
                const body = await response.text();
                if (Buffer.byteLength(body) > 16384) {
                    gap('oversize', response.status);
                    return 1;
                }
                let data;
                try { data = JSON.parse(body); } catch {
                    gap('malformed', response.status);
                    return 1;
                }
                const credits = data?.data?.credits;
                const minimum = minimumRetail(credits);
                if (data?.code === 200 && data?.data?.estimated === false && minimum !== null) {
                    Object.assign(row, { credits, minimum });
                } else if (Number.isInteger(data?.code) && data.code !== 200) {
                    gap('supplier', response.status);
                } else {
                    gap(data?.code === 200 && data?.data?.estimated === true ? 'provisional' : 'malformed', response.status);
                }
            } else gap('http', response.status);
        } catch {
            gap('transport');
            return 1;
        }
        if (row.minimum) log('media-quote ' + JSON.stringify(row));
        await wait(600);
    }
    return incomplete ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const arg = process.argv[2];
    if (arg && arg !== '--native' && arg !== '--seed') process.exitCode = 1;
    else process.exitCode = await report(process.env.CRUN_BALANCE_API_KEY, fetch, console.log, pause, arg?.slice(2));
}
