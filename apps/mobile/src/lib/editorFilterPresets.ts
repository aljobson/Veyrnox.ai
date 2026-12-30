import { FILTER_DEFAULTS } from '../../../../app/veyrnox/_lib/editorAnimation.mjs';
import { isObject, type ProjectDocument } from './editorBridge';

export type EditorFilter = { brightness: number; contrast: number; saturate: number; hue: number; blur: number };
export type FilterPreset = 'none' | 'natural' | 'warm' | 'crisp' | 'mono';

const FILTER_KEYS = ['brightness', 'contrast', 'saturate', 'hue', 'blur'] as const;
/** How far each preset moves the picture from its normal look at full strength. */
const PRESET_CHANGES: Readonly<Record<FilterPreset, Partial<EditorFilter>>> = {
    none: {},
    natural: { brightness: .03, contrast: .08, saturate: .08 },
    warm: { brightness: .04, contrast: .1, saturate: .18, hue: 8 },
    crisp: { brightness: .02, contrast: .22, saturate: .08, hue: -3 },
    mono: { contrast: .16, saturate: -1 },
};
export const FILTER_STRENGTH_STEP = .05;
const STRENGTH_STEPS = Math.round(1 / FILTER_STRENGTH_STEP);
const ROUNDING = 1e-6;

export function editorFilterPreset(id: FilterPreset, strength: number): EditorFilter {
    const amount = Math.max(0, Math.min(1, strength)), change = PRESET_CHANGES[id];
    const value = (key: keyof EditorFilter) => FILTER_DEFAULTS[key] + (change[key] ?? 0) * amount;
    return { brightness: value('brightness'), contrast: value('contrast'), saturate: value('saturate'), hue: value('hue'), blur: value('blur') };
}

const near = (a: EditorFilter, b: EditorFilter) => FILTER_KEYS.every(key => Math.abs(a[key] - b[key]) < ROUNDING);
const CHOICES = (Object.keys(PRESET_CHANGES) as FilterPreset[]).flatMap(id => Array.from({ length: id === 'none' ? 1 : STRENGTH_STEPS },
    (_, step) => ({ id, strength: 1 - step / STRENGTH_STEPS })));
export type FilterChoice = { id: FilterPreset; strength: number };
/** The preset and strength a clip's picture came from, or null for a picture made another way. `last` settles a strength of zero, which looks like none. */
export function filterChoice(filter: Partial<EditorFilter> | undefined, last?: FilterChoice): FilterChoice | null {
    const picture = { ...FILTER_DEFAULTS, ...filter } as EditorFilter;
    return [...(last ? [last] : []), ...CHOICES].find(choice => near(editorFilterPreset(choice.id, choice.strength), picture)) ?? null;
}

// Until December 2026 the presets saved brightness counted from 0, where 1 is normal, so the clip exported black.
const BLACK_PRESETS = (Object.keys(PRESET_CHANGES) as FilterPreset[]).flatMap(id => Array.from({ length: STRENGTH_STEPS + 1 }, (_, step) => {
    const fixed = editorFilterPreset(id, step / STRENGTH_STEPS);
    return { saved: { ...fixed, brightness: fixed.brightness - FILTER_DEFAULTS.brightness }, fixed };
}));
const fixedLook = (look: unknown): EditorFilter | undefined => isObject(look)
    ? BLACK_PRESETS.find(({ saved }) => FILTER_KEYS.every(key => Math.abs(Number(look[key]) - saved[key]) < ROUNDING))?.fixed : undefined;

// A picture key copies the clip's look when it is added, so it can hold the same black values.
function repairedClip(clip: unknown): unknown {
    if (!isObject(clip)) return clip;
    const filter = fixedLook(clip.filter), keys: unknown[] = Array.isArray(clip.parameterKeyframes) ? clip.parameterKeyframes : [];
    const badKeys = keys.some(key => fixedLook(key));
    if (!filter && !badKeys) return clip;
    return { ...clip, ...(filter ? { filter } : {}), ...(badKeys ? { parameterKeyframes: keys.map(key => ({ ...key as object, ...fixedLook(key) })) } : {}) };
}

/** Gives a clip saved by the old presets its picture back. Anything else comes back as the same object. */
export function repairPresetBrightness(document: ProjectDocument): ProjectDocument {
    const timeline = document.timeline;
    if (!isObject(timeline) || !Array.isArray(timeline.video)) return document;
    const video = timeline.video.map(repairedClip);
    return video.some((clip, index) => clip !== (timeline.video as unknown[])[index]) ? { ...document, timeline: { ...timeline, video } } : document;
}
