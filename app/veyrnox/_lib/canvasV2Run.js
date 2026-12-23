// Canvas V2 inline Create (CANVAS-V2-ARCHITECTURE §1D). One tap on Create sends exactly one generation with the
// price the person saw as both the confirmation and the ceiling, so the server refuses (409, nothing charged) when
// the price moved. Nothing here runs on load, on a timer or for more than one node: there is no run-all and no chaining.
import { activeTierOf, unitPrice } from './createSwitchPrice.js';
import { modelsForGoal, promptModels } from './starterModels.js';
import { speedRank } from './measuredModelSpeed.mjs';
import { publicSlotMax } from '../../../lib/generationSourceSlots.mjs';

const SECONDS_FALLBACK = 5;

/** The clip length this node asks for, or the model's first length when the model does not sell that one. */
export function canvasV2Seconds(model, settings = {}) {
  if (model?.kind !== 'video') return undefined;
  const wanted = Number.isInteger(settings.duration) ? settings.duration : SECONDS_FALLBACK;
  const lengths = model.durations || [];
  return !lengths.length || lengths.includes(wanted) ? wanted : lengths[0];
}

/**
 * The clip length a person gets, in seconds. Some models sell their clip as a different pricing unit (Veo Lite makes
 * 8 s and bills one 5 s unit, lib/veoLiteDuration.js), so the shown length reads the model's own label, never the unit.
 */
export function canvasV2ClipSeconds(model, settings = {}) {
  const sold = canvasV2Seconds(model, settings);
  if (sold === undefined) return undefined;
  const presentation = model.presentation || {};
  const label = presentation.durationByOption?.[String(sold)] ?? presentation.fixedDurationLabel;
  const match = /^\s*(\d+)\s*s?\s*$/i.exec(String(label ?? ''));
  return match ? Number(match[1]) : sold;
}

/** What one Create costs for this model and node. Display and confirmation only: the server sets the charge. */
export function canvasV2Price(model, settings = {}) {
  if (!model) return null;
  return unitPrice(model, activeTierOf(model, settings.quality), canvasV2Seconds(model, settings));
}

/** How many connected pictures this model reads. 0 means it works from words only. */
export function canvasV2ReferenceMax(model) {
  return model?.media?.image ? publicSlotMax(model.media.image) : 0;
}

// Models that read connected pictures and need nothing else attached, fastest first, then cheapest.
function referenceModels(models, goal) {
  const usable = modelsForGoal(models, goal, { withPhoto: true }).filter(model => canvasV2ReferenceMax(model)
    && Object.entries(model.media).every(([slot, spec]) => slot === 'image' || !spec?.required)
    && !model.gated && !model.isEdit && !model.takesPlan && !model.takesTopic && model.takesPrompt !== false && Number.isFinite(model.credits));
  const rank = speedRank(usable);
  return [...usable].sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b)) || a.credits - b.credits || String(a.id).localeCompare(String(b.id)));
}

/**
 * The models a generation node can use, fastest first (price breaks ties), each with its price. With finished pictures
 * connected (`references`), the list is the models that read them, unless the person chose to create from words only.
 * `chosen` is the node's own model when it is still offered, else the fastest. `cheaper` is the lowest-priced option
 * below the chosen one, so a single tap can switch to it.
 */
export function canvasV2Choices(models, node, references = 0) {
  const goal = node?.type;
  if (!['image', 'video', 'audio'].includes(goal) || !Array.isArray(models)) return { options: [], chosen: null, fastest: null, cheaper: null, canReference: false, usesReferences: false };
  const readers = references > 0 ? referenceModels(models, goal) : [];
  const canReference = readers.length > 0;
  const usesReferences = canReference && node.settings?.refs !== false;
  const options = (usesReferences ? readers : promptModels(models, goal)).map(model => ({ model, price: canvasV2Price(model, node.settings) }));
  const fastest = options[0] || null;
  const chosen = options.find(option => option.model.id === node.model) || fastest;
  const cheaper = chosen ? options.filter(option => option.price < chosen.price).sort((a, b) => a.price - b.price)[0] || null : null;
  return { options, chosen, fastest, cheaper, canReference, usesReferences };
}

/** The request body for POST /api/v1/generations. The shown price is sent as both confirmed_credits and the ceiling. */
export function canvasV2GenerationBody({ model, prompt, settings = {}, references = [], idempotencyKey, price }) {
  const inputs = { prompt: String(prompt || '').trim() };
  if (model.aspects?.length && settings.aspect && model.aspects.includes(settings.aspect)) inputs.aspect_ratio = settings.aspect;
  const seconds = canvasV2Seconds(model, settings);
  if (seconds) inputs.duration_seconds = seconds;
  const tier = activeTierOf(model, settings.quality);
  if (tier && tier.id !== model.resolutionTiers.base) inputs.resolution = tier.id;
  // The person's own Library pictures, under the same consent Create sends with a reference (ADR-0330).
  const attached = references.slice(0, canvasV2ReferenceMax(model)).map(id => ({ slot: 'image', origin: 'asset', asset_id: id }));
  return {
    model_id: model.id, idempotency_key: idempotencyKey, inputs, ...(attached.length ? { references: attached, consent: true } : {}),
    confirmed_credits: price, max_charge_credits: price,
  };
}

const PRICE_CODES = new Set(['price_changed', 'credit_confirmation_mismatch']);
const UNCERTAIN_FAILURES = new Set(['send_failed', 'no_job']);
const UNCLEAR_STATUSES = new Set([408, 409, 425]); // refusals that can follow a request that did go through

/** A short mark of what one Create asks for: model, words, settings, pictures and price. */
export function canvasV2Fingerprint(request) {
  const text = JSON.stringify(canvasV2GenerationBody({ ...request, idempotencyKey: '' }));
  let a = 0x811c9dc5, b = 0x1505;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = (Math.imul(b, 33) + text.charCodeAt(i)) | 0;
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/**
 * An ambiguous reply may already have reached the ledger, so its retry must replay the same request. A changed request
 * needs a new key: the server answers a repeated key with the first job, whatever is asked the second time.
 */
export function canvasV2AttemptKey(run, createKey, fingerprint) {
  const uncertain = run?.state === 'failed' && UNCERTAIN_FAILURES.has(run.error) && run.idempotencyKey;
  return uncertain && (!run.sent || run.sent === fingerprint) ? run.idempotencyKey : createKey();
}

/**
 * Sends one generation. Returns a run patch for the node; it never throws. A retry after an unclear failure keeps the
 * same idempotency key, so a request that did reach the server is not charged twice.
 */
export async function submitCanvasV2Run({ fetcher, model, prompt, settings, references, price, idempotencyKey }) {
  if (!model || !Number.isInteger(price) || price < 0) return { state: 'failed', error: 'not_ready' };
  if (!String(prompt || '').trim()) return { state: 'failed', error: 'empty_prompt' };
  try {
    const reply = await fetcher('/generations', { method: 'POST', body: JSON.stringify(canvasV2GenerationBody({ model, prompt, settings, references, idempotencyKey, price })) });
    if (!reply?.job_id) return { state: 'failed', error: 'no_job', idempotencyKey };
    return { state: 'queued', jobId: String(reply.job_id), idempotencyKey, confirmedCredits: reply.free_allowance === true ? 0 : price };
  } catch (error) {
    if (PRICE_CODES.has(error?.code)) {
      const expected = error?.body?.expected_credits ?? error?.expectedCredits;
      // The price moved, so the next tap is a new request with a new key and the new price.
      return { state: 'idle', error: 'price_changed', expectedCredits: Number.isInteger(expected) ? expected : null };
    }
    if (error?.status === 401) return { state: 'idle', error: 'sign_in' };
    if (error?.status === 402 || error?.code === 'insufficient_credits') return { state: 'idle', error: 'insufficient_credits' };
    if (error?.status === 429) return { state: 'idle', error: 'too_many' };
    if (error?.status >= 400 && error.status < 500 && !UNCLEAR_STATUSES.has(error.status)) return { state: 'idle', error: 'refused' };
    return { state: 'failed', error: 'send_failed', idempotencyKey };
  }
}

/** Polling backoff: 2 s, then ×1.5 each time, never above 15 s. */
export function canvasV2PollDelay(attempt) {
  return Math.min(15000, Math.round(2000 * 1.5 ** Math.max(0, attempt)));
}

/** Maps a /jobs/:id reply to the node's run state. Unknown states keep polling. */
export function canvasV2JobState(job) {
  if (job?.state === 'succeeded') return 'done';
  if (job?.state === 'failed') return 'failed';
  if (job?.state === 'cancelled' || job?.state === 'canceled') return 'cancelled';
  if (job?.state === 'running') return 'running';
  return 'queued';
}
