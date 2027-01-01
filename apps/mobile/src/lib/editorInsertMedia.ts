import { SEQUENCE_MAX } from './editorTimeline';
import { addTrack, type Media, type Selection, type Timeline, type TrackKind } from './nativeEditorModel';

const MAX_TRACKS = 16;

export const clampFrame = (frame: number) => Math.min(SEQUENCE_MAX - 1, Math.max(0, Math.round(frame)));

export function holdsClip(timeline: Timeline, mediaId: string): boolean {
    return [...timeline.video, ...timeline.audio].some(clip => clip.mediaId === mediaId);
}

/** Where `len` frames first fit on a track at or after `from`. Clips already there keep their places. */
function nextGap(clips: readonly { start: number; len: number }[], from: number, len: number): number {
    return [...clips].sort((a, b) => a.start - b.start)
        .reduce((start, clip) => clip.start < start + len && start < clip.start + clip.len ? clip.start + clip.len : start, from);
}

const isEmpty = (timeline: Timeline, track: Timeline['tracks'][number]) => !timeline[track.kind].some(item => item.trackId === track.id);

/** A layer above everything else, or null when all 16 tracks are in use. At the limit it takes the place of an empty track. */
export function withTopTrack(timeline: Timeline, kind: TrackKind): Timeline | null {
    if (timeline.tracks.length < MAX_TRACKS) return addTrack(timeline, kind);
    // Each kind keeps one track, so its + is always there.
    const spare = timeline.tracks.findLast(track => !track.locked && isEmpty(timeline, track)
        && (track.kind === kind || timeline.tracks.some(other => other.kind === track.kind && other.id !== track.id)));
    return spare ? addTrack({ ...timeline, tracks: timeline.tracks.filter(track => track.id !== spare.id) }, kind) : null;
}

/** One second. A scene cut shorter than this by the project's time limit could hardly be seen, so the project counts as full. */
const SHORTEST_CUT_FRAMES = 30;

/**
 * `whenBusy` is for a place that already has a clip at `at`: 'refuse' reports it, 'next' uses the next gap on the
 * preferred track, and only when the track has no gap left does it choose a track itself. Without a preferred track,
 * 'next' plays a new picture after the last one, so scenes added one by one do not pile up at the playhead.
 */
export function insertMediaAt(timeline: Timeline, media: Media, at: number, preferredTrackId?: string, whenBusy: 'refuse' | 'next' = 'refuse'): { timeline: Timeline; selection: Selection; trimmed: boolean } | { error: 'track' | 'full' | 'occupied' } {
    const kind = media.kind === 'audio' ? 'audio' : 'video';
    const open = timeline.tracks.filter(track => track.kind === kind && !track.locked);
    const preferred = preferredTrackId ? open.find(track => track.id === preferredTrackId) : undefined;
    if (!open.length || preferredTrackId && !preferred) return { error: 'track' };
    if ((!Object.hasOwn(timeline.media, media.id) && Object.keys(timeline.media).length >= 40) || timeline[kind].length >= 40) return { error: 'full' };
    const wanted = clampFrame(at);
    // QA build 52 (8.8): a song longer than the cut would stretch the project (a 60 s song made a 5 s edit 1:00:00,
    // black after the clips). Audio that starts inside the video stops at the video's last frame.
    const videoEnd = kind === 'audio' ? timeline.video.reduce((end, clip) => Math.max(end, clip.start + clip.len), 0) : 0;
    const full = Math.max(1, media.frames || 90);
    // Audio parked at or past the video end moves back so it ends with the video instead of stretching the project.
    const start = videoEnd > 0 && wanted >= videoEnd ? Math.max(0, videoEnd - Math.min(full, videoEnd)) : wanted;
    const room = videoEnd > start ? videoEnd - start : SEQUENCE_MAX - start;
    const len = Math.max(1, Math.min(full, room, SEQUENCE_MAX - start));
    if (kind === 'video' && !preferred && whenBusy === 'next') {
        const hidden = new Set(timeline.tracks.filter(track => track.hidden).map(track => track.id));
        const showing = timeline.video.filter(clip => !hidden.has(clip.trackId ?? ''));
        const row = open.find(track => !track.hidden);
        if (row && showing.some(clip => clip.start < start + len && start < clip.start + clip.len)) {
            const end = Math.max(...showing.map(clip => clip.start + clip.len));
            return SEQUENCE_MAX - end >= Math.min(full, SHORTEST_CUT_FRAMES) ? insertMediaAt(timeline, media, end, row.id) : { error: 'full' };
        }
    }
    // QA build 50 (F10): never stack a clip over another one. When a visual overlaps any existing
    // visual, append a new track so the imported photo/video is the uppermost canonical layer.
    // Non-overlapping clips can reuse the first unlocked gap; audio retains the same lane behaviour.
    const free = (trackId: string) => !timeline[kind].some(clip => clip.trackId === trackId && clip.start < start + len && start < clip.start + clip.len);
    const covers = (trackId: string) => kind === 'video' && !free(trackId);
    const topCovered = timeline.tracks.findLastIndex(track => track.kind === 'video' && covers(track.id));
    if (preferred && !free(preferred.id)) {
        if (whenBusy === 'refuse') return { error: 'occupied' };
        const gap = nextGap(timeline[kind].filter(clip => clip.trackId === preferred.id), start, len);
        // Sound may not run past the video, so a gap out there does not count.
        const fits = gap + len <= (videoEnd || SEQUENCE_MAX);
        return insertMediaAt(timeline, media, fits ? gap : at, fits ? preferred.id : undefined);
    }
    // An empty layer already above the picture does the job of a new one. New sound never goes on a muted track.
    const existing = preferred ?? (topCovered < 0 ? open.find(track => free(track.id) && !(kind === 'audio' && track.muted))
        : open.find(track => timeline.tracks.indexOf(track) > topCovered && !track.hidden && !track.muted && isEmpty(timeline, track)));
    const base = existing ? timeline : withTopTrack(timeline, kind);
    if (!base) return { error: 'full' };
    const trackId = existing?.id ?? base.tracks[base.tracks.length - 1].id;
    const seq = base.seq + 1;
    const clip = { id: `${kind[0]}${seq}`, mediaId: media.id, start, in: 0, len, trackId, volume: 1, transition: 0, rate: 1 };
    return {
        timeline: { ...base, seq, media: { ...base.media, [media.id]: media }, [kind]: [...base[kind], clip] },
        selection: { track: kind, id: clip.id },
        trimmed: len < full && (kind === 'video' || videoEnd > 0),
    };
}
