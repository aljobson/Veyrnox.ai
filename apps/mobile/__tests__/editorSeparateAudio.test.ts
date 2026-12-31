import { canSeparateAudio, separateAudio } from '../src/lib/editorSeparateAudio';
import { trackAudible } from '../../../app/veyrnox/_lib/editorSelection.mjs';
import { addTrack, emptyTimeline, type Clip, type Timeline } from '../src/lib/nativeEditorModel';

const media = (id: string, kind: string, hasAudio = true) => ({ id, kind, name: id, frames: 900, hasAudio, width: 0, height: 0 });
const video: Clip = { id: 'v1', mediaId: 'film', trackId: 'video-0', start: 30, in: 60, len: 300, volume: .8, transition: 0, rate: 1 };
function project(clip: Partial<Clip> = {}, over: Partial<Timeline> = {}): Timeline {
    return { ...emptyTimeline(), seq: 5, media: { film: media('film', 'video'), song: media('song', 'audio') }, video: [{ ...video, ...clip }], ...over };
}
const picked = { track: 'video', id: 'v1' } as const;
function separated(timeline: Timeline) {
    const result = separateAudio(timeline, picked);
    if ('refused' in result) throw new Error(result.refused);
    return result;
}

test('puts the sound on the sound track at the same time and silences the picture, so it plays once', () => {
    const before = project();
    const { timeline, selection } = separated(before);
    expect(timeline.audio).toEqual([expect.objectContaining({ mediaId: 'film', trackId: 'audio-0', start: 30, in: 60, len: 300, volume: .8 })]);
    expect(timeline.video[0]).toMatchObject({ id: 'v1', start: 30, in: 60, len: 300, volume: 0 });
    expect(selection).toEqual({ track: 'audio', id: timeline.audio[0].id });
    expect(before).toEqual(project());
});

test('keeps how the sound was set: fades, balance, EQ, speed and voice', () => {
    const settings = { fadeIn: 12, fadeOut: 20, pan: -.5, eq: { low: 3, mid: 0, high: -2 }, rate: 2, preservePitch: true };
    expect(separated(project(settings)).timeline.audio[0]).toMatchObject(settings);
});

test('leaves music where it is and gives the sound a track of its own', () => {
    const song: Clip = { id: 'a2', mediaId: 'song', trackId: 'audio-0', start: 200, in: 0, len: 400, volume: 1 };
    const { timeline } = separated(project({}, { audio: [song] }));
    expect(timeline.audio[0]).toEqual(song);
    expect(timeline.audio[1].trackId).not.toBe('audio-0');
    expect(timeline.tracks.find(track => track.id === timeline.audio[1].trackId)).toMatchObject({ kind: 'audio', muted: false, locked: false });
});

test('puts a new sound track right under its picture, where it can be seen, and leaves the other tracks in order', () => {
    const song: Clip = { id: 'a2', mediaId: 'song', trackId: 'audio-0', start: 200, in: 0, len: 400, volume: 1 };
    const { timeline } = separated(project({}, { audio: [song] }));
    expect(timeline.tracks.map(track => track.id)).toEqual(['video-0', timeline.audio[1].trackId, 'audio-0', 'text-0']);
});

test('shares the track with sound that plays at another time', () => {
    const song: Clip = { id: 'a2', mediaId: 'song', trackId: 'audio-0', start: 330, in: 0, len: 100, volume: 1 };
    expect(separated(project({}, { audio: [song] })).timeline.audio[1].trackId).toBe('audio-0');
});

test.each(['locked', 'muted'] as const)('does not use a %s sound track', state => {
    const base = project();
    const { timeline } = separated({ ...base, tracks: base.tracks.map(track => track.kind === 'audio' ? { ...track, [state]: true } : track) });
    expect(timeline.audio[0].trackId).not.toBe('audio-0');
});

test('refuses a locked clip, and a project with no room for another track', () => {
    const base = project();
    expect(separateAudio({ ...base, tracks: base.tracks.map(track => track.kind === 'video' ? { ...track, locked: true } : track) }, picked)).toEqual({ refused: 'locked' });
    const song: Clip = { id: 'a2', mediaId: 'song', trackId: 'audio-0', start: 0, in: 0, len: 900, volume: 1 };
    let full = project({}, { audio: [song] });
    while (full.tracks.length < 16) full = addTrack(full, 'text');
    full = { ...full, tracks: full.tracks.map(track => ({ ...track, locked: track.kind === 'text' })) };
    expect(separateAudio(full, picked)).toEqual({ refused: 'full' });
});

test('is offered only for a moving video clip that still has its own sound', () => {
    expect(canSeparateAudio(project(), picked)).toBe(true);
    expect(canSeparateAudio(separated(project()).timeline, picked)).toBe(false);
    expect(canSeparateAudio(project({ freezeFrame: 10 }), picked)).toBe(false);
    expect(canSeparateAudio(project({}, { media: { film: media('film', 'video', false) } }), picked)).toBe(false);
    expect(canSeparateAudio(project(), { track: 'audio', id: 'v1' })).toBe(false);
    expect(canSeparateAudio(project(), null)).toBe(false);
});

test('keeps the end of the sound that runs on under a dissolve, as a fade of the same length', () => {
    const next: Clip = { id: 'v2', mediaId: 'film', trackId: 'video-0', start: 330, in: 0, len: 200, volume: 1, transition: 30, rate: 1 };
    const { timeline } = separated(project({}, { video: [video, next] }));
    expect(timeline.audio[0]).toMatchObject({ start: 30, in: 60, len: 330, fadeOut: 30 });
    // Both sounds play at once during the dissolve, so the second one needs a track of its own.
    const both = separateAudio(timeline, { track: 'video', id: 'v2' });
    if ('refused' in both) throw new Error(both.refused);
    expect(both.timeline.audio[1].trackId).not.toBe(timeline.audio[0].trackId);
});

test('shares the track with music that starts at a dissolve when the sound already ends at the cut', () => {
    const next: Clip = { id: 'v2', mediaId: 'film', trackId: 'video-0', start: 330, in: 0, len: 200, volume: 1, transition: 30, rate: 1 };
    const song: Clip = { id: 'a2', mediaId: 'song', trackId: 'audio-0', start: 330, in: 0, len: 100, volume: 1 };
    const { timeline } = separated(project({}, { video: [{ ...video, fadeOut: 15 }, next], audio: [song] }));
    expect(timeline.audio[1]).toMatchObject({ trackId: 'audio-0', len: 300, fadeOut: 15 });
});

test('is not offered while the clip cannot be heard, so silent sound never starts to play', () => {
    const base = project();
    const flag = (kind: string, patch: object): Timeline => ({ ...base, tracks: base.tracks.map(track => track.kind === kind ? { ...track, ...patch } : track) });
    expect(canSeparateAudio(flag('video', { muted: true }), picked)).toBe(false);
    expect(canSeparateAudio(flag('audio', { solo: true }), picked)).toBe(false);
});

test('is still heard after the move when only its video track is soloed', () => {
    const base = project();
    const { timeline } = separated({ ...base, tracks: base.tracks.map(track => track.kind === 'video' ? { ...track, solo: true } : track) });
    expect(trackAudible(timeline, timeline.audio[0])).toBe(true);
    expect(timeline.tracks.find(track => track.id === 'audio-0')?.solo).toBeFalsy();
});

test('says a project is too large rather than broken', () => {
    const words = (id: number) => ({ id: `t${id}`, trackId: 'text-0', start: id, len: 1, text: 'x'.repeat(1000), x: .5, y: .5, size: 6 });
    let text = Array.from({ length: 26 }, (_, k) => words(k));
    const size = (items: typeof text) => JSON.stringify(project({}, { text: items as Timeline['text'] })).length;
    text = [...text, { ...words(26), text: 'x'.repeat(29_950 - size([...text, { ...words(26), text: '' }])) }];
    // 50 bytes under the 30,000 limit: it saves now, and one more clip does not fit.
    expect(size(text)).toBe(29_950);
    expect(separateAudio(project({}, { text: text as Timeline['text'] }), picked)).toEqual({ refused: 'tooLarge' });
});
