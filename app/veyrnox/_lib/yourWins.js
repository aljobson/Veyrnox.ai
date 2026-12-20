'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getStoredUserId, onSessionChange } from '../../lib/authClient.js';
import { gatewayFetch, gatewayFetchFresh, invalidateGatewayRead } from './gateway.js';
export const nextMilestone = data => data?.milestones.find(m => !m.reached_at) ?? null;
export function seenDiff(milestones, seen) {
    const reached = milestones.filter(m => m.reached_at);
    return { seen: [...new Set([...(seen ?? []), ...reached.map(m => m.key)])],
        newest: seen == null ? null : reached.filter(m => !seen.includes(m.key))
            .sort((a, b) => Date.parse(b.reached_at) - Date.parse(a.reached_at))[0] ?? null };
}
const ownerNow = () => getStoredUserId() || '';
const noOwner = () => '';
const noSubscription = () => () => {};
const clientMounted = () => true;
const serverMounted = () => false;
const pending = new Map(), cache = new Map();
const freshGeneration = new Map();
export const WINS_FRESH_MS = 5 * 60_000;
// The chart screens read the detail figures. They stay apart, so they never use up Home's celebration check.
const detailKey = owner => `${owner}|detail`;
export async function fetchYourWins(owner = ownerNow(), onFetched, detail = false) {
    if (!owner || owner !== ownerNow()) return null;
    const key = detail ? detailKey(owner) : owner;
    const saved = cache.get(key);
    if (saved && Date.now() - saved.at < WINS_FRESH_MS) return saved.data;
    let request = pending.get(key);
    if (!request) {
        request = gatewayFetch(detail ? '/wins?view=detail' : '/wins').then(data => ownerNow() === owner && data?.ok === true ? data : null)
            .catch(() => null).then(data => {
                // A fresh read drops what was in flight, so an older answer never lands on top of newer figures.
                const current = pending.get(key) === request;
                if (current) pending.delete(key);
                if (current && ownerNow() === owner) cache.set(key, { at: Date.now(), data });
                return { data, current };
            });
        pending.set(key, request);
    }
    const { data, current } = await request;
    if (ownerNow() !== owner) return null;
    onFetched?.(data);
    if (current) return data;
    const newer = await fetchYourWins(owner, undefined, detail);
    return ownerNow() === owner ? newer ?? data : null;
}
export const cachedYourWins = owner => cache.get(owner)?.data ?? null;
export async function fetchYourWinsFresh(owner = ownerNow()) {
    if (!owner || owner !== ownerNow()) return null;
    const generation = (freshGeneration.get(owner) ?? 0) + 1;
    freshGeneration.set(owner, generation);
    const data = await gatewayFetchFresh('/wins').then(value => value?.ok === true ? value : null).catch(() => null);
    if (owner !== ownerNow() || freshGeneration.get(owner) !== generation) return null;
    cache.set(owner, { at: Date.now(), data });
    pending.delete(owner);
    pending.delete(detailKey(owner));
    invalidateGatewayRead('/wins?view=detail');
    cache.delete(detailKey(owner));
    return data;
}
export function useYourWins({ detail = false } = {}) {
    const owner = useSyncExternalStore(onSessionChange, ownerNow, noOwner);
    const [state, setState] = useState(null);
    const mounted = useSyncExternalStore(noSubscription, clientMounted, serverMounted);
    useEffect(() => {
        if (!owner) return;
        let live = true;
        const read = () => {
            let celebrationData = null;
            void fetchYourWins(owner, data => { celebrationData = data; }, detail).then(data => {
                if (live) setState(previous => ({ owner, data, celebrationData: celebrationData ?? (previous?.owner === owner && data ? previous.celebrationData : null) }));
            });
        };
        const visible = () => { if (document.visibilityState === 'visible') read(); };
        read(); window.addEventListener('focus', read); document.addEventListener('visibilitychange', visible);
        return () => { live = false; window.removeEventListener('focus', read); document.removeEventListener('visibilitychange', visible); };
    }, [owner, detail]);
    const current = state?.owner === owner ? state : null;
    return { owner, data: current?.data ?? null, celebrationData: current?.celebrationData ?? null, loading: !mounted || Boolean(owner && !current) };
}
const celebrated = new Set(), seenMemory = new Map(), serial = new Map(), reserved = new Map();
export async function seenStorageKey(owner) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(owner));
    return `veyrnox.wins.v1.${Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')}`;
}
export async function consumeWinsMilestones(owner, milestones) {
    if (!owner || ownerNow() !== owner) return;
    const key = await seenStorageKey(owner);
    if (ownerNow() !== owner) return;
    const reached = (milestones || []).filter(item => item.reached_at).map(item => item.key);
    seenMemory.set(key, reached);
    try { localStorage.setItem(key, JSON.stringify(reached)); } catch {}
}
export async function consumeWinsMilestone(owner, milestoneKey) {
    if (!owner || ownerNow() !== owner || !['first_image', 'first_video'].includes(milestoneKey)) return;
    const key = await seenStorageKey(owner);
    if (ownerNow() !== owner) return;
    let seen = seenMemory.get(key) ?? [];
    try { const saved = JSON.parse(localStorage.getItem(key)); if (Array.isArray(saved) && saved.every(s => typeof s === 'string')) seen = saved; } catch {}
    const next = [...new Set([...seen, milestoneKey])];
    seenMemory.set(key, next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
}
export function claimWinsCelebration(owner, milestones, onlyKey = null) {
    const run = async () => {
        if (!owner || ownerNow() !== owner) return null;
        const key = await seenStorageKey(owner);
        if (ownerNow() !== owner) return null;
        let seen = seenMemory.get(key) ?? null;
        try { const saved = JSON.parse(localStorage.getItem(key)); if (Array.isArray(saved) && saved.every(s => typeof s === 'string')) seen = saved; } catch {}
        const diff = seenDiff(milestones, seen);
        const selected = onlyKey && seen !== null
            ? milestones.find(item => item.key === onlyKey && item.reached_at && !seen.includes(item.key)) ?? null
            : diff.newest;
        const persist = () => {
            const next = onlyKey && selected ? [...new Set([...(seen ?? []), selected.key])] : diff.seen;
            seenMemory.set(key, next);
            try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
        };
        if (seen === null) { persist(); return null; }
        if (!selected || celebrated.has(key) || reserved.has(key)) return null;
        const claim = {
            milestone: selected,
            onShown() {
                if (reserved.get(key) !== claim || ownerNow() !== owner) return;
                celebrated.add(key); persist(); reserved.delete(key);
            },
            onCancel() { if (reserved.get(key) === claim) reserved.delete(key); },
        };
        reserved.set(key, claim);
        return claim;
    };
    const request = (serial.get(owner) ?? Promise.resolve()).then(run);
    serial.set(owner, request.catch(() => null)); return request.catch(() => null);
}

// Observe the existing native check-in dialog without changing its host or dismissal behavior.
export const checkinDialogOpen = () => Boolean(document.querySelector('dialog[aria-labelledby="checkin-title"][open]'));
export function subscribeCheckinDialog(listener) {
    const observer = new MutationObserver(listener);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
}
export function useCheckinDialogOpen() {
    return useSyncExternalStore(subscribeCheckinDialog, checkinDialogOpen, () => false);
}
