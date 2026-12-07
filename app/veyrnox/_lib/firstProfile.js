// First-run personal answers (ADR-0339): role and destination, beside the goal (_lib/firstGoal.js). One fixed word each
// (or "skipped"); never free text, never in a URL. They only order and pre-fill screens: no price, model or access.
// Keep in step with apps/mobile/src/lib/firstProfile.ts and lib/firstGoal.js.
export const FIRST_PROFILE_VERSION = 1;
export const FIRST_PROFILE_SLOT = `veyrnox.firstProfile.v${FIRST_PROFILE_VERSION}`;
export const FIRST_ONBOARDING_VERSION = 1;
export const FIRST_ONBOARDING_SLOT = 'veyrnox.firstOnboarding.v1';
export const FIRST_ONBOARDING_STEPS = ['goal', 'destination', 'role', 'recap'];

export const FIRST_ROLES = ['creator', 'business', 'pro', 'hobbyist', 'beginner'];
export const FIRST_DESTINATIONS = ['tiktok', 'reels', 'youtube', 'private'];

const ROLE_IDS = new Set([...FIRST_ROLES, 'skipped']);
const DESTINATION_IDS = new Set([...FIRST_DESTINATIONS, 'skipped']);
const role = (value) => (typeof value === 'string' && ROLE_IDS.has(value) ? value : null);
const destination = (value) => (typeof value === 'string' && DESTINATION_IDS.has(value) ? value : null);

export function serializeFirstProfile({ role: r = null, destination: d = null } = {}) {
  if ((r !== null && !ROLE_IDS.has(r)) || (d !== null && !DESTINATION_IDS.has(d))) throw new Error('unknown first-run answer');
  return JSON.stringify({ version: FIRST_PROFILE_VERSION, role: r, destination: d });
}

// Anything unreadable, from another version, or off the list reads as "never chose".
export function parseFirstProfile(raw) {
  const none = { role: null, destination: null };
  if (!raw) return none;
  try {
    const value = JSON.parse(raw);
    if (!value || Array.isArray(value) || value.version !== FIRST_PROFILE_VERSION) return none;
    return { role: role(value.role), destination: destination(value.destination) };
  } catch {
    return none;
  }
}

// What the server said (GET /api/v1/first-goal). A server that sends no role yet means "none"; an unlisted word is unreadable.
export function readRemoteFirstProfile(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { kind: 'unavailable' };
  const r = body.role ?? null;
  const d = body.destination ?? null;
  if ((r !== null && role(r) === null) || (d !== null && destination(d) === null)) return { kind: 'unavailable' };
  return { kind: 'profile', role: r, destination: d };
}

export function readRemoteFirstOnboarding(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { kind: 'unavailable' };
  if ((body.version !== 0 && body.version !== FIRST_ONBOARDING_VERSION) || typeof body.completed !== 'boolean') return { kind: 'unavailable' };
  const currentStep = body.current_step ?? null;
  if (body.completed ? currentStep !== null : !FIRST_ONBOARDING_STEPS.includes(currentStep)) return { kind: 'unavailable' };
  return { kind: 'progress', version: body.version, currentStep, completed: body.completed };
}

export function serializeFirstOnboarding(owner, state) {
  if (typeof owner !== 'string' || !owner || (state.version !== 0 && state.version !== 1)) throw new Error('invalid onboarding owner');
  return JSON.stringify({ owner, version: state.version, goal: state.goal ?? null, role: state.role ?? null,
    destination: state.destination ?? null, currentStep: state.currentStep ?? null, completed: state.completed === true,
    pending: state.pending === true, completeRequested: state.completeRequested === true });
}

export function parseFirstOnboarding(raw, owner) {
  if (!raw || !owner) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || Array.isArray(value) || value.owner !== owner || (value.version !== 0 && value.version !== 1)
        || typeof value.completed !== 'boolean') return null;
    const progress = readRemoteFirstOnboarding({ version: value.version, current_step: value.currentStep, completed: value.completed });
    const profile = readRemoteFirstProfile(value);
    if (progress.kind !== 'progress' || profile.kind !== 'profile') return null;
    const goalValue = value.goal ?? null;
    if (goalValue !== null && !['image', 'video', 'audio', 'edit', 'publish', 'unsure', 'skipped'].includes(goalValue)) return null;
    return { goal: goalValue, role: profile.role, destination: profile.destination, version: progress.version,
      currentStep: progress.currentStep, completed: progress.completed,
      ...(value.pending === true ? { pending: true } : {}), ...(value.completeRequested === true ? { completeRequested: true } : {}) };
  } catch { return null; }
}

// Asked only of someone with no goal and no role on record, so an account that answered before is never asked again.
export const needsFirstRun = ({ goal = null, role: r = null, completed } = {}) =>
  typeof completed === 'boolean' ? !completed : goal === null && r === null;

// A durable completion request closes the UI immediately while its owner-fenced outbox continues to reconcile.
// This never changes the persisted/account `completed` bit.
export const onboardingUiComplete = (state) => state?.completed === true || (state?.pending === true && state?.completeRequested === true);

export const hasRealAnswer = (profile) => !!profile && [profile.goal, profile.role, profile.destination].some((word) => word && word !== 'skipped' && word !== 'unsure');

// Home start options in the order this person should see them. Goal puts its own area first; no answer keeps the default.
const START_ORDER = {
  creator: ['create', 'social', 'smart-cut', 'chat'],
  business: ['create', 'social', 'chat', 'smart-cut'],
  pro: ['create', 'smart-cut', 'social', 'chat'],
  hobbyist: ['create', 'social', 'chat', 'smart-cut'],
  beginner: ['create', 'social', 'chat', 'smart-cut'],
};
const DEFAULT_STARTS = ['create', 'social', 'smart-cut', 'chat'];
const GOAL_START = { image: 'create', video: 'create', audio: 'create', edit: 'smart-cut', publish: 'social' };

export function orderStarts(r, goal) {
  const base = START_ORDER[r] ?? DEFAULT_STARTS;
  const first = GOAL_START[goal];
  return first ? [first, ...base.filter((key) => key !== first)] : [...base];
}

// "work" examples (product, ad and brand ideas) for creator, business and pro; the everyday ones for everyone else.
export const exampleSetFor = (r) => (r === 'creator' || r === 'business' || r === 'pro' ? 'work' : 'everyday');

// The starting aspect ratio on Create. "Just for me" and skipped change nothing, so the form keeps its own default.
const ASPECT = { tiktok: '9:16', reels: '9:16', youtube: '16:9' };
export const defaultAspectFor = (d) => (typeof d === 'string' && Object.hasOwn(ASPECT, d) ? ASPECT[d] : null);

export const ONE_QUESTION_GOALS = ['image', 'video', 'audio', 'edit'];
// The buttons on the one question. Both edit buttons save the goal word "edit" (the stored list is fixed); the button
// only decides where the person lands. `copyKey` is the copy key under app.create.firstGoal / create.firstGoal.
export const ONE_QUESTION_CHOICES = [
  { id: 'image', goal: 'image', copyKey: 'image' },
  { id: 'video', goal: 'video', copyKey: 'video' },
  { id: 'audio', goal: 'audio', copyKey: 'audio' },
  { id: 'edit-video', goal: 'edit', copyKey: 'editVideo' },
  { id: 'edit-music', goal: 'edit', copyKey: 'editMusic' },
];
// Make, edit and publish happen in this one app; a choice starts the journey at its own step.
export const JOURNEY_STEPS = ['make', 'edit', 'share'];
export const journeyStartFor = (choice) => (typeof choice === 'string' && choice.startsWith('edit-') ? 'edit' : 'make');
export const needsOneQuestion = ({ goal = null, role = null, completed } = {}) =>
  goal === null && (completed === false || (completed === undefined && role === null));
export const goalOnlyOnboarding = (goal, { role = null, destination = null } = {}) =>
  ({ goal, role, destination, version: 0, currentStep: null, completed: true, pending: true });
