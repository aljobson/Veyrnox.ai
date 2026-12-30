import type { AssetLink } from './libraryMedia';
import { shapeOrientation } from './videoShape';
import { formatNumber } from './i18n';
import { POLICIES, type Cache } from './cache';
import { jobAudioHalf, jobKind } from './jobKind';
import { publicModelId, publicModelName } from './publicModelIds';
import { kindOf, type CatalogModel, type Job, type JobState, type Kind } from './media';

// ADR-0156: what the Library screen shows and how it is filtered. Mirrors app/veyrnox/_lib/{libraryFilter,favourites}.js.
// The server owns the list; the filters and favourites below are local and change nothing on the server.

export const STATE_FILTERS = ['all', 'succeeded', 'running', 'queued', 'failed'] as const;
export type StateFilter = (typeof STATE_FILTERS)[number];
export const KIND_FILTERS = ['all', 'image', 'video', 'music', 'sound'] as const;
export type KindFilter = (typeof KIND_FILTERS)[number];
export const VIEWS = ['grid', 'list'] as const;
export type View = (typeof VIEWS)[number];

// The kind of each live model (the cached catalog), for a job whose own type the server did not send.
export function kindMap(models: readonly CatalogModel[]): Map<string, Kind> {
    const out = new Map<string, Kind>();
    for (const m of models) {
        const k = kindOf(m.modality);
        if (k) out.set(m.id, k);
    }
    return out;
}

export const SHAPE_FILTERS = ['all', 'portrait', 'landscape', 'square'] as const;
export type ShapeFilter = (typeof SHAPE_FILTERS)[number];
export interface Filters {
    readonly shape?: ShapeFilter;
    readonly state: StateFilter;
    readonly kind: KindFilter;
    // Job ids, when only starred creations should show.
    readonly favourites: readonly string[] | null;
}

// The type filter a creation answers to: its kind, with audio told apart as songs or as sound effects and voices.
function filterKind(job: Job, kinds: ReadonlyMap<string, Kind>, models: readonly CatalogModel[]): KindFilter | undefined {
    const kind = jobKind(job, kinds);
    return kind === 'audio' ? jobAudioHalf(job, models) : kind;
}

export function filterJobs(jobs: readonly Job[], f: Filters, kinds: ReadonlyMap<string, Kind>, models: readonly CatalogModel[] = []): Job[] {
    return jobs.filter(
        (j) => (f.state === 'all' || (j.state === (f.state as JobState)
            // A video's card that only a shot stands for: one finished or failed shot is not the video's state.
            && !(j.member_ids && j.music_video?.part === 'shot' && (j.state === 'succeeded' || j.state === 'failed')))) && (f.kind === 'all' || filterKind(j, kinds, models) === f.kind) && (f.kind !== 'video' || !f.shape || f.shape === 'all' || shapeOrientation(j) === f.shape) && (!f.favourites || (j.member_ids ?? [j.job_id]).some(id => f.favourites!.includes(id))),
    );
}

// A shape filter hides unknown rows, so measure the loaded window before applying it.
export function shapeMeasurementIds(jobs: readonly Job[], filters: Filters, kinds: ReadonlyMap<string, Kind>, visibleIds: readonly string[], models: readonly CatalogModel[] = []): string[] {
    const shapeActive = filters.kind === 'video' && filters.shape && filters.shape !== 'all';
    return filterJobs(jobs, { ...filters, shape: 'all' }, kinds, models)
        .filter(job => shapeActive || visibleIds.includes(job.job_id)).map(job => job.job_id);
}

export const RETENTION_URGENT_MS = 7 * 86_400_000;
export type Retention =
    | { kind: 'none' } | { kind: 'held' } | { kind: 'unavailable' } | { kind: 'default' }
    | { kind: 'ended'; date: Date } | { kind: 'expires'; date: Date; urgent: boolean };

// File notices follow the web; unknown expiry never invents a deadline.
export function retentionOf(job: Job, now: number = Date.now()): Retention {
    if (job.state !== 'succeeded') return { kind: 'none' };
    if (job.held) return { kind: 'held' };
    if (job.has_asset === false) return { kind: 'unavailable' };
    const at = Date.parse(job.asset_expires_at ?? '');
    if (!Number.isFinite(at)) return { kind: 'default' };
    const date = new Date(at);
    return at <= now ? { kind: 'ended', date } : { kind: 'expires', date, urgent: at - now <= RETENTION_URGENT_MS };
}

export type Expiry = { readonly kind: 'none' } | { readonly kind: 'on'; readonly date: Date } | { readonly kind: 'gone' };

// Only a stored, unheld file has an expiry worth saying. Past the date the file is gone.
export function expiryOf(job: Job, now: number = Date.now()): Expiry {
    if (job.state !== 'succeeded' || !job.has_asset || job.held || !job.asset_expires_at) return { kind: 'none' };
    const at = Date.parse(job.asset_expires_at);
    if (!Number.isFinite(at)) return { kind: 'none' };
    return at <= now ? { kind: 'gone' } : { kind: 'on', date: new Date(at) };
}

export type RowStatus = 'ready' | 'creating' | 'queued' | 'refunded' | 'failed' | 'held';

export function rowStatus(job: Job): RowStatus {
    if (job.held) return 'held';
    if (job.state === 'failed') return job.refunded ? 'refunded' : 'failed';
    return job.state === 'succeeded' ? 'ready' : job.state === 'running' ? 'creating' : 'queued';
}

// The composer takes images and videos, so only those can be scheduled, and only once the file exists and is not held.
export function canSchedule(job: Job, kinds: ReadonlyMap<string, Kind>, now: number = Date.now()): boolean {
    const k = jobKind(job, kinds);
    return job.state === 'succeeded' && job.has_asset && !job.held && (k === 'image' || k === 'video') && expiryOf(job, now).kind !== 'gone';
}

// Every media kind can seed at least one guided workflow. The destination still verifies the job on the server.
export function canReuse(job: Job, kinds: ReadonlyMap<string, Kind>, now: number = Date.now()): boolean {
    return job.state === 'succeeded' && job.has_asset && !job.held && !!jobKind(job, kinds) && expiryOf(job, now).kind !== 'gone';
}

export const MAX_FAVOURITES = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Starred job ids, newest first, kept on this phone for this account. Not synced: another device has its own.
export async function readFavourites(cache: Cache, userId: string | undefined): Promise<string[]> {
    const saved = await cache.read<unknown>(POLICIES.favourites, userId).catch(() => null);
    const list = saved?.value;
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string' && UUID.test(id)).slice(0, MAX_FAVOURITES) : [];
}

export function toggled(current: readonly string[], jobId: string): string[] {
    if (!UUID.test(jobId)) return [...current];
    return current.includes(jobId) ? current.filter((id) => id !== jobId) : [jobId, ...current].slice(0, MAX_FAVOURITES);
}

export async function writeFavourites(cache: Cache, userId: string | undefined, ids: readonly string[]): Promise<void> {
    if (!userId) return;
    await cache.write(POLICIES.favourites, ids, userId);
}

export interface Provenance {
    readonly model: string;
    readonly madeAt: string | null;
    readonly credits: number | null;
    readonly mime: string | null;
    readonly sizeBytes: number | null;
    readonly sha256: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// GET /api/v1/jobs/:id/provenance. Nothing here is invented: a missing digest stays null, and the screen then says
// the record does not match a file you hold to it (the server's own wording of the same limit).
export function parseProvenance(body: unknown): Provenance | null {
    if (!isObject(body) || body.generated !== true) return null;
    const model = isObject(body.model) ? body.model : {};
    const content = isObject(body.content) ? body.content : {};
    const name = typeof model.name === 'string' && model.name ? model.name : typeof model.id === 'string' ? model.id : null;
    if (!name) return null;
    const shown = publicModelName(name) || publicModelId(name);
    const sha = typeof content.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(content.sha256) ? content.sha256.toLowerCase() : null;
    return {
        model: shown,
        madeAt: typeof body.completed_at === 'string' ? body.completed_at : typeof body.created_at === 'string' ? body.created_at : null,
        credits: typeof body.credits === 'number' && Number.isFinite(body.credits) ? body.credits : null,
        mime: typeof content.mime_type === 'string' ? content.mime_type : null,
        sizeBytes: typeof content.size_bytes === 'number' && content.size_bytes >= 0 ? content.size_bytes : null,
        sha256: sha,
    };
}

export function sizeLabel(bytes: number | null): string | null {
    if (bytes === null) return null;
    if (bytes < 1024) return `${formatNumber(bytes)} B`;
    if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, 0)} KB`;
    return `${formatNumber(bytes / (1024 * 1024), 1)} MB`;
}

/** The file a Library row may show: never one under review, and never one past its time. */
export function shownFile(job: Job, link?: AssetLink): Extract<AssetLink, { kind: 'file' }> | null {
    if (rowStatus(job) === 'held' || expiryOf(job).kind === 'gone') return null;
    return link?.kind === 'file' ? link : null;
}
