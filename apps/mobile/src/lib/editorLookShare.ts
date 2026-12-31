import { validateSequence } from '../../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { filterOn, type FilterPreset } from './editorFilterPresets';
import { lookRefusal, lookValues, type LookResult } from './editorLookEdit';
import type { Clip, Timeline } from './nativeEditorModel';

/** The colour of a clip, without its cut, sound, shape or motion. */
export type Look = Pick<Clip, 'filter' | 'colourAdjustment' | 'effect'>;
const LOOK_KEYS = ['filter', 'colourAdjustment', 'effect'] as const;

/** What the clip looks like at this frame, so a clip with colour keys copies the look on screen. */
export function lookOf(clip: Clip, offset = 0): Look {
    const animated = clip.parameterKeyframes?.length ? lookValues(clip, offset) : null;
    const look: Look = { filter: animated?.filter ?? clip.filter, colourAdjustment: animated?.colour ?? clip.colourAdjustment, effect: clip.effect };
    return structuredCopy(Object.fromEntries(LOOK_KEYS.flatMap(key => look[key] === undefined ? [] : [[key, look[key]]])) as Look);
}
const structuredCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Gives the look to every named video clip and replaces theirs, colour keys included. */
export const lookPaste = (tl: Timeline, ids: readonly string[], look: Look): LookResult => eachClip(tl, ids, clip => {
    const { filter: _f, colourAdjustment: _c, effect: _e, parameterKeyframes: _k, ...rest } = clip;
    return { ...rest, ...structuredCopy(look) } as Clip;
});
/** Puts one of the ready-made filters on a clip, and leaves its own exposure, temperature, blur and effect. */
export const filterPresetSet = (tl: Timeline, id: string, preset: FilterPreset, strength: number): LookResult =>
    eachClip(tl, [id], clip => filterOn(clip, preset, strength));

function eachClip(tl: Timeline, ids: readonly string[], change: (clip: Clip) => Clip): LookResult {
    const wanted = new Set(ids), targets = tl.video.filter(clip => wanted.has(clip.id));
    if (!targets.length) return { refused: 'invalid' };
    if (targets.some(clip => tl.tracks.some(track => track.id === clip.trackId && track.locked))) return { refused: targets.length > 1 ? 'lockedAll' : 'locked' };
    const video = tl.video.map(clip => wanted.has(clip.id) ? change(clip) : clip);
    const next = { ...tl, video }, problem = validateSequence(next) as string | null;
    return problem ? { refused: lookRefusal(problem) } : { timeline: next };
}
export const lookToAll = (tl: Timeline, sourceId: string, offset = 0): LookResult => {
    const source = tl.video.find(clip => clip.id === sourceId);
    return source ? lookPaste(tl, tl.video.filter(clip => clip.id !== sourceId).map(clip => clip.id), lookOf(source, offset)) : { refused: 'invalid' };
};
