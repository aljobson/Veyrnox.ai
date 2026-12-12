import { analysePicture, applyPictureFindings, pictureStep, rgbaToFrame, samplePicture, type PictureSamplerDeps } from '../src/lib/smartCutPicture';
import type { Clip } from '../src/lib/clipEdit';

test('converts decoded RGBA thumbnails into grayscale picture frames', () => {
    const frame = rgbaToFrame(1.25, new Uint8Array([
        255, 0, 0, 255,
        0, 255, 0, 255,
        0, 0, 255, 255,
    ]), 3, 1);
    expect(frame).toEqual({ t: 1.25, luma: new Uint8Array([76, 150, 29]), width: 3, height: 1 });
    expect(pictureStep(60)).toBe(0.25);
    expect(pictureStep(120)).toBe(0.5);
});

test('samples thumbnail batches locally, reports progress and releases native objects', async () => {
    const released: string[] = [];
    const player = {
        generateThumbnailsAsync: jest.fn(async (times: number[]) => times.map(time => ({ time, release: () => released.push(`thumb:${time}`) }))),
        release: jest.fn(() => released.push('player')),
    };
    const progress: number[] = [];
    const deps: PictureSamplerDeps = {
        load: jest.fn(async () => player as any),
        read: jest.fn(async (_thumbnail, t) => ({ t, luma: new Uint8Array(4).fill(Math.round(t * 10)), width: 2, height: 2 })),
    };
    const result = await samplePicture({ url: 'https://example.test/clip.mp4', start: 0, end: 1, onProgress: share => progress.push(share) }, deps);
    expect(result.frames.map(frame => frame.t)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(progress.at(-1)).toBe(1);
    expect(released).toEqual(['thumb:0', 'thumb:0.25', 'thumb:0.5', 'thumb:0.75', 'player']);
});

test('releases thumbnail results that arrive after the native timeout', async () => {
    jest.useFakeTimers();
    let finish!: (value: any[]) => void;
    let settled = false;
    const lateRelease = jest.fn();
    const player = {
        generateThumbnailsAsync: jest.fn(() => new Promise<any[]>(resolve => { finish = resolve; })),
        release: jest.fn(),
    };
    const read = jest.fn(async (_thumbnail, t) => ({ t, luma: new Uint8Array(1), width: 1, height: 1 }));
    const pending = samplePicture({ url: 'https://example.test/clip.mp4', start: 0, end: 1 }, {
        load: async () => player as any,
        read,
    }).then(() => { settled = true; }, () => { settled = true; });

    await jest.advanceTimersByTimeAsync(14_900);
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(100);
    await pending;
    expect(player.release).toHaveBeenCalledTimes(1);

    finish([{ release: lateRelease }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(read).not.toHaveBeenCalled();
    expect(lateRelease).toHaveBeenCalledTimes(1);
});

test('aborting native thumbnail work releases the player and any late result once', async () => {
    let finish!: (value: any[]) => void;
    const lateRelease = jest.fn();
    const player = {
        generateThumbnailsAsync: jest.fn(() => new Promise<any[]>(resolve => { finish = resolve; })),
        release: jest.fn(),
    };
    const read = jest.fn(async (_thumbnail, t) => ({ t, luma: new Uint8Array(1), width: 1, height: 1 }));
    const abort = new AbortController();
    const pending = samplePicture({ url: 'https://example.test/clip.mp4', start: 0, end: 1, signal: abort.signal }, {
        load: async () => player as any,
        read,
    });
    await Promise.resolve();
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(player.release).toHaveBeenCalledTimes(1);
    finish([{ release: lateRelease }]);
    await Promise.resolve();
    expect(read).not.toHaveBeenCalled();
    expect(lateRelease).toHaveBeenCalledTimes(1);
});

test('detects bad stretches and applies accepted cuts without changing source metadata', () => {
    const width = 4, height = 4;
    const frames = [0, 0.25, 0.5, 0.75, 1, 1.25].map((t, index) => ({
        t, width, height, luma: new Uint8Array(width * height).fill(index === 2 || index === 3 ? 0 : 100),
    }));
    const analysis = analysePicture(frames, 0.25, 1.5);
    expect(analysis.flagged).toContainEqual({ kind: 'dark', start: 0.5, end: 1 });

    const clip: Clip = { jobId: 'job-1', label: 'Take one', length: 2, start: 0, end: 2, aspect: 1.5 };
    const applied = applyPictureFindings([clip], [{ clipIndex: 0, shotChanges: [], flagged: analysis.flagged }], new Set(), false);
    expect(applied).toEqual([
        { ...clip, start: 0, end: 0.5 },
        { ...clip, start: 1, end: 2 },
    ]);
});
