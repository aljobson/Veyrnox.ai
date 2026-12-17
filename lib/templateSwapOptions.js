import { appRuntimeFlag } from './appRuntime.js';
import { TEMPLATE_SWAP_CRUN_MODEL, TEMPLATE_SWAP_CRUN_V4_MODEL, TEMPLATE_SWAP_CRUN_V4_ENDPOINT, TEMPLATE_SWAP_CRUN_V4_CREDITS } from './privateModelIds.js';

// Face-swap model choice (KLING-V4-DEFAULT-01). One runtime switch, `templateSwapOptions`, absent = off.
// Off: no option list is sent, and absent or 'o1' answers are as before; 'v4' is refused as unavailable and any other key as invalid.
export const templateSwapOptionsOn = (env = process.env) => appRuntimeFlag('templateSwapOptions', env);

// Exact, case-sensitive keys (S1). Absent means o1, the second choice, which keeps today's price.
export const SWAP_OPTION_KEYS = Object.freeze(['v4', 'o1']);
export const DEFAULT_SWAP_OPTION = 'o1';
// Public names only (S8). No provider, endpoint, private id or account data appears in an option.
export const SWAP_OPTION_NAMES = Object.freeze({ v4: 'Kling 4.0', o1: 'Kling O1 · Reference' });

// Private row each key dispatches to (S6: distinct ids).
export const SWAP_OPTION_MODEL_ID = Object.freeze({ v4: TEMPLATE_SWAP_CRUN_V4_MODEL, o1: TEMPLATE_SWAP_CRUN_MODEL });
export const SWAP_OPTION_V4 = Object.freeze({ endpoint: TEMPLATE_SWAP_CRUN_V4_ENDPOINT, credits: TEMPLATE_SWAP_CRUN_V4_CREDITS });

export function parseSwapOption(value) {
  if (value === undefined) return { ok: true, key: DEFAULT_SWAP_OPTION };
  if (typeof value === 'string' && SWAP_OPTION_KEYS.includes(value)) return { ok: true, key: value };
  return { ok: false, error: 'model_key_invalid' };
}

// The key a stored job was admitted under, from the private row it dispatched to.
export function swapOptionForModelId(modelId) {
  return Object.keys(SWAP_OPTION_MODEL_ID).find(key => SWAP_OPTION_MODEL_ID[key] === modelId) ?? null;
}

// The ordered option list a caller sees (C1, C2). v4 comes first and is the default only when it is offered;
// O1 is always offered at the public price. `v4Offered` is false when the row is inactive or the clip is one v4 refuses.
/** The customer-facing name of the option a stored job ran on, or null for any other model. Jobs show this, never a typed name. */
export function swapModelNameFor(modelId) {
  return modelId === SWAP_OPTION_MODEL_ID.v4 ? SWAP_OPTION_NAMES.v4 : null;
}

export function swapOptionList({ v4Offered, v4Credits, o1Credits }) {
  const o1 = { key: 'o1', name: SWAP_OPTION_NAMES.o1, credits: o1Credits, default: !v4Offered };
  return v4Offered
    ? [{ key: 'v4', name: SWAP_OPTION_NAMES.v4, credits: v4Credits, default: true }, o1]
    : [o1];
}
