import type { ApiClient } from '../api';
import { getLibraryTab, listSongs } from './client';
import type { MusicRow } from './types';

// The asset link limit is 120 a minute per person, shared with every other picture and player, so one screen load
// signs at most this many covers. Rows past it keep the waveform tile.
export const COVER_LINKS_PER_LOAD = 12;
const BATCH = 3;
const REUSE_MARGIN_MS = 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Link = Readonly<{ url: string; expiresAt: number }>;
const links = new Map<string, Link>();

/** song_id -> job_id for each chosen cover, ignoring malformed rows. */
export function coverJobs(rows: readonly MusicRow[]): ReadonlyMap<string, string> {
    const jobs = new Map<string, string>();
    for (const row of rows) {
        if (typeof row.song_id === 'string' && UUID.test(row.song_id) && typeof row.job_id === 'string' && UUID.test(row.job_id)) jobs.set(row.song_id, row.job_id);
    }
    return jobs;
}

/** A signed image link from /api/v1/jobs/:id/asset, with the time it stops working. */
export function parseCoverLink(body: unknown, now: number): Link | null {
    if (!body || typeof body !== 'object') return null;
    const { url, mime_type: mime, expires_in: expiresIn } = body as Record<string, unknown>;
    if (typeof url !== 'string' || !url.startsWith('https://')) return null;
    if (typeof mime !== 'string' || !mime.startsWith('image/')) return null;
    if (typeof expiresIn !== 'number' || !(expiresIn > 0)) return null;
    return { url, expiresAt: now + expiresIn * 1000 };
}

async function signCover(api: ApiClient, jobId: string, now: number): Promise<Link | null> {
    const kept = links.get(jobId);
    if (kept && kept.expiresAt - REUSE_MARGIN_MS > now) return kept;
    const link = parseCoverLink(await api.request<unknown>(`/api/v1/jobs/${encodeURIComponent(jobId)}/asset`), now);
    if (link) links.set(jobId, link); else links.delete(jobId);
    return link;
}

/**
 * Cover art for the songs on screen, in their order: song_id -> signed image link. A song with no cover, or whose link cannot be
 * signed, is left out and keeps the waveform tile. Throws only if the cover list itself cannot be read.
 */
export async function loadSongCovers(api: ApiClient, songIds: readonly string[], now = Date.now()): Promise<ReadonlyMap<string, string>> {
    const tab = await getLibraryTab(api, 'covers');
    const jobs = tab.tab === 'covers' ? coverJobs(tab.covers) : new Map<string, string>();
    const wanted = [...new Set(songIds)].filter(id => jobs.has(id)).slice(0, COVER_LINKS_PER_LOAD);
    const images = new Map<string, string>();
    for (let i = 0; i < wanted.length; i += BATCH) {
        const batch = wanted.slice(i, i + BATCH);
        const signed = await Promise.allSettled(batch.map(songId => signCover(api, jobs.get(songId)!, now)));
        signed.forEach((result, index) => {
            const songId = batch[index]!;
            if (result.status === 'fulfilled' && result.value) images.set(songId, result.value.url);
        });
    }
    return images;
}

/** Cover art indexed by audio creation job_id for the Library Audio tab. Returns an empty map if Music is unavailable. */
export async function loadJobSongCovers(api: ApiClient, now = Date.now()): Promise<ReadonlyMap<string, string>> {
    try {
        const songs = await listSongs(api, { limit: 50 });
        const songIds = songs.map(row => row.id);
        if (!songIds.length) return new Map();
        const bySong = await loadSongCovers(api, songIds, now);
        const byJob = new Map<string, string>();
        for (const row of songs) {
            const cover = bySong.get(row.id);
            if (cover && typeof row.job_id === 'string' && UUID.test(row.job_id)) byJob.set(row.job_id, cover);
        }
        return byJob;
    } catch {
        return new Map();
    }
}

/** Test seam: forget every kept link. */
export function forgetCoverLinks(): void { links.clear(); }
