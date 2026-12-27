import { withLiteSize } from './veoLite4k.js';
import { readVeoI2vCatalog } from './veoI2vCatalog.js';
export { _resetVeoI2vCatalog } from './veoI2vCatalog.js';
import { veoI2vOffer, veoI2vEnabled } from './veoI2v.js';
import { FRAME_OFFER, acceptsFramePair, publicFramePairs, withEndFrame } from './klingFrames.js';
import { seedance25Open } from './seedance25Billing.js';
import { multiReferenceEnabled, MULTI_REFERENCE_CONTRACT, MAX_SLOT_FILES } from './multiReference.mjs';
/**
 * The one public read of model_catalog (0028: a second path to the table is
 * how the next margin column leaks). GET /api/catalog, the landing page,
 * the /models pages and the sitemap all read through here.
 *
 * Active rows with a capability record only, as
 * { id, name, modality, credits, gated, durations, capabilities, updatedAt? }.
 * Never provider_cost_per_unit; provider and provider_endpoint are read to
 * derive durations, capabilities and the bestValue flag and are never returned.
 *
 * Throws when the catalog is unreachable; callers choose their fallback.
 */

import { editorFeatureEnabled } from './editorRuntimeFlags.mjs';
import * as supabaseDb from '../packages/db/supabase-client.js';
import { capabilityFor, lengthsFor, publicCapabilities } from './modelCapabilities.js';
import { withRoutePromptLimit } from './promptRouteLimits.js';
import { requestWaitUntil } from './requestWaitUntil.js';
import { seedanceLongModelOpen } from './seedanceLongTemplates.js';
import { isPrivateModelId } from './privateModelIds.js';
import { musicProviderContract } from './musicCrunContract.js';

const { select, envConfig } = supabaseDb;

// Workers do not honour s-maxage for Worker-generated responses, so an
// unauthenticated flood would be one service-role PostgREST call each.
// The rows are kept in the Workers Cache API for 5 minutes.
const catalogCacheKey = (enabled = multiReferenceEnabled()) => `https://veyrnox.ai/__internal/public-catalog/v10/${publicFramePairs() ? 'paired/' : ''}references-${MULTI_REFERENCE_CONTRACT}-${enabled ? 'on' : 'off'}/stems-${editorFeatureEnabled('EDITOR_AUDIO_STEMS_ENABLED') ? 'on' : 'off'}`;
export const CATALOG_TTL_SECONDS = 300;
// A copy older than the TTL is not served while the database answers, but it
// is kept this long so a Supabase outage (ADR-0160) still shows the price
// list instead of an error page.
export const CATALOG_STALE_SECONDS = 7 * 24 * 60 * 60;

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const WHOLESALE_NAME = /\s*\([^)]*\b(?:kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\b[^)]*\)/gi;
const WHOLESALE_SUFFIX = /\s*(?:[·—-]|\bvia\b|\bthrough\b)\s*(?:kie|fal|grsai|crun|higgsfield|byteplus|openrouter)\b.*$/i;

/** Customer-facing names describe the model, never the wholesale route. */
export function publicModelName(value) {
    return String(value || '').replace(WHOLESALE_NAME, '').replace(WHOLESALE_SUFFIX, '').replace(/\s{2,}/g, ' ').trim()
        .replace(/^(Veo 3\.1 Lite) \(8s\)$/i, '$1');
}

function validatedUpdatedAt(value) {
    if (typeof value !== 'string' || !ISO_TIMESTAMP.test(value)) return undefined;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

// { models, ageMs } for the saved copy, or undefined. A copy with no
// timestamp (written before the stale window existed) counts as fresh: it
// expires on its own old max-age.
async function cacheGet(key) {
    try {
        const hit = await caches.default.match(key);
        if (!hit) return undefined;
        const fetchedAt = Number(hit.headers.get('X-Fetched-At'));
        return { models: await hit.json(), ageMs: Number.isFinite(fetchedAt) && fetchedAt > 0 ? Math.max(0, Date.now() - fetchedAt) : 0 };
    } catch { return undefined; }
}
async function cachePut(models, key) {
    try {
        await caches.default.put(key, new Response(JSON.stringify(models), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${CATALOG_STALE_SECONDS}`, 'X-Fetched-At': String(Date.now()) },
        }));
    } catch { /* not on Workers */ }
}

export function toPublicModels(rows) {
    const models = [];
    for (const r of Array.isArray(rows) ? rows : []) {
        if (r.active === false || !seedance25Open(r.id)) continue;
        if (r.id === 'ace-step-loop' || isPrivateModelId(r.id)) continue; // Private operations, even after activation.
        if (!seedanceLongModelOpen(r.id)) continue; // Dark long-template offer (ADR-0309 amendment 3).
        // The gateway refuses a model with no capability record, so listing
        // one would sell something that cannot be bought.
        const base = withRoutePromptLimit(r.id, capabilityFor(r.provider_endpoint));
        const record = publicFramePairs() && acceptsFramePair(r) ? withEndFrame(base) : base;
        if (!record) {
            console.error('[publicCatalog] active row has no capability record:', r.id);
            continue;
        }
        const updatedAt = validatedUpdatedAt(r.updated_at);
        models.push({
            id: r.id,
            name: publicModelName(r.name),
            modality: r.modality,
            credits: r.credits_5s,
            // Our lowest-cost supply serves this model (ADR-0256). A flag only: the supplier is never named.
            bestValue: r.provider === 'crun',
            gated: !!r.gated_flag || (!!record.outputStems && !editorFeatureEnabled('EDITOR_AUDIO_STEMS_ENABLED')),
            // Clip lengths this model may be bought at. The create page renders
            // exactly these, so it can never offer a length the gateway rejects.
            durations: lengthsFor(record),
            // Which controls apply: inputs, enum values, reference slots. No
            // provider field names, pins or costs (ADR-0027).
            capabilities: withLiteSize(r, publicCapabilities(veoI2vOffer(r.id) ? { ...record, media: {} } : record)),
            ...(updatedAt ? { updatedAt } : {}),
        });
    }
    return models;
}

export function normalizeCachedModels(models) {
    return models.filter(model => model.id !== 'ace-step-loop' && !isPrivateModelId(model.id) && seedanceLongModelOpen(model.id) && seedance25Open(model.id)).map(model => ({ ...model, capabilities: model.capabilities ? {
        ...model.capabilities, media: Object.fromEntries(Object.entries(model.capabilities.media || {})
            .filter(([slot]) => slot !== 'endImage' || model.id !== FRAME_OFFER || publicFramePairs())
            .map(([slot, spec]) =>
            [slot, { ...spec, maxFiles: multiReferenceEnabled() ? Math.max(1, Math.min(MAX_SLOT_FILES, spec.maxFiles || 1)) : 1 }]))
    } : model.capabilities }));
}

const COLUMNS = 'active,id,name,modality,credits_5s,gated_flag,provider,provider_endpoint,updated_at';
const FILTER = 'active=eq.true&modality=neq.text&order=modality.asc,name.asc'; // text rows are Chat (ADR-0067), listed by /api/v1/chat/models

async function fetchAndSave(cfg, selectRows, cacheKey) {
    const rows = await selectRows('model_catalog', { columns: COLUMNS, filter: FILTER }, cfg);
    const models = toPublicModels(rows);
    if (models.length > 0) await cachePut(models, cacheKey);
    return models;
}

// One background refresh per cache key per isolate, so a burst of visitors on
// a stale copy makes one PostgREST call, not one each.
const refreshing = new Map();

function refreshInBackground(cfg, selectRows, cacheKey, waitUntil) {
    if (refreshing.has(cacheKey)) return;
    const work = fetchAndSave(cfg, selectRows, cacheKey)
        .catch((err) => console.error('[publicCatalog] background refresh failed; the saved copy stays:', err && err.message))
        .finally(() => refreshing.delete(cacheKey));
    refreshing.set(cacheKey, work);
    waitUntil(work);
}

/** Tests only. */
export function _resetPublicCatalogRefresh() { refreshing.clear(); }

async function readCachedPublicCatalog({ cfg = envConfig(), selectRows = select, waitUntil = requestWaitUntil() } = {}) {
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) throw new Error('not_configured');
    const cacheKey = catalogCacheKey();
    const cached = await cacheGet(cacheKey);
    if (cached && cached.ageMs < CATALOG_TTL_SECONDS * 1000) {
        return { models: normalizeCachedModels(cached.models), stale: false };
    }
    // Stale-while-revalidate: past the window the visitor gets the saved copy
    // now and the refresh runs after the response. Where there is no Worker to
    // finish background work (next dev, tests) the read stays blocking.
    if (cached && waitUntil) {
        refreshInBackground(cfg, selectRows, cacheKey, waitUntil);
        return { models: normalizeCachedModels(cached.models), stale: true };
    }
    try {
        return { models: await fetchAndSave(cfg, selectRows, cacheKey), stale: false };
    } catch (err) {
        // Supabase is down: an old price list beats no price list.
        const fallback = cached || await cacheGet(catalogCacheKey(!multiReferenceEnabled()));
        if (fallback) {
            console.error('[publicCatalog] select failed; serving the saved copy:', err && err.message);
            return { models: normalizeCachedModels(fallback.models), stale: true };
        }
        throw err;
    }
}

/**
 * Authenticated music policy reads must observe a route flip on their first
 * response. Keep this deliberately separate from the public five-minute cache
 * and include only the provider contract identity needed by music callers.
 */
export async function readFreshMusicCatalog({ cfg = envConfig(), selectRows = select } = {}) {
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) throw new Error('not_configured');
    const rows = await selectRows('model_catalog', {
        columns: COLUMNS,
        filter: 'active=eq.true&id=in.(ace-step,ace-step-1.5)&order=id.asc',
    }, cfg);
    const publicModels = new Map(toPublicModels(rows).map((model) => [model.id, model]));
    return (Array.isArray(rows) ? rows : []).flatMap((row) => {
        const model = publicModels.get(row.id);
        const providerContract = musicProviderContract(row.provider_endpoint);
        return model && providerContract ? [{ ...model, provider_contract: providerContract }] : [];
    });
}

// Overlay the short-lived eligibility snapshot after every price-cache path, including stale fallback.
// Web and phone already render pickers from capabilities.media. Admission rechecks live state.
export async function readPublicCatalogWithStatus(options = {}) {
    const cfg = options.cfg ?? envConfig(), read = options.selectRows ?? select;
    const { models, stale } = await readCachedPublicCatalog({ ...options, cfg });
    const admitted = models.some(model => veoI2vEnabled(model.id)) ? await readVeoI2vCatalog(cfg, { read }) : {};
    const overlaid = models.map(model => {
        if (!veoI2vOffer(model.id)) return model;
        const media = { ...model.capabilities?.media };
        delete media.image;
        if (veoI2vEnabled(model.id) && admitted[model.id]) {
            media.image = publicCapabilities(capabilityFor(admitted[model.id])).media.image;
        }
        return { ...model, capabilities: { ...model.capabilities, media } };
    });
    return { models: overlaid, stale };
}

export async function readPublicCatalog(options = {}) {
    return (await readPublicCatalogWithStatus(options)).models;
}
