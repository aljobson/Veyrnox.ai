import { rpc, envConfig } from '../packages/db/supabase-client.js';
import { accountHandleSetting, isMissingRpc, notOpenHandleState, readHandleSnapshot } from './accountHandle.js';
import { limitRequestBody } from './requestBodyLimit.js';
import { isUuidLoose } from './validate.js';

// Server side of the two account-handle routes: identity, same-origin, setting, body, limiter, then one database call.
const READ_STATE = 'read_own_handle_state';
const REFUSALS = {
  INVALID_INPUTS: [400, 'invalid_body'], NOT_FOUND: [404, 'account_not_found'],
  HANDLE_MISMATCH: [409, 'handle_changed'], PUBLICATION_DISABLED: [409, 'handles_not_open'],
};
const reply = (body, status = 200, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const notOpen = () => reply({ error: 'handles_not_open' }, 409);
function unavailable(step) {
  // The step only: a handle, a name or the upstream body must not reach the logs.
  console.error(`[account-handle] ${step} failed`);
  return reply({ error: 'handle_unavailable' }, 503);
}

function crossSite(req) {
  const origin = req.headers.get('origin');
  return (origin && origin !== new URL(req.url).origin) || ['cross-site', 'same-site'].includes(req.headers.get('sec-fetch-site'));
}

async function readInput(req, parse) {
  const invalid = { response: reply({ error: 'invalid_body' }, 400) };
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return invalid;
  const limited = await limitRequestBody(req);
  if (limited.response) return limited;
  try {
    const input = parse(await limited.request.json());
    return input ? { input } : invalid;
  } catch { return invalid; }
}

async function limiterRefusal(authId, cfg) {
  let rate;
  try { rate = await rpc('consume_account_read_request', { p_auth_id: authId }, cfg); } catch { return unavailable('limiter'); }
  if (rate?.code === 'RATE_LIMITED') {
    const seconds = Number.isInteger(rate.retry_after_seconds) ? Math.max(1, Math.min(60, rate.retry_after_seconds)) : 60;
    return reply({ error: 'rate_limited' }, 429, { 'Retry-After': String(seconds) });
  }
  if (rate?.code === 'NOT_FOUND') return reply({ error: 'account_not_found' }, 404);
  return rate?.ok === true ? null : unavailable('limiter');
}

// A missing write function means "not open" only when the state itself is missing or prepared.
async function missingWrite(authId, cfg, name) {
  try {
    const snapshot = readHandleSnapshot(await rpc(READ_STATE, { p_auth_id: authId }, cfg));
    return snapshot?.state === 'not_open' ? notOpen() : unavailable(name);
  } catch (error) { return isMissingRpc(error, READ_STATE) ? notOpen() : unavailable(name); }
}

/**
 * @param {Request} req
 * @param {{ rpcName: string, parse?: (body: unknown) => any, args?: (input: any) => object,
 *   accept: (reply: any, input: any, setting: string) => object | null, whenPaused?: boolean }} action
 *   `parse` is absent for the read. `whenPaused` marks withdrawal, which stays available in `withdraw_only`.
 */
export async function runHandleAction(req, { rpcName, parse, args = () => ({}), accept, whenPaused = false }) {
  const authId = req.headers.get('x-veyrnox-auth-id');
  if (!isUuidLoose(authId || '')) return reply({ error: 'not_authenticated' }, 401);
  if (crossSite(req)) return reply({ error: 'origin_forbidden' }, 403);
  const setting = accountHandleSetting();
  if (setting === 'off') return parse ? notOpen() : reply(notOpenHandleState());
  if (parse && setting === 'withdraw_only' && !whenPaused) return notOpen();
  const { input, response } = parse ? await readInput(req, parse) : {};
  if (response) return response;
  const cfg = envConfig();
  const limited = await limiterRefusal(authId, cfg);
  if (limited) return limited;
  let result;
  // One attempt only: a write whose outcome is unknown is never repeated here.
  try { result = await rpc(rpcName, { p_auth_id: authId, ...args(input) }, cfg); } catch (error) {
    if (!isMissingRpc(error, rpcName)) return unavailable(rpcName);
    return parse ? missingWrite(authId, cfg, rpcName) : reply(notOpenHandleState());
  }
  if (result?.ok === false && typeof result.code === 'string' && Object.hasOwn(REFUSALS, result.code)) {
    const [status, error] = REFUSALS[result.code];
    return reply({ error }, status);
  }
  const body = accept(result, input, setting);
  return body ? reply(body) : unavailable(rpcName);
}
