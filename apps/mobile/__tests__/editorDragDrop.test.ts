import { dropItems } from '../src/lib/editorDragDrop';
import { moveItems } from '../src/lib/editorTimeline';
import { SOUND_ROW, TRACK_ROW, landingTop, rowAt, timelineRows } from '../src/lib/editorTimelineLayout';
import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { addTrack, emptyTimeline, type Clip, type Selection, type Timeline } from '../src/lib/nativeEditorModel';

const media = (id: string, kind: string, hasAudio = true) => ({ id, kind, name: id, frames: 900, hasAudio, width: 1280, height: 720 });
const clip = (id: string, start: number, len: number, trackId: string, mediaId = 'film'): Clip => ({ id, mediaId, trackId, start, in: 0, len, volume: 1, transition: 0, rate: 1 });
const project = (over: Partial<Timeline> = {}): Timeline => ({ ...emptyTimeline(), seq: 20, media: { film: media('film', 'video'), song: media('song', 'audio') }, video: [clip('v1', 0, 100, 'video-0')], ...over });
const v1: Selection = { track: 'video', id: 'v1' };
const rowOf = (timeline: Timeline, selection: Selection) => timeline.tracks.findIndex(track => track.id === timeline[selection.track].find(item => item.id === selection.id)?.trackId);
const kinds = (timeline: Timeline) => timeline.tracks.map(track => track.kind);
const drop = (timeline: Timeline, row: number, delta = 0, dragged = v1) => dropItems(timeline, [dragged], dragged, delta, row, false, 0)!;
const overlaps = (timeline: Timeline) => (['video', 'audio', 'text'] as const).some(kind => timeline[kind].some((a, i) => timeline[kind].some((b, j) => j > i
    && a.trackId === b.trackId && a.start < b.start + b.len && b.start < a.start + a.len)));

describe('dropping a clip on a row', () => {
    // Rows of a new project: video, audio, text.
    test.each([['sound', 1], ['text', 2]])('a video dropped on the %s row gets a video row of its own, right there', (_, row) => {
        const before = project(), after = drop(before, row, 30);
        expect(rowOf(after, v1)).toBe(row);
        expect(after.tracks[row].kind).toBe('video');
        expect(after.video[0].start).toBe(30);
        expect(after.tracks).toHaveLength(4);
        expect(validateSequence(after)).toBeNull();
        expect(before).toEqual(project());
    });
    test('a video dropped below the last row gets a new row there; above the first row it stays in the first', () => {
        const below = drop(project(), 9);
        expect(rowOf(below, v1)).toBe(3); expect(kinds(below)).toEqual(['video', 'audio', 'text', 'video']);
        expect(drop(project(), -3)).toEqual(moveItems(project(), [v1], v1, 0, undefined, false, 0));
    });
    test('a video dropped on a free place in another video row goes in that row', () => {
        const two = addTrack(project(), 'video'), after = drop(two, 3, 10);
        expect(after.tracks).toEqual(two.tracks);
        expect(after.video[0]).toMatchObject({ start: 10, trackId: two.tracks[3].id });
    });
    test('a video dropped on top of another video gets a row above that picture, and neither is moved in time', () => {
        const two = addTrack(project(), 'video');
        const busy = { ...two, video: [...two.video, clip('v2', 50, 100, two.tracks[3].id)] }, after = drop(busy, 3, 20);
        expect(after.video.map(item => item.start)).toEqual([20, 50]);
        expect(rowOf(after, v1)).toBe(rowOf(after, { track: 'video', id: 'v2' }) + 1);
        expect(overlaps(after)).toBe(false);
    });
    test('sound and text follow the same rule', () => {
        const song: Selection = { track: 'audio', id: 'a2' };
        const music = project({ audio: [clip('a2', 0, 60, 'audio-0', 'song')] });
        const after = drop(music, 0, 0, song);
        expect(after.tracks[0].kind).toBe('audio'); expect(rowOf(after, song)).toBe(0);
    });
    test('an extra row that a clip leaves empty goes away, and the clip ends up under the finger', () => {
        const two = addTrack(project(), 'video'), extra = two.tracks[3].id;
        const layered = { ...two, video: [...two.video, clip('v2', 0, 50, extra)] }, v2: Selection = { track: 'video', id: 'v2' };
        const up = drop(layered, 1, 0, v2);
        expect(up.tracks).toHaveLength(4); expect(rowOf(up, v2)).toBe(1); expect(up.tracks.some(track => track.id === extra)).toBe(false);
        // Dropped where its row already is, it only moves in time: no new row, no new name.
        const same = drop(layered, 9, 40, v2);
        expect(same.tracks).toEqual(layered.tracks); expect(same.video[1]).toMatchObject({ start: 40, trackId: extra });
    });
    test('the new row is silenced, hidden or soloed like the row the clip came from', () => {
        const before = project();
        const after = drop({ ...before, tracks: before.tracks.map((track, k) => k ? track : { ...track, muted: true, hidden: true, solo: true }) }, 1);
        expect(after.tracks[1]).toMatchObject({ kind: 'video', muted: true, hidden: true, solo: true, locked: false });
    });
    test('a locked row of its kind takes no clip, and a clip on a locked row does not move', () => {
        const two = addTrack(project(), 'video');
        const locked = (at: number): Timeline => ({ ...two, tracks: two.tracks.map((track, k) => k === at ? { ...track, locked: true } : track) });
        expect(drop(locked(3), 3, 10).video[0]).toMatchObject({ start: 10, trackId: 'video-0' });
        expect(dropItems(locked(0), [v1], v1, 10, 3, false, 0)).toBeNull();
    });
    test('with all 16 rows in use it takes the place of an empty one, and stays in its row when none is empty', () => {
        const full = Array.from({ length: 13 }).reduce<Timeline>(timeline => addTrack(timeline, 'video'), project());
        const after = drop(full, 1);
        expect(after.tracks).toHaveLength(16); expect(after.tracks.find(track => track.id === after.video[0].trackId)?.kind).toBe('video'); expect(after.video[0].trackId).not.toBe('video-0');
        const packed: Timeline = { ...full, video: full.tracks.filter(track => track.kind === 'video').map((track, k) => clip(`v${k + 1}`, 0, 100, track.id)) };
        expect(drop(packed, 1, 25).video[0]).toMatchObject({ start: 25, trackId: 'video-0' });
    });
    test('several selected clips move in time only', () => {
        const pair = project({ video: [clip('v1', 0, 100, 'video-0'), clip('v2', 100, 50, 'video-0')] }), both: Selection[] = [v1, { track: 'video', id: 'v2' }];
        const after = dropItems(pair, both, v1, 30, 1, false, 0)!;
        expect(after.tracks).toEqual(pair.tracks); expect(after.video.map(item => item.start)).toEqual([30, 130]);
    });
});

describe('a clip never lands on top of another in its row', () => {
    const three = project({ video: [clip('v1', 0, 100, 'video-0'), clip('v2', 100, 100, 'video-0'), clip('v3', 400, 50, 'video-0')] });
    test.each([[40, 0], [120, 200], [250, 250], [320, 300], [380, 450]])('dragged by %s it lands at %s, the nearest free place', (delta, start) => {
        const after = moveItems(three, [v1], v1, delta, undefined, false, 0)!;
        expect(after.video[0].start).toBe(start); expect(overlaps(after)).toBe(false);
    });
    test('selected clips keep their distance and jump the clip in their way together', () => {
        const tl = project({ video: [clip('v1', 0, 50, 'video-0'), clip('v2', 60, 50, 'video-0'), clip('v3', 200, 100, 'video-0')] });
        const after = moveItems(tl, [v1, { track: 'video', id: 'v2' }], v1, 260, undefined, false, 0)!;
        expect(after.video.map(item => item.start)).toEqual([300, 360, 200]);
    });
    test('clips that already overlap in an older project can still be pulled apart', () => {
        const old = project({ video: [clip('v1', 0, 100, 'video-0'), clip('v2', 50, 100, 'video-0')] });
        expect(moveItems(old, [v1], v1, 170, undefined, false, 0)?.video[0].start).toBe(170);
    });
});

describe('where the rows are', () => {
    test('a video with sound has a sound row right under it, and the rows below start after it', () => {
        expect(timelineRows(project(), {})).toEqual([{ top: 0, height: TRACK_ROW + SOUND_ROW, sound: true }, { top: TRACK_ROW + SOUND_ROW, height: TRACK_ROW, sound: false },
            { top: 2 * TRACK_ROW + SOUND_ROW, height: TRACK_ROW, sound: false }]);
    });
    test.each([
        ['its sound was moved off it', { video: [{ ...clip('v1', 0, 100, 'video-0'), volume: 0 }] }, {}],
        ['it is a still frame', { video: [{ ...clip('v1', 0, 100, 'video-0'), freezeFrame: 3 }] }, {}],
        ['it is a photo', { media: { film: media('film', 'image', false) } }, {}],
        ['its file was read and has no sound', {}, { v1: [] }],
        ['the row is empty', { video: [] }, {}],
    ] as [string, Partial<Timeline>, Record<string, number[]>][])('no sound row when %s', (_, over, waveforms) => {
        expect(timelineRows(project(over), waveforms)[0]).toEqual({ top: 0, height: TRACK_ROW, sound: false });
    });
    test('the landing place is drawn where the finger is, while the rows still stand as they were', () => {
        const shown = project(), rows = timelineRows(shown, {}), first = TRACK_ROW + SOUND_ROW;
        const top = (landing: Timeline, id = 'v1') => landingTop(shown, rows, landing, landing.video.find(item => item.id === id)!.trackId!);
        expect(top(drop(shown, 1))).toBe(first);
        expect(top(drop(shown, 0, 40))).toBe(0);
        expect(top(drop(shown, 9))).toBe(first + 2 * TRACK_ROW);
        // The row it came from is about to go: the free row it is going to has not moved up yet.
        const layers = addTrack(addTrack(project(), 'video'), 'video'), [, , , second, third] = layers.tracks.map(track => track.id);
        const three = { ...layers, video: [...layers.video, clip('v2', 0, 50, second)] }, v2: Selection = { track: 'video', id: 'v2' };
        expect(landingTop(three, timelineRows(three, {}), drop(three, 4, 0, v2), third)).toBe(timelineRows(three, {})[4].top);
    });
    test('a finger on the sound row is still on the video; past the last row is a new one', () => {
        const rows = timelineRows(project(), {}), below = TRACK_ROW + SOUND_ROW;
        expect([-20, 0, below - 1, below, below + TRACK_ROW, below + 2 * TRACK_ROW + 5].map(y => rowAt(rows, y))).toEqual([0, 0, 0, 1, 2, 3]);
    });
});
