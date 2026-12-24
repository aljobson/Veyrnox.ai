import { FPS, totalFrames } from './editorTimeline.mjs';
import { SAMPLE_RATE, mixAudio } from './editorAudio.mjs';
import { Input, BlobSource, ALL_FORMATS } from 'mediabunny';

/**
 * One audio clock drives picture and sound. Each source belongs to this player and is stopped on pause.
 * Mixing the sound takes seconds for a long clip, so `prepare` does it ahead, after an edit, and Play then starts at once.
 */
export function createAudioPlayer() {
    let context, source, abort, generation = 0, origin = 0, firstFrame = 0;
    let cachedTimeline, cachedFiles, cachedMix, peak = 0, preparing = null;
    const stop = () => { generation++; abort?.abort(); abort = null; if (source) { source.stop(); source.disconnect(); source = null; } };
    const filesOf = (tl, blobs) => [...new Set([...tl.video, ...tl.audio].map(x => x.mediaId))].map(id => blobs.get(id));
    const sameFiles = (a, b) => !!a && !!b && a.length === b.length && a.every((file, i) => file === b[i]);
    const isCached = (tl, files) => cachedTimeline === tl && sameFiles(files, cachedFiles);
    async function build(tl, blobs, signal) {
        const ids = [...new Set([...tl.video, ...tl.audio].map(x => x.mediaId))], files = ids.map(id => blobs.get(id));
        const inputs = new Map();
        let mix;
        try {
            for (const id of ids) {
                if (tl.media[id].kind === 'graphic') continue;
                const blob = blobs.get(id);
                if (!blob) throw new Error('Relink the missing files before playing this project.');
                if (tl.media[id].kind === 'image') continue;
                inputs.set(id, new Input({ source: new BlobSource(blob), formats: ALL_FORMATS }));
            }
            mix = await mixAudio(tl, inputs, Math.max(1, Math.ceil(totalFrames(tl) / FPS * SAMPLE_RATE)), signal);
        } finally { for (const input of inputs.values()) input.dispose(); }
        if (signal.aborted) return null;
        peak = 0;
        if (mix) for (const sample of mix.getChannelData(0)) peak = Math.max(peak, Math.abs(sample));
        cachedTimeline = tl; cachedFiles = files; cachedMix = mix;
        return { mix };
    }
    /** The mix for this timeline: the cached one, the one being prepared, or a new one. */
    async function ensure(tl, blobs, signal) {
        const files = filesOf(tl, blobs);
        if (isCached(tl, files)) return { mix: cachedMix };
        if (preparing && preparing.tl === tl && sameFiles(files, preparing.files)) {
            const joined = await preparing.promise;
            if (joined) return joined;
            if (signal.aborted) return null;
        }
        // Visible to `prepare`, so background work that starts now joins this mix instead of doing it again.
        const entry = { tl, files, controller: null, owner: 'play', promise: null };
        entry.promise = build(tl, blobs, signal).catch(() => null);
        preparing = entry;
        const made = await entry.promise;
        if (preparing === entry) preparing = null;
        return made;
    }
    // Only background work is cancelled here: a mix that Play is waiting for must finish.
    const cancelPrepare = () => { if (preparing?.owner === 'prepare') { preparing.controller.abort(); preparing = null; } };
    return {
        async start(tl, blobs, frame) {
            stop();
            const ticket = generation;
            // Called directly from Play: create/resume before awaiting decode, preserving the user gesture.
            context ||= new AudioContext({ sampleRate: SAMPLE_RATE });
            await context.resume();
            if (generation !== ticket) return false;
            const controller = new AbortController(); abort = controller;
            const made = await ensure(tl, blobs, controller.signal);
            if (!made || controller.signal.aborted || generation !== ticket) return false;
            const mix = made.mix;
            if (mix) {
                source = context.createBufferSource(); source.buffer = mix; source.connect(context.destination);
                source.start(0, Math.min(frame / FPS, Math.max(0, mix.duration - 1 / FPS)));
            }
            firstFrame = frame; origin = context.currentTime; abort = null;
            return true;
        },
        /** Mix the sound ahead of Play. Quiet on failure: Play reports a real problem when it is pressed. */
        prepare(tl, blobs) {
            const files = filesOf(tl, blobs);
            if (isCached(tl, files)) return Promise.resolve();
            if (preparing && preparing.tl === tl && sameFiles(files, preparing.files)) return preparing.promise.then(() => {});
            cancelPrepare();
            const controller = new AbortController();
            const promise = build(tl, blobs, controller.signal).catch(() => null);
            const entry = { tl, files, controller, owner: 'prepare', promise };
            preparing = entry;
            return promise.then(() => { if (preparing === entry) preparing = null; });
        },
        cancelPrepare,
        frame() { return firstFrame + Math.floor((context.currentTime - origin) * FPS); },
        status() { return { contextState: context?.state || 'uninitialized', hasSound: !!cachedMix, peak }; },
        stop,
        dispose() { stop(); cancelPrepare(); cachedMix = null; cachedFiles = null; cachedTimeline = null; void context?.close(); },
    };
}
