/**
 * Joins the pieces of a sound that the media reader decodes one after the other.
 *
 * A piece is not exact at its edges: the reader can leave out samples, add up to a packet of them, or start with a
 * moment of silence. So neighbouring pieces overlap, only their middle is used, and the join lies inside the overlap.
 */
export type TimedPiece = { samples: Float32Array; startFrame: number };

/** The reader's note on a run of samples: where it lies in the piece, and its time in the file. */
export type TimedSegment = { offsetFrames: number; timestampUs: number; frames: number };

/** A buffer may lie this far from its neighbour (20 ms) before it counts as a gap: times are rounded to whole packets. */
const GAP = 960;

/**
 * A piece cut where its sound is interrupted, each part at its own time. `startSec` is where the sound starts in the file.
 * Buffers that follow each other stay one part, so that rounded times never shift the sound inside it.
 */
export function timedParts(samples: Float32Array, segments: readonly TimedSegment[], startSec: number, sampleRate: number): TimedPiece[] {
    const parts: TimedPiece[] = [];
    let first = 0, startFrame = 0;
    const close = (offset: number) => { if (offset > first) parts.push({ samples: samples.subarray(first, offset), startFrame }); };
    for (const segment of segments) {
        const reported = Math.round((segment.timestampUs / 1_000_000 - startSec) * sampleRate);
        if (segment.offsetFrames && Math.abs(reported - (startFrame + segment.offsetFrames - first)) <= GAP) continue;
        close(segment.offsetFrames);
        first = segment.offsetFrames; startFrame = reported;
    }
    close(samples.length);
    return parts;
}

/** Not trusted at both ends of a piece: one packet plus the delay of the decoder and the sample-rate change. */
const EDGE = 2400;
/** How far a piece may lie from its reported time. */
const SEARCH = 2400;
const WINDOW = 1024;
/** Equal material stays equal through the fade; it only hides a difference of less than one sample. */
const FADE = 480;
/** Less than this missing at the very end is the reader's edge, not a shorter sound. */
const END_SLACK = 4800;

/** Place in the overlap with the most sound, so that silence is not what gets compared. */
function loudest(samples: Float32Array, from: number, to: number) {
    let best = from, most = 0;
    for (let start = from; start + WINDOW <= to; start += WINDOW) {
        let energy = 0;
        for (let index = start; index < start + WINDOW; index++) energy += samples[index] * samples[index];
        if (energy > most) { most = energy; best = start; }
    }
    return { start: best, energy: most };
}

/** Frames to move `piece` so that it continues what is already there. Zero when its reported time is right. */
function shiftOf(joined: Float32Array, end: number, piece: TimedPiece) {
    const from = Math.max(piece.startFrame, 0) + EDGE + SEARCH;
    const to = Math.min(end, piece.startFrame + piece.samples.length) - EDGE - SEARCH;
    if (to - from < WINDOW) return 0;
    const { start, energy } = loudest(joined, from, to);
    if (energy < WINDOW * 1e-8) return 0;
    const difference = (shift: number, limit: number) => {
        const offset = start - piece.startFrame - shift;
        let sum = 0;
        for (let index = 0; index < WINDOW && sum < limit; index++) {
            const delta = joined[start + index] - piece.samples[offset + index];
            sum += delta * delta;
        }
        return sum;
    };
    const reported = difference(0, Infinity);
    if (reported <= energy * 1e-3) return 0;
    let best = reported, found = 0;
    for (let distance = 1; distance <= SEARCH; distance++) {
        for (const shift of [distance, -distance]) {
            const value = difference(shift, best);
            if (value < best) { best = value; found = shift; }
        }
    }
    return best < reported / 4 ? found : 0;
}

/** One array for the whole sound, filled piece by piece, so that no second copy is needed. */
export function createAudioJoin(totalFrames: number) {
    const joined = new Float32Array(totalFrames);
    let end = 0;
    return {
        add(piece: TimedPiece) {
            const start = piece.startFrame + (end ? shiftOf(joined, end, piece) : 0);
            const overlapFrom = Math.max(start, 0);
            const overlap = end - overlapFrom;
            const faded = overlap > EDGE * 2 + FADE;
            // The middle of the overlap is the farthest from both edges.
            const seam = end && overlap > 0 ? overlapFrom + Math.floor((overlap - (faded ? FADE : 0)) / 2) : overlapFrom;
            const stop = Math.min(totalFrames, start + piece.samples.length);
            if (stop <= seam) return;
            let copyFrom = seam;
            if (faded) {
                copyFrom = Math.min(stop, seam + FADE);
                for (let frame = seam; frame < copyFrom; frame++) {
                    const part = (frame - seam + 1) / (FADE + 1);
                    joined[frame] = joined[frame] * (1 - part) + piece.samples[frame - start] * part;
                }
            }
            joined.set(piece.samples.subarray(copyFrom - start, stop - start), copyFrom);
            end = Math.max(end, stop);
        },
        /** The sound at its right length, or as far as the file really reached. */
        finish: () => totalFrames - end <= END_SLACK ? joined : joined.subarray(0, end),
    };
}

/** Where the first sound is in these samples, or -1. A plain loop, because it can pass over minutes of silence. */
function soundAt(samples: Float32Array) {
    for (let index = 0; index < samples.length; index++) if (Math.abs(samples[index]) > 1e-4) return index;
    return -1;
}

/** False when a file gave only silence, such as a broken download. */
export const hasSound = (samples: Float32Array) => soundAt(samples) >= 0;

/** The frame of the first sound in these parts, or null when they are silent. */
export function firstSound(parts: readonly TimedPiece[]) {
    for (const part of parts) {
        const index = soundAt(part.samples);
        if (index >= 0) return part.startFrame + index;
    }
    return null;
}
