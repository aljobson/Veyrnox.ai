import { FILTER_DEFAULTS, PARAMETER_BOUNDS } from '../../../../app/veyrnox/_lib/editorAnimation.mjs';
import { colourDefaults, curveValue, neutralColour } from '../../../../app/veyrnox/_lib/editorColour.mjs';
import { isObject, type ProjectDocument } from './editorBridge';
import { FILTERS, type FilterId, type FilterRecipe } from './editorFilterCatalogue';
import type { Colour } from './editorLookEdit';
import type { Clip } from './nativeEditorModel';

export type EditorFilter = { brightness: number; contrast: number; saturate: number; hue: number; blur: number };
export type FilterPreset = 'none' | FilterId;
type Curves = Colour['curves'];
/** What a filter puts on a clip. Exposure, temperature and the other Adjust sliders stay the person's own. */
type FilterLook = { filter: EditorFilter; curves: Curves };

const FILTER_KEYS = ['brightness', 'contrast', 'saturate', 'hue', 'blur'] as const;
const RECIPES = new Map<FilterPreset, FilterRecipe>([['none', {}], ...FILTERS.map(({ id, recipe }) => [id, recipe] as const)]);
export const FILTER_STRENGTH_STEP = .05;
const STRENGTH_STEPS = Math.round(1 / FILTER_STRENGTH_STEP);
const ROUNDING = 1e-6;
const POINTS = [['black', 0], ['low', .25], ['high', .75], ['white', 1]] as const;
// Four decimals hold every step of every filter, and keep the saved project small.
const short = (value: number) => Math.round(value * 1e4) / 1e4;

function editorFilterLook(id: FilterPreset, strength: number): FilterLook {
    // Whole percents, so 15% from the slider and 15% from the list of choices round to the same saved values.
    const amount = Math.round(100 * Math.max(0, Math.min(1, strength))) / 100, recipe = RECIPES.get(id) ?? {};
    const value = (key: 'brightness' | 'contrast' | 'saturate' | 'hue') => short(FILTER_DEFAULTS[key] + (recipe[key] ?? 0) * amount);
    const curve = (channel: number, plain: Curves[string]) => POINTS.some(([part]) => (recipe[part]?.[channel] ?? 0) * amount)
        ? POINTS.map(([part, x]) => ({ x, y: short(x + (recipe[part]?.[channel] ?? 0) * amount) })) : plain;
    const { master, red, green, blue } = colourDefaults().curves;
    return { filter: { brightness: value('brightness'), contrast: value('contrast'), saturate: value('saturate'), hue: value('hue'), blur: FILTER_DEFAULTS.blur },
        curves: { master, red: curve(0, red), green: curve(1, green), blue: curve(2, blue) } };
}
export const editorFilterPreset = (id: FilterPreset, strength: number): EditorFilter => editorFilterLook(id, strength).filter;

// Skin in daylight: every filter moves it somewhere of its own.
const SAMPLE = [['red', 196, .2126], ['green', 154, .7152], ['blue', 132, .0722]] as const;
/** A plain colour for a filter, for a card whose picture is still on its way. */
export function filterSwatch(id: FilterPreset): string {
    const { filter, curves } = editorFilterLook(id, 1);
    const toned = SAMPLE.map(([channel, value]) => (curveValue(curves[channel], value / 255) * filter.brightness - .5) * filter.contrast + .5);
    const grey = toned.reduce((sum, value, index) => sum + value * SAMPLE[index][2], 0);
    return `rgb(${toned.map(value => Math.round(255 * Math.max(0, Math.min(1, grey + (value - grey) * filter.saturate)))).join(', ')})`;
}

/** The clip with this filter over all of it. Its own blur, exposure, temperature and drawn curves stay, and so does what changes over time. */
export function filterOn(clip: Clip, id: FilterPreset, strength: number): Clip {
    const look = editorFilterLook(id, strength), { filter: old, colourAdjustment, parameterKeyframes, ...rest } = clip;
    const { blur: _blur, ...tone } = look.filter, filter = { ...tone, blur: old?.blur ?? FILTER_DEFAULTS.blur };
    const { curves, ...sliders } = colourAdjustment ?? colourDefaults(), colour = { ...sliders, curves: { ...look.curves, ...drawnCurves(curves) } };
    return { ...rest, ...(near(filter, FILTER_DEFAULTS as EditorFilter, FILTER_KEYS) ? {} : { filter }), ...(neutralColour(colour) ? {} : { colourAdjustment: colour }),
        ...(parameterKeyframes ? { parameterKeyframes: tonedKeys(parameterKeyframes, toneOf(old), look.filter) } : {}) } as Clip;
}

const TONE_KEYS = ['brightness', 'contrast', 'saturate', 'hue'] as const;
const near = (a: EditorFilter, b: EditorFilter, keys: readonly (keyof EditorFilter)[]) => keys.every(key => Math.abs(a[key] - b[key]) < ROUNDING);
const nearCurves = (a: Curves, b: Curves) => Object.keys(b).every(channel => a[channel]?.length === b[channel].length
    && b[channel].every((point, index) => Math.abs(point.x - a[channel][index].x) < ROUNDING && Math.abs(point.y - a[channel][index].y) < ROUNDING));
export type FilterChoice = { id: FilterPreset; strength: number };
const CHOICES: readonly (FilterChoice & FilterLook)[] = [...RECIPES.keys()].flatMap(id => Array.from({ length: id === 'none' ? 1 : STRENGTH_STEPS },
    (_, step) => { const strength = (STRENGTH_STEPS - step) / STRENGTH_STEPS; return { id, strength, ...editorFilterLook(id, strength) }; }));
const curveText = (points: Curves[string]) => points.map(({ x, y }) => `${short(x)},${short(y)}`).join(' ');
const FILTER_CURVES = new Map(['red', 'green', 'blue'].map(channel => [channel, new Set(CHOICES.map(({ curves }) => curveText(curves[channel])))]));
/** The curves the person drew: the ones that bend the picture and that no filter makes. */
const drawnCurves = (curves: Curves): Curves => Object.fromEntries(Object.entries(curves)
    .filter(([channel, points]) => points.some(({ x, y }) => x !== y) && !FILTER_CURVES.get(channel)?.has(curveText(points))));

type Keys = NonNullable<Clip['parameterKeyframes']>;
/** The part of a clip's look that its filter gave it. Adjust can leave one moment's values there, which are no filter's. */
const toneOf = (saved: Clip['filter']) => {
    const filter = { ...FILTER_DEFAULTS, ...saved } as EditorFilter;
    return CHOICES.some(choice => near(choice.filter, filter, TONE_KEYS)) ? filter : FILTER_DEFAULTS as EditorFilter;
};
/** A value that is the same at every moment becomes the filter's. One that changes, like a fade, keeps changing, moved as far as the filter moves it. */
function tonedKeys(keys: Keys, from: EditorFilter, to: EditorFilter): Keys {
    const steady = new Set(TONE_KEYS.filter(name => keys.every(key => key[name] === keys[0][name])));
    const moved = (name: (typeof TONE_KEYS)[number], value: number) => {
        if (steady.has(name)) return to[name];
        const [low, high] = PARAMETER_BOUNDS[name], next = name === 'hue' ? value - from.hue + to.hue : value * to[name] / (from[name] || 1);
        return short(Math.max(low, Math.min(high, next)));
    };
    return keys.map(key => ({ ...key, ...Object.fromEntries(TONE_KEYS.map(name => [name, moved(name, Number(key[name]))])) }));
}

/** The filter and strength a clip's picture came from, or null for a picture made another way. `last` settles a strength of zero, which looks like none. */
export function filterChoice(clip: Pick<Clip, 'filter' | 'colourAdjustment'> | null | undefined, last?: FilterChoice): FilterChoice | null {
    const picture = { ...FILTER_DEFAULTS, ...clip?.filter } as EditorFilter, curves = clip?.colourAdjustment?.curves ?? colourDefaults().curves, drawn = drawnCurves(curves);
    const found = [...(last ? [{ ...last, ...editorFilterLook(last.id, last.strength) }] : []), ...CHOICES]
        .find(choice => near(choice.filter, picture, TONE_KEYS) && nearCurves(curves, { ...choice.curves, ...drawn }));
    return found ? { id: found.id, strength: found.strength } : null;
}

// Until December 2026 the presets saved brightness counted from 0, where 1 is normal, so the clip exported black.
const BLACK_PRESETS = (['none', 'natural', 'warm', 'crisp', 'mono'] as const).flatMap(id => Array.from({ length: STRENGTH_STEPS + 1 }, (_, step) => {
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
