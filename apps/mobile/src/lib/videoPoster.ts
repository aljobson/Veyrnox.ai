import type { VideoThumbnail } from 'expo-video';
import { discardCacheCopy } from './cacheFiles';
import { loadVideo, type FrameDeps } from './chatVideoFrames';

/** Posters kept in memory, each a decoded picture. The one used longest ago goes first. */
export const MAX_POSTERS = 60;
const cache = new Map<string, VideoThumbnail>();
const pending = new Map<string, Promise<VideoThumbnail | null>>();
let active = 0, epoch = 0;
const queue: (() => void)[] = [];
function drain() { while (active < 3 && queue.length) { active++; queue.shift()!(); } }
function keep(key: string, poster: VideoThumbnail) {
    cache.delete(key);
    cache.set(key, poster);
    // Not released here: a picture on screen may still be drawing it.
    if (cache.size > MAX_POSTERS) cache.delete(cache.keys().next().value!);
}
export function clearPosters() { epoch++; cache.clear(); pending.clear(); }

export function defaultPosterTime(duration: number): number {
    if (!Number.isFinite(duration) || duration <= 0) return 0;
    if (duration <= 1) return duration / 2;
    return Math.min(1.5, Math.max(0.5, duration * 0.25));
}

export function posterCandidateTimes(duration: number, timeSeconds?: number): number[] {
    const clamp = (t: number) => (duration > 0 ? Math.min(Math.max(0, t), Math.max(0, duration - 0.001)) : 0);
    if (timeSeconds !== undefined) return [clamp(timeSeconds)];
    if (!Number.isFinite(duration) || duration <= 0) return [0];
    if (duration <= 1) return [clamp(defaultPosterTime(duration))];
    const raw = [clamp(defaultPosterTime(duration)), clamp(duration * 0.5), clamp(duration * 0.75)];
    const unique: number[] = [];
    for (const t of raw) {
        if (!unique.some(prev => Math.abs(prev - t) < 0.05)) unique.push(t);
    }
    return unique;
}

export async function probeFrameDark(thumbnail: VideoThumbnail): Promise<boolean> {
    if (typeof thumbnail.width === 'number' && typeof thumbnail.height === 'number' && (thumbnail.width <= 0 || thumbnail.height <= 0)) {
        return true;
    }
    let tempUri: string | undefined;
    try {
        const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
        const { Skia } = await import('@shopify/react-native-skia');
        const ctx = ImageManipulator.manipulate(thumbnail);
        ctx.resize({ width: 8, height: 8 });
        let rendered: Awaited<ReturnType<typeof ctx.renderAsync>> | undefined;
        try {
            rendered = await ctx.renderAsync();
            const saved = await rendered.saveAsync({ format: SaveFormat.PNG, base64: true });
            tempUri = saved.uri;
            if (!saved.base64) return false;
            const data = Skia.Data.fromBase64(saved.base64);
            const image = Skia.Image.MakeImageFromEncoded(data);
            try {
                if (!image) return false;
                const pixels = image.readPixels();
                if (!pixels || pixels.length < 4) return false;
                let totalLuma = 0;
                let maxLuma = 0;
                let count = 0;
                for (let i = 0; i + 3 < pixels.length; i += 4) {
                    const luma = 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
                    totalLuma += luma;
                    if (luma > maxLuma) maxLuma = luma;
                    count++;
                }
                if (count === 0) return false;
                return totalLuma / count < 10 && maxLuma < 24;
            } finally {
                image?.dispose();
                data.dispose();
            }
        } finally {
            rendered?.release?.();
            ctx.release?.();
        }
    } catch {
        return false;
    } finally {
        if (tempUri) discardCacheCopy(tempUri);
    }
}

export type PosterDeps = Pick<FrameDeps, 'createPlayer'> & {
    isDarkFrame?: (thumbnail: VideoThumbnail) => Promise<boolean> | boolean;
};

export function posterFor(jobId: string, url: string, deps?: PosterDeps, timeSeconds?: number): Promise<VideoThumbnail | null> {
    const key = timeSeconds === undefined ? jobId : `${jobId}@${Math.max(0, timeSeconds).toFixed(3)}`;
    const cached = cache.get(key);
    if (cached) { keep(key, cached); return Promise.resolve(cached); }
    const existing = pending.get(key);
    if (existing) return existing;
    const version = epoch;
    const work = new Promise<VideoThumbnail | null>(resolve => {
        queue.push(() => void (async () => {
            let player: Awaited<ReturnType<typeof loadVideo>> | undefined;
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
                if (version !== epoch) { resolve(null); return; }
                const started = Date.now();
                player = await loadVideo(url, deps);
                const times = posterCandidateTimes(player.duration, timeSeconds);
                const checkDark = deps?.isDarkFrame ?? probeFrameDark;
                let chosen: VideoThumbnail | null = null;
                for (const targetTime of times) {
                    if (version !== epoch) { resolve(null); return; }
                    const remaining = Math.max(0, 12000 - (Date.now() - started));
                    if (remaining <= 0) break;
                    clearTimeout(timer);
                    const frames = await Promise.race([
                        player.generateThumbnailsAsync([targetTime], { maxWidth: 480, maxHeight: 480 }),
                        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('poster_timeout')), remaining); }),
                    ]);
                    const candidate = frames[0] ?? null;
                    if (!candidate) continue;
                    const dark = timeSeconds === undefined ? await checkDark(candidate) : false;
                    if (!dark) {
                        chosen = candidate;
                        break;
                    }
                }
                const thumbnail = version === epoch ? chosen : null;
                if (thumbnail) keep(key, thumbnail);
                resolve(thumbnail);
            } catch { resolve(null); }
            finally { clearTimeout(timer); player?.release(); active--; drain(); }
        })());
    });
    pending.set(key, work);
    void work.then(() => { if (pending.get(key) === work) pending.delete(key); });
    drain();
    return work;
}
