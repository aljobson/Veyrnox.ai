import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { translateEditorRender } from '../lib/editorServerRenderTranslate.js';
import { buildMusicVideoTimeline } from '../lib/musicVideoTimeline.js';

// Concat measures each file itself; the document's media frames are our own measurement. The 2026-12-06 music video
// joins failed because a Crun Suno MP3 without a length header measured 88.656 s here and 92.7 s in Concat, so a
// tail trim worked out from our length left the song clip 4 s too long (19.1 s), so the export ran past the 15 s video and the Worker refused it (render_invalid).
// This replays the call plan with Concat's clip rules (concat-project commands/clips.rs at the pinned commit).
const MIN_CLIP = 1 / 60;
function replay(calls, probedSeconds) {
    const clips = {}, media = {};
    for (const { method, params, capture } of calls) {
        if (method === 'media.import') media[capture] = probedSeconds[params.file.$ref.slice('file:'.length)];
        if (method !== 'edit.apply') continue;
        const c = params.command, id = c.clipId?.$ref, track = c.trackId?.$ref;
        const lane = t => Object.values(clips).filter(x => x.track === t);
        if (c.op === 'addClip') {
            const end = Math.max(0, ...lane(track).map(x => x.start + x.duration));
            clips[capture] = { track, start: end, duration: media[c.mediaId.$ref], source: 0 };
        } else if (c.op === 'trimClip' && c.edge === 'start') {
            const clip = clips[id], shift = Math.max(Math.min(c.delta, clip.duration - MIN_CLIP), -clip.source);
            clip.source += shift; clip.start += shift; clip.duration -= shift;
        } else if (c.op === 'trimClip' && c.edge === 'end') {
            const clip = clips[id];
            const ceiling = Math.min(Infinity, ...lane(clip.track).filter(x => x !== clip && x.start >= clip.start + clip.duration - 1e-9).map(x => x.start));
            clip.duration = Math.max(Math.min(clip.duration + c.delta, ceiling - clip.start), MIN_CLIP);
        } else if (c.op === 'moveClips') {
            for (const move of c.moves) clips[move.clipId.$ref].start = move.start;
        }
    }
    return clips;
}
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('the song clip is exactly the joined length when Concat measures the song longer than the quote did', () => {
    const join = {
        request_id: '664f3d30-1085-40b2-9281-d8c2d3d8ebaf', aspect: '9:16', length_seconds: 15, start_ms: 0, song_duration_ms: 88656,
        shots: [{ job_id: 'a' }, { job_id: 'b' }], song: { job_id: 's' },
    };
    const built = buildMusicVideoTimeline(join, [7.916667, 7.916667]);
    const plan = translateEditorRender(built.document.timeline, { resolution: '720p', frameRate: 30 });
    for (const songSeconds of [92.735924, 88.656, 80]) {
        const clips = replay(plan.calls, { 'j-a': 7.916667, 'j-b': 7.916667, 'j-s': songSeconds });
        close(clips['clip:a3'].duration, 15);
        close(clips['clip:a3'].start, 0);
        close(Math.max(...Object.values(clips).map(c => c.start + c.duration)), 15);
    }
});

test('every clip keeps its document length and in-point whatever length Concat measures for its media', () => {
    for (const version of ['v2', 'v3']) {
        const tl = JSON.parse(readFileSync(new URL(`./fixtures/editorServerRender/${version}.json`, import.meta.url)));
        const plan = translateEditorRender(tl);
        for (const scale of [0.9, 1, 1.25]) {
            const probed = Object.fromEntries(Object.values(tl.media).map(m => [m.id, (m.frames / tl.fps) * scale]));
            const clips = replay(plan.calls, probed);
            for (const c of [...tl.video, ...tl.audio]) {
                close(clips[`clip:${c.id}`].duration, c.len / tl.fps);
                close(clips[`clip:${c.id}`].source, c.in / tl.fps);
            }
        }
    }
});
