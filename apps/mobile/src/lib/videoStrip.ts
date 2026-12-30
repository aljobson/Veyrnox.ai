import type { VideoThumbnail } from 'expo-video';
import { subscribeCacheUser } from './appCache';
import { loadVideo, timeout, type FrameDeps } from './chatVideoFrames';

export type StripFrame = { seconds: number; image: VideoThumbnail };
type Entry = { frames: readonly StripFrame[]; listeners: Set<() => void>; state: 'idle' | 'queued' | 'done'; uri: string };
type Deps = Pick<FrameDeps, 'createPlayer'>;

const MAX_FRAMES = 96, MIN_SPACING = 0.5, BATCH = 8, KEPT_FILES = 6;
const NONE: readonly StripFrame[] = [];
const entries = new Map<string, Entry>();
// One file at a time: each needs its own decoder, and the preview already has one.
let working = false;
const queue: (() => Promise<void>)[] = [];
let watchingAccount = false;

async function drain() {
    if (working) return;
    working = true;
    try { while (queue.length) await queue.shift()!(); }
    finally { working = false; }
}

/** Moments to read, coarse first, so the whole clip has pictures early and they sharpen as the rest arrive. */
export function stripTimes(duration: number): readonly number[] {
    if (!Number.isFinite(duration) || duration <= 0) return [];
    const count = Math.max(1, Math.min(MAX_FRAMES, Math.ceil(duration / MIN_SPACING)));
    const last = Math.max(0, duration - 0.05);
    const passes = [8, 4, 2, 1].flatMap((step, pass, steps) =>
        Array.from({ length: count }, (_, index) => index).filter(index => index % step === 0 && (pass === 0 || index % steps[pass - 1] !== 0)));
    return passes.map(index => Math.min(last, (duration * index) / count));
}

export function nearestFrame(frames: readonly StripFrame[], seconds: number): StripFrame | null {
    return frames.reduce<StripFrame | null>((best, frame) => !best || Math.abs(frame.seconds - seconds) < Math.abs(best.seconds - seconds) ? frame : best, null);
}

const publish = (entry: Entry, frames: readonly StripFrame[]) => { entry.frames = frames; entry.listeners.forEach(listener => listener()); };

/** The moment a picture was asked for. Pictures may come back in another order than asked. */
const momentOf = (image: VideoThumbnail, index: number, batch: readonly number[]) => Number.isFinite(image.requestedTime)
    ? batch.reduce((best, at) => Math.abs(at - image.requestedTime) < Math.abs(best - image.requestedTime) ? at : best) : batch[index];

async function read(entry: Entry, deps?: Deps) {
    // The newest address: a local copy or a fresh link may have arrived while this waited its turn.
    const { uri } = entry;
    let player: Awaited<ReturnType<typeof loadVideo>> | undefined;
    let complete = false;
    try {
        if (!entry.listeners.size) return;
        player = await loadVideo(uri, deps);
        const have = new Set(entry.frames.map(frame => frame.seconds));
        const times = stripTimes(player.duration).filter(seconds => !have.has(seconds));
        for (let at = 0; at < times.length; at += BATCH) {
            // Nobody is looking any more. What was read is kept, and the rest is read next time.
            if (!entry.listeners.size) return;
            const batch = times.slice(at, at + BATCH).sort((a, b) => a - b);
            // One unreadable moment fails its whole batch; the others still fill the strip.
            const images = await timeout(player.generateThumbnailsAsync(batch, { maxWidth: 132, maxHeight: 132 })).catch(() => []);
            if (images.length === batch.length) publish(entry, [...entry.frames, ...images.map((image, index) => ({ seconds: momentOf(image, index, batch), image }))]);
        }
        const read = new Set(entry.frames.map(frame => frame.seconds));
        complete = read.size > 0 && times.every(seconds => read.has(seconds));
    } catch { /* The clip keeps its name; the next look at it tries again. */ }
    finally {
        player?.release();
        entry.state = complete ? 'done' : 'idle';
        if (!complete && entry.uri !== uri && entry.listeners.size) enqueue(entry, deps);
    }
}

function enqueue(entry: Entry, deps?: Deps) {
    entry.state = 'queued';
    queue.push(() => read(entry, deps));
    void drain();
}

function forgetOld() {
    const unused = [...entries].filter(([, entry]) => !entry.listeners.size && entry.state !== 'queued');
    unused.slice(0, Math.max(0, unused.length - KEPT_FILES)).forEach(([key]) => entries.delete(key));
}

export const stripFrames = (key: string): readonly StripFrame[] => entries.get(key)?.frames ?? NONE;

export function watchStrip(key: string, uri: string, listener: () => void, deps?: Deps): () => void {
    if (!watchingAccount) { watchingAccount = true; subscribeCacheUser(clearStrips); }
    const entry: Entry = entries.get(key) ?? { frames: NONE, listeners: new Set(), state: 'idle', uri };
    entry.uri = uri;
    entries.delete(key); entries.set(key, entry);
    entry.listeners.add(listener);
    if (entry.state === 'idle') enqueue(entry, deps);
    return () => { entry.listeners.delete(listener); forgetOld(); };
}

/** Pictures of someone's files must not outlive their session, so an account change drops them. */
export function clearStrips() { entries.clear(); }

/** One moment of a file, sharp enough to fill a card. */
export async function readPicture(uri: string, seconds: number, signal: AbortSignal, deps?: Deps): Promise<VideoThumbnail | undefined> {
    const player = await loadVideo(uri, deps, signal);
    try {
        const at = Math.min(seconds, Math.max(0, player.duration - 0.05));
        return (await timeout(player.generateThumbnailsAsync([at], { maxWidth: 640, maxHeight: 360 }), signal))[0];
    } finally { player.release(); }
}
