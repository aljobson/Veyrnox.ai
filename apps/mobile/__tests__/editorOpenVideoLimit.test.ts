import { MAX_OPEN_VIDEOS, MAX_OPEN_VIDEOS_BEHIND, visualsAt, withinOpenVideoLimit, withUpcoming, type PreviewLayer } from '../src/lib/editorUpcomingVisuals';
import { addTrack, emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';

/** Each clip is [media kind, start, length]; every clip sits on its own row, later ones on top. */
function stacked(clips: readonly (readonly ['video' | 'image', number, number])[]): Timeline {
    return clips.reduce((timeline, [kind, start, len], n) => {
        const rows = n ? addTrack(timeline, 'video') : timeline;
        const trackId = n ? rows.tracks.at(-1)!.id : rows.tracks.find(track => track.kind === 'video')!.id;
        return { ...rows, media: { ...rows.media, [`m${n}`]: { id: `m${n}`, kind, frames: len } },
            video: [...rows.video, { id: `c${n}`, mediaId: `m${n}`, start, in: 0, len, trackId, volume: 1, transition: 0, rate: 1 }] };
    }, emptyTimeline());
}
const showing = (timeline: Timeline, frame: number) => visualsAt(timeline, frame).map((visual): PreviewLayer => ({ visual, standby: false }));
const ids = (layers: readonly PreviewLayer[]) => layers.map(({ visual }) => visual.clip.id);

test('seven videos on top of each other open only the one they lie on and the ones nearest the top', () => {
    const timeline = stacked(Array.from({ length: 7 }, () => ['video', 0, 150] as const));
    const kept = withinOpenVideoLimit(timeline, showing(timeline, 0));
    expect(MAX_OPEN_VIDEOS).toBe(4);
    expect(ids(kept)).toEqual(['c0', 'c4', 'c5', 'c6']);
});

test('a preview behind another one keeps only the picture the others lie on', () => {
    const timeline = stacked(Array.from({ length: 3 }, () => ['video', 0, 150] as const));
    expect(ids(withinOpenVideoLimit(timeline, showing(timeline, 0), MAX_OPEN_VIDEOS_BEHIND))).toEqual(['c0']);
});

test('pictures open no video player, so they never count and are never dropped', () => {
    const timeline = stacked([['image', 0, 150], ['video', 0, 150], ['image', 0, 150], ['video', 0, 150], ['video', 0, 150], ['video', 0, 150]]);
    expect(ids(withinOpenVideoLimit(timeline, showing(timeline, 0)))).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'c5']);
});

test('a clip only waiting for its turn gives way before one that is on screen', () => {
    const timeline = stacked([...Array.from({ length: 4 }, () => ['video', 0, 60] as const), ['video', 60, 60]]);
    const layers = withUpcoming(showing(timeline, 30), visualsAt(timeline, 60));
    expect(ids(layers)).toContain('c4');
    expect(ids(withinOpenVideoLimit(timeline, layers))).toEqual(['c0', 'c1', 'c2', 'c3']);
});

test('the clip that plays next is prepared before the ones after it', () => {
    const timeline = stacked([['video', 0, 60], ['video', 0, 60], ['video', 0, 60], ['video', 60, 20], ['video', 80, 60]]);
    const layers = [visualsAt(timeline, 60), visualsAt(timeline, 80)].reduce(withUpcoming, showing(timeline, 30));
    expect(ids(withinOpenVideoLimit(timeline, layers))).toEqual(['c0', 'c1', 'c2', 'c3']);
});

test('an ordinary project is left exactly as it was', () => {
    const timeline = stacked([['video', 0, 60], ['video', 60, 60]]);
    const layers = withUpcoming(showing(timeline, 30), visualsAt(timeline, 60));
    expect(withinOpenVideoLimit(timeline, layers)).toEqual(layers);
});

test('the main video stays under four small ones laid over it', () => {
    const timeline = stacked([['video', 0, 300], ...Array.from({ length: 4 }, () => ['video', 30, 60] as const)]);
    expect(ids(withinOpenVideoLimit(timeline, showing(timeline, 40)))).toEqual(['c0', 'c2', 'c3', 'c4']);
});
