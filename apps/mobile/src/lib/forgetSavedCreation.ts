import { appCache, getCacheUser } from './appCache';
import { POLICIES } from './cache';
import type { JobPage } from './media';

/** Takes a deleted creation out of the saved Library page, so an offline start cannot show it again. */
export async function forgetSavedCreation(jobId: string): Promise<void> {
    try {
        const user = getCacheUser();
        const saved = await appCache.read<JobPage>(POLICIES.library, user);
        if (!saved?.value.jobs.some(job => job.job_id === jobId)) return;
        await appCache.write(POLICIES.library, { ...saved.value, jobs: saved.value.jobs.filter(job => job.job_id !== jobId) }, user);
    } catch {
        // Best effort: the creation is already deleted, and the next successful read replaces the saved page.
    }
}
