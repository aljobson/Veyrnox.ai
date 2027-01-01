import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { ANIMATIONS } from '../../../app/veyrnox/_lib/editorAnimation.mjs';
import { EFFECT_TYPES, TRANSITION_TYPES } from '../../../app/veyrnox/_lib/editorEffects.mjs';
import { BLENDS } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { TITLE_STYLES } from '../../../app/veyrnox/_lib/editorPresets.mjs';
import { TEXT_FONTS } from '../../../app/veyrnox/_lib/editorTextStyle.mjs';
import { captionsLook, captionTextEdit, treatAsCaptions, wordsDistribute } from '../src/lib/editorCaptionEdit';
import { removeAndClose } from '../src/lib/editorCloseGap';
import { uncoveredStretches, unseenClips } from '../src/lib/editorUnseen';
import { insertMediaAt } from '../src/lib/editorInsertMedia';
import { backgroundSet, blendSet, colourSet, cropSet, effectSet, filterSet, transitionSet } from '../src/lib/editorLookEdit';
import { maskShape, motionKeyAdd, motionKeysClear, motionPresetApply, parameterKeyAdd, transformEdit } from '../src/lib/editorMotionEdit';
import { editorPreviewPlan } from '../src/lib/editorPreviewPlan';
import { separateAudio } from '../src/lib/editorSeparateAudio';
import { freezeInsert, speedCurve, speedRate, speedReverse } from '../src/lib/editorSpeedEdit';
import { titlePresetInsert, typographyEdit } from '../src/lib/editorTextEdit';
import { dropItems } from '../src/lib/editorDragDrop';
import { SEQUENCE_MAX, fitToMedia, moveItems, trimInPlace, trimItem } from '../src/lib/editorTimeline';
import { addTrack, canRemoveTrack, clipAt, duplicateSelections, emptyTimeline, framesIn, groupSelections, moveClip, removeSelections, removeTrack,
    splitClip, timelineOf, type Selection, type Timeline } from '../src/lib/nativeEditorModel';

const RUNS = Number(process.env.RANDOM_EDIT_RUNS ?? 40), STEPS = 60, FIRST_SEED = Number(process.env.RANDOM_EDIT_SEED ?? 1);
const TOO_LARGE = /too large/i;
const PAST_THE_END = /^Clip timing/;

function randomFrom(seed: number) {
    let state = seed >>> 0;
    const next = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ state >>> 15, 1 | state); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
    const whole = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
    return { whole, between: (low: number, high: number) => low + next() * (high - low), pick: <T>(items: readonly T[]): T => items[whole(0, items.length - 1)], chance: (of: number) => next() < of };
}
type Random = ReturnType<typeof randomFrom>;

const media = (id: string, kind: string, frames: number, hasAudio: boolean) => ({ id, kind, name: id, frames, hasAudio, width: 1280, height: 720 });
const files = [media('film', 'video', 900, true), media('silent', 'video', 400, false), media('photo', 'image', 150, false), media('song', 'audio', 2400, true)];

function start(): Timeline {
    return files.reduce<Timeline>((timeline, file, index) => {
        const placed = insertMediaAt(timeline, file, index * 40, undefined, 'next');
        if ('error' in placed) throw new Error(placed.error);
        return placed.timeline;
    }, emptyTimeline());
}
function frozen<T>(value: T): T {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(frozen); }
    return value;
}
const everything = (timeline: Timeline): Selection[] => (['video', 'audio', 'text'] as const).flatMap(track => timeline[track].map(item => ({ track, id: item.id })));

type Edit = (timeline: Timeline, chosen: Selection, r: Random) => unknown;
const ripple = (r: Random) => r.pick(['none', 'lane', 'all'] as const);
const frameIn = (timeline: Timeline, chosen: Selection, r: Random) => { const clip = clipAt(timeline, chosen)!; return clip.start + r.whole(-2, clip.len + 2); };
const EDITS: Record<string, Edit> = {
    insert: (tl, _, r) => insertMediaAt(tl, r.pick(files), r.whole(0, framesIn(tl) + 60), undefined, r.pick(['refuse', 'next'] as const)),
    title: (tl, _, r) => titlePresetInsert(tl, r.pick(TITLE_STYLES).name, r.whole(0, framesIn(tl)), 'Hello there world'),
    split: (tl, c, r) => splitClip(tl, c, frameIn(tl, c, r)),
    removeAndClose: (tl, c, r) => removeAndClose(tl, r.chance(.3) && tl.video.length ? [c, { track: 'video', id: r.pick(tl.video).id }] : [c],
        { unseen: unseenClips(tl, Object.fromEntries(Object.keys(tl.media).map(id => [id, { width: 16, height: 9 }]))), waveforms: {} }),
    remove: (tl, c, r) => removeSelections(tl, [c], ripple(r)),
    duplicate: (tl, c, r) => duplicateSelections(tl, [c], r.chance(.3)),
    trim: (tl, c, r) => trimItem(tl, c, r.pick(['in', 'out'] as const), r.whole(-120, 120), r.chance(.5), r.whole(0, framesIn(tl)), ripple(r)),
    trimInPlace: (tl, c, r) => trimInPlace(tl, c, { in: r.whole(-40, 40), out: r.whole(-40, 40) }, ripple(r)),
    move: (tl, c, r) => moveItems(tl, [c], c, r.whole(-200, 200), r.pick([undefined, ...tl.tracks.map(track => track.id)]), r.chance(.5), r.whole(0, framesIn(tl))),
    drop: (tl, c, r) => dropItems(tl, [c], c, r.whole(-200, 200), r.whole(-1, tl.tracks.length + 1), r.chance(.5), r.whole(0, framesIn(tl))),
    reorder: (tl, c, r) => moveClip(tl, c, r.pick([-1, 1] as const)),
    group: (tl, _, r) => groupSelections(tl, everything(tl).filter(() => r.chance(.4)), r.chance(.6)),
    addTrack: (tl, _, r) => addTrack(tl, r.pick(['video', 'audio', 'text'] as const)),
    removeTrack: (tl, _, r) => { const track = r.pick(tl.tracks); return canRemoveTrack(tl, track.id) ? removeTrack(tl, track.id) : null; },
    trackState: (tl, _, r) => { const at = r.whole(0, tl.tracks.length - 1), key = r.pick(['muted', 'hidden', 'solo', 'locked'] as const); return { ...tl, tracks: tl.tracks.map((track, k) => k === at ? { ...track, [key]: r.chance(.3) } : track) }; },
    separateAudio: (tl, c) => separateAudio(tl, c),
    rate: (tl, c, r) => speedRate(tl, c, r.pick([.1, .25, .5, 1, 1.5, 2, 4, 8])),
    curve: (tl, c, r) => speedCurve(tl, c, [{ position: 0, rate: r.between(.2, 4) }, { position: .5, rate: r.between(.2, 4) }, { position: 1, rate: r.between(.2, 4) }]),
    reverse: (tl, c) => speedReverse(tl, c),
    freeze: (tl, c, r) => freezeInsert(tl, c, frameIn(tl, c, r)),
    transition: (tl, c, r) => transitionSet(tl, c.id, r.pick(TRANSITION_TYPES), r.whole(0, 60)),
    effect: (tl, c, r) => effectSet(tl, c.id, r.pick(EFFECT_TYPES), r.between(0, 1)),
    blend: (tl, c, r) => blendSet(tl, c.id, r.pick(BLENDS)),
    crop: (tl, c, r) => cropSet(tl, c.id, { x: r.between(-1, 2), y: r.between(-1, 2), width: r.between(0, 2), height: r.between(0, 2) }),
    colour: (tl, c, r) => colourSet(tl, c.id, r.pick(['exposure', 'temperature', 'tint', 'shadows', 'highlights'] as const), r.between(-1, 1), r.whole(-5, 90)),
    filter: (tl, c, r) => filterSet(tl, c.id, r.pick(['brightness', 'contrast', 'saturate'] as const), r.between(.5, 1.5), r.whole(-5, 90)),
    background: (tl, c, r) => backgroundSet(tl, c.id, { type: r.pick(['none', 'solid', 'blur', 'image', 'gradient', 'video'] as const) }),
    transform: (tl, c, r) => transformEdit(tl, c, frameIn(tl, c, r), r.pick(['scale', 'rotation', 'opacity'] as const), r.between(.1, 1)),
    motionKey: (tl, c, r) => motionKeyAdd(tl, c, frameIn(tl, c, r)),
    motionClear: (tl, c) => motionKeysClear(tl, c),
    motionPreset: (tl, c, r) => motionPresetApply(tl, c, r.pick(['pan-right', 'rise', 'arc', 'push-in'])),
    parameterKey: (tl, c, r) => parameterKeyAdd(tl, c, frameIn(tl, c, r)),
    mask: (tl, c, r) => maskShape(tl, c, r.pick(['none', 'circle', 'rounded', 'horizontal', 'vertical'])),
    font: (tl, c, r) => typographyEdit(tl, c, 'font' as never, r.pick(TEXT_FONTS)),
    italic: (tl, c, r) => typographyEdit(tl, c, 'italic', r.chance(.5)),
    caption: (tl, c) => treatAsCaptions(tl, [c.id]),
    captionText: (tl, c, r) => captionTextEdit(tl, c.id, r.pick(['One', 'Two words', 'A much longer line of words to fit'])),
    captionWords: (tl, c) => wordsDistribute(tl, c.id),
    captionLook: (tl, _, r) => captionsLook(tl, { color: r.pick(['#ffffff', '#ff0000']) } as never),
    animation: (tl, c, r) => { const set = (items: { id: string }[]) => items.map(item => item.id === c.id ? { ...item, animation: { in: r.pick(ANIMATIONS), out: r.pick(ANIMATIONS), duration: r.whole(1, 30) } } : item); return { ...tl, video: set(tl.video), text: set(tl.text) }; },
    fit: tl => fitToMedia(tl),
};

function timelineFrom(result: unknown): Timeline | null {
    if (!result || typeof result !== 'object') return null;
    if ('timeline' in result) return (result as { timeline: Timeline }).timeline;
    return 'tracks' in result ? result as Timeline : null;
}
/** What is wrong with the project after an edit, or null. A project over the size limit is refused by the save, not broken. */
function fault(before: Timeline, after: Timeline, r: Random): string | null {
    const invalid = validateSequence(after) as string | null;
    // The Editor refuses a change that runs past the longest project, with a message. It is not kept, so it breaks nothing.
    if (invalid && !TOO_LARGE.test(invalid) && !(framesIn(after) > SEQUENCE_MAX && PAST_THE_END.test(invalid))) return invalid;
    if (JSON.stringify(timelineOf(JSON.parse(JSON.stringify(after)))) !== JSON.stringify(timelineOf(after))) return 'changes when it is opened again';
    if (after.seq < before.seq) return 'reuses clip numbers';
    editorPreviewPlan(after, r.whole(0, Math.max(0, framesIn(after) - 1)));
    return null;
}

/** A delete that closes up leaves no more black in the film than there was, and sends nothing later. A locked clip keeps its place, and a freeze frame always gives its own row back the time it took. */
function leavesGap(before: Timeline, after: Timeline): boolean {
    const black = ({ tracks, video }: Timeline) => {
        const shown = video.filter(clip => tracks.some(track => track.id === clip.trackId && !track.hidden));
        return uncoveredStretches([{ from: 0, to: Math.max(0, ...shown.map(({ start, len }) => start + len)) }], shown.map(({ start, len }) => ({ from: start, to: start + len }))).reduce((sum, { from, to }) => sum + to - from, 0);
    };
    const held = before.video.some(clip => before.tracks.some(track => track.id === clip.trackId && track.locked) || clip.freezeFrame !== undefined && !clipAt(after, { track: 'video', id: clip.id }));
    return !held && black(after) > black(before) || everything(before).some(chosen => (clipAt(after, chosen)?.start ?? 0) > clipAt(before, chosen)!.start);
}

/** Other edits may leave clips over each other (a paste, a slowed clip); moving one never may. */
function landsOnAnother(timeline: Timeline, { track, id }: Selection): boolean {
    const clip = clipAt(timeline, { track, id })!;
    return timeline[track].some(other => other.id !== id && other.trackId === clip.trackId && other.start < clip.start + clip.len && clip.start < other.start + other.len);
}

function attack(seed: number, used: Map<string, number>): string[] {
    const r = randomFrom(seed), names = Object.keys(EDITS), trail: string[] = [];
    let timeline = frozen(start());
    for (let step = 0; step < STEPS; step += 1) {
        const choices = everything(timeline);
        if (!choices.length) timeline = frozen(start());
        const name = r.pick(names), chosen = r.pick(everything(timeline));
        trail.push(`${name}(${chosen.id})`);
        try {
            const next = timelineFrom(EDITS[name](timeline, chosen, r));
            if (!next || next === timeline) continue;
            const wrong = fault(timeline, next, r) ?? (['move', 'drop'].includes(name) && landsOnAnother(next, chosen) ? 'lands on another clip' : null)
                ?? (name === 'removeAndClose' && leavesGap(timeline, next) ? 'leaves a gap' : null);
            if (wrong) return [`seed ${seed} step ${step} ${name}: ${wrong} | ${trail.slice(-4).join(' ')}`];
            used.set(name, (used.get(name) ?? 0) + 1);
            if (!validateSequence(next)) timeline = frozen(next);
        } catch (error) { return [`seed ${seed} step ${step} ${name} threw: ${(error as Error).message} | ${trail.slice(-4).join(' ')}`]; }
    }
    return [];
}

test('random edits in any order never leave a project that cannot be saved, reopened or drawn', () => {
    const used = new Map<string, number>();
    const faults = Array.from({ length: RUNS }, (_, k) => attack(FIRST_SEED + k, used)).flat();
    if (process.env.RANDOM_EDIT_REPORT) console.info(JSON.stringify(Object.keys(EDITS).map(name => [name, used.get(name) ?? 0])));
    expect(faults).toEqual([]);
});
