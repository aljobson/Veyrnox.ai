import { AuthError } from './auth/supabaseAuth';
import { authedCall, type TokenSource } from './auth/accountCalls';

// Approve or decline an assistant's request to connect (the web's /oauth/consent). Supabase Auth keeps the request;
// the person sees who is asking and what it may do, then decides. The answer carries the address to send the person
// back to, which is the assistant's own.
const ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
export const validAuthorizationId = (value: unknown): value is string => typeof value === 'string' && ID_RE.test(value);

export interface Request {
    readonly name: string | null;
    readonly website: string | null;
    readonly redirect: string | null;
    readonly scopes: readonly string[];
    // The request names a publish scope: the Publish wording of the summary applies.
    readonly publish: boolean;
    // Set when the person approved this assistant before: there is nothing to ask, only this address to open.
    readonly returnTo?: string;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function safeHttps(value: string): string | null {
    try {
        const u = new URL(value);
        return u.protocol === 'https:' ? u.toString() : null;
    } catch {
        return null;
    }
}

// Same fallbacks as the web page: the client may be under client or client_metadata, scopes a list or a string.
export function parseRequest(body: unknown): Request {
    const d = rec(body);
    const client = rec(d.client ?? d.client_metadata);
    const raw = d.scope ?? d.scopes ?? d.requested_scopes ?? [];
    const scopes = (Array.isArray(raw) ? raw : String(raw || '').split(/\s+/)).filter((s): s is string => typeof s === 'string' && s.length > 0);
    return {
        name: text(client.client_name) || text(client.name) || text(d.client_name) || null,
        website: safeHttps(text(client.client_uri) || text(client.uri) || text(d.client_uri)),
        redirect: text(d.redirect_uri) || null,
        scopes,
        publish: scopes.some((s) => /publish/i.test(s)),
    };
}

// Where to send the person after the decision. Only a web address or the assistant's own app scheme is opened:
// never a script, data, file or local-network address.
const BLOCKED = new Set(['javascript:', 'data:', 'file:', 'blob:', 'about:', 'vbscript:', 'content:', 'intent:']);
const RESPONSE_PARAMS = new Set(['code', 'state', 'error', 'error_description', 'error_uri', 'iss']);
export function safeRedirect(value: unknown, registered?: string | null): string | null {
    if (typeof value !== 'string' || value.length > 2048) return null;
    try {
        const u = new URL(value);
        if (BLOCKED.has(u.protocol)) return null;
        if (!registered) return u.protocol === 'https:' ? u.toString() : null;
        const trusted = new URL(registered);
        if (u.protocol !== trusted.protocol || u.host !== trusted.host || u.pathname !== trusted.pathname
            || u.username !== trusted.username || u.password !== trusted.password || u.hash !== trusted.hash) return null;
        for (const key of new Set(trusted.searchParams.keys())) {
            if (JSON.stringify(u.searchParams.getAll(key)) !== JSON.stringify(trusted.searchParams.getAll(key))) return null;
        }
        for (const key of u.searchParams.keys()) {
            if (!trusted.searchParams.has(key) && !RESPONSE_PARAMS.has(key)) return null;
        }
        return u.toString();
    } catch {
        return null;
    }
}

// The answer for an assistant approved before names no registered address to compare with. Supabase Auth has already
// matched it, so the assistant's own app scheme is allowed as well as https; plain http is not.
function safeReturn(value: unknown): string | null {
    if (typeof value !== 'string' || value.length > 2048) return null;
    try {
        const u = new URL(value);
        return BLOCKED.has(u.protocol) || u.protocol === 'http:' ? null : u.toString();
    } catch {
        return null;
    }
}

const enc = encodeURIComponent;

export async function fetchRequest(getToken: TokenSource, id: string): Promise<Request> {
    if (!validAuthorizationId(id)) throw new AuthError(400, 'invalid_request');
    const body = rec(await authedCall(getToken, `/auth/v1/oauth/authorizations/${enc(id)}`, { method: 'GET' }));
    if (body.redirect_url === undefined) return parseRequest(body);
    const returnTo = safeReturn(body.redirect_url);
    if (!returnTo) throw new AuthError(502, 'no_redirect');
    return { ...parseRequest(null), returnTo };
}

export async function decide(getToken: TokenSource, id: string, action: 'approve' | 'deny', registered?: string | null): Promise<string> {
    if (!validAuthorizationId(id)) throw new AuthError(400, 'invalid_request');
    const out = rec(await authedCall(getToken, `/auth/v1/oauth/authorizations/${enc(id)}/consent`, { method: 'POST', body: JSON.stringify({ action }) }));
    const target = safeRedirect(out.redirect_url ?? out.redirect_uri, registered);
    if (!target) throw new AuthError(502, 'no_redirect');
    return target;
}

export type ConsentErrorKey = 'oac.err.gone' | 'oac.err.network' | 'oac.err.redirect' | 'oauth.saveError';

export function consentErrorKey(err: unknown): ConsentErrorKey {
    if (err instanceof AuthError) {
        if (err.status === 0) return 'oac.err.network';
        if (err.code === 'no_redirect') return 'oac.err.redirect';
        if (err.status === 400 || err.status === 404 || err.status === 410) return 'oac.err.gone';
    }
    return 'oauth.saveError';
}
