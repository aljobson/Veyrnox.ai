// Canvas V2 inline Create (CANVAS-V2-ARCHITECTURE §1D). One tap on Create sends exactly one generation with the
// price the person saw as both the confirmation and the ceiling, so the server refuses (409, nothing charged) when
// the price moved. Nothing here runs on load, on a timer or for more than one node: there is no run-all and no chaining.
import { activeTierOf, unitPrice } from './createSwitchPrice.js';
import { promptModels } from './starterModels.js';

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
  return unitPrice(model, activeTierOf(model, null), canvasV2Seconds(model, settings));
}

/**
 * The models a generation node can use, fastest first (price breaks ties), each with its price. `chosen` is the node's
 * own model when it is still offered, else the fastest. `cheaper` is the lowest-priced option below the chosen one,
 * so a single tap can switch to it.
 */
export function canvasV2Choices(models, node) {
  const goal = node?.type;
  if (!['image', 'video', 'audio'].includes(goal) || !Array.isArray(models)) return { options: [], chosen: null, fastest: null, cheaper: null };
  const options = promptModels(models, goal).map(model => ({ model, price: canvasV2Price(model, node.settings) }));
  const fastest = options[0] || null;
  const chosen = options.find(option => option.model.id === node.model) || fastest;
  const cheaper = chosen ? options.filter(option => option.price < chosen.price).sort((a, b) => a.price - b.price)[0] || null : null;
  return { options, chosen, fastest, cheaper };
}

/** The request body for POST /api/v1/generations. The shown price is sent as both confirmed_credits and the ceiling. */
export function canvasV2GenerationBody({ model, prompt, settings = {}, idempotencyKey, price }) {
  const inputs = { prompt: String(prompt || '').trim() };
  if (model.aspects?.length && settings.aspect && model.aspects.includes(settings.aspect)) inputs.aspect_ratio = settings.aspect;
  const seconds = canvasV2Seconds(model, settings);
  if (seconds) inputs.duration_seconds = seconds;
  return { model_id: model.id, idempotency_key: idempotencyKey, inputs, confirmed_credits: price, max_charge_credits: price };
}

const PRICE_CODES = new Set(['price_changed', 'credit_confirmation_mismatch']);
const UNCERTAIN_FAILURES = new Set(['send_failed', 'no_job']);

/** An ambiguous reply may already have reached the ledger, so its retry must replay the same request. */
export function canvasV2AttemptKey(run, createKey) {
  if (run?.state === 'failed' && UNCERTAIN_FAILURES.has(run.error) && run.idempotencyKey) return run.idempotencyKey;
  return createKey();
}

/**
 * Sends one generation. Returns a run patch for the node; it never throws. A retry after an unclear failure keeps the
 * same idempotency key, so a request that did reach the server is not charged twice.
 */
export async function submitCanvasV2Run({ fetcher, model, prompt, settings, price, idempotencyKey }) {
  if (!model || !Number.isInteger(price) || price < 0) return { state: 'failed', error: 'not_ready' };
  if (!String(prompt || '').trim()) return { state: 'failed', error: 'empty_prompt' };
  try {
    const reply = await fetcher('/generations', { method: 'POST', body: JSON.stringify(canvasV2GenerationBody({ model, prompt, settings, idempotencyKey, price })) });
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
