import { replaceClipMedia } from '../src/lib/editorReplaceClip';
import { emptyTimeline, type Clip, type Media, type Timeline } from '../src/lib/nativeEditorModel';

const media = (id: string, kind: Media['kind'], frames: number): Media => ({ id, kind, name: id, frames, hasAudio: kind !== 'image', width: 1080, height: 1920 });
function project(): Timeline {
    const base = emptyTimeline(), trackId = base.tracks.find(track => track.kind === 'video')!.id;
    return { ...base, seq: 1, media: { old: media('old', 'video', 300) }, video: [{ id: 'v1', mediaId: 'old', start: 30, in: 45, len: 90, trackId, volume: .4, transition: 0, rate: 1, fadeIn: 10 } as Clip] };
}
const target = { track: 'video' as const, id: 'v1' };

test('a replaced clip keeps its place, length and settings and starts from the new file\'s beginning', () => {
    const before = project(), result = replaceClipMedia(before, target, media('new', 'video', 200));
    if ('refused' in result) throw new Error(result.refused);
    expect(result.timeline.video).toEqual([{ ...before.video[0], mediaId: 'new', in: 0 }]);
    expect(before.video[0].mediaId).toBe('old');
});

test('a file that is too short, another kind, or on a locked track is refused with its reason', () => {
    const tl = project(), locked = { ...tl, tracks: tl.tracks.map(track => ({ ...track, locked: true })) };
    expect(replaceClipMedia(tl, target, media('new', 'video', 60))).toEqual({ refused: 'short' });
    expect(replaceClipMedia(tl, target, media('new', 'audio', 200))).toEqual({ refused: 'kind' });
    expect(replaceClipMedia(locked, target, media('new', 'video', 200))).toEqual({ refused: 'locked' });
    expect(replaceClipMedia(tl, { track: 'video', id: 'v9' }, media('new', 'video', 200))).toEqual({ refused: 'gone' });
});
