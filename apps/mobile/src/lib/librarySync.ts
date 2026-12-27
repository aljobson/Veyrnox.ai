import type { ApiClient, CallOptions } from './api';
import type { Cache } from './cache';
import { POLICIES } from './cache';
import { draftIsEmpty, parseDraft, SAVED_DRAFT_VERSION, type CreateDraft } from './createOptions';
import { MAX_FAVOURITES, readFavourites, writeFavourites } from './libraryView';

// Library favourites and the unsent Create draft on the server (ADR-0340, routes /api/v1/library-sync). The server
// answers 404 while its own LIBRARY_SYNC_ENABLED is off, and a failed or slow request means "unavailable": the screens
// then work from this phone's own copy, as before. Nothing here ever blocks a screen or throws, and nothing is logged:
// a draft holds the person's prompt.

type Requester = Pick<ApiClient, 'request'>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// The words and settings both the web and the phone restore. No file, no Cinema or Character panel, no key.
export interface SharedDraft {
    readonly v: 1;
    readonly modelId: string;
    readonly prompt: string;
    readonly duration: number | null;
    readonly aspect: string | null;
    readonly count: number;
    readonly seed: string;
    readonly negative: string;
    readonly voice: string;
}

export type LibrarySync =
    // draftRevision is the server's draft_updated_at exactly as sent (a save states it back); undefined when it gave none.
    // draftPresent preserves presence for safety decisions; the legacy draft field still maps non-objects to null.
    | { readonly kind: 'ok'; readonly favourites: string[]; readonly draft: unknown; readonly draftPresent?: boolean; readonly draftUpdatedAt: number | null; readonly draftRevision?: string | null }
    // `off`: the server has sync switched off, so there is no account copy that could come back later.
    | { readonly kind: 'unavailable'; readonly off?: true };

export function toSharedDraft(draft: CreateDraft): SharedDraft | null {
    if (draftIsEmpty(draft)) return null;
    return {
        v: 1, modelId: draft.modelId, prompt: draft.prompt, duration: Number.isInteger(draft.duration) ? draft.duration : null,
        aspect: draft.aspect, count: draft.count, seed: draft.seed, negative: draft.negative, voice: draft.voice ?? '',
    };
}

// Read back only for the model of the screen; the phone-only settings start off.
export function fromSharedDraft(shared: unknown, modelId: string): CreateDraft | null {
    if (!isObject(shared) || shared.v !== 1) return null;
    return parseDraft({ ...shared, v: SAVED_DRAFT_VERSION }, modelId);
}

const revisionOf = (v: unknown): string | null | undefined => (typeof v === 'string' || v === null ? v : undefined);

export async function fetchLibrarySync(api: Requester, options?: CallOptions): Promise<LibrarySync> {
    try {
        const body = await api.request<unknown>('/api/v1/library-sync', undefined, options);
        if (!isObject(body)) return { kind: 'unavailable' };
        const favourites = Array.isArray(body.favourites) ? body.favourites.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, MAX_FAVOURITES) : [];
        const at = typeof body.draft_updated_at === 'string' ? Date.parse(body.draft_updated_at) : NaN;
        return { kind: 'ok', favourites, draft: isObject(body.draft) ? body.draft : null, draftPresent: body.draft !== null && body.draft !== undefined, draftUpdatedAt: Number.isFinite(at) ? at : null, draftRevision: revisionOf(body.draft_updated_at) };
    } catch (error) {
        return isObject(error) && error.status === 404 ? { kind: 'unavailable', off: true } : { kind: 'unavailable' };
    }
}

async function send(api: Requester, path: string, method: 'PUT' | 'DELETE', body?: unknown): Promise<boolean> {
    try {
        await api.request(path, { method, ...(body === undefined ? {} : { headers: JSON_HEADERS, body: JSON.stringify(body) }) });
        return true;
    } catch {
        return false;
    }
}

export const pushFavourite = (api: Requester, jobId: string, starred: boolean): Promise<boolean> =>
    send(api, '/api/v1/library-sync/favourites', 'PUT', { job_id: jobId, starred });
// 'conflict': the account holds a draft newer than `base`, and kept it (ADR-0340 amendment).
export type DraftWrite = { readonly kind: 'stored'; readonly revision: string | null | undefined } | { readonly kind: 'conflict' | 'failed' };

// `base` is the revision last read; left out (an older server gave none) the write is unconditional.
async function writeDraft(api: Requester, method: 'PUT' | 'DELETE', draft: SharedDraft | null, base: string | null | undefined, options?: CallOptions): Promise<DraftWrite> {
    const body = { ...(draft ? { draft } : {}), ...(base === undefined ? {} : { base }) };
    try {
        const reply = await api.request<unknown>('/api/v1/library-sync/draft', { method, ...(Object.keys(body).length ? { headers: JSON_HEADERS, body: JSON.stringify(body) } : {}) }, options);
        const at = revisionOf(isObject(reply) ? reply.draft_updated_at : undefined);
        return { kind: 'stored', revision: draft ? at : at ?? null };
    } catch (err) {
        const refused = isObject(err) || err instanceof Error ? (err as { status?: unknown; code?: unknown }) : null;
        return { kind: refused?.status === 409 && refused.code === 'draft_conflict' ? 'conflict' : 'failed' };
    }
}
export const pushDraft = (api: Requester, draft: SharedDraft, base?: string | null, options?: CallOptions): Promise<DraftWrite> => writeDraft(api, 'PUT', draft, base, options);
export const clearRemoteDraft = (api: Requester, base?: string | null, options?: CallOptions): Promise<DraftWrite> => writeDraft(api, 'DELETE', null, base, options);

const SHARED_KEYS = ['v', 'modelId', 'prompt', 'duration', 'aspect', 'count', 'seed', 'negative', 'voice'] as const;
// What the server keeps of a save (lib/librarySync.js cleanDraftBody): a value it does not accept is replaced.
const SERVER_ASPECTS = ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '5:4', '4:5', '21:9', 'auto'];
const asStored = (d: SharedDraft): SharedDraft => ({
    ...d,
    duration: d.duration !== null && d.duration >= 1 && d.duration <= 600 ? d.duration : null,
    aspect: d.aspect !== null && SERVER_ASPECTS.includes(d.aspect) ? d.aspect : null,
    count: Number.isInteger(d.count) && d.count >= 1 && d.count <= 4 ? d.count : 1,
    seed: d.seed.slice(0, 10), negative: d.negative.slice(0, 2000), voice: d.voice.slice(0, 500),
});
export const sameShared = (held: unknown, sent: SharedDraft): boolean => {
    if (!isObject(held)) return false;
    const kept = asStored(sent);
    return SHARED_KEYS.every((key) => held[key] === kept[key]);
};

// The first time this phone meets the account's list it keeps stars of its own that predate sync and hands them back to
// upload, once. After that the account's list replaces the phone's, so an unstar made on the web holds.
export async function reconcileFavourites(cache: Cache, userId: string | undefined, serverIds: readonly string[]): Promise<{ ids: string[]; upload: string[] }> {
    if (!userId) return { ids: [], upload: [] };
    const server = serverIds.filter((id) => UUID.test(id)).slice(0, MAX_FAVOURITES);
    const first = !(await cache.read<boolean>(POLICIES.favouritesSynced, userId).catch(() => null))?.value;
    const upload = first ? (await readFavourites(cache, userId)).filter((id) => !server.includes(id)) : [];
    const ids = [...upload, ...server].slice(0, MAX_FAVOURITES);
    await writeFavourites(cache, userId, ids).catch(() => undefined);
    await cache.write(POLICIES.favouritesSynced, true, userId).catch(() => undefined);
    return { ids, upload };
}
