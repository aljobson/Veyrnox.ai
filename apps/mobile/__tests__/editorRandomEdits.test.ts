import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { ANIMATIONS, evaluatedReveal, evaluatedTransform } from '../../../app/veyrnox/_lib/editorAnimation.mjs';
import { EFFECT_TYPES, TRANSITION_TYPES } from '../../../app/veyrnox/_lib/editorEffects.mjs';
import { BLENDS } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { TITLE_STYLES } from '../../../app/veyrnox/_lib/editorPresets.mjs';
import { timelineSize } from '../../../app/veyrnox/_lib/editorRender.mjs';
import { sequenceLayers } from '../../../app/veyrnox/_lib/editorSequenceRender.mjs';
import { sourceFrame } from '../../../app/veyrnox/_lib/editorSpeed.mjs';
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
    splitClip, timelineOf, type Clip, type Selection, type Timeline } from '../src/lib/nativeEditorModel';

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
const SHAPES = Object.fromEntries(files.map(({ id, width, height }) => [id, { width, height }]));
const everything = (timeline: Timeline): Selection[] => (['video', 'audio', 'text'] as const).flatMap(track => timeline[track].map(item => ({ track, id: item.id })));

type Edit = (timeline: Timeline, chosen: Selection, r: Random) => unknown;
const ripple = (r: Random) => r.pick(['none', 'lane', 'all'] as const);
const frameIn = (timeline: Timeline, chosen: Selection, r: Random) => { const clip = clipAt(timeline, chosen)!; return clip.start + r.whole(-2, clip.len + 2); };
const EDITS: Record<string, Edit> = {
    insert: (tl, _, r) => insertMediaAt(tl, r.pick(files), r.whole(0, framesIn(tl) + 60), undefined, r.pick(['refuse', 'next'] as const)),
    title: (tl, _, r) => titlePresetInsert(tl, r.pick(TITLE_STYLES).name, r.whole(0, framesIn(tl)), 'Hello there world'),
    split: (tl, c, r) => splitClip(tl, c, frameIn(tl, c, r)),
    removeAndClose: (tl, c, r) => {
        const targets = r.chance(.3) && tl.video.length ? [c, { track: 'video' as const, id: r.pick(tl.video).id }] : [c];
        let unsaved = false;
        const waveforms = tl.seq % 2 ? {} : Object.fromEntries(tl.video.map(({ id }) => [id, []])), accepts = (film: Timeline) => validateSequence(film) === null || !(unsaved = true);
        return { targets, timeline: removeAndClose(tl, targets, { unseen: unseenClips(tl, SHAPES), waveforms, accepts }), unsaved };
    },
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

const GRID = Array.from({ length: 13 }, (_, step) => .02 + .08 * step);
/** Whether a picture hides what lies behind this point of the frame: worked out point by point, not from the picture's edges. */
function hides({ clip, offset, alpha = 1, k: _k, time: _time, ...join }: any, x: number, y: number, canvas: { width: number; height: number }): boolean {
    const place = evaluatedTransform(clip, offset), reveal = evaluatedReveal(clip, offset), { width, height } = clip.crop ?? { width: 1, height: 1 };
    if (alpha < 1 || Object.keys(join).length || clip.behindSubject || place.opacity < 1 || reveal.width < 1 || reveal.height < 1) return false;
    if (clip.background && clip.background.type !== 'none') return true;
    if ((clip.mask ?? 'none') !== 'none' || (clip.blend ?? 'source-over') !== 'source-over' || clip.effect?.type === 'tiles' && clip.effect.intensity > 0) return false;
    const picture = { width: 1280 * width, height: 720 * height }, across = canvas.width / picture.width, down = canvas.height / picture.height;
    const scale = place.scale * (clip.fit === 'cover' ? Math.max(across, down) : Math.min(across, down)), turn = -place.rotation * Math.PI / 180;
    const right = (x - place.x) * canvas.width, below = (y - place.y) * canvas.height;
    return Math.abs(right * Math.cos(turn) - below * Math.sin(turn)) <= picture.width * scale / 2 && Math.abs(right * Math.sin(turn) + below * Math.cos(turn)) <= picture.height * scale / 2;
}
/** A clip that is marked as covered must not show anywhere, in any frame of the stretch. */
function marksASeenClip(timeline: Timeline, r: Random, used: Map<string, number>): boolean {
    const marked = Object.entries(unseenClips(timeline, SHAPES)).filter(([id]) => timeline.video.some(clip => clip.id === id && !timeline.tracks.find(track => track.id === clip.trackId)?.hidden));
    if (!marked.length) return false;
    const [id, stretches] = r.pick(marked), { from, to } = r.pick(stretches), canvas = timelineSize(timeline, 720);
    used.set('covered', (used.get('covered') ?? 0) + 1);
    return [from, to - 1, r.whole(from, to - 1), r.whole(from, to - 1), r.whole(from, to - 1)].some(frame => {
        const visuals = sequenceLayers(timeline, frame).visuals as any[], own = visuals.findIndex(({ clip }) => clip.id === id && frame >= clip.start && frame < clip.start + clip.len);
        return GRID.some(x => GRID.some(y => !visuals.slice(own + 1).some(visual => hides(visual, x, y, canvas))));
    });
}

type Span = { id: string; start: number; len: number; trackId?: string };
const until = ({ start, len }: Span) => start + len, touch = (a: Span, b: Span) => a.start < until(b) && b.start < until(a);
const shownIn = ({ tracks, video }: Timeline) => video.filter(clip => tracks.some(track => track.id === clip.trackId && !track.hidden));
const lastPicture = (timeline: Timeline) => Math.max(0, ...shownIn(timeline).map(until));
/** Whether two clips that play the same file at the same time play the same moment of it. Null when they do not meet. */
function inStep(a: Clip, b: Clip): boolean | null {
    const frames = [Math.max(a.start, b.start), Math.min(until(a), until(b)) - 1];
    return a.mediaId !== b.mediaId || frames[1] < frames[0] ? null : frames.every(frame => Math.abs(sourceFrame(a, frame - a.start) - sourceFrame(b, frame - b.start)) <= 1);
}
/** What a delete that closes up did wrong, or null. A locked clip keeps its place, and a freeze frame always gives its own row back the time it took. */
function closedBadly(before: Timeline, after: Timeline, { targets, unsaved }: { targets: readonly Selection[]; unsaved: boolean }): string | null {
    if (unsaved) return 'closes to a film that cannot be saved';
    const black = (timeline: Timeline) => uncoveredStretches([{ from: 0, to: lastPicture(timeline) }], shownIn(timeline).map(clip => ({ from: clip.start, to: until(clip) }))).reduce((sum, { from, to }) => sum + to - from, 0);
    const locked = (item: Span) => before.tracks.some(track => track.id === item.trackId && track.locked), picked = ({ id }: Span) => targets.some(target => target.id === id);
    const held = before.video.some(clip => locked(clip) || clip.freezeFrame !== undefined && picked(clip));
    if (!held && black(after) > black(before)) return 'leaves a gap';
    if (everything(before).some(chosen => (clipAt(after, chosen)?.start ?? 0) > clipAt(before, chosen)!.start)) return 'sends a clip later';
    if ((['video', 'audio'] as const).some(kind => before[kind].some(clip => !picked(clip) && !after[kind].some(({ id }) => id === clip.id)))) return 'loses a clip that was not picked';
    if ((['video', 'audio', 'text'] as const).some(kind => (after[kind] as Span[]).some((a, k) => (after[kind] as Span[]).slice(k + 1).some(b => {
        const [a0, b0] = [a, b].map(({ id }) => (before[kind] as Span[]).find(item => item.id === id));
        return a.trackId === b.trackId && touch(a, b) && a0 && b0 && !(a0.trackId === b0.trackId && touch(a0, b0));
    })))) return 'puts a clip on another one';
    const overDeleted = (words: Span) => before.video.some(clip => picked(clip) && touch(clip, words));
    if (before.text.some(words => !picked(words) && !words.behindSubject && !overDeleted(words) && !after.text.some(({ id }) => id === words.id))) return 'loses words that were not on the deleted clip';
    if (after.audio.some(sound => after.video.some(clip => { const [s0, c0] = [before.audio.find(({ id }) => id === sound.id), before.video.find(({ id }) => id === clip.id)];
        return s0 && c0 && !locked(s0) && !locked(c0) && inStep(s0, c0) === true && inStep(sound, clip) === false; }))) return 'puts a sound out of step with its picture';
    // A voice may finish what its captions say, and a sound that starts at the very end is not cut to nothing.
    const said = after.text.filter(text => text.caption && text.words?.length && text.wordsEstimated === false).map(until), film = lastPicture(after), last = lastPicture(before);
    const longer = after.audio.some(sound => { const was = before.audio.find(({ id }) => id === sound.id);
        return was && !locked(was) && film - sound.start >= 15 && until(sound) > Math.max(film + Math.max(0, until(was) - last), ...said.map(frame => frame + 15)); });
    return film > 0 && longer ? 'lets a sound run on over black' : null;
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
            const result = EDITS[name](timeline, chosen, r), next = timelineFrom(result);
            if (!next || next === timeline) continue;
            const wrong = fault(timeline, next, r) ?? (['move', 'drop'].includes(name) && landsOnAnother(next, chosen) ? 'lands on another clip' : null)
                ?? (name === 'removeAndClose' ? closedBadly(timeline, next, result as { targets: Selection[]; unsaved: boolean }) : null)
                ?? (marksASeenClip(next, r, used) ? 'marks a clip that can be seen' : null);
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
    if (process.env.RANDOM_EDIT_REPORT) console.info(JSON.stringify([...Object.keys(EDITS), 'covered'].map(name => [name, used.get(name) ?? 0])));
    expect(faults).toEqual([]);
});

test('a clip is marked as covered only while none of it can be seen, whatever the clips in front look like', () => {
    const LOOKS = ['transform', 'motionKey', 'motionPreset', 'animation', 'transition', 'crop', 'mask', 'blend', 'background', 'effect', 'parameterKey', 'rate', 'fit'];
    const clip = (id: string, mediaId: string, start: number, len: number, trackId: string) => ({ id, mediaId, start, len, in: 0, trackId, volume: 1, transition: 0 });
    const made = addTrack(start(), 'video'), rows = made.tracks.filter(track => track.kind === 'video').map(track => track.id);
    const stacked: Timeline = frozen({ ...made, seq: 9, audio: [], text: [], video: [clip('v1', 'film', 0, 200, rows[0]), clip('v2', 'photo', 200, 150, rows[0]), clip('v3', 'silent', 30, 150, rows[1]), clip('v4', 'film', 180, 140, rows[1])] });
    const used = new Map<string, number>(), wrong: string[] = [];
    for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS * 20; seed += 1) {
        const r = randomFrom(seed), trail: string[] = [];
        let timeline = stacked;
        for (let left = r.whole(0, 3); left > 0; left -= 1) {
            const name = r.pick(LOOKS), chosen = { track: 'video' as const, id: r.pick(['v2', 'v3', 'v4']) }, next = timelineFrom(EDITS[name](timeline, chosen, r));
            if (next && !validateSequence(next)) { timeline = next; trail.push(`${name}(${chosen.id})`); }
        }
        if (marksASeenClip(timeline, r, used)) wrong.push(`seed ${seed} ${trail.join(' ')}`);
    }
    expect(wrong).toEqual([]);
    expect(used.get('covered')).toBeGreaterThan(RUNS * 5);
});
