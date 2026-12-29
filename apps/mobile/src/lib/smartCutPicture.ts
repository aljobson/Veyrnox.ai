import { isDemoMedia } from './demoMedia';
import type { VideoPlayer, VideoThumbnail } from 'expo-video';
import type { Clip } from './clipEdit';
import { MAX_CLIPS, MAX_OUTPUT_S, totalSeconds } from './clipEdit';
import { discardCacheCopy } from './cacheFiles';
import { loadVideo } from './chatVideoFrames';

export const PICTURE_THUMB_W = 48;
export const PICTURE_THUMB_H = 27;
const MAX_FRAMES = 240;
const BATCH_FRAMES = 12;

export type PictureFrame = { readonly t: number; readonly luma: Uint8Array; readonly width: number; readonly height: number };
export type PictureRange = { readonly kind: 'dark' | 'blur' | 'frozen'; readonly start: number; readonly end: number };
export type PictureFinding = { readonly clipIndex: number; readonly shotChanges: readonly { t: number }[]; readonly flagged: readonly PictureRange[] };
type PictureAnalysis = { readonly shotChanges: { t: number }[]; readonly flagged: PictureRange[] };
type PictureAlgorithms = {
    analysePictureFrames(frames: PictureFrame[], options: { step: number; duration: number }): PictureAnalysis;
    keepRanges(start: number, end: number, removals: readonly PictureRange[]): { start: number; end: number }[];
    snapToShotChanges(range: PictureRange, changes: readonly { t: number }[]): PictureRange;
    splitAtShotChanges(start: number, end: number, changes: readonly { t: number }[]): { start: number; end: number }[];
};
const pictureAlgorithms = require('../../../../app/veyrnox/_lib/smartCutPicture.js') as PictureAlgorithms;

export const pictureStep = (seconds: number) => Math.max(0.25, Math.ceil((seconds / MAX_FRAMES) * 100) / 100);

export function rgbaToFrame(t: number, pixels: Uint8Array, width: number, height: number): PictureFrame {
    if (width < 1 || height < 1 || pixels.length < width * height * 4) throw new Error('picture_unreadable');
    const luma = new Uint8Array(width * height);
    for (let p = 0; p < luma.length; p += 1) {
        luma[p] = Math.round(0.299 * pixels[p * 4] + 0.587 * pixels[p * 4 + 1] + 0.114 * pixels[p * 4 + 2]);
    }
    return { t, luma, width, height };
}

type PicturePlayer = Pick<VideoPlayer, 'generateThumbnailsAsync' | 'release'>;
export type PictureSamplerDeps = {
    readonly load: (uri: string, signal?: AbortSignal) => Promise<PicturePlayer>;
    readonly read: (thumbnail: VideoThumbnail, t: number, signal?: AbortSignal) => Promise<PictureFrame>;
};

function abortError() {
    const error = new Error('aborted');
    error.name = 'AbortError';
    return error;
}

function runNative<T>(work: Promise<T>, options: {
    readonly signal?: AbortSignal;
    readonly milliseconds?: number;
    readonly cancel: () => void;
    readonly releaseLate: (value: T) => void;
}): Promise<T> {
    return new Promise((resolve, reject) => {
        let settled = false;
        let cancelled = false;
        const cancel = () => {
            if (cancelled) return;
            cancelled = true;
            try { options.cancel(); } catch { /* Native release can race an in-flight operation. */ }
        };
        const clear = () => {
            clearTimeout(timer);
            options.signal?.removeEventListener('abort', onAbort);
        };
        const fail = (error: Error) => {
            if (settled) return;
            settled = true;
            clear();
            cancel();
            reject(error);
        };
        const onAbort = () => fail(abortError());
        const timer = setTimeout(() => fail(new Error('picture_unreadable')), options.milliseconds ?? 15_000);
        if (options.signal?.aborted) onAbort();
        else options.signal?.addEventListener('abort', onAbort, { once: true });
        work.then(value => {
            if (settled) {
                try { options.releaseLate(value); } catch { /* Late native values must not disrupt the UI. */ }
                return;
            }
            settled = true;
            clear();
            resolve(value);
        }, error => {
            if (settled) return;
            settled = true;
            clear();
            reject(error);
        });
    });
}

function once(action: () => void): () => void {
    let done = false;
    return () => { if (!done) { done = true; action(); } };
}

export async function readNativeThumbnail(thumbnail: VideoThumbnail, t: number, signal?: AbortSignal): Promise<PictureFrame> {
    const image = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
    const skia = require('@shopify/react-native-skia') as typeof import('@shopify/react-native-skia');
    const context = image.ImageManipulator.manipulate(thumbnail);
    const releaseContext = once(() => context.release());
    let savedUri: string | undefined;
    try {
        const rendered = await runNative(context.renderAsync(), {
            signal,
            cancel: releaseContext,
            releaseLate: value => value.release(),
        });
        const releaseRendered = once(() => rendered.release());
        try {
            const saved = await runNative(rendered.saveAsync({ format: image.SaveFormat.PNG, base64: true }), {
                signal,
                cancel: releaseRendered,
                releaseLate: value => discardCacheCopy(value.uri),
            });
            savedUri = saved.uri;
            if (!saved.base64) throw new Error('picture_unreadable');
            const data = skia.Skia.Data.fromBase64(saved.base64);
            try {
                const decoded = skia.Skia.Image.MakeImageFromEncoded(data);
                if (!decoded) throw new Error('picture_unreadable');
                try {
                    const width = decoded.width(), height = decoded.height();
                    const pixels = decoded.readPixels(0, 0, { width, height, colorType: skia.ColorType.RGBA_8888, alphaType: skia.AlphaType.Unpremul });
                    if (!(pixels instanceof Uint8Array)) throw new Error('picture_unreadable');
                    return rgbaToFrame(t, pixels, width, height);
                } finally { decoded.dispose(); }
            } finally { data.dispose(); }
        } finally { releaseRendered(); }
    } finally {
        releaseContext();
        discardCacheCopy(savedUri);
    }
}

function nativeDeps(): PictureSamplerDeps {
    return { load: (uri, signal) => loadVideo(uri, undefined, signal), read: readNativeThumbnail };
}

export async function samplePicture({ url, start, end, signal, onProgress = () => undefined }: {
    readonly url: string;
    readonly start: number;
    readonly end: number;
    readonly signal?: AbortSignal;
    readonly onProgress?: (share: number) => void;
}, deps: PictureSamplerDeps = nativeDeps()): Promise<{ frames: PictureFrame[]; step: number }> {
    if (!(end - start > 0.5) || (!url.startsWith('https://') && !isDemoMedia(url, 'video'))) throw new Error('picture_unreadable');
    const step = pictureStep(end - start);
    const count = Math.max(2, Math.floor((end - start) / step));
    const times = Array.from({ length: Math.min(count, MAX_FRAMES) }, (_, index) => Math.min(end - 0.05, start + index * step));
    let player: PicturePlayer | undefined;
    let releasePlayer: () => void = () => {};
    const frames: PictureFrame[] = [];
    try {
        if (signal?.aborted) throw abortError();
        player = await deps.load(url, signal);
        releasePlayer = once(() => player?.release());
        for (let offset = 0; offset < times.length; offset += BATCH_FRAMES) {
            if (signal?.aborted) throw abortError();
            const batchTimes = times.slice(offset, offset + BATCH_FRAMES);
            const thumbnails = await runNative(player.generateThumbnailsAsync(batchTimes, { maxWidth: PICTURE_THUMB_W, maxHeight: PICTURE_THUMB_H }), {
                signal,
                cancel: releasePlayer,
                releaseLate: values => values.forEach(thumbnail => thumbnail.release()),
            });
            try {
                if (thumbnails.length !== batchTimes.length) throw new Error('picture_unreadable');
                for (let index = 0; index < thumbnails.length; index += 1) {
                    if (signal?.aborted) throw abortError();
                    frames.push(await deps.read(thumbnails[index], batchTimes[index], signal));
                    onProgress(frames.length / times.length);
                }
            } finally { thumbnails.forEach(thumbnail => thumbnail.release()); }
        }
        return { frames, step };
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error;
        throw new Error('picture_unreadable');
    } finally { releasePlayer(); }
}

export function analysePicture(frames: PictureFrame[], step: number, duration: number): PictureAnalysis {
    return pictureAlgorithms.analysePictureFrames(frames, { step, duration });
}

export function applyPictureFindings(clips: readonly Clip[], findings: readonly PictureFinding[], skipped: ReadonlySet<string>, splitShots: boolean): Clip[] | null {
    const next: Clip[] = [];
    clips.forEach((clip, clipIndex) => {
        const found = findings.find(item => item.clipIndex === clipIndex);
        const removals = (found?.flagged ?? []).filter((_, rangeIndex) => !skipped.has(`${clipIndex}:${rangeIndex}`))
            .map(range => pictureAlgorithms.snapToShotChanges(range, found?.shotChanges ?? []));
        const kept = pictureAlgorithms.keepRanges(clip.start, clip.end, removals);
        const pieces = splitShots ? kept.flatMap(range => pictureAlgorithms.splitAtShotChanges(range.start, range.end, found?.shotChanges ?? [])) : kept;
        pieces.forEach(range => next.push({ ...clip, start: range.start, end: range.end }));
    });
    return next.length && next.length <= MAX_CLIPS && totalSeconds(next) <= MAX_OUTPUT_S + 1e-9 ? next : null;
}
