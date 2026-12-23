import { ApiError, type ApiClient } from '../../api';
import { getCacheUser } from '../../appCache';
import { isRecord } from '../../responseShapes';
import { gatewayFor } from './shared';
import type { MusicVideo, VideoError, VideoGateway, VideoPage, VideoQuote } from './types';

const SEND_TIMEOUT_MS = 45_000;
// Edge and transport answers that do not come from the route: they say nothing of what it did.
const NO_ANSWER = new Set(['unknown', 'bad_response']);

/** An ApiError in the words of the shared rules. Anything that is not a typed answer of the route has no status. */
export function toVideoError(err: unknown): VideoError & Error {
    const make = (fields: VideoError) => Object.assign(new Error('music_video'), fields);
    if (!(err instanceof ApiError)) return make({});
    const retryAfter = err.retryAfterSeconds;
    if (err.status === 0) return make({ code: 'network_error' });
    if (NO_ANSWER.has(err.code)) return make({ code: 'gateway_error', ...(err.status >= 400 ? { status: err.status } : {}) });
    // A session that ended: no answer of the press rules was given.
    const code = err.code === 'not_authenticated' ? 'unauthenticated' : err.code;
    return make({ code, status: err.status, body: err.body, ...(retryAfter ? { retryAfter } : {}) });
}

/** What was thrown, whichever layer threw it. */
export const asVideoError = (reason: unknown): VideoError =>
    (reason instanceof Error && reason.message === 'music_video' ? reason as VideoError & Error : reason instanceof Error && 'code' in reason && !(reason instanceof ApiError) ? reason as VideoError & Error : toVideoError(reason));

/** Calls the Music video routes as one account only; nothing is sent, and no answer is believed, as another. */
export function videoGateway(api: Pick<ApiClient, 'request'>, account: string): VideoGateway {
    const raw: VideoGateway = async <T>(path: string, init: Parameters<VideoGateway>[1] = {}): Promise<T> => {
        const { beforeSend, signal: _signal, ...rest } = init;
        // The deadline is the client's own (timeoutMs): it starts after the AI consent question, and a signal would not.
        beforeSend?.();
        try {
            return await api.request<T>(`/api/v1${path}`, { ...rest, ...(rest.body ? { headers: { 'Content-Type': 'application/json' } } : {}) },
                { owner: account, ...(rest.method === 'POST' ? { timeoutMs: SEND_TIMEOUT_MS } : {}) });
        } catch (err) { throw toVideoError(err); }
    };
    return gatewayFor(account, raw, getCacheUser);
}

const bad = (): VideoError & Error => Object.assign(new Error('music_video'), { code: 'bad_response' });
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const JOB_STATES = ['queued', 'running', 'succeeded', 'failed'];
export function isMusicVideo(v: unknown): v is MusicVideo {
    return isRecord(v) && uuid(v.id) && ['debited', 'joining', 'stored', 'failed', 'cancelled'].includes(v.status as string)
        && ['9:16', '16:9'].includes(v.aspect as string) && amount(v.length_seconds) && typeof v.created_at === 'string'
        && (v.song_title === null || typeof v.song_title === 'string') && (v.redo_of === null || uuid(v.redo_of))
        && Array.isArray(v.shots) && v.shots.length > 0 && v.shots.every(s => isRecord(s) && Number.isInteger(s.ordinal) && uuid(s.job_id)
            && JOB_STATES.includes(s.state as string) && typeof s.refunded === 'boolean' && typeof s.reused === 'boolean')
        && isRecord(v.join) && uuid(v.join.job_id) && JOB_STATES.includes(v.join.state as string) && typeof v.join.refunded === 'boolean'
        && Array.isArray(v.receipt) && v.receipt.every(l => isRecord(l) && (l.kind === 'shot' || l.kind === 'join') && amount(l.credits))
        && amount(v.charged_credits) && amount(v.refunded_credits);
}
export function isVideoQuote(v: unknown): v is VideoQuote {
    return isRecord(v) && uuid(v.quote_id) && Number.isSafeInteger(v.total_credits) && amount(v.balance) && typeof v.affordable === 'boolean'
        && Array.isArray(v.lines) && v.lines.length > 0 && v.lines.every(l => isRecord(l) && (l.kind === 'join' || (l.kind === 'shot' && Number.isInteger(l.ordinal))) && amount(l.credits));
}
export async function readVideos(gateway: VideoGateway, limit: number, before?: string | null): Promise<VideoPage> {
    const v = await gateway(`/music/videos?limit=${limit}${before ? `&before=${encodeURIComponent(before)}` : ''}`);
    if (!isRecord(v) || !Array.isArray(v.videos) || !v.videos.every(isMusicVideo)) throw bad();
    return { videos: v.videos, next_before: typeof v.next_before === 'string' ? v.next_before : null };
}
export async function readVideo(gateway: VideoGateway, id: string): Promise<MusicVideo> {
    const v = await gateway(`/music/videos/${encodeURIComponent(id)}`);
    if (!isMusicVideo(v)) throw bad();
    return v;
}
export async function readVideoSong(gateway: VideoGateway, versionId: string, own = false): Promise<{ durationMs: number; lyrics: string | null }> {
    const v = await gateway(`/music/videos/song?${own ? 'source_id' : 'version_id'}=${encodeURIComponent(versionId)}`);
    if (!isRecord(v) || !amount(v.duration_ms)) throw bad();
    return { durationMs: v.duration_ms, lyrics: typeof v.lyrics === 'string' ? v.lyrics : null };
}
export async function askVideoQuote(gateway: VideoGateway, kind: 'quote' | 'redo-quote', body: string): Promise<VideoQuote> {
    const v = await gateway(`/music/videos/${kind}`, { method: 'POST', body });
    if (!isVideoQuote(v)) throw bad();
    return v;
}
export const cancelVideo = (gateway: VideoGateway, id: string) =>
    gateway<{ still_running: number }>(`/music/videos/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
