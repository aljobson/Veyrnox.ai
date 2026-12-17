// A faster swap supplier for a few named test accounts (ADR-0351 amendment 24).
//
// One runtime setting, `templateSwapRoute` in APP_RUNTIME_FLAGS, names the route AND the account ids that may use it:
//   {"route":"v3-omni","accounts":["<auth id>"]}
// It is read on the server only, and the account is the one the verified session names, so no request field can choose a
// route. An absent or malformed setting, or any other account, is null: the swap runs on O1 exactly as before.
import { appRuntimeObject } from './appRuntime.js';
import { TEMPLATE_SWAP_CRUN_V3_MODEL, TEMPLATE_SWAP_CRUN_V3_ENDPOINT } from './privateModelIds.js';

const ROUTES = Object.freeze({
  'v3-omni': Object.freeze({ model: TEMPLATE_SWAP_CRUN_V3_MODEL, endpoint: TEMPLATE_SWAP_CRUN_V3_ENDPOINT }),
});
export const TEMPLATE_SWAP_PILOT_MAX_ACCOUNTS = 20;
const ACCOUNT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isAccountId = id => typeof id === 'string' && ACCOUNT_ID.test(id);

/** The test route this account's swaps take, or null for O1. One wrong part turns the whole setting off. */
export function templateSwapPilot(authId, env = process.env) {
  const setting = appRuntimeObject('templateSwapRoute', env);
  if (!setting || !isAccountId(authId) || Object.keys(setting).some(key => key !== 'route' && key !== 'accounts')) return null;
  const { route, accounts } = setting;
  if (typeof route !== 'string' || !Object.hasOwn(ROUTES, route)) return null;
  if (!Array.isArray(accounts) || !accounts.length || accounts.length > TEMPLATE_SWAP_PILOT_MAX_ACCOUNTS || !accounts.every(isAccountId)) return null;
  return accounts.some(id => id.toLowerCase() === authId.toLowerCase()) ? ROUTES[route] : null;
}
