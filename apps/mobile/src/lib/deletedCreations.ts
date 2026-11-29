import { useSyncExternalStore } from 'react';
import { appCache, getCacheUser } from './appCache';
import { POLICIES } from './cache';
import type { JobPage } from './media';

// Creations deleted since the app started, shared by every screen: a mounted Library keeps its rows, and a list read
// that began before a delete still holds the creation when it lands. Kept for one account at a time.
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

/** Hides the creation everywhere, then takes it out of the saved page so an offline start cannot show it again. */
export async function markCreationDeleted(jobId: string): Promise<void> {
    const user = getCacheUser();
    ids = [...current(), jobId];
    owner = user;
    listeners.forEach(listener => listener());
    try {
        const saved = await appCache.read<JobPage>(POLICIES.library, user);
        if (saved?.value.jobs.some(job => job.job_id === jobId)) await appCache.write(POLICIES.library, withoutDeleted(saved.value), user);
    } catch {
        // Best effort: the creation is already deleted, and the next successful read replaces the saved page.
    }
}

// For tests.
export function resetDeletedCreations(): void {
    owner = undefined;
    ids = NONE;
}
