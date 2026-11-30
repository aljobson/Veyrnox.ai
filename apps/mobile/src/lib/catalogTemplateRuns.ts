import { randomUUID } from 'expo-crypto';
import type { ApiClient } from './api';
import { ApiError } from './api';
import { getCacheUser, subscribeCacheUser } from './appCache';
import { mediaApi } from './media';
import { uploadSource } from './uploads';

// Catalog template submissions, held outside the screen: leaving it neither cancels a paid request nor loses the key
// that makes sending it again a replay. Keyed by account and effect, so another account never reads them.

export type CatalogImage = { uri: string; size: number; mime: string; name: string };
export type CatalogRequest = { provider: string; catalogId: string; resolution: string; credits: number; files: readonly CatalogImage[] };
type Attempt = { key: string; sources: { slot: string; key: string }[] };
export type CatalogRun = {
    sending: boolean;
    run?: { jobId: string; credits: number; settled: boolean };
    error?: unknown;
};

const IDLE: CatalogRun = { sending: false };
// Answers that do not say whether this request was taken, so its key and uploads are kept.
const NOT_AN_ANSWER = [401, 408, 409, 429];
const runs = new Map<string, CatalogRun>();
// Unanswered requests, one per distinct request: trying a different one must not lose the first one's key.
const attempts = new Map<string, Attempt>();
const listeners = new Set<() => void>();

function write(id: string, next: CatalogRun | null) {
    if (next) runs.set(id, next); else runs.delete(id);
    listeners.forEach(listener => listener());
}
export const readCatalogRun = (id: string): CatalogRun => runs.get(id) ?? IDLE;
export function subscribeCatalogRuns(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
export function settleCatalogRun(id: string) {
    const entry = runs.get(id);
    if (entry?.run && !entry.run.settled) write(id, { ...entry, run: { ...entry.run, settled: true } });
}
export function forgetCatalogRun(id: string) { write(id, null); }
export function dropSettledCatalogRun(id: string) { if (runs.get(id)?.run?.settled) write(id, null); }
export function resetCatalogTemplateRuns() { runs.clear(); attempts.clear(); }

export async function submitCatalogTemplate(api: ApiClient, id: string, request: CatalogRequest): Promise<void> {
    const before = readCatalogRun(id);
    if (before.sending || before.run) return;
    const { provider, catalogId, resolution, credits, files } = request;
    // The picker copies a chosen image to a new path each time, so the path is not part of what makes a request the
    // same. Nor is the price: a repriced retry must still carry the first key, or it could buy the effect twice.
    const signature = JSON.stringify([id, resolution, files.map(file => [file.name, file.size, file.mime])]);
    const owner = getCacheUser();
    const sameAccount = () => { if (getCacheUser() !== owner) throw new ApiError(401, 'account_changed'); };
    write(id, { sending: true });
    // Leaving the screen never aborts: the person asked for this. Another account signing in does.
    const upload = new AbortController();
    const offAccount = subscribeCacheUser(() => { if (getCacheUser() !== owner) upload.abort(); });
    try {
        let attempt = attempts.get(signature);
        if (!attempt) {
            const sources: Attempt['sources'] = [];
            for (const file of files) {
                sameAccount();
                sources.push({ slot: 'image', key: await uploadSource(api, file, file.mime, () => {}, upload.signal) });
            }
            attempt = { key: `catalog-template-${randomUUID()}`, sources };
            attempts.set(signature, attempt);
        }
        sameAccount();
        const result = await mediaApi(api).createGeneration({
            modelId: 'catalog-template', idempotencyKey: attempt.key, prompt: '', durationSeconds: null,
            confirmedCredits: credits, maxCharge: credits, sources: attempt.sources, sourceRights: files.length > 0 ? true : undefined,
            catalogTemplate: { provider, catalog_id: catalogId, ...(resolution ? { resolution } : {}) },
        });
        attempts.delete(signature);
        write(id, { sending: false, run: { jobId: result.job_id, credits, settled: false } });
    } catch (error) {
        // A clear refusal charged nothing: start fresh. No answer, or a server error, keeps the attempt.
        const refused = error instanceof ApiError && error.status >= 400 && error.status < 500 && !NOT_AN_ANSWER.includes(error.status);
        if (refused) attempts.delete(signature);
        // An entry for an account that has gone is never read again, so it is not left behind.
        write(id, getCacheUser() === owner ? { sending: false, error } : null);
    } finally {
        offAccount();
    }
}
