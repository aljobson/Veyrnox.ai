import { headObject, presignGetUrl } from '../packages/adapters/r2.js';
import { fetchWithTimeout, streamWithTimeout } from './fetchWithTimeout.js';
import { mp3FrameCounter, wavSeconds } from './mediaLength.js';

export const MUSIC_VIDEO_MP3_MAX_BYTES = 25 * 1024 * 1024;
const WAV_HEAD_BYTES = 64 * 1024;
const READ_TIMEOUT_MS = 20000;
const UNAVAILABLE = Object.freeze({ ok: false, status: 503, error: 'song_read_unavailable' });
const UNREADABLE = Object.freeze({ ok: false, status: 422, error: 'song_unreadable' });
const GONE = Object.freeze({ ok: false, status: 404, error: 'song_not_eligible' });

/**
 * The stored song's own length, from its bytes. A failed transfer is `unavailable`, never a wrong length.
 * @param {{r2_key: string, mime_type: string, size_bytes: number}} source as music_video_song_source returns it
 * @returns {Promise<{ok: true, durationMs: number} | {ok: false, status: number, error: string}>}
 */
export async function measureMusicVideoSong(source, r2cfg, {
    head = headObject, sign = presignGetUrl, fetcher = fetchWithTimeout, stream = streamWithTimeout,
} = {}) {
    const size = source?.size_bytes;
    if (!['audio/mpeg', 'audio/wav'].includes(source?.mime_type) || !Number.isSafeInteger(size) || size < 1) return UNREADABLE;
    // null: the stored object has the recorded size. Anything else is the answer.
    const sizeProblem = async () => {
        const answer = await head(source.r2_key, r2cfg);
        if (answer?.status === 404) return GONE;
        const raw = answer?.ok ? answer.response?.headers?.get('content-length') : null;
        if (!raw || !/^\d+$/.test(raw)) return UNAVAILABLE;
        return Number(raw) === size ? null : UNREADABLE;
    };
    // A short or long read of an object that still has the recorded size is a transport fault.
    const mismatch = async () => await sizeProblem() ?? UNAVAILABLE;
    const wav = async (url) => {
        const problem = await sizeProblem();
        if (problem) return problem;
        const end = Math.min(size, WAV_HEAD_BYTES);
        const response = await fetcher(url, { headers: { Range: `bytes=0-${end - 1}` } }, READ_TIMEOUT_MS, end);
        if (response.status === 404) return GONE;
        if (response.status !== 206 && !(response.status === 200 && end === size)) return UNAVAILABLE;
        const bytes = new Uint8Array(await response.arrayBuffer());
        return bytes.length === end ? wavSeconds(bytes, size) : UNAVAILABLE;
    };
    const mp3 = async (url) => {
        const counter = mp3FrameCounter();
        let readable = true, read;
        try {
            read = await stream(url, {}, READ_TIMEOUT_MS, size, (chunk) => {
                readable = counter.push(chunk);
                return readable;
            });
        } catch (error) {
            return error?.status === 413 ? mismatch() : UNAVAILABLE;
        }
        if (read.status === 404) return GONE;
        if (read.status !== 200) return UNAVAILABLE;
        if (!readable) return UNREADABLE;
        return read.bytes === size ? counter.end() : mismatch();
    };
    try {
        if (source.mime_type === 'audio/mpeg' && size > MUSIC_VIDEO_MP3_MAX_BYTES) return UNREADABLE;
        const { url } = await sign(source.r2_key, 300, r2cfg);
        const measured = await (source.mime_type === 'audio/wav' ? wav(url) : mp3(url));
        if (measured !== null && typeof measured === 'object') return measured;
        const durationMs = Math.floor(measured * 1000);
        return Number.isSafeInteger(durationMs) && durationMs > 0 ? { ok: true, durationMs } : UNREADABLE;
    } catch { return UNAVAILABLE; }
}
