import { TRANSFORM_DEFAULTS } from '../../../app/veyrnox/_lib/editorAnimation.mjs';
import { colourSet, effectSet, filterSet, type LookResult } from '../src/lib/editorLookEdit';
import { lookOf, lookPaste, lookToAll } from '../src/lib/editorLookShare';
import { emptyTimeline, type Clip, type Timeline } from '../src/lib/nativeEditorModel';

const ok = (result: LookResult) => { if ('refused' in result) throw new Error(result.refused); return result.timeline; };
function project(): Timeline {
    const base = emptyTimeline(), trackId = base.tracks.find(track => track.kind === 'video')!.id;
    const clip = (id: string, start: number) => ({ id, mediaId: 'm', start, in: 0, len: 60, trackId, volume: .5, transition: 0, transform: { ...TRANSFORM_DEFAULTS, scale: 1.2 } }) as Clip;
    return { ...base, seq: 3, media: { m: { id: 'm', kind: 'video', name: 'Take', frames: 600, hasAudio: true, width: 1080, height: 1920 } }, video: [clip('v1', 0), clip('v2', 60), clip('v3', 120)] } as unknown as Timeline;
}
const graded = () => ok(effectSet(ok(colourSet(ok(filterSet(project(), 'v1', 'brightness', 1.3)), 'v1', 'exposure', .4)), 'v1', 'soft-glow', .6));
const clipOf = (tl: Timeline, id: string) => tl.video.find(c => c.id === id)!;

test('a copied look carries colour only, so the other clip keeps its cut, sound and motion', () => {
    const tl = graded(), next = ok(lookPaste(tl, ['v2'], lookOf(clipOf(tl, 'v1'))));
    expect(lookOf(clipOf(next, 'v2'))).toEqual(lookOf(clipOf(tl, 'v1')));
    expect(clipOf(next, 'v2')).toMatchObject({ start: 60, len: 60, volume: .5, transform: { scale: 1.2 } });
    expect(clipOf(next, 'v3')).toBe(clipOf(tl, 'v3'));
});

test('apply to all reaches every other clip, and pasting a plain look clears an old one', () => {
    const tl = graded(), all = ok(lookToAll(tl, 'v1'));
    for (const id of ['v2', 'v3']) expect(lookOf(clipOf(all, id))).toEqual(lookOf(clipOf(tl, 'v1')));
    const plain = ok(lookPaste(all, ['v3'], lookOf(clipOf(project(), 'v1'))));
    expect(clipOf(plain, 'v3').filter).toBeUndefined();
    expect(clipOf(plain, 'v3').effect).toBeUndefined();
});

test('the pasted look is a copy, and a locked track refuses the whole change', () => {
    const tl = graded(), look = lookOf(clipOf(tl, 'v1')), next = ok(lookPaste(tl, ['v2', 'v3'], look));
    expect(clipOf(next, 'v2').colourAdjustment).not.toBe(clipOf(next, 'v3').colourAdjustment);
    const locked = { ...tl, tracks: tl.tracks.map(track => ({ ...track, locked: true })) };
    expect(lookToAll(locked, 'v1')).toEqual({ refused: 'lockedAll' });
    expect(lookPaste(locked, ['v2'], look)).toEqual({ refused: 'locked' });
});
