'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';
import { gatewayFetch } from './gateway.js';

const ownerNow = () => getStoredUserId() || '';
const noOwner = () => null;
const FALLBACK_ZONE = 'UTC';
const post = time_zone => gatewayFetch('/recap', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ time_zone }) });

/** The browser's own zone. One the server does not know falls back to UTC, so an odd device still gets a recap. */
export async function fetchRecap(zone = Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_ZONE) {
    try { return await post(zone); } catch (error) {
        if (error?.body?.error !== 'invalid_time_zone' || zone === FALLBACK_ZONE) throw error;
        return post(FALLBACK_ZONE);
    }
}

export function useRecap() {
    const owner = useSyncExternalStore(onSessionChange, ownerNow, noOwner);
    const [state, setState] = useState(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!owner) return undefined;
        let live = true;
        const settle = next => { if (live && ownerNow() === owner) setState({ owner, attempt, ...next }); };
        fetchRecap().then(data => settle({ data }), error => settle({ failed: true, missing: error?.status === 404 }));
        return () => { live = false; };
    }, [owner, attempt]);
    // An owner of null is the server's drawing, before the browser has said who is here.
    // Another account, or an earlier try, is never shown as this one's answer.
    const current = state?.owner === owner && state.attempt === attempt ? state : null;
    return { signedOut: owner === '', data: current?.data ?? null, failed: Boolean(current?.failed), missing: Boolean(current?.missing), retry: () => setAttempt(n => n + 1) };
}
