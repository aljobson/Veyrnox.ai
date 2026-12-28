// Owner-only cost review. No customer prompt, media, task ID, order or API key
// is accepted from the browser. This module can only calculate sample costs.
import { prepareSeedReview } from './seedReview.mjs';
import { supplierMinimum } from './seedMargin.mjs';

const examples = ('ornament autumn architecture accessory album atelier billboard birthday box-open bundle ' +
    'cafe chart cloudfall contact course crane creator-demo creator-review credits curtain daily-use ' +
    'dance documentary drive drop-day duet echo eyewear fabric festival').split(' ');

export function sampleRequest(plan) {
    if (!plan || typeof plan !== 'object' || Object.keys(plan).sort().join() !== 'id,mode,values'
        || typeof plan.id !== 'string' || typeof plan.mode !== 'string') return null;
    const { id, mode, values } = plan;
    // A draft needs a paid task. Never manufacture an alpha channel or an audio reference.
    if (mode === 'upscale' || values?.audios || (id === 'seedream-5-pro' && values?.background === 'transparent')) return null;
    const files = (amount, extension) => examples.slice(0, Number.isInteger(amount) ? amount : 0)
        .map(name => ({ url: 'https://veyrnox.ai/motion-previews/' + name + extension }));
    const media = { images: files(values?.images, '.jpg'), videos: files(values?.videos, '.mp4') };
    const result = prepareSeedReview({ id, mode, values, prompt: 'Sunlight falls across a glazed ceramic jug.' }, media);
    return result.ok ? { model: result.model, input: result.input } : null;
}

export async function seedEstimate(plan, { request = fetch, env = process.env } = {}) {
    const payload = sampleRequest(plan);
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
