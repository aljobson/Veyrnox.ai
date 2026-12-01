import * as SecureStore from 'expo-secure-store';
import { usePathname } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider';
import type { ApiClient } from './api';
import { getCacheUser, subscribeCacheUser } from './appCache';
import { firstResultState, firstRunSince, type FirstResultState } from './firstResult';

// ADR-0380 decision 5. The daily check-in, the pack prompt and the notification explainer wait here until the account
// has a result. The answer is read again on each screen change, never when a job finishes, so a prompt cannot cover the
// result itself. Mirrors app/veyrnox/_lib/optionalPrompts.js.
export const RETRY_MS = [2000, 8000, 30000] as const;
export const READ_MS = 10_000; // a read that stalls counts as failed
const openKey = (owner: string) => `veyrnox.promptsOpen.${owner}`;
interface Turn { readonly owner: string; readonly path: string }
const opened = new Set<string>();
const listeners = new Set<() => void>();
let last: Turn | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
subscribeCacheUser(() => { last = null; clearTimeout(timer); listeners.forEach(fn => fn()); });

// Once open, always open: a creation the person deletes later does not bring the wait back.
function open(owner: string) {
    opened.add(owner);
    void SecureStore.setItemAsync(openKey(owner), '1').catch(() => undefined);
    listeners.forEach(fn => fn());
}

async function read(api: ApiClient, turn: Turn, since: string, attempt: number): Promise<void> {
    if (attempt === 0 && await SecureStore.getItemAsync(openKey(turn.owner)).catch(() => null) === '1') { open(turn.owner); return; }
    if (getCacheUser() !== turn.owner) return;
    let state: FirstResultState = 'unknown';
    try { state = firstResultState(await api.request<unknown>('/api/v1/account', {}, { timeoutMs: READ_MS }), since); } catch { /* unknown: asked again below */ }
    // Another account or a sign-out: this answer belongs to nobody on screen.
    if (getCacheUser() !== turn.owner) return;
    if (state === 'older') { open(turn.owner); return; }
    if (last !== turn) return;
    // Only the first read of a screen may release a new account: a retry can find the result this screen is showing.
    if (state === 'made' && attempt === 0) { open(turn.owner); return; }
    if (state !== 'unknown' || attempt >= RETRY_MS.length) return;
    timer = setTimeout(() => { if (last === turn && getCacheUser() === turn.owner) void read(api, turn, since, attempt + 1); }, RETRY_MS[attempt]);
}

// Several prompts ask on one screen: they share one read.
export function checkFirstResult(api: ApiClient, owner: string, path: string, since: string): void {
    if (opened.has(owner) || (last?.owner === owner && last.path === path)) return;
    clearTimeout(timer);
    last = { owner, path };
    void read(api, last, since, 0);
}

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const holdsNow = () => { const owner = getCacheUser(); return !owner || !opened.has(owner); };

/** True while the optional prompts must stay away. Always false, with no read, when the wait is switched off. */
export function useOptionalPromptsHeld(since: string | null = firstRunSince()): boolean {
    const { api } = useAuth();
    const pathname = usePathname();
    const owner = useSyncExternalStore(subscribe, getCacheUser);
    const holds = useSyncExternalStore(subscribe, holdsNow);
    useEffect(() => { if (since && owner && holds) checkFirstResult(api, owner, pathname, since); }, [api, since, owner, holds, pathname]);
    return since !== null && holds;
}

// For tests.
export function resetOptionalPrompts(): void { opened.clear(); last = null; clearTimeout(timer); }
