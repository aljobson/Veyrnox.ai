import { noteJobStarted } from './generationProgress';
import { generationEta } from './generationEtaActivity';
import { noteGenerationSubmitted, noteGenerationFinished } from './analytics/generations';
import { noteLibraryChanged } from './libraryChanges';
import { noteLocalSubmission } from './celebrate';
import type { GenerationReference } from './sources';
import { aiConsent } from './aiConsentStore';
import { appCache, getCacheUser } from './appCache';
import { POLICIES, type CacheMeta } from './cache';
import { ensureOnline, observe, markOnline, markOffline } from './network';
import { ApiError, API_BASE, type ApiClient } from './api';
import { GENERATION_PROMPT_MAX } from './promptLimits';
import { internalModelId } from './publicModelIds';
import { markNotificationPrimerPending } from './notificationPrimer';

export interface CatalogModel {
    readonly id: string;
    readonly name: string;
    readonly modality: string;
    readonly credits: number;
    readonly gated: boolean;
    readonly bestValue?: boolean;
    // Clip lengths in seconds a video model may be bought at.
    readonly durations: number[];
    readonly capabilities: {
        readonly kind?: string;
        readonly presentation?: {
            readonly fixedDurationLabel?: string;
            readonly durationByOption?: Readonly<Record<string, string>>;
            readonly resolutionLabel?: string;
            readonly audioIncluded?: boolean;
        };
        readonly inputs?: Record<string, unknown>;
        // Output tiers beyond the catalog price: the base tier and each tier's price multiplier (server-owned).
        readonly resolutionTiers?: { readonly base: string; readonly options: readonly { readonly id: string; readonly multiplier: number }[] };
        readonly media?: Record<string, { readonly required?: boolean; readonly label?: string; readonly maxFiles?: number; readonly maxSeconds?: number; readonly minSeconds?: number; readonly minSide?: number; readonly maxSide?: number; readonly maxPixels?: number }>;
        // Present on stem-splitting models (six labelled files from one audio file). The server marks the model
        // gated in the catalog while its flag is off, so the gated check already hides it.
        readonly outputStems?: string[];
    } | null;
}

export type JobState = 'queued' | 'running' | 'succeeded' | 'failed';

export interface Job {
    readonly video_width?: number;
    readonly video_height?: number;
    readonly shape_ambiguous?: boolean;
    readonly job_id: string;
    readonly state: JobState;
    readonly refunded?: boolean;
    readonly credits: number;
    readonly model_id: string;
    readonly error_code?: string;
    readonly created_at: string;
    readonly label?: string;
    readonly has_asset: boolean;
    readonly output_type?: 'editor-render' | 'clip-edit';
    readonly render_id?: string | null;
    // What the stored file is, and the name of a model that is no longer sold. Absent on older servers.
    readonly output_kind?: Kind;
    readonly model_name?: string;
    // On a moderation hold: the file is not served. Absent on older servers.
    readonly held?: boolean;
    // When the stored file is removed (about 90 days after it was made). Absent or null: unknown.
    readonly asset_expires_at?: string | null;
    // The music video press this job belongs to (ADR-0381).
    readonly music_video?: { readonly id: string; readonly part: 'shot' | 'join'; readonly ordinal: number | null; readonly song_title: string | null };
    // The song in the Music area this file belongs to. Songs owns it: it is opened and trashed there, not deleted here.
    readonly music_song?: MusicSongRef;
    // Set on a music video's card: every job it stands for.
    readonly member_ids?: readonly string[];
}

export interface MusicSongRef { readonly id: string; readonly trashed: boolean }

export interface JobPage {
    readonly jobs: Job[];
    readonly next: { readonly before: string; readonly before_id: string } | null;
}

export type Kind = 'image' | 'video' | 'audio';

export function kindOf(modality: string): Kind | null {
    if (modality.includes('video')) return 'video';
    if (modality.includes('image')) return 'image';
    if (modality.includes('audio') || modality.includes('voice') || modality.includes('music') || modality.includes('speech')) return 'audio';
    return null;
}

const UNIT_SECONDS = 5;

// One fixed 8s clip sold as one 5s unit: the same rule as the server's lib/veoLiteDuration.js.
const SINGLE_UNIT_MODEL = 'veo-3.1-lite-kie';

// Display estimate only. Create sends its net per-item ceiling separately;
// the server prices from the catalog and rejects any excess.
export function estimateCredits(model: CatalogModel, durationSeconds: number | null, tier: string | null = null): number {
    const seconds = kindOf(model.modality) === 'video' ? durationSeconds ?? model.durations[0] ?? UNIT_SECONDS : UNIT_SECONDS;
    const units = model.id === SINGLE_UNIT_MODEL ? 1 : Math.ceil(seconds / UNIT_SECONDS);
    const multiplier = model.capabilities?.resolutionTiers?.options.find((o) => o.id === tier)?.multiplier ?? 1;
    const unit = Math.max(model.credits, Math.ceil(model.credits * multiplier - 1e-9));
    return unit * units;
}

const KNOWN_SLOTS = ['image', 'endImage', 'video', 'audio'];

// The one free-text input a model takes. Most take `prompt`; Auto Short takes `topic`. The video agent's
// `brief` is left out on purpose: it needs the plan step first and has its own screen.
const TEXT_KEYS = ['prompt', 'topic'] as const;

const DEFAULT_TEXT_MAX = GENERATION_PROMPT_MAX;
const DEFAULT_TOPIC_MAX = 200;

export function textInput(model: CatalogModel): { readonly key: string; readonly max: number } | null {
    const inputs = (model.capabilities?.inputs ?? {}) as Record<string, { max?: number } | undefined>;
    const key = TEXT_KEYS.find((k) => k in inputs);
    if (!key) return null;
    const max = inputs[key]?.max;
    return { key, max: typeof max === 'number' ? max : key === 'prompt' ? DEFAULT_TEXT_MAX : DEFAULT_TOPIC_MAX };
}

// A model the app can drive: open, a kind it can show, every file slot a slot it can pick for,
// and something to send (a text input, or at least one required file). Stem splitting is included (ADR-0157): the
// server gates it in the catalog and answers audio_stems_unavailable (503) before any charge while its flag is off.
export function isSupported(model: CatalogModel): boolean {
    if (['seedance-2.5-edit', 'seedance-2.5-extend'].includes(model.id)) return false; // Own measured quote/confirmation surface.
    if (model.gated || kindOf(model.modality) === null) return false;
    const caps = model.capabilities;
    if (!caps) return false;
    const media = caps.media ?? {};
    if (!Object.keys(media).every((slot) => KNOWN_SLOTS.includes(slot))) return false;
    return textInput(model) !== null || Object.values(media).some((slot) => slot.required);
}

// Text-to-X models need words; edit and file-driven models take them as an optional extra.
export function promptRequired(model: CatalogModel): boolean {
    if (!textInput(model)) return false;
    return !Object.values(model.capabilities?.media ?? {}).some((slot) => slot.required);
}

// The catalog is the same public data for everyone, so a saved copy is safe to show when offline. Screens that
// build a request still send it to the server, which prices it; the saved copy is never a gate.
export function fetchCatalogCached(onData?: (models: CatalogModel[], meta: CacheMeta) => void) {
    return appCache.swr({ policy: POLICIES.catalog, fetcher: () => observe(fetchCatalog()), onData });
}

export async function fetchCatalog(): Promise<CatalogModel[]> {
    return (await fetchAllCatalog()).filter(isSupported);
}

// Screens that mount together (a tab and the sheet over it) each ask for the catalog. Calls that overlap share one
// request; nothing is kept once it settles, so the next call reads fresh data.
type CatalogResult = { models: CatalogModel[]; stale: boolean };
let catalogInFlight: Promise<CatalogResult> | null = null;

export function fetchAllCatalog(options?: { freshOnly?: boolean }): Promise<CatalogModel[]> {
    if (!catalogInFlight) {
        const request = requestCatalog().finally(() => { if (catalogInFlight === request) catalogInFlight = null; });
        catalogInFlight = request;
    }
    return catalogInFlight.then(({ models, stale }) => options?.freshOnly && stale ? [] : models);
}

async function requestCatalog(): Promise<CatalogResult> {
    let res: Response;
    try {
        res = await fetch(`${API_BASE}/api/catalog`);
        markOnline();
    } catch {
        markOffline();
        throw new ApiError(0, 'network');
    }
    if (!res.ok) throw new ApiError(res.status, 'catalog_unavailable');
    const body = (await res.json()) as { models?: CatalogModel[]; stale?: boolean };
    const models = (body.models ?? []).filter(model => kindOf(model.modality) !== null).map(model => ({ ...model, id: internalModelId(model.id) }));
    return { models, stale: body.stale === true };
}

export interface GenerationRequest {
    readonly templateId?: string;
    readonly swap?: string;
    readonly templateClip?: string;
    readonly catalogTemplate?: { readonly provider: string; readonly catalog_id: string; readonly resolution?: string };
    readonly template_swap?: string;
    readonly preset?: string;
    readonly analyticsKind?: Kind | null;
    // Explicit per-run rights for curated source flows; undefined preserves existing Create behavior.
    readonly sourceRights?: boolean;
    readonly modelId: string;
    // The text the person typed, sent under `textKey` (default `prompt`; Auto Short uses `topic`).
    readonly prompt: string;
    readonly textKey?: string;
    readonly durationSeconds: number | null;
    // Legacy exact gross-price confirmation, retained for existing callers.
    readonly confirmedCredits?: number;
    readonly maxCharge?: number;
    // Reuse the same key to retry the same request: it is charged once.
    readonly idempotencyKey: string;
    // Files already uploaded, by the slot the model declares for them.
    readonly references?: readonly GenerationReference[];
    readonly sources?: readonly { readonly key: string; readonly slot: string }[];
    // Library creations used as files, by the slot the model declares for them (ADR-0190).
    readonly assets?: readonly { readonly assetId: string; readonly slot: string }[];
    // Options the model's catalog entry declares (aspect_ratio, seed, negative_prompt). The server validates each again.
    readonly extraInputs?: Readonly<Record<string, string | number | boolean>>;
}

export const mediaApi = (api: ApiClient) => ({
    createGeneration: async (r: GenerationRequest) => {
        const owner = getCacheUser();
        if (r.sourceRights === false) throw new ApiError(400, 'consent_required');
        await ensureOnline();
        // Ask first, so the consent sent with a file below is the person's stored agreement and never assumed.
        await aiConsent.ensure('/api/v1/generations', 'POST');
        const agreed = await aiConsent.hasAgreed();
        return api.request<{ job_id: string; balance_after?: number }>('/api/v1/generations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model_id: r.modelId,
                ...(r.templateClip !== undefined ? { template_clip: r.templateClip } : {}),
                ...(r.template_swap !== undefined ? { template_swap: r.template_swap } : {}),
                ...(r.swap !== undefined ? { swap: r.swap } : {}),
                ...(r.catalogTemplate ? { catalog_template: r.catalogTemplate } : {}),
                ...(r.templateId ? { template_id: r.templateId } : {}),
                ...(r.preset && /^[a-z0-9-]{1,40}$/.test(r.preset) ? { preset: r.preset } : {}),
                idempotency_key: r.idempotencyKey,
                confirmed_credits: r.confirmedCredits,
                max_charge_credits: r.maxCharge,
                inputs: { ...r.extraInputs, ...(r.prompt ? { [r.textKey ?? 'prompt']: r.prompt } : {}), ...(r.durationSeconds ? { duration_seconds: r.durationSeconds } : {}) },
                // The server refuses uploaded sources without consent to send them to the provider.
                ...(r.references ? { references: r.references } : r.sources?.length ? { source_keys: r.sources } : {}),
                ...(!r.references && r.assets?.length ? { source_assets: r.assets.map((a) => ({ asset_id: a.assetId, slot: a.slot })) } : {}),
                ...(r.references?.length || r.sources?.length || r.assets?.length ? { consent: r.sourceRights === undefined ? agreed : r.sourceRights && agreed } : {}),
            }),
        }, owner === undefined ? undefined : { owner }).then(result => {
            noteLocalSubmission(result.job_id);
            noteLibraryChanged();
            noteJobStarted(result.job_id, Date.now(), r.modelId);
            void noteGenerationSubmitted(result.job_id, r.modelId, r.analyticsKind);

            void generationEta().start(result.job_id, r.modelId);
            return result;
        });
    },
    getJob: (id: string) =>
        api.request<{ state: JobState; credits: number; model_id: string; error_code?: string; refunded?: boolean; music_song?: MusicSongRef; output_type?: 'editor-render' | 'clip-edit'; render_id?: string | null; output_kind?: Kind; model_name?: string }>(`/api/v1/jobs/${encodeURIComponent(id)}`),
    listJobs: (cursor?: JobPage['next'], limit = 24) => {
        const q = new URLSearchParams({ limit: String(limit) });
        if (cursor) {
            q.set('before', cursor.before);
            q.set('before_id', cursor.before_id);
        }
        return api.request<JobPage>(`/api/v1/jobs?${q.toString()}`);
    },
    // What Veyrnox.ai records about how a stored file was made. 409 while the job has no stored output.
    getProvenance: (id: string) => api.request<unknown>(`/api/v1/jobs/${encodeURIComponent(id)}/provenance`),
    // A short-lived link (15 minutes): fetch it when needed, never store it.
    // A stem-splitting job lists its six labels in `output_stems`; `stem` asks for one of them.
    getAsset: (id: string, stem?: string) =>
        api.request<{ url: string; mime_type: string; asset_expires_at?: string; output_stems?: string[] }>(
            `/api/v1/jobs/${encodeURIComponent(id)}/asset${stem ? `?stem=${encodeURIComponent(stem)}` : ''}`,
        ),
});

const POLL_MS = 3000;
const POLL_LIMIT_MS = 10 * 60 * 1000;

// Polls a job until it succeeds or fails. Resolves with the last state; rejects only on a real error.
export async function waitForJob(
    api: ReturnType<typeof mediaApi>,
    id: string,
    onState: (state: JobState) => void,
    signal: AbortSignal,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<JobState> {
    const started = Date.now();
    let last: JobState = 'queued';
    let failures = 0;
    while (!signal.aborted && Date.now() - started < POLL_LIMIT_MS) {
        let job: Awaited<ReturnType<typeof api.getJob>>;
        try {
            job = await api.getJob(id);
            failures = 0;
        } catch (error) {
            if (signal.aborted) return last;
            if (++failures >= 5) throw error;
            await sleep(Math.min(POLL_MS * 2 ** (failures - 1), 30_000, Math.max(0, POLL_LIMIT_MS - (Date.now() - started))));
            continue;
        }
        if (signal.aborted) return last;
        last = job.state;
        onState(last);
        if (last === 'succeeded' || last === 'failed') {
            if (last === 'succeeded') void markNotificationPrimerPending(job.output_kind);
            void noteGenerationFinished(id, job.error_code === 'user_cancelled' ? 'cancelled' : last);
            void generationEta().end(id, last);
            return last;
        }
        await sleep(POLL_MS);
    }
    return last;
}
