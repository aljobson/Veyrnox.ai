// Owner-only cost review. No customer prompt, media, task ID, order or API key
// is accepted from the browser. This module can only calculate sample costs.
import { prepareSeedReview } from './seedReview.mjs';
import { supplierMinimum } from './seedMargin.mjs';

const examples = ('ornament autumn architecture accessory album atelier billboard birthday box-open bundle ' +
    'cafe chart cloudfall contact course crane creator-demo creator-review credits curtain daily-use ' +
    'dance documentary drive drop-day duet echo eyewear fabric festival').split(' ');

export function sampleRequest(plan, direct = false) {
    if (!plan || typeof plan !== 'object' || Object.keys(plan).sort().join() !== 'id,mode,values'
        || typeof plan.id !== 'string' || typeof plan.mode !== 'string') return null;
    const { id, mode, values } = plan;
    // No paid draft IDs, external assets or routing fields from the submitted plan.
    if (mode === 'upscale' || typeof direct !== 'boolean' || (direct && !['seedance-2.5', 'seedance-2.6'].includes(id))) return null;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
    const alpha = id === 'seedream-5-pro' && values.background === 'transparent';
    // Fixed 2.5 s samples keep even ten references below the 30 s combined limit.
    const samples = (count, file) => Array.from({ length: Number.isInteger(count) && count > 0 && count <= 10 ? count : 0 },
        (_, i) => ({ url: 'https://veyrnox.ai/examples/review-' + file + '?slot=' + (i + 1) }));
    const images = alpha ? [{ url: 'https://veyrnox.ai/assistant/veyrnox-helper.png', alpha: true }]
        : examples.slice(0, Number.isInteger(values.images) ? values.images : 0)
            .map(name => ({ url: 'https://veyrnox.ai/motion-previews/' + name + '.jpg' }));
    const media = { images, videos: samples(values.videos, 'ornament.mp4'), audios: samples(values.audios, 'ambience.wav') };
    const result = prepareSeedReview({ id, mode, values, prompt: 'Sunlight falls across a glazed ceramic jug.' }, media);
    // The alternate route is an owner-only estimate, never part of a settings draft.
    if (result.ok && direct) result.input.direct_byteplus = true;
    return result.ok ? { model: result.model, input: result.input } : null;
}

export async function seedEstimate(plan, { request = fetch, env = process.env, direct = false } = {}) {
    const payload = sampleRequest(plan, direct);
    if (!payload || env.CRUN_ENABLED !== 'true' || !env.CRUN_API_KEY) return null;
    try {
        const response = await request('https://api.crun.ai/api/v1/client/job/estimate-credits', {
            method: 'POST', cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(8000),
            headers: { 'Content-Type': 'application/json', 'X-API-KEY': env.CRUN_API_KEY },
            body: JSON.stringify(payload),
        });
        if (response.status !== 200) return null;
        const raw = await response.text();
        if (raw.length > 16384) return null;
        const body = JSON.parse(raw);
        const { credits, estimated } = body?.data || {};
        if (body?.code !== 200 || typeof estimated !== 'boolean' || typeof credits !== 'number') return null;
        const minimum = supplierMinimum(credits);
        if (!minimum) return null;
        // Only an exact quote may carry a floor. Neither result is an activation.
        return estimated ? { status: 'provisional', estimate: credits }
            : { status: 'fixed', cost: credits, minimum };
    } catch { return null; }
}
