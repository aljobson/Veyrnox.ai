import { evaluatedReveal, evaluatedTransform } from '../../../../app/veyrnox/_lib/editorAnimation.mjs';
import { timelineSize } from '../../../../app/veyrnox/_lib/editorRender.mjs';
import { sequenceTransition } from '../../../../app/veyrnox/_lib/editorSequence.mjs';
import { sequenceLayers } from '../../../../app/veyrnox/_lib/editorSequenceRender.mjs';
import type { Clip, Media, Timeline } from './nativeEditorModel';

/** Frames of the film, up to and not including `to`. */
export type Stretch = { readonly from: number; readonly to: number };
/** For each clip that is not seen for all of its time, when it is not. */
export type UnseenClips = Readonly<Record<string, readonly Stretch[]>>;
export type ClipShape = { readonly width: number; readonly height: number };
/** By file: the shape of its picture. A file that is not here may have any shape, or parts that can be seen through. */
export type ClipShapes = Readonly<Record<string, ClipShape>>;

type Visual = { readonly clip: Clip; readonly offset: number; readonly alpha?: number };
/** A strip this thin at an edge, as a part of the frame, does not count as the picture behind showing. */
const EDGE = .015;
const WHOLE = { x: 0, y: 0, width: 1, height: 1 };
/** A clip that the phone has processed (editorMotionPreRender) can have parts that are see-through and the project does not say so. These are the heights it is made at. */
const PROCESSED_HEIGHTS: readonly (number | undefined)[] = [480, 720];
const mayBeCutOut = (media: Media) => media.id.startsWith('l-') && PROCESSED_HEIGHTS.includes(media.height);
export type Span = { readonly start: number; readonly len: number };
export const end = ({ start, len }: Span) => start + len;
export const range = (item: Span): Stretch => ({ from: item.start, to: end(item) });
export const overlap = (a: Span, b: Span) => a.start < end(b) && b.start < end(a);
/** Whether an item is on a row that is locked, or hidden. */
export function heldBy(timeline: Timeline, state: 'locked' | 'hidden'): (item: { readonly trackId?: string }) => boolean {
    const rows = new Set(timeline.tracks.filter(track => track[state]).map(({ id }) => id));
    return ({ trackId }) => rows.has(trackId ?? '');
}
/** The pictures on rows that are shown. */
export function shownClips(timeline: Timeline): Clip[] {
    const hidden = heldBy(timeline, 'hidden');
    return timeline.video.filter(clip => !hidden(clip));
}

/** What is left of some stretches once others are taken away: in order, and joined where they touch. */
export function uncoveredStretches(stretches: readonly Stretch[], taken: readonly Stretch[]): Stretch[] {
    const left = taken.reduce<readonly Stretch[]>((parts, cut) => parts.flatMap(part => cut.to <= part.from || cut.from >= part.to ? [part]
        : [{ from: part.from, to: cut.from }, { from: cut.to, to: part.to }].filter(({ from, to }) => to > from)), stretches);
    return [...left].sort((a, b) => a.from - b.from).reduce<Stretch[]>((joined, next) => {
        const last = joined[joined.length - 1];
        return last && next.from <= last.to ? [...joined.slice(0, -1), { from: last.from, to: Math.max(last.to, next.to) }] : [...joined, next];
    }, []);
}

/** Whether a picture fills the whole frame and nothing shows through it. */
function fillsFrame(visual: Visual, timeline: Timeline, shapes: ClipShapes, canvas: ClipShape): boolean {
    // Anything else on a layer belongs to a join that is still under way.
    const { clip, offset, alpha = 1, k: _k, time: _time, ...join } = visual as Visual & { k: number; time: number };
    if (alpha !== 1 || Object.keys(join).length || clip.behindSubject) return false;
    // A camera move enlarges the picture first and goes one way. Any other movement may fade it or show an edge between the two frames that are looked at.
    const combo = clip.animation?.combo ?? 'none', place = evaluatedTransform(clip, offset), reveal = evaluatedReveal(clip, offset);
    if (clip.keyframes?.length || combo !== 'none' && !combo.startsWith('camera-') || place.opacity < 1 || reveal.width < 1 || reveal.height < 1) return false;
    // A background fills the frame behind the picture with a colour first, whatever the picture itself looks like.
    if (clip.background && clip.background.type !== 'none') return true;
    const media = timeline.media[clip.mediaId ?? ''], shape = shapes[clip.mediaId ?? ''], crop = clip.crop ?? WHOLE;
    if (!shape || !['video', 'image'].includes(String(media?.kind)) || mayBeCutOut(media) || place.rotation % 90 !== 0) return false;
    if (clip.semanticMask || clip.smartPicture?.keyEnabled || (clip.mask ?? 'none') !== 'none' || (clip.blend ?? 'source-over') !== 'source-over') return false;
    // The moving tiles leave strips between them.
    if (clip.effect?.type === 'tiles' && clip.effect.intensity > 0) return false;
    const width = shape.width * crop.width, height = shape.height * crop.height;
    const scale = place.scale * (clip.fit === 'cover' ? Math.max : Math.min)(canvas.width / width, canvas.height / height);
    const turned = place.rotation % 180 !== 0;
    const reaches = (middle: number, size: number, frame: number) => middle - size / frame / 2 <= EDGE && middle + size / frame / 2 >= 1 - EDGE;
    return reaches(place.x, scale * (turned ? height : width), canvas.width) && reaches(place.y, scale * (turned ? width : height), canvas.height);
}

/** The frames at which something about a clip starts or stops changing. */
function turningPoints(timeline: Timeline, clip: Clip, index: number): number[] {
    const { animation } = clip, points = [clip.start, clip.start + sequenceTransition(timeline, index), end(clip)];
    if (!animation) return points;
    const { duration = 0, offset = 0, span = clip.len } = animation, begun = clip.start - offset;
    return [...points, begun + duration, begun + span - duration];
}

/** When each clip lies behind a picture that fills the frame. Between two turning points the first and the last frame speak for the rest. */
function coveredClips(timeline: Timeline, shapes: ClipShapes): [string, Stretch][] {
    const { video } = timeline, canvas = timelineSize(timeline, 720) as ClipShape;
    if (!video.some((clip, index) => video.slice(index + 1).some(other => overlap(clip, other)))) return [];
    const points = [...new Set(video.flatMap((clip, index) => turningPoints(timeline, clip, index)))].sort((a, b) => a - b);
    return points.slice(1).flatMap((to, index) => {
        const from = points[index], first = sequenceLayers(timeline, from).visuals as Visual[], last = sequenceLayers(timeline, to - 1).visuals as Visual[];
        const fills = first.map((visual, layer) => fillsFrame(visual, timeline, shapes, canvas) && !!last[layer] && fillsFrame(last[layer], timeline, shapes, canvas));
        // A picture set behind a person is drawn with that person, so it can lie in front of what comes before them.
        return first.slice(0, Math.max(0, fills.lastIndexOf(true))).filter(({ clip }) => !clip.behindSubject && clip.start <= from && end(clip) >= to).map(({ clip }): [string, Stretch] => [clip.id, { from, to }]);
    });
}

/**
 * The clips that the film does not show, and when: behind a picture that fills the frame, or on a row that is hidden.
 * Only what is certain counts. A picture whose shape is not known yet never covers anything.
 */
export function unseenClips(timeline: Timeline, shapes: ClipShapes): UnseenClips {
    const byHand = [...timeline.video, ...timeline.text].filter(heldBy(timeline, 'hidden')).map((item): [string, Stretch] => [item.id, { from: item.start, to: end(item) }]);
    const shown = { ...timeline, text: [], video: shownClips(timeline).filter(clip => timeline.media[clip.mediaId ?? '']) };
    const found = [...byHand, ...coveredClips(shown, shapes)];
    return Object.fromEntries([...new Set(found.map(([id]) => id))].map(id => [id, uncoveredStretches(found.filter(([of]) => of === id).map(([, stretch]) => stretch), [])]));
}
