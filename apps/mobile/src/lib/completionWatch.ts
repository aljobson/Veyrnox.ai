import type { ApiClient } from './api';
import { ApiError } from './api';
import { getCacheUser } from './appCache';
import { captureCelebrationAccount, celebrateOutput, dropLocalSubmission, noteFailedOutput, noteLocalSubmission, openSubmissions, type CelebrationAccount, type LocalSubmission, type RequestSource } from './celebrate';
import { mediaApi } from './media';
import { settleFirstMilestones } from './milestoneHistory';
import { getGeneration, getStemRequest, getTargetStemRequest, getTrackAdd } from './music/client';
import { readVideo, videoGateway } from './music/video/client';
import { describeVideo } from './music/video/shared';
import type { ReadyResult } from './veyMotion';

export const WATCH_TICK_MS = 3000;
export const WATCH_MAX_DELAY_MS = 20_000;
const READS_PER_TICK = 4;
type Outcome = 'running' | 'ended' | { mime: string; ready: Omit<ReadyResult, 'jobId' | 'mime'> };
type Read = (api: ApiClient, entry: LocalSubmission) => Promise<Outcome>;

const songPage = (id: string) => ({ pathname: '/music/[id]' as const, params: { id } });
const ENDED = ['failed', 'refunded', 'cancelled'];
/** A one-result request on a song: stems, one part, or an added track. */
const part = (state: string, songId: string, credits: number): Outcome => state === 'ready'
    ? { mime: 'audio/mpeg', ready: { credits, target: songPage(songId) } }
    : ENDED.includes(state) ? 'ended' : 'running';

const READERS: Record<RequestSource | 'job', Read> = {
    async job(api, { jobId }) {
        const media = mediaApi(api);
        const job = await media.getJob(jobId);
        if (job.state === 'failed') { noteFailedOutput(jobId, job.credits, job.refunded); return 'ended'; }
        if (job.state !== 'succeeded') return 'running';
        const asset = await media.getAsset(jobId);
        return { mime: asset.mime_type, ready: { url: asset.url, credits: Number.isFinite(job.credits) ? job.credits : null, modelId: job.model_id } };
    },
    async song(api, entry) {
        const view = await getGeneration(api, entry.jobId);
        if (!['succeeded', 'partial', ...ENDED].includes(view.state)) return 'running';
        const takes = view.candidates.filter(c => c.state === 'ready');
        if (!takes.length) return 'ended';
        const songId = takes.find(c => c.song_id)?.song_id;
        return { mime: 'audio/mpeg', ready: { count: takes.length, members: entry.members ?? view.candidates.flatMap(c => c.job_id ? [c.job_id] : []),
            // A take that failed is refunded, so the total is only the price when every take arrived.
            credits: takes.length === view.candidates.length ? view.total_credits : null,
            ...(songId ? { target: songPage(songId) } : {}) } };
    },
    async stems(api, { jobId }) { const r = await getStemRequest(api, jobId); return part(r.state, r.song_id, r.credits); },
    async targetStems(api, { jobId }) { const r = await getTargetStemRequest(api, jobId); return part(r.state, r.song_id, r.credits); },
    async trackAdd(api, { jobId }) { const r = await getTrackAdd(api, jobId); return part(r.state, r.song_id, r.upload_credits + r.track_credits); },
    async musicVideo(api, entry) {
        const owner = getCacheUser();
        if (!owner) return 'running';
        const video = await readVideo(videoGateway(api, owner), entry.jobId);
        // The join is listed as a job of its own: tie it to this video so it is not celebrated twice.
        if (!entry.members) noteLocalSubmission(entry.jobId, { source: 'musicVideo', members: [video.join.job_id] });
        if (video.status === 'stored') return { mime: 'video/mp4', ready: { members: [video.join.job_id],
            credits: video.charged_credits - video.refunded_credits, target: { pathname: '/music/videos/[id]', params: { id: video.id } } } };
        return describeVideo(video).live ? 'running' : 'ended';
    },
};

/**
 * Reads everything this phone submitted until it finishes, whichever screen is open, and celebrates each result once.
 * A screen that is already watching the same job may be first: `celebrateOutput` answers only the first caller.
 */
export function createCompletionWatch(api: ApiClient, now: () => number = Date.now) {
    const waits = new Map<string, { at: number; delay: number }>();
    let busy = false, stopped = false;
    async function finish(entry: LocalSubmission, outcome: Exclude<Outcome, 'running'>, token: CelebrationAccount) {
        if (outcome === 'ended') { dropLocalSubmission(entry.jobId); return; }
        await settleFirstMilestones(api, undefined, token);
        if (!stopped) celebrateOutput(entry.jobId, outcome.mime, false, token, { ...(entry.members ? { members: entry.members } : {}), ...outcome.ready });
    }
    async function read(entry: LocalSubmission) {
        const token = captureCelebrationAccount();
        const before = waits.get(entry.jobId)?.delay ?? WATCH_TICK_MS;
        waits.set(entry.jobId, { at: now() + before, delay: Math.min(WATCH_MAX_DELAY_MS, before * 1.25) });
        try {
            const outcome = await READERS[entry.source ?? 'job'](api, entry);
            if (!stopped && token.owner === getCacheUser() && outcome !== 'running') await finish(entry, outcome, token);
        } catch (error) {
            // Gone for good on the server. Any other failure says nothing about the work: it is read again later.
            if (!stopped && error instanceof ApiError && error.status === 404 && token.owner === getCacheUser()) dropLocalSubmission(entry.jobId);
        }
    }
    return {
        async tick(): Promise<void> {
            if (busy || stopped || !getCacheUser()) return;
            busy = true;
            try {
                const open = openSubmissions();
                for (const id of waits.keys()) if (!open.some(entry => entry.jobId === id)) waits.delete(id);
                const due = open.filter(entry => (waits.get(entry.jobId)?.at ?? 0) <= now());
                await Promise.all(due.slice(0, READS_PER_TICK).map(read));
            } finally { busy = false; }
        },
        /** Back in the foreground: everything is read again at once. */
        wake() { waits.clear(); },
        stop() { stopped = true; },
    };
}
