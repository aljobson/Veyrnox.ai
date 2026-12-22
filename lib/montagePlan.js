import { b64url, fromB64url, hmac, equalSignature } from './signedToken.js';
/**
 * Plan tokens for the video agent (ADR-0074 §2, docs/montage/SPEC.md §4).
 *
 * `POST /api/v1/montage/plan` shows the user a plan and a price and returns a
 * token. The token is the Approve ticket: stateless HMAC, bound to the caller,
 * the exact brief and aspect, the price shown and an expiry. The generations
 * route accepts a video-agent job only with a valid token AND an idempotency
 * key equal to `plan_<nonce>`, so ledger_debit's UNIQUE (user_id, key) makes a
 * plan single-use with no new table: a second Approve is a replay, not a second
 * run. Web Crypto only (CLAUDE.md, bundler traps).
 */

import { normaliseNarration } from './montageNarration.js';

export const PLAN_TTL_SECONDS = 30 * 60;
export const BRIEF_RE = /^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]{3,500}$/;
export const ASPECTS = ['9:16', '16:9', '1:1'];

const enc = new TextEncoder();
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

async function sha256Hex(text) { return hex(await crypto.subtle.digest('SHA-256', enc.encode(text))); }
async function mac(secret, data) {
    return b64url(await hmac(enc.encode(data), secret));
}

/** The idempotency key a plan's job must carry. */
export const planIdempotencyKey = (nonce) => `plan_${nonce}`;

/** @returns {Promise<{token:string, nonce:string, expiresAt:number}>} */
export async function mintPlanToken({ secret, authId, brief, aspect, credits, narrationText, now = Math.floor(Date.now() / 1000) }) {
    const narration = normaliseNarration(narrationText);
    if (!narration.ok) throw new TypeError('invalid narration');
    const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const expiresAt = now + PLAN_TTL_SECONDS;
    const ticket = { v: narration.text ? 2 : 1, u: authId, b: await sha256Hex(brief), a: aspect, c: credits, n: nonce, e: expiresAt };
    const payload = b64url(enc.encode(JSON.stringify(narration.text ? { ...ticket, r: await sha256Hex(narration.text) } : ticket)));
    return { token: `${payload}.${await mac(secret, payload)}`, nonce, expiresAt };
}

/**
 * @returns {Promise<{ok:true, nonce:string}|{ok:false, error:'plan_invalid'|'plan_expired'|'plan_mismatch'|'plan_price_changed'}>}
 */
export async function verifyPlanToken({ secret, token, authId, brief, aspect, credits, narrationText, now = Math.floor(Date.now() / 1000) }) {
    if (!secret || typeof token !== 'string' || token.length > 600) return { ok: false, error: 'plan_invalid' };
    const [payload, sig, extra] = token.split('.');
    if (!payload || !sig || extra !== undefined) return { ok: false, error: 'plan_invalid' };
    const expected = await mac(secret, payload);
    if (!equalSignature(expected, sig)) return { ok: false, error: 'plan_invalid' };
    let p;
    try { p = JSON.parse(new TextDecoder().decode(fromB64url(payload, { pad: false }))); } catch { return { ok: false, error: 'plan_invalid' }; }
    if (!p || ![1, 2].includes(p.v) || typeof p.n !== 'string' || !/^[A-Za-z0-9_-]{16,32}$/.test(p.n)) return { ok: false, error: 'plan_invalid' };
    const narration = normaliseNarration(narrationText);
    if (!narration.ok) return { ok: false, error: 'plan_invalid' };
    if (p.v === 1 ? !!narration.text : !narration.text || p.r !== await sha256Hex(narration.text)) return { ok: false, error: 'plan_mismatch' };
    if (!Number.isFinite(p.e) || now > p.e) return { ok: false, error: 'plan_expired' };
    if (p.u !== authId || p.b !== await sha256Hex(brief) || p.a !== aspect) return { ok: false, error: 'plan_mismatch' };
    if (p.c !== credits) return { ok: false, error: 'plan_price_changed' };
    return { ok: true, nonce: p.n };
}

/**
 * A sentence in the runner's summary that states a typical length ("Most videos
 * come out at about 15 seconds."). Length follows the brief, and the page shows
 * the planned `seconds` itself, so a fixed claim is wrong (UAT 22 Dec, I-1).
 */
// Only the runner's fixed sentence: a "most/usually/typically" word and exactly 15 seconds, about the
// video as a whole. Shot lengths ("around 7 secs each") stay. Each check is a plain scan of one sentence,
// and the summary is cut before the scan, so the time is linear in a short input (QA LOW-1, CWE-1333).
const SUMMARY_SCAN_MAX = 1200;
const SENTENCE_RE = /[^.!?]+(?:[.!?]+|$)/g;
const TYPICAL_WORD_RE = /\b(?:most|usually|typically|generally|tend to)\b/i;
const FIFTEEN_SECONDS_RE = /\b15\s*(?:s|secs?|seconds?)\b/i;
const PER_SHOT_RE = /\b(?:each|per|shots?|clips?|scenes?|cuts?)\b/i;

function dropTypicalLength(text) {
    return (text.match(SENTENCE_RE) ?? [])
        .filter(sentence => !(TYPICAL_WORD_RE.test(sentence) && FIFTEEN_SECONDS_RE.test(sentence) && !PER_SHOT_RE.test(sentence)))
        .join('');
}

/** Runner plan reduced to what the browser may see: no paths, no provider names. */
export function publicPlan(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    const seconds = Number.isInteger(r.seconds) && r.seconds > 0 && r.seconds <= 120 ? r.seconds : null;
    const summary = typeof r.summary === 'string'
        ? dropTypicalLength(r.summary.slice(0, SUMMARY_SCAN_MAX).replace(/[\u0000-\u001F\u007F]/g, ' ')).trim().slice(0, 300)
        : '';
    return { seconds, summary, ...(r.narration_supported === true ? { narration_supported: true } : {}) };
}
