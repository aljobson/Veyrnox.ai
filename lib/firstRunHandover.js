// ADR-0380 "Draft handover": the words a signed-out person had when they pressed Generate, kept on this device so
// they are there after sign-up (an emailed link opens a new tab, so not sessionStorage). Kind, model id and prompt
// only. The first account to sign in claims it; it lasts 24 hours and sign-out deletes it. Never logged or sent.
import { GENERATION_PROMPT_MAX } from './generationPromptLimits.js';

export const FIRST_RUN_HANDOVER_STORAGE = 'veyrnox_first_run_handover_v1';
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

export function clearFirstRunHandover(storage) {
  try { storage.removeItem(FIRST_RUN_HANDOVER_STORAGE); } catch { /* Storage disabled. */ }
}

function stored(storage, now) {
  try {
    const raw = storage.getItem(FIRST_RUN_HANDOVER_STORAGE);
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (value?.version === 1 && clean(value) && Number.isFinite(value.at) && value.at <= now + 60000 && now - value.at < AGE) return value;
  } catch { /* Unreadable: removed below. */ }
  clearFirstRunHandover(storage);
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
  if (value.owner && value.owner !== owner) { clearFirstRunHandover(storage); return null; }
  return clean(value);
}
