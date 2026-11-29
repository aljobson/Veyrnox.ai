// ADR-0380 "Draft handover": the words a signed-out person had when they pressed Generate, kept on this device so
// they are there after sign-up (an emailed link opens a new tab, so not sessionStorage). Kind, model id and prompt
// only. The first account to sign in claims it; it lasts 24 hours and sign-out deletes it. Never logged or sent.
import { GENERATION_PROMPT_MAX } from './generationPromptLimits.js';

export const FIRST_RUN_HANDOVER_STORAGE = 'veyrnox_first_run_handover_v1';
const APPLIED_STORAGE = 'veyrnox_first_run_handover_applied_v1';
const AGE = 86400000;
const KINDS = ['image', 'video', 'audio'];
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
export function markFirstRunHandoverApplied(storage, owner, now = Date.now(), resolution = 'replaced') {
  if (!isAccount(owner)) return;
  removeHandover(storage);
  try { storage.setItem(APPLIED_STORAGE, JSON.stringify({ owner, at: now, resolution })); } catch { /* Storage disabled. */ }
}

// Older markers predate the choice and always meant replacement.
export function firstRunHandoverResolutionAfter(storage, owner, since, now = Date.now()) {
  if (!isAccount(owner)) return null;
  try {
    const value = JSON.parse(storage.getItem(APPLIED_STORAGE));
    if (value?.owner !== owner || !Number.isFinite(value.at) || value.at <= since || value.at > now) return null;
    return value.resolution === 'kept' ? 'kept' : value.resolution === 'replaced' || value.resolution === undefined ? 'replaced' : null;
  } catch { return null; }
}

export function wasFirstRunHandoverAppliedAfter(storage, owner, since, now = Date.now()) {
  return firstRunHandoverResolutionAfter(storage, owner, since, now) === 'replaced';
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
