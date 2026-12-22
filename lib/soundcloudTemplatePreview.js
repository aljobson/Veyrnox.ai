import { normalizeMusicReferenceUrl } from './musicReferenceLinks.js';

// Song generation from SoundCloud tracks stays off until legal review confirms the licence and terms.
export const SOUNDCLOUD_GENERATION_ENABLED = false;

export function parseSoundcloudPreviewUrl(value) {
    if (typeof value !== 'string') return { ok: false, error: 'reference_url_invalid' };
    const parsed = normalizeMusicReferenceUrl(value);
    if (!parsed.ok) return parsed;
    if (parsed.provider !== 'soundcloud') return { ok: false, error: 'reference_provider_not_supported' };
    return parsed;
}

export function buildSoundcloudTemplatePreview(resolved) {
    if (!resolved?.ok || resolved.provider !== 'soundcloud') return null;
    return {
        title: resolved.title,
        creator: resolved.creator,
        embedUrl: resolved.embedUrl,
        linkUrl: resolved.canonicalUrl,
        actions: {
            generate: SOUNDCLOUD_GENERATION_ENABLED,
            generateReason: SOUNDCLOUD_GENERATION_ENABLED ? null : 'legal_review_pending',
        },
    };
}
