import { DEFAULT_SHOT_SECONDS } from '../app/veyrnox/_lib/music/video/model.mjs';
import { CAPTION_PRESETS, validCaptions, validCuts } from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';

const FPS = 30;
const frameAt = (ms) => Math.round(ms * FPS / 1000);

/**
 * Segment lengths from the quote's cuts, or null when the measured shots cannot fill them. Absolute boundaries
 * are rounded once and segments are their differences, so no cut drifts and the lengths sum to `total`.
 */
function cutLengths(cuts, frames, total, shotFrames) {
    const edges = [0, ...cuts.map(frameAt), total];
    const lengths = edges.slice(1).map((edge, i) => edge - edges[i]);
    return lengths.every((len, i) => len >= 1 && len <= Math.min(frames[i], shotFrames)) ? lengths : null;
}

/** The order's own shot length, or null for an order sold before models had one: those were made with 8 second shots. */
const soldShotSeconds = ({ shot_seconds: n }) => (Number.isInteger(n) && n >= 2 && n <= DEFAULT_SHOT_SECONDS ? n : null);

/** Lines inside the joined length, in frames from the same rounding as the cuts. Never extended. */
function captionClips(captions, style, total, timeline) {
    const preset = CAPTION_PRESETS[style] || CAPTION_PRESETS.bottom;
    for (const caption of captions) {
        const start = frameAt(caption.start_ms), end = Math.min(total, frameAt(caption.end_ms));
        if (end - start < 1) continue;
        timeline.text.push({ id: `t${++timeline.seq}`, text: caption.text, start, len: end - start, x: 0.5, y: preset.y, size: preset.size });
    }
}

export function buildMusicVideoTimeline(join, lengths) {
    if (lengths.length !== join.shots.length || lengths.some(n => !Number.isFinite(n) || n <= 0)) {
        return { error: 'music_video_shot_unmeasurable' };
    }
    const sold = soldShotSeconds(join), shotSeconds = sold ?? DEFAULT_SHOT_SECONDS, shotFrames = shotSeconds * FPS;
    const frames = lengths.map(n => Math.floor(n * FPS));
    const songFrames = Math.floor(join.song_duration_ms * FPS / 1000), start = Math.floor(join.start_ms * FPS / 1000);
    const target = join.length_seconds * FPS;
    const total = Math.min(target, frames.reduce((sum, n) => sum + Math.min(n, shotFrames), 0), songFrames - start);
    if (frames.some(n => n < 1) || total < target - FPS || total < 1) return { error: 'music_video_shots_too_short' };
    const timeline = { schemaVersion: 2, fps: FPS, seq: 0, aspect: join.aspect, media: {}, video: [], audio: [], text: [] };
    // Cuts that the measured shots cannot fill fall back to the sequential fill; the join still succeeds.
    // An order that names its shot length and has no cuts is split evenly; one sold before keeps the fill it was sold with.
    const cuts = validCuts(join.cuts_ms, join.length_seconds, shotSeconds) ? join.cuts_ms
        : sold && !join.cuts_ms ? frames.slice(1).map((_, i) => ((i + 1) * total * 1000) / (FPS * frames.length)) : null;
    const planned = cuts ? cutLengths(cuts, frames, total, shotFrames) : null;
    let remaining = total;
    join.shots.forEach((shot, index) => {
        if (!remaining) return;
        const id = `j-${shot.job_id}`, len = planned ? planned[index] : Math.min(frames[index], shotFrames, remaining);
        timeline.media[id] = { id, kind: 'video', frames: frames[index], name: `Shot ${index + 1}`, hasAudio: false, width: 0, height: 0 };
        timeline.video.push({ id: `v${++timeline.seq}`, mediaId: id, in: 0, len, volume: 0, transition: 0 });
        remaining -= len;
    });
    const id = `j-${join.song.job_id}`;
    timeline.media[id] = { id, kind: 'audio', frames: songFrames, name: 'Song', hasAudio: true, width: 0, height: 0 };
    timeline.audio.push({ id: `a${++timeline.seq}`, mediaId: id, start: 0, in: start, len: total, volume: 1 });
    if (validCaptions(join.captions, join.length_seconds)) captionClips(join.captions, join.caption_style, total, timeline);
    return { document: { schema_version: 2, project_id: join.request_id, brief: '',
        canvas: { aspect_ratio: join.aspect, frame_rate: FPS }, timeline }, seconds: total / FPS };
}
