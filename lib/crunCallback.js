import { appRuntimeFlag } from './appRuntime.js';
import { b64url, fromB64url, hmac, verifyHmac } from './signedToken.js';

// Crun does not sign its callback, so the address itself is the proof (ADR-0382 amendment 1): each job gets its own
// expiring link that only we can make. A genuine link is a signal to look, never the result.
// No new secret: the key is derived from FAL_KEY with its own label, so a token from any other route does not open this one.
const LABEL = 'crun-callback:v1:';
const PATH = '/api/webhook/crun/';
// Longer than the 45 minutes after which the sweep gives a Crun job up.
const TTL_SECONDS = 2 * 60 * 60;
const JOB_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const TOKEN_RE = /^([0-9a-f-]{36})\.(\d{10})\.([A-Za-z0-9_-]{43})$/;

const keyFrom = (env) => (typeof env?.FAL_KEY === 'string' && env.FAL_KEY.length >= 32 ? LABEL + env.FAL_KEY : null);
const bytesOf = (jobId, expires) => new TextEncoder().encode(`${jobId}.${expires}`);

export const crunCallbackOn = (env = process.env) => appRuntimeFlag('crunCallback', env) && keyFrom(env) !== null;

/**
 * Never throws: a job is sent without an address rather than not sent, and the sweep finds it as before.
 * @returns {Promise<string|null>} the address Crun calls for this job, or null when the switch is off or there is no https host
 */
export async function crunCallbackUrl(jobId, env = process.env, now = Date.now()) {
    if (!crunCallbackOn(env) || !JOB_ID_RE.test(String(jobId))) return null;
    try {
        const { protocol, origin } = new URL(env.PUBLIC_HOST);
        if (protocol !== 'https:') return null;
        const expires = Math.floor(now / 1000) + TTL_SECONDS;
        const signature = b64url(await hmac(bytesOf(jobId, expires), keyFrom(env)));
        return new URL(`${PATH}${jobId}.${expires}.${signature}`, origin).toString();
    } catch { return null; }
}

/** @returns {Promise<string|null>} the job id, or null for anything malformed, forged or expired */
export async function resolveCrunCallback(token, env = process.env, now = Date.now()) {
    const key = keyFrom(env);
    const [, jobId, expires, signature] = TOKEN_RE.exec(typeof token === 'string' ? token : '') || [];
    if (!key || !JOB_ID_RE.test(jobId || '') || Number(expires) * 1000 <= now) return null;
    return await verifyHmac(bytesOf(jobId, expires), fromB64url(signature), key) ? jobId : null;
}
