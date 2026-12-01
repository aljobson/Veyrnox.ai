import { readVideos } from './client';
import type { VideoGateway } from './types';

// GET /jobs/:id does not say that a job joins a music video, and a notification carries only the job's id. A refunded join
// refunds the join alone, so the job page must know before it says anything about a refund.
export const JOIN_MODEL_ID = 'editor-server-render';
const PAGE = 20, MOST_PAGES = 25;
export type JoinLookup = { readonly kind: 'video'; readonly id: string } | { readonly kind: 'none' } | { readonly kind: 'unknown' };

/** Which video a job joins. 'none' only when the whole list was read; 'unknown' when it could not be. */
export async function findJoinedVideo(gateway: VideoGateway, jobId: string, waitMs = 12_000): Promise<JoinLookup> {
    let late = false;
    const search = async (): Promise<JoinLookup> => {
        let before: string | null = null;
        for (let page = 0; page < MOST_PAGES && !late; page++) {
            const body: Awaited<ReturnType<typeof readVideos>> = await readVideos(gateway, PAGE, before);
            const hit = body.videos.find(v => v.join.job_id === jobId);
            if (hit) return { kind: 'video', id: hit.id };
            if (!body.next_before) return { kind: 'none' };
            if (body.next_before === before) break;
            before = body.next_before;
        }
        return { kind: 'unknown' };
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<JoinLookup>(resolve => { timer = setTimeout(() => { late = true; resolve({ kind: 'unknown' }); }, waitMs); });
    try { return await Promise.race([search(), timeout]); }
    catch { return { kind: 'unknown' }; }
    finally { clearTimeout(timer); }
}
