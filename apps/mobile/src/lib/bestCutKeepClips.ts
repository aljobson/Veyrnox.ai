import { validateBestCutPlan, type BestCutInput, type BestCutPlan, type BestCutPreset, type BestCutRange } from './bestCutPlan';
import type { Media } from './nativeEditorModel';

const FILM_SECONDS = 60;
/** The least of any clip that stays in the film: shorter than this reads as a flash, not a clip. */
const MIN_CLIP_SECONDS = 2;
const MAX_SILENT_SECONDS = 10;
const MAX_SILENT_SECONDS_FAST = 4;

type FilmClip = { media: Media; duration: number };

/** A clip with no words. `und` would read as "captions left out", and nothing is missing here. */
const silentInput = ({ media, duration }: FilmClip): BestCutInput => ({ mediaId: media.id, analysis: {
    version: 1, assetId: media.id, duration, provider: 'fal-scribe-v2', transcript: '', language: 'en', chunks: [],
} });

const length = (range: Pick<BestCutRange, 'from' | 'to'>) => range.to - range.from;
const total = (ranges: readonly BestCutRange[]) => ranges.reduce((sum, range) => sum + length(range), 0);
const clipFrames = ({ media, duration }: FilmClip, fps: number) => Math.min(Math.floor(duration * fps), media.frames || Infinity);

/** The part of the 60 seconds the speech planner must leave free, so that every clip without speech fits. */
export const silentReserveSeconds = (silent: readonly FilmClip[]): number =>
    silent.reduce((sum, clip) => sum + Math.min(MIN_CLIP_SECONDS, clip.duration), 0);

/** Lengthens a clip's last, then first section into silence only: never over another word or section of that clip. */
function widened(ranges: readonly BestCutRange[], input: BestCutInput, media: Media | undefined, fps: number, room: number): BestCutRange[] {
    const own = ranges.flatMap((range, index) => range.mediaId === input.mediaId ? [index] : []);
    // The server may measure a clip a few frames longer than the phone can play.
    const end = Math.min(Math.floor(input.analysis.duration * fps), media?.frames || Infinity);
    const wanted = Math.min(MIN_CLIP_SECONDS * fps, end) - total(own.map(index => ranges[index]));
    let missing = Math.min(wanted, room);
    if (!own.length || missing <= 0) return [...ranges];
    const next = [...ranges];
    const taken = (skip: number) => [
        ...input.analysis.chunks.map(word => ({ from: Math.floor(word.start * fps), to: Math.ceil(word.end * fps) })),
        ...own.filter(index => index !== skip).map(index => next[index]),
    ];
    const last = own.at(-1)!, first = own[0];
    const upper = Math.min(end, ...taken(last).filter(part => part.from >= next[last].to).map(part => part.from));
    const after = Math.min(missing, Math.max(0, upper - next[last].to));
    next[last] = { ...next[last], to: next[last].to + after };
    missing -= after;
    const lower = Math.max(0, ...taken(first).filter(part => part.to <= next[first].from).map(part => part.to));
    const before = Math.min(missing, Math.max(0, next[first].from - lower));
    next[first] = { ...next[first], from: next[first].from - before };
    return next;
}

/** Shares the free frames: short clips stay whole, and what they leave goes to the longer ones. */
function silentLengths(silent: readonly FilmClip[], fps: number, maximum: number, free: number): Map<string, number> {
    const wanted = silent.map(clip => ({ id: clip.media.id, frames: Math.min(clipFrames(clip, fps), maximum * fps) })).sort((a, b) => a.frames - b.frames);
    let left = free;
    return new Map(wanted.map(({ id, frames }, index) => {
        const share = Math.min(frames, Math.floor(left / (wanted.length - index)));
        left -= share;
        return [id, share];
    }));
}

/**
 * Speech decides what is cut, not which clips are in the film (ADR-0334, amendment 2): each clip without speech
 * goes back in after the nearest earlier clip that is still there. Null when the result is not a valid plan.
 */
export function keepSilentClips(plan: BestCutPlan, inputs: readonly BestCutInput[], clips: readonly FilmClip[], silentIds: readonly string[], preset: BestCutPreset): { plan: BestCutPlan; inputs: BestCutInput[] } | null {
    const silent = clips.filter(clip => silentIds.includes(clip.media.id)), film = FILM_SECONDS * plan.fps;
    const reserve = Math.ceil(silentReserveSeconds(silent) * plan.fps);
    const spoken = inputs.reduce((ranges, input) => widened(ranges, input, clips.find(clip => clip.media.id === input.mediaId)?.media, plan.fps, film - reserve - total(ranges)), plan.ranges);
    const lengths = silentLengths(silent, plan.fps, preset === 'vlog' || preset === 'punchy' ? MAX_SILENT_SECONDS_FAST : MAX_SILENT_SECONDS, film - total(spoken));
    let ordered = spoken;
    clips.forEach((clip, index) => {
        const to = lengths.get(clip.media.id);
        if (!to) return;
        const earlier = clips.slice(0, index).map(value => value.media.id).reverse().find(id => ordered.some(range => range.mediaId === id));
        const at = ordered.findLastIndex(range => range.mediaId === earlier) + 1;
        ordered = [...ordered.slice(0, at), { mediaId: clip.media.id, from: 0, to, start: 0, label: clip.media.name || '' }, ...ordered.slice(at)];
    });
    let cursor = 0;
    const ranges = ordered.map(range => { const start = cursor; cursor += length(range); return { ...range, start }; });
    const all = clips.flatMap(clip => silent.includes(clip) ? [silentInput(clip)] : inputs.filter(input => input.mediaId === clip.media.id));
    const next = { ...plan, ranges, silentClips: silent.length };
    return validateBestCutPlan(next, all) ? { plan: next, inputs: all } : null;
}
