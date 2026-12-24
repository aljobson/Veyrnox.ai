// Things an edit can do that the person did not ask for by name. Pure, so they can be checked without a browser.

const overlap = (a, b) => a.start < b.start + b.len && b.start < a.start + a.len;
const pairs = tl => {
    const found = new Set(), audio = tl.audio || [];
    for (let i = 0; i < audio.length; i++) for (let j = i + 1; j < audio.length; j++) if (audio[i].trackId === audio[j].trackId && overlap(audio[i], audio[j])) found.add(`${audio[i].id}|${audio[j].id}`);
    return found;
};

/** True when two audio clips on one track now overlap that did not before: both will play at once. */
export function newAudioOverlap(before, after) {
    const old = pairs(before);
    for (const pair of pairs(after)) if (!old.has(pair)) return true;
    return false;
}

/** True when deleting `deletedIds` with ripple on all tracks removed or shortened a clip that was not itself deleted. */
export function rippleReachedOtherTracks(before, after, deletedIds) {
    const gone = new Set(deletedIds), now = new Map();
    for (const kind of ['video', 'audio', 'text']) for (const c of after[kind] || []) now.set(c.id, c);
    for (const kind of ['video', 'audio', 'text']) for (const c of before[kind] || []) {
        if (gone.has(c.id)) continue;
        const kept = now.get(c.id);
        if (!kept || kept.len < c.len) return true;
    }
    return false;
}

/** A number of seconds for a text box: to the millisecond, without the long tail of a frame fraction. */
export const shownNumber = value => typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 1000) / 1000 : value;
