import type { ApiClient } from './api';
import { CONFIRM_MESSAGE } from './deleteCreation';
import { t } from './i18n';
import { fetchProjects, fetchWorkspaces } from './projects';

// Deleting a creation is not blocked when an editor project uses it, so the confirm says so. The app reads the
// person's own project documents: no server change. A check that is slow, fails or is cut short answers "unknown",
// even if it already found some: a count is only shown when it is the whole count.
// Older versions of an edit can be restored but are too many to read, so "none" is only said when no edit has any.
const MOST_PROJECTS = 30, AT_ONCE = 5, WAIT_MS = 4000;

/** True when a `media` map anywhere in the document holds this creation (`j-<id>`, or `j-<id>--<stem>`). */
function holdsCreation(value: unknown, mediaId: string): boolean {
    if (!value || typeof value !== 'object') return false;
    return Object.entries(value).some(([key, child]) => key === 'media' && child && typeof child === 'object' && !Array.isArray(child)
        && Object.keys(child).some(id => id.toLowerCase() === mediaId || id.toLowerCase().startsWith(`${mediaId}--`))
        || holdsCreation(child, mediaId));
}

/** How many edits use this creation, or null when that could not be established. */
export async function editsUsing(api: ApiClient, jobId: string): Promise<number | null> {
    let found = 0, expired = false;
    const scan = async (): Promise<number | null> => {
        const projects = (await Promise.all((await fetchWorkspaces(api)).map(workspace => fetchProjects(api, workspace.id)))).flat();
        const checked = projects.slice(0, MOST_PROJECTS);
        let failed = projects.length > checked.length, history = false;
        for (let at = 0; at < checked.length && !expired; at += AT_ONCE) {
            await Promise.all(checked.slice(at, at + AT_ONCE).map(async project => {
                try {
                    const head = await api.request<{ revision?: number }>(`/api/v1/projects/${encodeURIComponent(project.id)}/document`);
                    if (holdsCreation(head, `j-${jobId.toLowerCase()}`)) found++;
                    if ((head.revision ?? 0) > 1) history = true;
                } catch { failed = true; }
            }));
        }
        return failed || (history && !found) ? null : found;
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<number | null>(resolve => { timer = setTimeout(() => { expired = true; resolve(null); }, WAIT_MS); });
    try {
        return await Promise.race([scan(), late]);
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

/** The confirm text for deleting a creation, with what the check found. */
export function deleteConfirmMessage(count: number | null): string {
    if (count === 0) return CONFIRM_MESSAGE;
    const warning = count === null ? t('deleteCreation.editsMayLoseFootage') : t('deleteCreation.usedInEdits', { value1: count });
    return `${warning}\n\n${CONFIRM_MESSAGE}`;
}
