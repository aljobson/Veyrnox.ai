/**
 * GET|HEAD /media/speech/:token.m4a — public, unauthenticated by design. fal's speech-to-text only accepts URLs whose path
 * ends in an audio extension, so the Smart Cut and Best Cut speech request gives it this link instead of the R2 one
 * (see lib/speechMediaUrl.js). The token is an expiring HMAC (key derived from FAL_KEY) naming exactly one R2 object; nothing
 * about the caller is trusted and no identity header is read. The bytes stream straight from R2, labelled audio/mp4, uncached.
 */
import { NextResponse } from 'next/server';
import { resolveSpeechMediaToken } from '../../../../lib/speechMediaUrl.js';
import { getObject, envConfig as r2EnvConfig, isConfigured as r2IsConfigured } from '../../../../packages/adapters/r2.js';

async function serve(method, params) {
    const { token } = await params;
    const r2cfg = r2EnvConfig();
    if (!process.env.FAL_KEY || !r2IsConfigured(r2cfg)) return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    const r2Key = await resolveSpeechMediaToken(token, process.env.FAL_KEY);
    if (!r2Key) return NextResponse.json({ error: 'invalid_or_expired_token' }, { status: 404 });
    const result = await getObject(r2Key, r2cfg, { method, logErrors: false });
    if (!result.ok) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const headers = new Headers({ 'content-type': 'audio/mp4', 'cache-control': 'no-store' });
    const length = result.response.headers.get('content-length');
    if (length) headers.set('content-length', length);
    return new NextResponse(method === 'HEAD' ? null : result.response.body, { status: 200, headers });
}

export const GET = (_req, { params }) => serve('GET', params);
export const HEAD = (_req, { params }) => serve('HEAD', params);
