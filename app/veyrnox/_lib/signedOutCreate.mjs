// ADR-0380 phase 2: the decisions behind signed-out Create, kept pure so they can be tested. The price comes from the
// public catalog with the same clip rule the signed-in button uses; nothing here sends or generates anything.
import { modelsForGoal, promptModels, starterModel } from './starterModels.js';
import { clipCredits } from './tokens.js';
import { writeFirstRunHandover } from '../../../lib/firstRunHandover.js';
import { safeAuthReturnPath } from '../../lib/authReturn.js';

export const SIGNED_OUT_RETURN_PATH = safeAuthReturnPath('/app/create');
// A link that carries a template, files or another handover keeps the full studio: this screen holds words only.
const PLAIN_PARAMS = ['model', 'duration', 'auth', 'ref'];

export function usesSignedOutCreate({ enabled, account, hadAccount = false, search }) {
  if (!enabled || account || hadAccount) return false;
  const params = new URLSearchParams(search);
  if (params.getAll('duration').some(duration => duration !== '5s')) return false;
  return [...params.keys()].every(key => PLAIN_PARAMS.includes(key) || key.startsWith('utm_'));
}

export function canTakeSignedOutLandingDraft({ live, model, wanted, typed }) {
  return !!(live && wanted && model?.id === wanted && typed === null);
}

/** The named model when this screen can offer it, else (with no name) the fastest prompt-only one of `kind`. */
export function signedOutModel(models, { kind, wanted }) {
  if (!wanted) return starterModel(models, kind);
  const model = modelsForGoal(models, 'all').find(candidate => candidate.id === wanted);
  return model ? starterModel([model], model.kind) : null;
}

/** The models a visitor can switch between for `kind`: prompt-only, not gated, fastest (the default) first. */
export function signedOutCandidates(models, kind) {
  return promptModels(models, kind);
}

export function signedOutQuote(model) {
  if (model.kind !== 'video') return { credits: model.credits, seconds: null };
  const seconds = !model.durations?.length || model.durations.includes(5) ? 5 : model.durations[0];
  return { credits: clipCredits(model.credits, seconds, model.id), seconds };
}

/** Keep the words, or require acknowledgement before opening sign-up without them. */
export function startSignUp(draft, { storage, dispatch, allowUnstored = false }) {
  const stored = writeFirstRunHandover(storage, draft);
  if (stored || allowUnstored) dispatch({ mode: 'sign_up', returnTo: SIGNED_OUT_RETURN_PATH });
  return stored;
}
