import { hasSharpClip, hasSoftClips } from '../src/lib/editorSoftClips';
import type { Clip, Media, Timeline } from '../src/lib/nativeEditorModel';

const UHD = { width: 3840, height: 2160 }, HD = { width: 1280, height: 720 };
const LIBRARY = 'j-11111111-1111-4111-8111-111111111111';
const unread = async () => null;
const media = (id: string, size: { width?: number; height?: number } = {}, kind = 'video'): Media => ({ id, kind, frames: 90, ...size });
const project = (files: Media[], clips: Partial<Clip>[] = files.map(file => ({ mediaId: file.id })), hiddenTrack?: string) => ({
    fps: 30, media: Object.fromEntries(files.map(file => [file.id, file])),
    video: clips.map((clip, index) => ({ id: `v${index}`, start: index * 90, len: 90, trackId: 'video-0', ...clip })),
    tracks: [{ id: 'video-0', kind: 'video', hidden: false }, { id: 'video-1', kind: 'video', hidden: hiddenTrack === 'video-1' }],
}) as unknown as Timeline;

test('720p and 1080p clips are soft in 4K, and true 4K and 1440p clips are not', async () => {
    for (const [size, soft] of [[HD, true], [{ width: 1920, height: 1080 }, true], [{ width: 2560, height: 1440 }, false], [UHD, false]] as const) {
        expect({ size, soft: await hasSoftClips(project([media('l-1', size)]), UHD, unread) }).toEqual({ size, soft });
    }
});

test('one small clip between 4K clips is enough', async () => {
    expect(await hasSoftClips(project([media('l-1', UHD), media('l-2', HD)]), UHD, unread)).toBe(true);
});

test('how large the clip is drawn counts, not only its file', async () => {
    const at = (clip: Partial<Clip>, size = HD, output = UHD) => hasSoftClips(project([media('l-1', size)], [{ mediaId: 'l-1', ...clip }]), output, unread);
    expect(await at({ transform: { scale: 0.3 } })).toBe(false); // a small picture in a corner
    expect(await at({ crop: { x: 0, y: 0, width: 0.25, height: 0.25 } }, UHD)).toBe(true); // a small part of a 4K clip
    expect(await at({ fit: 'contain' }, UHD, { width: 2160, height: 3840 })).toBe(false); // wide clip with bars in a tall frame
    expect(await at({ fit: 'cover' }, UHD, { width: 2160, height: 3840 })).toBe(true); // the same clip filling it
});

test('a zoom made with keyframes counts as the export draws it', async () => {
    const zoomed = (scales: number[], base = 1) => hasSoftClips(project([media('l-1', UHD)], [{ mediaId: 'l-1', transform: { scale: base },
        keyframes: scales.map((scale, index) => ({ frame: index * 30, scale })) }]), UHD, unread);
    expect(await zoomed([1, 3, 1])).toBe(true); // it starts and ends sharp
    expect(await zoomed([1, 1.2])).toBe(false);
    expect(await zoomed([1, 1], 2)).toBe(false); // keyframes take the place of the base zoom
});

test('hidden rows, drawn shapes and sizes that nobody knows say nothing', async () => {
    expect(await hasSoftClips(project([media('l-1', HD)], [{ mediaId: 'l-1', trackId: 'video-1' }], 'video-1'), UHD, unread)).toBe(false);
    expect(await hasSoftClips(project([media('g-1', { width: 512, height: 512 }, 'graphic')]), UHD, unread)).toBe(false);
    expect(await hasSoftClips(project([media('l-1', { width: 0, height: 0 })]), UHD, unread)).toBe(false);
    expect(await hasSoftClips(project([media(LIBRARY)]), UHD, () => Promise.reject(new Error('offline')))).toBe(false);
});

test('a Library clip is measured once, and measuring ends at the first soft one', async () => {
    const second = LIBRARY.replace('j-1', 'j-2'), measure = jest.fn(async () => HD);
    expect(await hasSoftClips(project([media(LIBRARY), media(second)], [{ mediaId: LIBRARY }, { mediaId: LIBRARY }, { mediaId: second }]), UHD, measure)).toBe(true);
    expect(measure).toHaveBeenCalledTimes(1);
    const sharp = jest.fn(async () => UHD);
    expect(await hasSoftClips(project([media(LIBRARY), media(second)], [{ mediaId: LIBRARY }, { mediaId: LIBRARY }, { mediaId: second }]), UHD, sharp)).toBe(false);
    expect(sharp).toHaveBeenCalledTimes(2);
    expect(await hasSoftClips(project([media(LIBRARY)]), UHD, sharp, () => true)).toBe(false);
    expect(sharp).toHaveBeenCalledTimes(2);
});

test('one clip with the detail for 4K is enough to start there, and small, hidden or unknown clips are not', async () => {
    const sharp = (files: Media[], clips?: Partial<Clip>[], hidden?: string) => hasSharpClip(project(files, clips, hidden), UHD, unread);
    expect(await sharp([media('l-1', HD), media('l-2', UHD)])).toBe(true);
    expect(await sharp([media('l-1', { width: 4032, height: 3024 }, 'image')])).toBe(true);
    expect(await sharp([media('l-1', HD), media('l-2', { width: 1920, height: 1080 })])).toBe(false);
    expect(await sharp([media('l-1', UHD)], [{ mediaId: 'l-1', trackId: 'video-1' }], 'video-1')).toBe(false);
    expect(await sharp([media(LIBRARY)])).toBe(false);
    expect(await sharp([])).toBe(false);
});
