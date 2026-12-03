import { NextResponse } from 'next/server';

import { isUuidLoose } from '../../../../lib/validate.js';
const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function GET(req) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId || !isUuidLoose(authId)) return json({ error: 'not_authenticated' }, 401);
    // Zero-grant hard paywall: the endpoint remains for older clients, but it
    // never advertises or queries a free generation allowance.
    return json({ enabled: false, left: {} });
}
