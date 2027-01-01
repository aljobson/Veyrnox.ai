// A talking video with captions, in the shape the phone and the website save (schema version 3).
import { TEXT_DEFAULTS } from '../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { TEXT_EXTRAS } from '../../app/veyrnox/_lib/editorTextStyle.mjs';

const WORDS = ['people', 'really', 'want', 'captions', 'that', 'follow', 'every', 'word'];
const TIMELINE_FRAMES = 18000;

function caption(index, count, wordTiming) {
    const len = Math.floor(TIMELINE_FRAMES / count), step = Math.floor(len / WORDS.length);
    const words = WORDS.map((_, k) => WORDS[(index + k) % WORDS.length]);
    return {
        id: `t${index + 1}`, trackId: 'text-1', start: index * len, len, text: words.join(' '), x: 0.5, y: 0.82, size: 7, caption: true,
        style: { ...TEXT_DEFAULTS, ...TEXT_EXTRAS },
        ...(wordTiming ? {
            words: words.map((text, k) => ({ text, start: k * step, len: step })), wordsEstimated: false,
            wordStyle: { mode: 'karaoke', color: '#ffe66d' },
        } : {}),
    };
}

const track = (id, kind) => ({ id, kind, name: kind, locked: false, muted: false, hidden: false });

/** A ten-minute project with `count` captions of eight words each, each with a full style and, if asked, word timing. */
export function captionedProject(projectId, count, { wordTiming = true } = {}) {
    return {
        schema_version: 3, project_id: projectId, brief: '', canvas: { aspect_ratio: '9:16', frame_rate: 30 },
        timeline: {
            schemaVersion: 3, fps: 30, seq: count + 1, aspect: '9:16', background: '#000000',
            media: { m1: { id: 'm1', kind: 'video', frames: TIMELINE_FRAMES, name: 'talk.mp4', hasAudio: true, width: 1080, height: 1920 } },
            video: [{ id: 'v1', trackId: 'video-1', start: 0, len: TIMELINE_FRAMES, mediaId: 'm1', in: 0, volume: 1, transition: 0 }],
            audio: [],
            text: Array.from({ length: count }, (_, i) => caption(i, count, wordTiming)),
            tracks: [track('video-1', 'video'), track('audio-1', 'audio'), track('text-1', 'text')],
        },
    };
}
