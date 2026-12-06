import { validateTimeline, totalFrames, videoLayout, effectiveTransition } from '../app/veyrnox/_lib/editorTimeline.mjs';
import { canvasResolutionSize } from '../app/veyrnox/_lib/editorCanvasFormat.mjs';

export const DURATION_LIMITS = Object.freeze({ '2160p': 30, '1080p': 120, '720p': 300 });
// A full-object inspection must fit alongside the Worker runtime. Fifty MiB
// leaves headroom for the demuxer and SHA-256 while still supporting 30 s 4K.
export const OUTPUT_BYTE_LIMITS = Object.freeze({ '2160p': 50 * 1024 * 1024, '1080p': 25 * 1024 * 1024, '720p': 25 * 1024 * 1024 });
export const MAX_OUTPUT_BYTES = Math.max(...Object.values(OUTPUT_BYTE_LIMITS));
export const MAX_RENDER_DIMENSION = 4096;
export const outputByteLimit = (resolution, inputs = {}) => inputs.music_video === true || inputs.music_video === 'true' || inputs.kind === 'music-video-join'
    ? 52428800 : OUTPUT_BYTE_LIMITS[resolution] || 0;
// Concat's MIN_CLIP_DURATION: a tail trim never leaves a clip shorter than this.
const CONCAT_MIN_CLIP_SECONDS = 1 / 60;
// Longer than any source the render accepts, so a tail trim by it always reaches the floor.
const COLLAPSE_SECONDS = 86400;
const unsupported = feature => ({ error: 'editor_render_unsupported', feature });
const ref = name => ({ $ref: name });
const extra = (value, keys) => Object.keys(value).find(k => !keys.includes(k));
const boundedRenderSize = ({ width, height }) => {
    const scale = Math.min(1, MAX_RENDER_DIMENSION / Math.max(width, height));
    if (scale === 1) return { width, height };
    return {
        width: Math.max(2, Math.floor(width * scale / 2) * 2),
        height: Math.max(2, Math.floor(height * scale / 2) * 2),
    };
};

/** Pure call plan. $ref values name results captured by the runner, never executable code. */
export function translateEditorRender(tl, { resolution = '1080p', frameRate = tl?.fps } = {}) {
    if (!tl || ![2, 3].includes(tl.schemaVersion)) return unsupported('schemaVersion');
    if (['video', 'audio', 'text'].some(k => !Array.isArray(tl[k]) || tl[k].some(c => !c || typeof c !== 'object' || Array.isArray(c)))) return { error: 'editor_render_invalid_document' };
    // Check feature names before schema validation so unsupported edits have a stable public error.
    for (const c of [...(tl.video || []), ...(tl.audio || [])]) {
        if (c.transitionType !== undefined && c.transitionType !== 'dissolve') return unsupported('transitionType');
        const key = extra(c, ['id', 'mediaId', 'in', 'len', 'volume', 'transition', 'start', 'trackId', 'transitionType']);
        if (key) return unsupported(key);
    }
    for (const t of tl.text || []) {
        const key = extra(t, ['id', 'text', 'start', 'len', 'x', 'y', 'size', 'trackId']);
        if (key) return unsupported(`text.${key}`);
        if (t.x !== 0.5) return unsupported('text.x');
    }
    if (validateTimeline(tl)) return { error: 'editor_render_invalid_document' };
    const unknown = extra(tl, ['schemaVersion', 'fps', 'seq', 'aspect', 'media', 'video', 'audio', 'text', 'tracks', 'background', 'folders', 'markers']);
    if (unknown) return unsupported(unknown);
    if (tl.schemaVersion === 3) {
        if (tl.background.toLowerCase() !== '#000000') return unsupported('background');
        for (const kind of ['video', 'audio', 'text']) {
            if (tl.tracks.filter(t => t.kind === kind).length !== 1) return unsupported('multiple_tracks');
        }
        if (tl.tracks.some(t => t.muted || t.hidden || t.solo)) return unsupported('track_visibility');
        for (const kind of ['video', 'audio', 'text']) {
            const clips = [...tl[kind]].sort((a, b) => a.start - b.start);
            if (clips.some((c, i) => i && c.start < clips[i - 1].start + clips[i - 1].len)) return unsupported('overlapping_clips');
        }
    }
    for (const m of Object.values(tl.media)) {
        if (!['video', 'audio'].includes(m.kind)) return unsupported(`media.${m.kind}`);
        const key = extra(m, ['id', 'kind', 'frames', 'name', 'hasAudio', 'width', 'height', 'folder', 'sourceName', 'attribution']);
        if (key) return unsupported(`media.${key}`);
    }
    const seconds = totalFrames(tl) / tl.fps;
    if (![24, 25, 30, 60].includes(frameRate)) return unsupported('canvas.frame_rate');
    if (!DURATION_LIMITS[resolution] || seconds <= 0 || seconds > DURATION_LIMITS[resolution]) return { error: 'editor_render_duration_limit' };
    const first = tl.media[tl.video[0]?.mediaId];
    const edge = resolution === '720p' ? 720 : resolution === '2160p' ? 2160 : 1080;
    const size = canvasResolutionSize(tl.aspect, edge, first?.width, first?.height);
    if (!size) return unsupported('source_aspect');
    const { width, height } = boundedRenderSize(size);
    const calls = [];
    const call = (method, params, capture) => calls.push({ method, params, ...(capture ? { capture } : {}) });
    const apply = (command, capture) => call('edit.apply', { path: ref('path'), command }, capture);
    call('project.create', { location: ref('location'), name: 'project', video: { width, height, rateNum: frameRate, rateDen: 1 } }, 'project');
    Object.values(tl.media).forEach(m => call('media.import', { path: ref('path'), file: ref(`file:${m.id}`) }, `media:${m.id}`));
    const place = (c, kind, start) => {
        const id = `clip:${c.id}`, trackId = ref(`track:${kind}`);
        apply({ op: 'addClip', mediaId: ref(`media:${c.mediaId}`), trackId, start: 0, ripple: false }, id);
        if (c.in > 0) apply({ op: 'trimClip', clipId: ref(id), edge: 'start', delta: c.in / tl.fps });
        // Concat sizes a new clip from its own probe of the file, which can differ from media.frames (a Crun Suno MP3
        // without a length header: 88.7 s here, 92.7 s there). A tail trim relative to that unknown length leaves the
        // clip the wrong length, so the tail is collapsed to Concat's floor and grown to `len` after the move, when no
        // later clip on the lane can stop it.
        apply({ op: 'trimClip', clipId: ref(id), edge: 'end', delta: -COLLAPSE_SECONDS });
        apply({ op: 'moveClips', moves: [{ clipId: ref(id), start: start / tl.fps, trackId }] });
        apply({ op: 'trimClip', clipId: ref(id), edge: 'end', delta: c.len / tl.fps - CONCAT_MIN_CLIP_SECONDS });
        if (c.volume !== 1) apply({ op: 'updateClip', clipId: ref(id), patch: { volume: c.volume } });
    };
    for (const { clip: c, start } of videoLayout(tl).sort((a, b) => a.start - b.start)) {
        const i = tl.video.indexOf(c);
        place(c, 'video', start);
        const transition = effectiveTransition(tl, i);
        if (transition) apply({ op: 'updateClip', clipId: ref(`clip:${c.id}`), patch: { transitionIn: { id: 'concat.dissolve', duration: transition / tl.fps } } });
    }
    for (const c of [...tl.audio].sort((a, b) => a.start - b.start)) place(c, 'audio', c.start);
    for (const t of [...tl.text].sort((a, b) => a.start - b.start)) apply({ op: 'addTextClip', above: true, start: t.start / tl.fps, duration: t.len / tl.fps, offsetY: t.y - 0.5,
        style: { content: t.text, fontSize: t.size / 100, fontFamily: 'DejaVu Sans', fontWeight: 700, italic: false, color: '#ffffff', strokeWidth: 0, shadow: true } });
    call('export.run', { path: ref('path'), output: ref('output'), width, height });
    return { calls, seconds, width, height, resolution, frameRate, maxOutputBytes: outputByteLimit(resolution) };
}
