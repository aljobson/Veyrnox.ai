/**
 * POST /api/v1/social/accounts/tiktok/connect — start the OAuth flow.
 * Technical spec §2.3/§2.7, ADR-0061.
 *
 * Body: { codeChallenge } — validated for contract parity with every
 * other network's connect route, even though TikTok's own authorize
 * endpoint has no documented PKCE support for a web client and never
 * sees this value (matches how linkedin/connect handles the same case).
 *
 * Response (200): { authorizeUrl } — the client navigates the browser
 * here directly (window.location.assign), same as signInWithOAuth.
 *
 * This route accepts Bearer credentials only; CSRF binding comes from signed `state`
 * (lib/social/oauthState.js) carrying the caller's own auth id, verified
 * on the way back in the callback route.
 */

import { NextResponse } from 'next/server';
import { connectCallbackPath, requestedClient } from '../../../../../../../lib/social/connectReturn.js';
import { tiktokAvailable } from '../../../../../../../lib/social/tiktokReview.js';
import { tiktokConnectionConfig } from '../../../../../../../lib/social/tiktokReviewTokens.js';
import { envConfig } from '../../../../../../../packages/db/supabase-client.js';
import { buildAuthorizeUrl } from '../../../../../../../packages/adapters/social/tiktok.js';
import { issueOAuthState } from '../../../../../../../lib/social/oauthStateStore.js';
import { oauthStateSecretValid } from '../../../../../../../lib/social/oauthState.js';

import { isUuidLoose } from '../../../../../../../lib/validate.js';
import { readBody } from '../../../../../../../lib/social/readBody.js';

export async function POST(req) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !isUuidLoose(authId)) {
        return NextResponse.json({ error: 'not_authenticated' }, { status: 401 });
    }

    if (!tiktokAvailable(authId)) return NextResponse.json({ error: 'network_unavailable' }, { status: 404 });

    const cfg = envConfig();
    const ttCfg = tiktokConnectionConfig(authId);
    const stateSecret = process.env.SOCIAL_OAUTH_STATE_SECRET;
    const publicHost = process.env.PUBLIC_HOST;
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !ttCfg || !oauthStateSecretValid() || !publicHost) {
        return NextResponse.json({ error: 'tiktok_not_configured' }, { status: 503 });
    }

    let body;
    try {
        body = await readBody(req);
    } catch {
        return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
    }
    const client = requestedClient(body);
    if (!client) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
    const codeChallenge = body && body.codeChallenge;
    if (typeof codeChallenge !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge)) {
        return NextResponse.json({ error: 'invalid_code_challenge' }, { status: 400 });
    }

    let base;
    try {
        base = new URL(publicHost);
        if (base.protocol !== 'https:') throw new Error('not_https');
    } catch {
        return NextResponse.json({ error: 'tiktok_not_configured' }, { status: 503 });
    }
    const redirectUri = new URL(connectCallbackPath('tiktok', client), base).toString();

    let state;
    try {
        state = await issueOAuthState({ authId, network: 'tiktok' }, stateSecret, cfg);
    } catch {
        return NextResponse.json({ error: 'oauth_state_unavailable' }, { status: 503 });
    }
    let authorizeUrl;
    try {
        authorizeUrl = buildAuthorizeUrl(ttCfg, { redirectUri, state });
    } catch (err) {
        console.error('[api/v1/social/accounts/tiktok/connect] authorize URL build failed:', err && err.message);
        return NextResponse.json({ error: 'internal' }, { status: 502 });
    }

    return NextResponse.json({ authorizeUrl }, { headers: { 'Cache-Control': 'no-store' } });
}
