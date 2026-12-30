import type { VideoPlayer, VideoThumbnail } from 'expo-video';
import type { ImageManipulatorContext } from 'expo-image-manipulator';

export function frameTimes(duration: number, count: number): number[] {
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isInteger(count) || count < 1) return [];
    const last = Math.max(0, duration - 0.05);
    return Array.from({ length: count }, (_, i) => Math.min(last, (duration * (i + 0.5)) / count));
}
export interface FrameDeps {
    createPlayer: (uri: string) => Pick<VideoPlayer, 'status' | 'duration' | 'addListener' | 'generateThumbnailsAsync' | 'release'>;
    manipulate: (image: VideoThumbnail) => Pick<ImageManipulatorContext, 'renderAsync'>;
}
function nativeDeps(): FrameDeps {
    try {
        const video = require('expo-video') as typeof import('expo-video');
        const image = require('expo-image-manipulator') as typeof import('expo-image-manipulator');
        return { createPlayer: video.createVideoPlayer, manipulate: source => image.ImageManipulator.manipulate(source) };
    } catch { throw new Error('video_unreadable'); }
}
function abortError() {
    const error = new Error('aborted');
    error.name = 'AbortError';
    return error;
}
export function timeout<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
    return new Promise((resolve, reject) => {
        let settled = false;
        const clear = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        };
        const fail = (error: Error) => {
            if (settled) return;
            settled = true;
            clear();
            reject(error);
        };
        const onAbort = () => fail(abortError());
        const timer = setTimeout(() => fail(new Error('video_unreadable')), 12000);
        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });
        work.then(value => {
            if (settled) return;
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
export async function loadVideo(uri: string, deps?: Pick<FrameDeps, 'createPlayer'>, signal?: AbortSignal) {
    let player: ReturnType<FrameDeps['createPlayer']> | undefined;
    const subscriptions: { remove(): void }[] = [];
    try {
        if (signal?.aborted) throw abortError();
        player = (deps ?? nativeDeps()).createPlayer(uri);
        const p = player;
        await timeout(new Promise<void>((resolve, reject) => {
            const check = () => {
                if (p.status === 'error') reject(new Error('video_unreadable'));
                else if (p.status === 'readyToPlay' && p.duration > 0) resolve();
            };
            subscriptions.push(p.addListener('sourceLoad', () => { if (p.duration > 0) resolve(); }));
            subscriptions.push(p.addListener('statusChange', e => { if (e.status === 'error') reject(new Error('video_unreadable')); else check(); }));
            check();
        }), signal);
        subscriptions.splice(0).forEach(s => s.remove());
        return player;
    } catch (error) {
        player?.release();
        if (error instanceof Error && error.name === 'AbortError') throw error;
        throw new Error('video_unreadable');
    }
    finally { subscriptions.forEach(s => s.remove()); }
}
export async function extractFrames(uri: string, count: number, deps?: FrameDeps, cancel?: { cancelled: boolean }): Promise<string[]> {
    let player: ReturnType<FrameDeps['createPlayer']> | undefined;
    const checkCancelled = () => { if (cancel?.cancelled) throw new Error('video_unreadable'); };
    try {
        const lib = deps ?? nativeDeps();
        player = await loadVideo(uri, lib);
        checkCancelled();
        const times = frameTimes(player.duration, count);
        if (!times.length) throw new Error('video_unreadable');
        const thumbnails = await timeout(player.generateThumbnailsAsync(times, { maxWidth: 1280, maxHeight: 1280 }));
        checkCancelled();
        if (thumbnails.length !== count) throw new Error('video_unreadable');
        const uris: string[] = [];
        for (const thumbnail of thumbnails) {
            checkCancelled();
            const rendered = await timeout(lib.manipulate(thumbnail).renderAsync());
            try {
                checkCancelled();
                const saved = await timeout(rendered.saveAsync({ compress: 0.85, format: 'jpeg' as import('expo-image-manipulator').SaveFormat }));
                checkCancelled();
                uris.push(saved.uri);
            } finally { rendered.release?.(); }
        }
        return uris;
    } catch { throw new Error('video_unreadable'); }
    finally { player?.release(); }
}
