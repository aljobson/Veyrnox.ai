import { collapseMusicVideos as collapse } from '../../../../../../app/veyrnox/_lib/musicVideoGroup.mjs';
import type { Job } from '../../media';

/** One card for each music video press (ADR-0381). A card never shows the join's own refund as the video's. */
export function collapseMusicVideos(jobs: readonly Job[]): Job[] {
    return (collapse as unknown as (rows: readonly Job[]) => Job[])(jobs).map(job => (!job.music_video ? job
        // A card that only a shot stands for (its join is on an older page, or was deleted): the shot's file is not the video.
        : job.music_video.part === 'shot' ? { ...job, refunded: false, has_asset: false } : { ...job, refunded: false }));
}
/** What a list of creations shows: one card for each music video, and no song that is in the Music area's Trash. */
export const libraryItems = (jobs: readonly Job[]): Job[] => collapseMusicVideos(jobs).filter(job => !job.music_song?.trashed);
/** A shot is a part of a creation, not a creation. */
export const withoutShots = (jobs: readonly Job[]): Job[] => jobs.filter(job => job.music_video?.part !== 'shot');

export const songHref = (id: string) => ({ pathname: '/music/[id]', params: { id } } as const);
export const jobHref = (job: Job) => job.music_video
    ? ({ pathname: '/music/videos/[id]', params: { id: job.music_video.id } } as const)
    : ({ pathname: '/job/[id]', params: { id: job.job_id } } as const);
