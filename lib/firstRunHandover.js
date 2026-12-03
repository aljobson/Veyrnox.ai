// ADR-0380 "Draft handover": the words a signed-out person had when they pressed Generate, kept on this device so
// they are there after sign-up (an emailed link opens a new tab, so not sessionStorage). Kind, model id and prompt
// only. The first account to sign in claims it; it lasts 24 hours and sign-out deletes it. Never logged or sent.
import { GENERATION_PROMPT_MAX } from './generationPromptLimits.js';

export const FIRST_RUN_HANDOVER_STORAGE = 'veyrnox_first_run_handover_v1';
const APPLIED_STORAGE = 'veyrnox_first_run_handover_applied_v1';
const AGE = 86400000;
const KINDS = ['image', 'video', 'audio'];
const REVISION = /^[A-Za-z0-9_-]{8,100}$/;
const isAccount = owner => typeof owner === 'string' && owner !== '' && owner !== 'signed-out';

function clean(value) {
  if (!value || !KINDS.includes(value.kind)) return null;
  if (typeof value.modelId !== 'string' || !/^[\w.-]{1,100}$/.test(value.modelId)) return null;
  if (typeof value.prompt !== 'string' || !value.prompt.trim() || value.prompt.length > GENERATION_PROMPT_MAX) return null;
  return { kind: value.kind, modelId: value.modelId, prompt: value.prompt };
}

/** `localStorage`, or null where the browser refuses even to hand it over. */
export function deviceStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

function removeHandover(storage) {
  try { storage.removeItem(FIRST_RUN_HANDOVER_STORAGE); } catch { /* Storage disabled. */ }
}

export function clearFirstRunHandover(storage) {
  removeHandover(storage);
  try { storage.removeItem(APPLIED_STORAGE); } catch { /* Storage disabled. */ }
}

/** Called only after the form holds the chosen draft. No words or settings are kept as evidence. */
export function markFirstRunHandoverApplied(storage, owner, now = Date.now(), resolution = 'replaced', draftRevision = null) {
  if (!isAccount(owner)) return;
  removeHandover(storage);
  const revision = typeof draftRevision === 'string' && REVISION.test(draftRevision) ? draftRevision : null;
  try { storage.setItem(APPLIED_STORAGE, JSON.stringify({ owner, at: now, resolution, ...(revision ? { draftRevision: revision } : {}) })); } catch { /* Storage disabled. */ }
}

function appliedAfter(storage, owner, since, now) {
  if (!isAccount(owner)) return null;
  try {
    const value = JSON.parse(storage.getItem(APPLIED_STORAGE));
    return value?.owner === owner && Number.isFinite(value.at) && value.at > since && value.at <= now ? value : null;
  } catch { return null; }
}

// Older markers predate the choice and always meant replacement.
export function firstRunHandoverResolutionAfter(storage, owner, since, now = Date.now()) {
  const value = appliedAfter(storage, owner, since, now);
  return value?.resolution === 'kept' ? 'kept' : value && (value.resolution === 'replaced' || value.resolution === undefined) ? 'replaced' : null;
}

export function wasFirstRunHandoverAppliedAfter(storage, owner, since, now = Date.now(), draftRevision = undefined) {
  const value = appliedAfter(storage, owner, since, now);
  if (!value || (value.resolution !== 'replaced' && value.resolution !== undefined)) return false;
  if (draftRevision === undefined) return true;
  return typeof draftRevision === 'string' && value.draftRevision === draftRevision;
}

/** True when another window of this account applied or kept the handover within `within` ms: its words may still be on their way. */
export function wasFirstRunHandoverResolvedRecently(storage, owner, within = 60000, now = Date.now()) {
  return appliedAfter(storage, owner, now - within, now) !== null;
}

function stored(storage, now) {
  try {
    const raw = storage.getItem(FIRST_RUN_HANDOVER_STORAGE);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value?.version === 1 && clean(value) && Number.isFinite(value.at) && value.at <= now + 60000 && now - value.at < AGE) return value;
  } catch { /* Unreadable: removed below. */ }
  removeHandover(storage);
  return null;
}

export function writeFirstRunHandover(storage, draft, now = Date.now()) {
  try {
    storage.removeItem(FIRST_RUN_HANDOVER_STORAGE);
    const value = clean(draft);
    if (!value) return false;
    storage.setItem(FIRST_RUN_HANDOVER_STORAGE, JSON.stringify({ ...value, version: 1, at: now }));
    return true;
  }
  catch { return false; }
}

/** Called when a session starts. Only the first account is recorded. */
export function claimFirstRunHandover(storage, owner, now = Date.now()) {
  if (!isAccount(owner)) return;
  const value = stored(storage, now);
  if (!value || value.owner) return;
  try { storage.setItem(FIRST_RUN_HANDOVER_STORAGE, JSON.stringify({ ...value, owner })); } catch { /* Storage disabled. */ }
}

/** `{ kind, modelId, prompt }` for the account that owns it, else null. The caller clears it once applied. */
export function readFirstRunHandover(storage, owner, now = Date.now()) {
  if (!isAccount(owner)) return null;
  const value = stored(storage, now);
  if (!value) return null;
  if (value.owner && value.owner !== owner) return null;
  return clean(value);
}
