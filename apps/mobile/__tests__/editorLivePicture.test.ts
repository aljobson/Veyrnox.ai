import { livePictureWindows, livePictureStyle, liveTextStyle, liveTextWindow } from '../src/lib/editorLivePicture';
import type { EditorPreviewTransition } from '../src/lib/editorPreviewPlan';
import { editorPreviewPlan } from '../src/lib/editorPreviewPlan';
import { emptyTimeline, type Clip, type TextClip, type Timeline } from '../src/lib/nativeEditorModel';
import { evaluatedTransform, motionPreset } from '../../../app/veyrnox/_lib/editorAnimation.mjs';

const W = 200, H = 100;
const clip: Clip = { id: 'v1', start: 0, len: 90, mediaId: 'm', in: 0, volume: 1, trackId: 'video-0' };
const title = (change: Partial<TextClip> = {}) => ({ id: 't', text: 'Hello', start: 0, len: 90, x: .5, y: .5, size: 10, trackId: 'text-0', ...change }) as TextClip;
const shift = (style: ReturnType<typeof livePictureStyle>) => Object.assign({}, ...(style.transform as object[])) as { translateX: number; translateY: number; rotate: string; scaleX: number; scaleY: number };

/** The two clips of a join as the exporter's own plan sees them, half way through the transition. */
function join(transitionType: string, frame = 74) {
    const base = emptyTimeline(), media = (id: string) => ({ id, kind: 'video' as const, frames: 900, hasAudio: false, width: 1280, height: 720 });
    const timeline = { ...base, media: { a: media('a'), b: media('b') }, video: [
        { ...clip, id: 'a', mediaId: 'a', len: 60 }, { ...clip, id: 'b', mediaId: 'b', start: 60, len: 60, transition: 30, transitionType }] } as Timeline;
    const [outgoing, incoming] = editorPreviewPlan(timeline, frame).visuals;
    return { outgoing, incoming };
}

describe('a clip in the moving preview', () => {
    test.each([['fade', 'none'], ['slide-left', 'none'], ['zoom', 'none'], ['none', 'pulse'], ['none', 'sway']])('In %s and Loop %s are drawn as the exporter draws them', (into, combo) => {
        const animated = { ...clip, animation: { in: into, out: 'none', combo, duration: 30, period: 60, amount: .5 } } as Clip, v = evaluatedTransform(animated, 10);
        const style = livePictureStyle(animated, 10, W, H), at = shift(style);
        expect(style.opacity).toBeCloseTo(v.opacity); expect(at.translateX).toBeCloseTo((v.x - .5) * W);
        expect(at.translateY).toBeCloseTo((v.y - .5) * H); expect(at.scaleX).toBeCloseTo(v.scale);
    });

    test('a clip that waits, or that has ended, keeps its first or last look', () => {
        const fading = { ...clip, animation: { in: 'fade', out: 'none', duration: 30 } } as Clip;
        expect(livePictureStyle(fading, -20, W, H)).toEqual(livePictureStyle(fading, 0, W, H));
        expect(livePictureStyle(fading, 400, W, H)).toEqual(livePictureStyle(fading, 89, W, H));
    });

    test('a wipe uncovers the picture from its side', () => {
        const wiping = { ...clip, animation: { in: 'wipe-left', out: 'none', duration: 30 } } as Clip;
        const half = livePictureWindows(wiping, 15, W, H).cut!;
        expect(half).toMatchObject({ left: 0, top: 0, height: H }); expect(half.width).toBeCloseTo(W / 2);
        expect(livePictureWindows(wiping, 60, W, H).cut).toBeNull();
    });
});

describe('a transition in the moving preview', () => {
    test('Slide left brings the next clip in from the right over the one that is ending', () => {
        const { outgoing, incoming } = join('slide-left');
        expect(shift(livePictureStyle(incoming.clip, incoming.offset, W, H, incoming.transition)).translateX).toBeCloseTo(W * .5);
        expect(shift(livePictureStyle(outgoing.clip, outgoing.offset, W, H, outgoing.transition)).translateX).toBeCloseTo(0);
    });
    test('Push moves both clips', () => {
        const { outgoing, incoming } = join('push');
        expect(shift(livePictureStyle(incoming.clip, incoming.offset, W, H, incoming.transition)).translateX).toBeCloseTo(W * .5);
        expect(shift(livePictureStyle(outgoing.clip, outgoing.offset, W, H, outgoing.transition)).translateX).toBeCloseTo(-W * .5);
    });
    test('Dissolve fades, and dip to black fades out before it fades in', () => {
        const fade = join('dissolve'); expect(livePictureStyle(fade.incoming.clip, fade.incoming.offset, W, H, fade.incoming.transition).opacity).toBeCloseTo(.5);
        const early = join('dip-black', 66);
        expect(livePictureStyle(early.incoming.clip, early.incoming.offset, W, H, early.incoming.transition).opacity).toBe(0);
        expect(livePictureStyle(early.outgoing.clip, early.outgoing.offset, W, H, early.outgoing.transition).opacity).toBeGreaterThan(0);
    });
    test.each([['wipe-left', { left: 0, top: 0, width: W / 2, height: H }], ['wipe-right', { left: W / 2, top: 0, width: W / 2, height: H }],
        ['wipe-up', { left: 0, top: H / 2, width: W, height: H / 2 }], ['wipe-down', { left: 0, top: 0, width: W, height: H / 2 }],
        ['barn-doors', { left: W / 4, top: 0, width: W / 2, height: H }]])('%s uncovers the same half as the exporter', (type, box) => {
        const { incoming } = join(type), cut = livePictureWindows(incoming.clip, incoming.offset, W, H, incoming.transition).cut!;
        for (const [side, value] of Object.entries(box)) expect(cut[side as 'left']).toBeCloseTo(value);
    });
    test('an opening circle grows from the middle', () => {
        const { incoming } = join('iris-open'), cut = livePictureWindows(incoming.clip, incoming.offset, W, H, incoming.transition).cut!;
        expect(cut.width).toBeCloseTo(cut.height); expect(cut.radius).toBeCloseTo(cut.width / 2); expect(cut.left + cut.width / 2).toBeCloseTo(W / 2);
    });
    test.each(['iris-close', 'clock-wipe', 'blinds', 'pixel-dissolve'])('%s cannot be cut from a moving player, so it fades instead of jumping', type => {
        const { incoming } = join(type);
        expect(livePictureStyle(incoming.clip, incoming.offset, W, H, incoming.transition).opacity).toBeCloseTo(.5);
        expect(livePictureWindows(incoming.clip, incoming.offset, W, H, incoming.transition).cut).toBeNull();
    });
});

describe('a mask in the moving preview', () => {
    test('Circle is the oval the exporter cuts, and a half keeps square corners', () => {
        const box = { x: .5, y: .5, width: .5, height: .5, rotation: 0, feather: 0, inverted: false };
        expect(livePictureWindows({ ...clip, mask: 'circle', maskSettings: box } as Clip, 0, W, H).mask).toEqual({ left: 50, top: 25, width: 100, height: 50, radius: '50%' });
        expect(livePictureWindows({ ...clip, mask: 'horizontal', maskSettings: box } as Clip, 0, W, H).mask).toEqual({ left: 50, top: 25, width: 100, height: 50, radius: 0 });
        expect(livePictureWindows(clip, 0, W, H).mask).toBeNull();
    });
    test.each([{ inverted: true }, { rotation: 30 }])('%j is left whole, because a player cannot be cut that way', settings => {
        const masked = { ...clip, mask: 'circle', maskSettings: { x: .5, y: .5, width: .5, height: .5, rotation: 0, feather: 0, inverted: false, ...settings } } as Clip;
        expect(livePictureWindows(masked, 0, W, H).mask).toBeNull();
    });
});

describe('a title in the moving preview', () => {
    test('a motion path moves it from its own place', () => {
        const base = title({ x: .25, y: .75 }), moving = { ...base, keyframes: motionPreset(base as never, 'arc') } as TextClip, v = evaluatedTransform(moving as never, 45);
        const style = liveTextStyle(moving, 45, W, H), at = Object.assign({}, ...(style.transform as object[]));
        expect(at.translateX).toBeCloseTo((v.x - .5) * W); expect(style.transformOrigin).toEqual([50, 75, 0]);
        expect(liveTextStyle(moving, 0, W, H).transform).not.toEqual(style.transform);
    });
    test('In fade and Out fade change its strength', () => {
        const fading = title({ animation: { in: 'fade', out: 'fade', duration: 30 } } as never);
        expect(liveTextStyle(fading, 0, W, H).opacity).toBe(0); expect(liveTextStyle(fading, 45, W, H).opacity).toBe(1);
        expect(liveTextStyle(fading, 75, W, H).opacity).toBeLessThan(1);
    });
    test('a wipe covers the title as one block, and an uncovered title has no window', () => {
        const wiping = title({ animation: { in: 'wipe-left', out: 'none', duration: 30 } } as never), block = { left: 40, top: 40, width: 100, height: 20 };
        expect(liveTextWindow(wiping, 15, block)).toMatchObject({ left: 40, top: 40, height: 20, width: 50 });
        expect(liveTextWindow(wiping, 60, block)).toBeNull();
        expect(liveTextWindow(title(), 15, block)).toBeNull();
    });
});

test('a transition that is not running changes nothing', () => {
    expect(livePictureStyle(clip, 10, W, H, null as EditorPreviewTransition | null)).toEqual(livePictureStyle(clip, 10, W, H));
});
