import { ApiError, type ApiClient } from '../api';
import { isRecord } from '../responseShapes';

// Off-by-default switch matching the web runtime key `MUSIC_REFERENCES_ENABLED` (ADR-0335).
export const MUSIC_REFERENCES_FLAG = 'musicReferences' as const;

export function musicReferencesEnabled(flagValue: string | undefined = process.env.EXPO_PUBLIC_MUSIC_REFERENCES_ENABLED): boolean {
    return flagValue === 'true';
}

export type MusicReferenceProvider = 'youtube' | 'soundcloud';
export type MusicReferenceRightsMode = 'inspiration' | 'owned_or_licensed';

export const MUSIC_REFERENCE_PROVIDERS: Readonly<Record<MusicReferenceProvider, string>> = Object.freeze({
    youtube: 'YouTube',
    soundcloud: 'SoundCloud',
});

export type MusicReferenceLink = Readonly<{
    id: string;
    provider: MusicReferenceProvider;
    external_id: string;
    title: string;
    creator: string;
    thumbnail_url: string | null;
    embed_url: string;
    canonical_url: string;
    rights_mode: MusicReferenceRightsMode;
}>;

export type MusicReferenceAddInput = Readonly<{
    url: string;
    rights_mode: MusicReferenceRightsMode;
    rights_confirmed: boolean;
    idempotency_key: string;
}>;

const BASE = '/api/v1/music/reference-links';
const bad = (status = 200): ApiError => new ApiError(status, 'bad_response');

export const REFERENCE_UNAVAILABLE_CODES: ReadonlySet<string> = new Set([
    'references_not_configured',
    'references_not_open',
]);

export function isReferenceUnavailableCode(code: unknown): boolean {
    return typeof code === 'string' && REFERENCE_UNAVAILABLE_CODES.has(code);
}

export function safeReferenceEmbedUrl(reference: Pick<MusicReferenceLink, 'provider' | 'embed_url'>): string {
    try {
        const url = new URL(reference.embed_url);
        const expectedHost = reference.provider === 'youtube' ? 'www.youtube-nocookie.com' : 'w.soundcloud.com';
        const pathAllowed = reference.provider === 'youtube'
            ? url.pathname.startsWith('/embed/')
            : url.pathname === '/player/';
        return url.protocol === 'https:' && url.hostname === expectedHost && pathAllowed ? url.toString() : '';
    } catch {
        return '';
    }
}

export function safeReferenceThumbnailUrl(reference: Pick<MusicReferenceLink, 'provider' | 'thumbnail_url'>): string {
    if (!reference.thumbnail_url) return '';
    try {
        const url = new URL(reference.thumbnail_url);
        if (url.protocol !== 'https:') return '';
        if (reference.provider === 'soundcloud') return url.hostname === 'i1.sndcdn.com' ? url.toString() : '';
        return url.hostname === 'i.ytimg.com' || url.hostname === 'img.youtube.com' ? url.toString() : '';
    } catch {
        return '';
    }
}

export function safeReferenceCanonicalUrl(reference: Pick<MusicReferenceLink, 'provider' | 'canonical_url'>): string {
    try {
        const url = new URL(reference.canonical_url);
        if (url.protocol !== 'https:') return '';
        if (reference.provider === 'soundcloud') {
            return url.hostname === 'soundcloud.com' || url.hostname === 'www.soundcloud.com' || url.hostname === 'm.soundcloud.com'
                ? url.toString() : '';
        }
        return url.hostname === 'www.youtube.com' || url.hostname === 'youtube.com'
            || url.hostname === 'youtu.be' || url.hostname === 'm.youtube.com'
            ? url.toString() : '';
    } catch {
        return '';
    }
}

export function isMusicReferenceLink(value: unknown): value is MusicReferenceLink {
    if (!isRecord(value)) return false;
    const provider = value.provider;
    const rightsMode = value.rights_mode;
    return typeof value.id === 'string' && value.id.length > 0
        && (provider === 'youtube' || provider === 'soundcloud')
        && typeof value.external_id === 'string' && value.external_id.length > 0
        && typeof value.title === 'string'
        && typeof value.creator === 'string'
        && (value.thumbnail_url === null || typeof value.thumbnail_url === 'string')
        && typeof value.embed_url === 'string'
        && typeof value.canonical_url === 'string'
        && (rightsMode === 'inspiration' || rightsMode === 'owned_or_licensed');
}

const projectLink = (link: MusicReferenceLink): MusicReferenceLink => ({
    id: link.id,
    provider: link.provider,
    external_id: link.external_id,
    title: link.title,
    creator: link.creator,
    thumbnail_url: link.thumbnail_url,
    embed_url: link.embed_url,
    canonical_url: link.canonical_url,
    rights_mode: link.rights_mode,
});

export async function listMusicReferenceLinks(api: ApiClient): Promise<readonly MusicReferenceLink[]> {
    const value = await api.request<unknown>(BASE);
    const links = isRecord(value) ? value.links : null;
    if (!Array.isArray(links) || !links.every(isMusicReferenceLink)) throw bad();
    return links.map(projectLink);
}

export async function addMusicReferenceLink(
    api: ApiClient,
    input: MusicReferenceAddInput,
): Promise<{ readonly link: MusicReferenceLink; readonly idempotent: boolean }> {
    const value = await api.request<unknown>(BASE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
    });
    if (!isRecord(value) || !isMusicReferenceLink(value.link)) throw bad();
    return { link: projectLink(value.link), idempotent: value.idempotent === true };
}

export async function removeMusicReferenceLink(api: ApiClient, id: string): Promise<void> {
    const value = await api.request<unknown>(BASE, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
    });
    if (!isRecord(value) || value.ok !== true) throw bad();
}
