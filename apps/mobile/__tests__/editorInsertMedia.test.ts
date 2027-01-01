import { clampFrame, holdsClip, insertMediaAt } from '../src/lib/editorInsertMedia';
import { addTrack, emptyTimeline, framesIn, removeSelections, type Timeline } from '../src/lib/nativeEditorModel';

const media = { id: 'source', kind: 'video', frames: 90 };
function inserted(timeline = emptyTimeline(), item = media, at = 0) {
    const result = insertMediaAt(timeline, item, at);
    if ('error' in result) throw new Error(result.error);
    return result;
}

test.each(['audio', 'video', 'image'])('%s uses the first unlocked track of its kind', kind => {
    const timeline = emptyTimeline();
    const lane = kind === 'audio' ? 'audio' : 'video';
    const first = timeline.tracks.find(track => track.kind === lane)!;
    first.locked = true;
    timeline.tracks.push({ ...first, id: 'unlocked', locked: false });
    const result = inserted(timeline, { ...media, kind }, 12);
    expect(result.timeline[lane][0]).toMatchObject({ trackId: 'unlocked', start: 12, in: 0, len: 90, volume: 1, transition: 0, rate: 1 });
    expect(result.selection).toEqual({ track: lane, id: `${lane[0]}1` });
    expect(timeline[lane]).toHaveLength(0);
});

test('a contextual plus inserts into its exact unlocked lane', () => {
    const timeline = addTrack(emptyTimeline(), 'video');
    const target = timeline.tracks.find(track => track.kind === 'video' && track.id !== 'video-0')!;
    const result = insertMediaAt(timeline, media, 0, target.id);
    expect(result).not.toHaveProperty('error');
    if ('error' in result) return;
    expect(result.timeline.video[0].trackId).toBe(target.id);
});

test('a contextual plus never silently reroutes from a locked, wrong-kind, or occupied lane', () => {
    const withSecond = addTrack(emptyTimeline(), 'video');
    const second = withSecond.tracks.find(track => track.kind === 'video' && track.id !== 'video-0')!;
    const locked = { ...withSecond, tracks: withSecond.tracks.map(track => track.id === second.id ? { ...track, locked: true } : track) };
    expect(insertMediaAt(locked, media, 0, second.id)).toEqual({ error: 'track' });
    expect(insertMediaAt(withSecond, media, 0, 'audio-0')).toEqual({ error: 'track' });
    const first = insertMediaAt(withSecond, media, 0, second.id);
    if ('error' in first) throw new Error(first.error);
    expect(insertMediaAt(first.timeline, { ...media, id: 'second' }, 0, second.id)).toEqual({ error: 'occupied' });
});

describe('a + on a track that is busy at the playhead', () => {
    const lane = (kind: 'video' | 'audio', spans: readonly (readonly [number, number])[]) => {
        const timeline = emptyTimeline();
        timeline.media.old = { ...media, id: 'old', kind };
        timeline[kind] = spans.map(([start, len], n) => ({ id: `${kind[0]}${n}`, mediaId: 'old', start, in: 0, len, trackId: `${kind}-0`, volume: 1 }));
        timeline.seq = 10;
        return timeline;
    };
    const place = (timeline: ReturnType<typeof emptyTimeline>, item: typeof media, at: number, track: string) => {
        const result = insertMediaAt(timeline, item, at, track, 'next');
        if ('error' in result) throw new Error(result.error);
        const kind = result.selection.track as 'video' | 'audio';
        return { result, clip: result.timeline[kind].find(clip => clip.id === result.selection.id)! };
    };

    test('puts the clip straight after the one under the playhead and moves nothing else', () => {
        const timeline = lane('video', [[0, 500]]);
        const { result, clip } = place(timeline, { ...media, id: 'new', frames: 60 }, 40, 'video-0');
        expect(clip).toMatchObject({ start: 500, len: 60, trackId: 'video-0' });
        expect(result.timeline.video[0]).toEqual(timeline.video[0]);
        expect(result.timeline.tracks).toHaveLength(timeline.tracks.length);
    });

    test('skips a gap that is too short', () => {
        expect(place(lane('video', [[0, 100], [130, 100]]), { ...media, id: 'new', frames: 60 }, 40, 'video-0').clip.start).toBe(230);
    });

    test('uses a gap that is long enough', () => {
        expect(place(lane('video', [[0, 100], [160, 100]]), { ...media, id: 'new', frames: 60 }, 40, 'video-0').clip.start).toBe(100);
    });

    test('sound with no room left before the video ends goes on another track at the playhead', () => {
        const timeline = lane('audio', [[0, 300]]);
        timeline.video = [{ id: 'v9', mediaId: 'old', start: 0, in: 0, len: 300, trackId: 'video-0', volume: 1 }];
        const { clip } = place(timeline, { ...media, id: 'new', kind: 'audio', frames: 60 }, 40, 'audio-0');
        expect(clip.start).toBe(40);
        expect(clip.trackId).not.toBe('audio-0');
    });
});

test('a locked-only kind gives track', () => {
    const timeline = emptyTimeline();
    timeline.tracks.forEach(track => { track.locked = true; });
    expect(insertMediaAt(timeline, media, 0)).toEqual({ error: 'track' });
});

test('40 media gives full, but an existing media id does not count', () => {
    const timeline = emptyTimeline();
    timeline.media = Object.fromEntries(Array.from({ length: 40 }, (_, n) => [`m${n}`, { ...media, id: `m${n}` }]));
    expect(insertMediaAt(timeline, media, 0)).toEqual({ error: 'full' });
    expect(inserted(timeline, { ...media, id: 'm0' }).timeline.video).toHaveLength(1);
});

test.each(['video', 'audio'] as const)('40 %s clips gives full', kind => {
    const timeline = emptyTimeline();
    timeline[kind] = Array.from({ length: 40 }, (_, n) => ({ id: `${kind}${n}`, start: 0, len: 1 }));
    expect(insertMediaAt(timeline, { ...media, kind }, 0)).toEqual({ error: 'full' });
});

test('length is capped at SEQUENCE_MAX minus the insertion frame', () => {
    expect(inserted(emptyTimeline(), media, 17980).timeline.video[0].len).toBe(20);
});

test('H4 clampFrame maps 18000 to 17999 and a clip inserted at 18000 starts at 17999 with len 1', () => {
    expect(clampFrame(18000)).toBe(17999);
    expect(clampFrame(-10)).toBe(0);
    expect(clampFrame(2.6)).toBe(3);
    expect(inserted(emptyTimeline(), media, 18000).timeline.video[0]).toMatchObject({ start: 17999, len: 1 });
});

test('AI-06 holdsClip is false when only timeline.media holds the id after removeSelections', () => {
    const result = inserted();
    expect(holdsClip(result.timeline, media.id)).toBe(true);
    const removed: Timeline = removeSelections(result.timeline, [result.selection], 'none');
    expect(removed.media[media.id]).toEqual(media);
    expect(holdsClip(removed, media.id)).toBe(false);
});

describe('QA build 50 F10: a new clip never lands on top of another clip', () => {
    test('a clip at the playhead over an existing clip goes on a new video track', () => {
        const first = inserted(emptyTimeline(), { id: 'boat', kind: 'video', frames: 219 }, 0).timeline;
        const result = inserted(first, { id: 'lantern', kind: 'image', frames: 150 }, 0);
        const tracks = result.timeline.tracks.filter(track => track.kind === 'video');
        expect(tracks).toHaveLength(2);
        const [boat, lantern] = result.timeline.video;
        expect(boat.trackId).toBe(tracks[0].id);
        expect(lantern).toMatchObject({ mediaId: 'lantern', start: 0, trackId: tracks[1].id });
        expect(tracks[1]).toMatchObject({ name: 'Video 2', locked: false, hidden: false });
        expect(result.selection).toEqual({ track: 'video', id: lantern.id });
    });

    test('a free gap on the first track is used, and an overlapping visual is appended above existing layers', () => {
        const first = inserted(emptyTimeline(), media, 0).timeline;
        expect(inserted(first, { id: 'later', kind: 'video', frames: 30 }, 90).timeline.tracks.filter(track => track.kind === 'video')).toHaveLength(1);
        const two = inserted(first, { id: 'second', kind: 'video', frames: 30 }, 0).timeline;
        const third = inserted(two, { id: 'third', kind: 'video', frames: 30 }, 60).timeline;
        expect(third.tracks.filter(track => track.kind === 'video')).toHaveLength(3);
        expect(third.video.at(-1)!.trackId).toBe(third.tracks.filter(track => track.kind === 'video')[2].id);
    });

    test('an overlapping photo is appended above footage even when a lower video track is free', () => {
        const timeline = emptyTimeline();
        const videoTracks = timeline.tracks.filter(track => track.kind === 'video');
        timeline.tracks.push({ ...videoTracks[0], id: 'video-upper', name: 'Video 2' });
        timeline.video.push({ id: 'v1', mediaId: 'footage', start: 0, in: 0, len: 90, trackId: 'video-upper', volume: 1, transition: 0, rate: 1 });
        timeline.media.footage = { id: 'footage', kind: 'video', frames: 90 };
        const result = inserted(timeline, { id: 'photo', kind: 'image', frames: 90 }, 0);
        const tracks = result.timeline.tracks.filter(track => track.kind === 'video');
        expect(tracks.at(-1)!.id).not.toBe(videoTracks[0].id);
        expect(result.timeline.video.at(-1)).toMatchObject({ mediaId: 'photo', trackId: tracks.at(-1)!.id });
    });

    test('an overlapping visual is refused when all 16 project tracks are already in use', () => {
        const timeline = emptyTimeline();
        while (timeline.tracks.length < 16) timeline.tracks.push({
            ...timeline.tracks[0], id: `video-extra-${timeline.tracks.length}`, name: `Video ${timeline.tracks.length}`,
        });
        timeline.tracks.forEach((track, n) => timeline[track.kind].push({ id: `c${n}`, mediaId: 'footage', start: 0, in: 0, len: 90, trackId: track.id, volume: 1, transition: 0, rate: 1, text: '' } as never));
        timeline.media.footage = { id: 'footage', kind: 'video', frames: 90 };
        expect(insertMediaAt(timeline, { id: 'photo', kind: 'image', frames: 90 }, 0)).toEqual({ error: 'full' });
    });

    test('an empty layer above the picture is used instead of adding another', () => {
        const first = addTrack(inserted(emptyTimeline(), media, 0).timeline, 'video');
        const result = inserted(first, { id: 'photo', kind: 'image', frames: 90 }, 0);
        expect(result.timeline.tracks).toEqual(first.tracks);
        expect(result.timeline.video.at(-1)!.trackId).toBe(first.tracks.at(-1)!.id);
    });

    test('a hidden empty layer is not used, or the new clip would not show', () => {
        const first = addTrack(inserted(emptyTimeline(), media, 0).timeline, 'video');
        first.tracks.at(-1)!.hidden = true;
        const result = inserted(first, { id: 'photo', kind: 'image', frames: 90 }, 0);
        expect(result.timeline.video.at(-1)!.trackId).not.toBe(first.tracks.at(-1)!.id);
    });

    test('16 tracks with an empty one below the picture is not full: the new layer takes its place, on top', () => {
        let timeline = emptyTimeline();
        while (timeline.tracks.length < 16) timeline = addTrack(timeline, 'video');
        const top = timeline.tracks.at(-1)!.id, kinds = new Set(timeline.tracks.map(track => track.kind));
        timeline.media.footage = { id: 'footage', kind: 'video', frames: 90 };
        timeline.video.push({ id: 'v1', mediaId: 'footage', start: 0, in: 0, len: 90, trackId: top, volume: 1, transition: 0, rate: 1 });
        const result = inserted(timeline, { id: 'photo', kind: 'image', frames: 90 }, 0).timeline;
        expect(result.tracks).toHaveLength(16);
        expect(result.video.at(-1)!.trackId).toBe(result.tracks.at(-1)!.id);
        expect(result.tracks.some(track => track.id === top)).toBe(true);
        expect(new Set(result.tracks.map(track => track.kind))).toEqual(kinds);
    });

    test('audio over audio gets its own audio track; a clip that ends exactly at the playhead does not count as overlap', () => {
        const first = inserted(emptyTimeline(), { id: 'music', kind: 'audio', frames: 90 }, 0).timeline;
        expect(inserted(first, { id: 'voice', kind: 'audio', frames: 30 }, 10).timeline.tracks.filter(track => track.kind === 'audio')).toHaveLength(2);
        expect(inserted(first, { id: 'next', kind: 'audio', frames: 30 }, 90).timeline.tracks.filter(track => track.kind === 'audio')).toHaveLength(1);
    });
});

test('music longer than the video stops at the video end, so the project does not grow', () => {
    const withVideo = inserted(emptyTimeline(), { id: 'v', kind: 'video', frames: 150 }, 0).timeline;
    const song = inserted(withVideo, { id: 'song', kind: 'audio', frames: 1800 }, 0);
    expect(song.timeline.audio[0]).toMatchObject({ start: 0, len: 150 });
    const late = inserted(withVideo, { id: 'song2', kind: 'audio', frames: 1800 }, 100);
    expect(late.timeline.audio[0]).toMatchObject({ start: 100, len: 50 });
});

test('audio with no video on the timeline keeps its full length', () => {
    expect(inserted(emptyTimeline(), { id: 'song', kind: 'audio', frames: 1800 }, 0).timeline.audio[0].len).toBe(1800);
});

test('music dropped at or past the video end is pulled back inside, never past the end', () => {
    const withVideo = inserted(emptyTimeline(), { id: 'v', kind: 'video', frames: 150 }, 0).timeline;
    for (const at of [150, 400]) {
        const song = inserted(withVideo, { id: `song${at}`, kind: 'audio', frames: 1800 }, at);
        expect(song.timeline.audio[0].start + song.timeline.audio[0].len).toBeLessThanOrEqual(150);
        expect(framesIn(song.timeline)).toBe(150);
    }
    const jingle = inserted(withVideo, { id: 'jingle', kind: 'audio', frames: 40 }, 400);
    expect(jingle.timeline.audio[0]).toMatchObject({ start: 110, len: 40 });
});

test('the result says when music was trimmed to the video', () => {
    const withVideo = inserted(emptyTimeline(), { id: 'v', kind: 'video', frames: 150 }, 0).timeline;
    expect(inserted(withVideo, { id: 'song', kind: 'audio', frames: 1800 }, 0)).toMatchObject({ trimmed: true });
    expect(inserted(withVideo, { id: 'short', kind: 'audio', frames: 60 }, 0)).toMatchObject({ trimmed: false });
});

describe('a scene added without choosing a row plays after the last one', () => {
    const add = (timeline: Timeline, id: string, frames = 150, at = 0) => {
        const result = insertMediaAt(timeline, { id, kind: 'video', frames }, at, undefined, 'next');
        if ('error' in result) throw new Error(result.error);
        return result.timeline;
    };

    test('seven scenes added with the playhead at the start play one after another on one row', () => {
        const timeline = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].reduce((next, id) => add(next, id), emptyTimeline());
        expect(timeline.video.map(clip => clip.start)).toEqual([0, 150, 300, 450, 600, 750, 900]);
        expect(new Set(timeline.video.map(clip => clip.trackId)).size).toBe(1);
        expect(timeline.tracks).toHaveLength(emptyTimeline().tracks.length);
        expect(framesIn(timeline)).toBe(1050);
    });

    test('it waits for a picture on a higher row to end, so it is never hidden underneath', () => {
        const first = add(emptyTimeline(), 'main', 90);
        const overlay = insertMediaAt(addTrack(first, 'video'), { id: 'overlay', kind: 'image', frames: 200 }, 0);
        if ('error' in overlay) throw new Error(overlay.error);
        const clip = add(overlay.timeline, 'next').video.at(-1)!;
        expect(clip).toMatchObject({ mediaId: 'next', start: 200, trackId: first.video[0].trackId });
    });

    test('free space at the playhead is still used', () => {
        expect(add(add(emptyTimeline(), 'a'), 'b', 60, 400).video[1].start).toBe(400);
    });

    test('a locked first row is left alone', () => {
        const first = addTrack(add(emptyTimeline(), 'a'), 'video');
        const locked = { ...first, tracks: first.tracks.map(track => track.id === first.video[0].trackId ? { ...track, locked: true } : track) };
        expect(add(locked, 'b').video[1]).toMatchObject({ start: 150, trackId: first.tracks.at(-1)!.id });
    });

    test('a project with no time left says it is full instead of adding a one-frame clip', () => {
        const whole = add(emptyTimeline(), 'long', 18000);
        expect(insertMediaAt(whole, { id: 'more', kind: 'video', frames: 60 }, 0, undefined, 'next')).toEqual({ error: 'full' });
        const almost = add(emptyTimeline(), 'long', 18000 - 29);
        expect(insertMediaAt(almost, { id: 'more', kind: 'video', frames: 60 }, 0, undefined, 'next')).toEqual({ error: 'full' });
        expect(insertMediaAt(almost, { id: 'short', kind: 'video', frames: 20 }, 0, undefined, 'next')).toMatchObject({ trimmed: false });
    });

    test('a scene that the time limit cuts short says so', () => {
        const nearlyFull = add(emptyTimeline(), 'long', 18000 - 60);
        const result = insertMediaAt(nearlyFull, { id: 'more', kind: 'video', frames: 600 }, 0, undefined, 'next');
        expect(result).toMatchObject({ trimmed: true });
        expect('timeline' in result && result.timeline.video.at(-1)).toMatchObject({ start: 18000 - 60, len: 60 });
        expect(insertMediaAt(nearlyFull, { id: 'fits', kind: 'video', frames: 60 }, 0, undefined, 'next')).toMatchObject({ trimmed: false });
    });
});
