import { addSequenceTrack } from './editorSequence.mjs';

const TOP_EDGE = 0.08, LINE = 1.2 / 100, STEP = 1.4 / 100;
const together = (a, b) => a.start < b.start + b.len && b.start < a.start + a.len;

/** The nearest height at or above `title.y` where it covers no text that shows at the same time. */
function clearHeight(tl, title) {
    const others = tl.text.filter(other => together(other, title));
    const clear = y => others.every(other => Math.abs(other.y - y) >= (other.size + title.size) / 2 * LINE - 1e-9);
    for (let y = title.y; y >= TOP_EDGE; y -= title.size * STEP) {
        const height = Math.round(y * 100) / 100;
        if (clear(height)) return height;
    }
    return title.y;
}

/**
 * Where a new title goes so that titles showing at the same time can each be read, and each be tapped on the timeline:
 * the preferred track, else a free one, else a new one, and above any text it would cover.
 * With every track in use it shares the first open one. `trackId` is undefined when every text track is locked.
 */
export function titlePlace(tl, title, preferredTrackId) {
    const y = clearHeight(tl, title);
    const open = tl.tracks.filter(track => track.kind === 'text' && !track.locked);
    const free = open.filter(track => !tl.text.some(other => other.trackId === track.id && together(other, title)));
    const chosen = free.find(track => track.id === preferredTrackId) ?? free[0];
    if (chosen || !open.length) return { timeline: tl, trackId: chosen?.id, y };
    const next = addSequenceTrack(tl, 'text');
    if (next.error) return { timeline: tl, trackId: preferredTrackId ?? open[0].id, y };
    return { timeline: next, trackId: next.tracks[next.tracks.length - 1].id, y };
}
