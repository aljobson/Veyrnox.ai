import { appRuntimeText } from './appRuntime.js';

// Account handles: one generated public handle per account, shown on a surface only after the owner agrees.
// Pure helpers shared by the routes and the screens. Nothing here calls the database.
export const HANDLE_SURFACES = ['cinema', 'music_creator', 'music_collaboration'];
const HANDLE_RE = /^[a-z][a-z0-9_]{2,29}$/;
const SETTINGS = ['on', 'withdraw_only'];
const PHASES = { prepared: 'not_open', enforced: 'active', downgraded: 'paused' };
// The exact messages the handle triggers raise (migration 0711). Nothing else is matched.
const REFUSALS = {
  HANDLE_PUBLIC_CONSENT_REQUIRED: 'handle_consent_required',
  HANDLE_OWNERSHIP_VIOLATION: 'handle_not_assigned',
  HANDLE_INVALID_OR_UNAVAILABLE: 'handle_unavailable_for_use',
  HANDLE_PUBLICATION_DISABLED: 'handles_not_open',
};

const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasExactly = (value, keys) => isObject(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const isHandle = value => typeof value === 'string' && HANDLE_RE.test(value) && !value.endsWith('\n');
const isHandleOrNull = value => value === null || isHandle(value);
const isUtcTime = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(value) && !Number.isNaN(Date.parse(value));

/**
 * `off` (default): no handle database calls. `on`: everything. `withdraw_only`: status and withdrawal after a rollback.
 * ACCOUNT_HANDLES_ENABLED decides where it is set; production is at its binding cap, so there the
 * `accountHandles` key of APP_RUNTIME_FLAGS carries the same values. Anything unrecognised is off.
 */
export function accountHandleSetting(env = process.env) {
  const value = env?.ACCOUNT_HANDLES_ENABLED ?? appRuntimeText('accountHandles', env);
  return SETTINGS.includes(value) ? value : 'off';
}

// "Claim" assigns a generated handle; nobody chooses one, so the only valid body is {}.
export const parseHandleClaim = body => hasExactly(body, []);
export const parseHandleGrant = body => (hasExactly(body, ['surface', 'expected_handle']) && HANDLE_SURFACES.includes(body.surface) && isHandle(body.expected_handle)
  ? { surface: body.surface, expectedHandle: body.expected_handle } : null);
export const parseHandleRevoke = body => (hasExactly(body, ['surface']) && HANDLE_SURFACES.includes(body.surface) ? { surface: body.surface } : null);

export const notOpenHandleState = () => ({
  state: 'not_open', handle: null,
  surfaces: Object.fromEntries(HANDLE_SURFACES.map(surface => [surface, { consented: false, profile_handle: null }])),
});

/** The database's own-state reply as the public body, or null when any part is missing or malformed. */
export function readHandleSnapshot(reply, setting = 'on') {
  if (!isObject(reply) || reply.ok !== true || typeof reply.phase !== 'string' || !Object.hasOwn(PHASES, reply.phase)
    || !isHandleOrNull(reply.handle) || !isObject(reply.surfaces)) return null;
  const surfaces = {};
  for (const surface of HANDLE_SURFACES) {
    const entry = reply.surfaces[surface];
    if (!isObject(entry) || typeof entry.consented !== 'boolean' || !isHandleOrNull(entry.profile_handle)) return null;
    surfaces[surface] = { consented: entry.consented, profile_handle: entry.profile_handle };
  }
  const state = PHASES[reply.phase];
  if (state === 'not_open') return notOpenHandleState();
  return { state: setting === 'withdraw_only' ? 'paused' : state, handle: reply.handle, surfaces };
}

export const readGrantReply = (reply, { surface, expectedHandle }) => (isObject(reply) && reply.ok === true && reply.surface === surface
  && reply.handle === expectedHandle && isUtcTime(reply.consented_at)
  ? { surface, handle: expectedHandle, consented_at: reply.consented_at } : null);
// revoked_at is null when consent was never given: withdrawing is then already true.
export const readRevokeReply = (reply, { surface }) => (isObject(reply) && reply.ok === true && reply.surface === surface
  && (reply.revoked_at === null || isUtcTime(reply.revoked_at)) ? { surface, revoked_at: reply.revoked_at } : null);

/** True only when PostgREST says this very function does not exist. Every other failure is an outage. */
export const isMissingRpc = (error, name) => error?.status === 404 && error.body?.code === 'PGRST202'
  && typeof error.body.message === 'string' && error.body.message.includes(`function public.${name}(`);

/** The public code for a handle refusal raised by a profile write, or null when the error is anything else. */
export function handleRefusal(error) {
  const message = error?.body?.message;
  return typeof message === 'string' && Object.hasOwn(REFUSALS, message) ? REFUSALS[message] : null;
}

/**
 * What a profile form does with the handle on one surface. `typed` is the form as it was before handles.
 * `existing` keeps a profile's older handle: it is never renamed, and consent cannot cover it.
 */
export function handleUse(snapshot, surface) {
  if (snapshot?.state !== 'active') return { mode: 'typed', handle: null, needsConsent: false };
  const { consented, profile_handle: profileHandle } = snapshot.surfaces[surface];
  if (profileHandle && profileHandle !== snapshot.handle) return { mode: 'existing', handle: profileHandle, needsConsent: false };
  return { mode: snapshot.handle ? 'assigned' : 'create', handle: snapshot.handle, needsConsent: !consented };
}
