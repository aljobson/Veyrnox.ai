// Offline preflight for a Veyrnox settings draft. The caller supplies reviewed,
// already authorised media. Nothing in this file dispatches, quotes or enables a model.
import { checkSettings } from './seedSettings.mjs';

const fail = field => ({ ok: false, field });
const promptValid = (value, max) => typeof value === 'string' && !!value.trim() && [...value].length <= max;
const urls = (files = []) => {
    const result = [];
    for (const file of files) {
        if (typeof file?.url !== 'string' || file.url.length > 4096) return null;
        try {
            const url = new URL(file.url);
            if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return null;
        } catch { return null; }
        result.push(file.url);
    }
    return result;
};

function imageInput(id, mode, settings, prompt, images, alpha) {
    const pro = id === 'seedream-5-pro';
    if (!promptValid(prompt, 5000)) return fail('prompt');
    if (pro && settings.background === 'transparent' && alpha !== true) return fail('alpha');
    const input = { prompt, ...settings, content_moderation: true };
    if (images.length) input.img_urls = images;
    if (mode === 'layers') input.layer_decomposition = true;
    return { ok: true, model: pro ? 'bytedance/seedream-5-pro' : 'bytedance/seedream-5-5', input };
}

function finishDraft(draft, settings, now) {
    const age = now - draft?.createdAt;
    if (draft?.model !== 'seedance-2.5' || draft.delivered !== true || draft.resolution !== '480p' || draft.draft !== true ||
        typeof draft.id !== 'string' || !/^[a-zA-Z0-9_-]{36}$/.test(draft.id) ||
        !Number.isSafeInteger(draft.createdAt) || !Number.isSafeInteger(now) || age < 0 || age >= 14 * 86400000) {
        return fail('draft');
    }
    return { ok: true, model: 'bytedance/seedance2-5-d2v', input: { ...settings, draft_task_id: draft.id } };
}

export function prepareSeedReview(plan, assets = {}, now = Date.now()) {
    const { id, mode, values, prompt } = plan || {};
    if (checkSettings(id, mode, values)) return fail('settings');
    const { images = 0, videos = 0, audios = 0, ...settings } = values;
    if (!assets || typeof assets !== 'object' || Array.isArray(assets) ||
        Object.keys(assets).some(key => !['images', 'videos', 'audios', 'draft'].includes(key))) return fail('assets');
    const media = {};
    for (const [key, count] of Object.entries({ images, videos, audios })) {
        const files = assets[key] === undefined ? [] : assets[key];
        if (!Array.isArray(files) || files.length !== count || !(media[key] = urls(files))) return fail(key);
    }
    if (mode === 'upscale') return prompt ? fail('prompt') : finishDraft(assets.draft, settings, now);
    if (assets.draft !== undefined) return fail('draft');
    if (id.startsWith('seedream')) return imageInput(id, mode, settings, prompt, media.images, assets.images?.[0]?.alpha);
    if (!promptValid(prompt, 30000)) return fail('prompt');
    const base = id === 'seedance-2.5' ? 'bytedance/seedance2-5-' : 'bytedance/seedance2-6-';
    const input = { prompt, ...settings };
    if (mode === 'text') return { ok: true, model: base + 't2v', input };
    if (mode === 'frames') return { ok: true, model: base + 'i2v', input: { ...input, img_urls: media.images } };
    input.task_type = mode;
    if (mode === 'edit') input.duration = -1;
    for (const [key, files] of Object.entries(media)) {
        if (files.length) input['reference_' + key] = files;
    }
    return { ok: true, model: base + 'r2v', input };
}
