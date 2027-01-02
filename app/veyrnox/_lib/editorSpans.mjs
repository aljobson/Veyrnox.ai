/** Frames of the film: where items lie, and what is left of a stretch once others are taken away. Shared by the website and the phone. */
export const end = ({ start, len }) => start + len;
export const range = item => ({ from: item.start, to: end(item) });
export const overlap = (a, b) => a.start < end(b) && b.start < end(a);
/** Whether an item is on a row that is locked, or hidden. */
export function heldBy(timeline, state) {
    const rows = new Set(timeline.tracks.filter(track => track[state]).map(({ id }) => id));
    return ({ trackId }) => rows.has(trackId ?? '');
}
/** The pictures on rows that are shown. */
export function shownClips(timeline) {
    const hidden = heldBy(timeline, 'hidden');
    return timeline.video.filter(clip => !hidden(clip));
}
/** Where the last picture or words that are shown end. */
export function lastSeen(timeline) {
    const hidden = heldBy(timeline, 'hidden');
    return Math.max(0, ...[...timeline.video, ...timeline.text].filter(item => !hidden(item)).map(end));
}

/** What is left of some stretches once others are taken away: in order, and joined where they touch. */
export function uncoveredStretches(stretches, taken) {
    const left = taken.reduce((parts, cut) => parts.flatMap(part => cut.to <= part.from || cut.from >= part.to ? [part]
        : [{ from: part.from, to: cut.from }, { from: cut.to, to: part.to }].filter(({ from, to }) => to > from)), stretches);
    return [...left].sort((a, b) => a.from - b.from).reduce((joined, next) => {
        const last = joined[joined.length - 1];
        return last && next.from <= last.to ? [...joined.slice(0, -1), { from: last.from, to: Math.max(last.to, next.to) }] : [...joined, next];
    }, []);
}
