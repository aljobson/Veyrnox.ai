import { useSyncExternalStore } from 'react';
import { appCache, getCacheUser } from './appCache';
import { POLICIES } from './cache';
import type { JobPage } from './media';

// Deleted creations, shared by every screen: a mounted Library keeps its rows, a list read that began before a delete
// still holds the creation when it lands, and so can the saved page. The ids are saved beside that page and applied
// when it is read, so the page itself is never rewritten here. Kept for one account at a time.
const NONE: readonly string[] = [];
let owner: string | undefined;
let ids: readonly string[] = NONE;
const listeners = new Set<() => void>();

const current = (): readonly string[] => (owner === getCacheUser() ? ids : NONE);
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export const useDeletedCreations = (): readonly string[] => useSyncExternalStore(subscribe, current, current);

/** Applied to every list read before it is shown or saved. */
export function withoutDeleted(page: JobPage): JobPage {
    const gone = current();
    return gone.length ? { ...page, jobs: page.jobs.filter(job => !gone.includes(job.job_id)) } : page;
}

function add(user: string | undefined, more: readonly string[]) {
    if (getCacheUser() !== user) return;
    const next = [...new Set([...current(), ...more])];
    if (owner === user && next.length === ids.length) return;
    ids = next;
    owner = user;
    listeners.forEach(listener => listener());
}

/** Brings in the ids saved by an earlier run of the app. Call before showing a saved Library page. */
export async function loadDeletedCreations(): Promise<void> {
    const user = getCacheUser();
    try {
        const saved = await appCache.read<string[]>(POLICIES.libraryDeleted, user);
        if (saved && Array.isArray(saved.value)) add(user, saved.value);
    } catch {
        // No readable list: the next successful Library read no longer carries deleted creations anyway.
    }
}

/** Hides the creation everywhere at once, then remembers it for an offline start. `user` is whoever asked for the delete:
 * if the account changed while the request ran, nothing is recorded against the new one. */
export async function markCreationDeleted(jobId: string, user: string | undefined = getCacheUser()): Promise<void> {
    if (getCacheUser() !== user) return;
    add(user, [jobId]);
    await loadDeletedCreations();
    try {
        if (getCacheUser() === user) await appCache.write(POLICIES.libraryDeleted, [...current()], user);
    } catch {
        // Best effort: the creation is already deleted on the server.
    }
}

// For tests.
export function resetDeletedCreations(): void {
    owner = undefined;
    ids = NONE;
}
