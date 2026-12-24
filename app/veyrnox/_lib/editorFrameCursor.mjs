// Frames of one decoder, in order. Asking a sink for single frames (`getCanvas`) can decode again from the last keyframe
// every time; the iterator (`canvases()`) decodes each frame once. The export and the preview both read through this.

/** The frame showing at each of a run of times that never go backwards. */
export class FrameCursor {
    constructor(sink, from, to) { this.it = sink.canvases(from, to); this.cur = null; this.nxt = null; this.done = false; }
    async close() { await this.it.return?.(); this.cur = null; this.nxt = null; }
    async at(t) {
        if (!this.cur && !this.done) { const r = await this.it.next(); if (r.done) this.done = true; else this.cur = r.value; }
        while (!this.done) {
            if (!this.nxt) { const r = await this.it.next(); if (r.done) { this.done = true; break; } this.nxt = r.value; }
            if (this.nxt.timestamp <= t + 1e-6) { this.cur = this.nxt; this.nxt = null; } else break;
        }
        return this.cur ? this.cur.canvas : null;
    }
}

// A slow decoder falls behind playback by more than one frame; a gap longer than this is a jump, not playback.
const FOLLOW_SECONDS = 5;

/**
 * Frames for a preview, where the next time may be anything. Going forward is read in order; going back is a seek.
 * Calls are answered one at a time.
 */
export function previewFrames(sink) {
    let cursor = null, last = null, picture = null, closed = false, queue = Promise.resolve();
    const release = () => { const open = cursor; cursor = null; return open?.close().catch(() => {}); };
    async function read(time) {
        if (closed) return null;
        if (time === last) return picture;
        if (last !== null && time < last) {
            // Backwards (scrubbing, a reversed clip): one frame on its own.
            await release();
            picture = (await sink.getCanvas(time))?.canvas ?? null;
        } else {
            // First frame, playback or a jump: read on from here, so pressing Play does not decode this far again.
            if (last === null || time - last > FOLLOW_SECONDS) await release();
            cursor ||= new FrameCursor(sink, time);
            picture = await cursor.at(time);
        }
        last = time;
        return picture;
    }
    return {
        at(time) {
            const result = queue.then(() => read(time));
            queue = result.catch(() => { last = null; picture = null; return release(); });
            return result;
        },
        close() { closed = true; return release(); },
    };
}
