import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { ANIMATIONS, evaluatedReveal, evaluatedTransform } from '../../../app/veyrnox/_lib/editorAnimation.mjs';
import { EFFECT_TYPES, TRANSITION_TYPES } from '../../../app/veyrnox/_lib/editorEffects.mjs';
import { BLENDS } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { TITLE_STYLES } from '../../../app/veyrnox/_lib/editorPresets.mjs';
import { timelineSize } from '../../../app/veyrnox/_lib/editorRender.mjs';
import { sequenceTransitionAfter } from '../../../app/veyrnox/_lib/editorSequence.mjs';
import { sequenceLayers } from '../../../app/veyrnox/_lib/editorSequenceRender.mjs';
import { trackAudible } from '../../../app/veyrnox/_lib/editorSelection.mjs';
import { SPEED_PRESETS, sourceFrame } from '../../../app/veyrnox/_lib/editorSpeed.mjs';
import { TEXT_FONTS } from '../../../app/veyrnox/_lib/editorTextStyle.mjs';
import { captionsLook, captionTextEdit, treatAsCaptions, wordsDistribute } from '../src/lib/editorCaptionEdit';
import { deletedWith, removeAndClose } from '../src/lib/editorCloseGap';
import { uncoveredStretches } from '../../../app/veyrnox/_lib/editorSpans.mjs';
import { unseenClips } from '../src/lib/editorUnseen';
import { insertMediaAt } from '../src/lib/editorInsertMedia';
import { backgroundSet, blendSet, colourSet, cropSet, effectSet, filterSet, transitionSet } from '../src/lib/editorLookEdit';
import { maskShape, motionKeyAdd, motionKeysClear, motionPresetApply, parameterKeyAdd, transformEdit } from '../src/lib/editorMotionEdit';
import { originalAudioMedia } from '../src/lib/editorOriginalAudio';
import { editorPreviewPlan } from '../src/lib/editorPreviewPlan';
import { separateAudio } from '../src/lib/editorSeparateAudio';
import { freezeInsert, speedCurve, speedRate, speedReverse, type SpeedResult } from '../src/lib/editorSpeedEdit';
import { speedFilm } from '../../../app/veyrnox/_lib/editorSpeedFilm.mjs';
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
const sounds = [media('song', 'audio', 2400, true), media('effect', 'audio', 50, true), media('spoken', 'audio', 260, true), { ...media('take', 'audio', 120, true), name: 'Voiceover 09:41' },
    originalAudioMedia('soft-keys', 'own-music'), originalAudioMedia('glass-shimmer', 'own-effect')];

const shots = Array.from({ length: 9 }, (_, k) => media(`shot${k}`, 'video', 900, true));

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
const SHAPES = Object.fromEntries([...files, ...shots].map(({ id, width, height }) => [id, { width, height }]));
const everything = (timeline: Timeline): Selection[] => (['video', 'audio', 'text'] as const).flatMap(track => timeline[track].map(item => ({ track, id: item.id })));

type Edit = (timeline: Timeline, chosen: Selection, r: Random) => unknown;
const ripple = (r: Random) => r.pick(['none', 'lane', 'all'] as const);
const frameIn = (timeline: Timeline, chosen: Selection, r: Random) => { const clip = clipAt(timeline, chosen)!; return clip.start + r.whole(-2, clip.len + 2); };
/** Titles and sounds are often put where a clip begins. */
const placeFor = (timeline: Timeline, chosen: Selection, r: Random) => r.chance(.5) ? clipAt(timeline, chosen)!.start : r.whole(0, framesIn(timeline));
const SILENCE: number[] = [], TALK = [1], NOT_HEARD_YET = null;
const heard = (tl: Timeline): Record<string, number[]> => { const waves = [NOT_HEARD_YET, SILENCE, TALK][tl.seq % 3]; return waves ? Object.fromEntries([...tl.video, ...tl.audio].map(({ id }) => [id, waves])) : {}; };
function atSpeed(tl: Timeline, c: Selection, alone: SpeedResult) {
    const inAdvancedView = tl.seq % 5 === 0;
    if (c.track !== 'video' || 'refused' in alone || inAdvancedView) return alone;
    const problems: string[] = [], accepts = (film: Timeline) => { const problem = validateSequence(film) as string | null; if (problem) problems.push(problem); return !problem; };
    return { timeline: speedFilm(tl, alone.timeline, c.id, { unseen: unseenClips(tl, SHAPES), waveforms: heard(tl), accepts }), alone: alone.timeline, problems };
}
const EDITS: Record<string, Edit> = {
    insert: (tl, _, r) => insertMediaAt(tl, r.pick(files), r.whole(0, framesIn(tl) + 60), undefined, r.pick(['refuse', 'next'] as const)),
    title: (tl, c, r) => titlePresetInsert(tl, r.pick(TITLE_STYLES).name, placeFor(tl, c, r), 'Hello there world'),
    split: (tl, c, r) => splitClip(tl, c, frameIn(tl, c, r)),
    removeAndClose: (tl, c, r) => {
        const targets = r.chance(.3) && tl.video.length ? [c, { track: 'video' as const, id: r.pick(tl.video).id }] : [c];
        let unsaved = false;
        const accepts = (film: Timeline) => validateSequence(film) === null || !(unsaved = true);
        return { targets: deletedWith(tl, targets), timeline: removeAndClose(tl, targets, { unseen: unseenClips(tl, SHAPES), waveforms: heard(tl), accepts }), unsaved };
    },
    insertSound: (tl, c, r) => insertMediaAt(tl, r.pick(sounds), placeFor(tl, c, r), undefined, 'next'),
    // Captions made from one clip: they lie on it, and their words have real times.
    speech: (tl, c, r) => { const clip = clipAt(tl, c)!, len = Math.min(40, clip.len), at = clip.start + r.whole(0, clip.len - len), row = tl.tracks.find(track => track.kind === 'text' && !track.locked);
        return row && c.track !== 'text' && !tl.text.some(text => text.trackId === row.id && text.start < at + len && at < text.start + text.len)
            ? { ...tl, seq: tl.seq + 1, text: [...tl.text, { id: `t${tl.seq + 1}`, text: 'Spoken', start: at, len, x: .5, y: .8, size: 5, trackId: row.id, caption: true, words: [{ text: 'Spoken', start: 0, len }], wordsEstimated: false }] } : null; },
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
    rate: (tl, c, r) => atSpeed(tl, c, speedRate(tl, c, r.pick([.1, .25, .5, 1, 1.5, 2, 4, 8]))),
    curve: (tl, c, r) => atSpeed(tl, c, speedCurve(tl, c, [{ position: 0, rate: r.between(.2, 4) }, { position: .5, rate: r.between(.2, 4) }, { position: 1, rate: r.between(.2, 4) }])),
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
type Pair = { kind: Selection['track']; was: Clip; now: Clip };
const KINDS = ['video', 'audio', 'text'] as const;
const within = (inner: Span, outer: Span) => touch(inner, outer) && inner.start >= outer.start && until(inner) <= until(outer);
const together = (a: Span, b: Span) => Math.max(0, Math.min(until(a), until(b)) - Math.max(a.start, b.start));
const black = (timeline: Timeline) => uncoveredStretches([{ from: 0, to: lastPicture(timeline) }], shownIn(timeline).map(clip => ({ from: clip.start, to: until(clip) }))).reduce((sum, { from, to }) => sum + to - from, 0);
function listen(film: Timeline) {
    const voice = ({ mediaId }: Clip) => mediaId === 'take' || film.media[mediaId!].kind === 'video', again = (sound: Clip) => film.audio.filter(other => other.id !== sound.id && other.mediaId === sound.mediaId);
    return { voice, hasPicture: (sound: Clip) => film.video.some(clip => inStep(sound, clip) === true),
        // One of the Editor's own, or short and heard more than once from the same point. One that lies across a cut belongs to the cut, and may play over anything.
        effect: (sound: Clip) => sound.mediaId === 'own-effect' || sound.len <= 60 && !voice(sound) && again(sound).length > 0 && again(sound).every(other => other.len <= 60 && sourceFrame(other, 0) === sourceFrame(sound, 0)),
        // Half a second, or as long as the join after its picture takes.
        leeway: (sound: Clip) => Math.max(15, ...film.video.filter(clip => inStep(sound, clip) === true).map(clip => 1 + sequenceTransitionAfter(film, clip))) };
}
function partedBadly(before: Timeline, pairs: readonly Pair[], said: readonly (readonly [Pair, Pair])[], mayMeet = (_a: Pair, _b: Pair) => false): string | null {
    const { effect, leeway } = listen(before), of = (kind: Selection['track']) => pairs.filter(pair => pair.kind === kind), sounds = of('audio');
    if (sounds.some(({ was: s0, now: s1 }) => of('video').some(({ was: c0, now: c1 }) => inStep(s0, c0) === true && inStep(s1, c1) === false))) return 'puts a sound out of step with its picture';
    // Words that a recording says stay where it says them.
    if (said.some(([sound, words]) => sound.now.start > 0 && words.was.start - sound.was.start !== words.now.start - sound.now.start)) return 'parts a recording and its captions';
    const songs = ['song', 'own-music'], lasts = ({ start, len }: Clip, other: Clip) => other.start < start + len && until(other) >= start + len && (until(other) === start + len || !songs.includes(other.mediaId!) || other.start <= start + len / 2);
    const beforePlayingOn = (a: Pair, b: Pair) => a.now.len > a.was.len && lasts(a.was, b.was) ? { ...a.now, len: a.was.len } : a.now;
    const heardSounds = sounds.filter(({ was }) => !effect(was)), more = (a: Pair, b: Pair) => together(beforePlayingOn(a, b), beforePlayingOn(b, a)) - together(a.was, b.was);
    const moreWithOtherPieces = (a: Pair, { was }: Pair) => heardSounds.filter(other => other.was.id !== a.was.id && other.was.mediaId === was.mediaId).reduce((sum, other) => sum + more(a, other), 0);
    if (heardSounds.some((a, k) => heardSounds.slice(k + 1).some(b => !mayMeet(a, b) && Math.min(more(a, b), moreWithOtherPieces(a, b), moreWithOtherPieces(b, a)) >= Math.max(leeway(a.was), leeway(b.was))))) return 'plays two sounds at once';
    if ((['video', 'text'] as const).some(kind => of(kind).some((a, k, all) => all.slice(k + 1).some(b => a.now.trackId === b.now.trackId && touch(a.now, b.now) && !(touch(a.was, b.was) && a.was.trackId === b.was.trackId) && !mayMeet(a, b))))) return 'puts a clip on another one';
    return null;
}
/** What a delete did wrong, or null: either only the picked clips went, or the film closed up and nothing else came to harm. */
function deletedBadly(before: Timeline, after: Timeline, { targets, unsaved }: { targets: readonly Selection[]; unsaved: boolean }): string | null {
    if (unsaved) return 'closes to a film that cannot be saved';
    const picked = ({ id }: Span) => targets.some(target => target.id === id), pairs = KINDS.flatMap(kind => (before[kind] as Clip[]).filter(item => !picked(item)).map(was => ({ kind, was, now: (after[kind] as Clip[]).find(({ id }) => id === was.id) })));
    const kept = pairs.filter((pair): pair is typeof pair & { now: Clip } => !!pair.now), of = (kind: Selection['track']) => kept.filter(pair => pair.kind === kind), sounds = of('audio'), pictures = of('video');
    const gone = before.video.filter(picked), seen = shownIn(before), seenGone = gone.filter(clip => seen.includes(clip)), freezes = gone.some(clip => clip.freezeFrame !== undefined), rowOf = (item: Span) => before.tracks.findIndex(({ id }) => id === item.trackId), isLocked = (item: Span) => !!before.tracks[rowOf(item)]?.locked;
    const { voice, effect, leeway, hasPicture: inStepBefore } = listen(before);
    const off = (sound: Clip) => uncoveredStretches([{ from: sound.start, to: until(sound) }], seenGone.map(({ start, len }) => ({ from: start, to: start + len }))).reduce((sum, { from, to }) => sum + to - from, 0);
    // Nothing else lies on the picture that goes, except a song that plays across it or an effect on a cut: then no black may be left.
    const song = ({ mediaId, len }: Clip) => mediaId === 'own-music' || mediaId === 'song' && len < 1000 && !before.text.some(({ words }) => words);
    const clear = (clip: Clip) => !pictures.some(({ was }) => touch(was, clip)) && sounds.every(({ was }) => !touch(was, clip) || effect(was) && off(was) >= was.len / 4 || song(was) && !inStepBefore(was) && was.in === 0 && !was.reverse && (was.rate ?? 1) === 1 && !was.speedCurve
        && off(was) >= 15 && sounds.filter(({ was }) => !effect(was)).length === 1);
    if (!freezes && seenGone.length && seenGone.every(clear) && shownIn(before).some(clip => !picked(clip)) && !pairs.some(({ was }) => isLocked(was)) && black(after) > black(before)) return 'leaves a gap where nothing is left';
    const moved = kept.some(({ was, now }) => was.start !== now.start || was.len !== now.len);
    if (pairs.length !== kept.length && !moved && !gone.length) return 'loses something with a sound or a title';
    if (pairs.some(({ kind, now }) => kind !== 'text' && !now)) return 'loses a clip that was not picked';
    if (pairs.some(({ was, now }) => !now && !gone.some(clip => touch(clip, was)))) return 'loses words that were not on the deleted clip';
    if (kept.some(({ was, now }) => now.start > was.start || now.trackId !== was.trackId)) return 'sends a clip later or to another row';
    if (kept.some(({ was, now }) => isLocked(was) && (was.start !== now.start || was.len !== now.len) && !(freezes && gone.some(clip => clip.trackId === was.trackId)))) return 'moves something on a locked row';
    // Something that was left on the last clip keeps its time. If nothing was, the film ends there, and so does the music.
    // A sound that already ran two seconds past the film was never cut to fit it, so it may run on for longer.
    const words = (timeline: Timeline) => Math.max(0, ...timeline.text.map(until)), film = Math.max(lastPicture(after), words(after)), lastLeft = Math.max(0, ...shownIn(before).filter(clip => !picked(clip)).map(until), ...of('text').map(({ was }) => until(was)));
    const last = seenGone.every(clear) && !sounds.some(({ was }) => until(was) > lastLeft && !['song', 'own-music'].includes(was.mediaId!)) ? Math.max(lastPicture(before), words(before)) : lastLeft;
    const isCut = (sound: Clip) => !before.audio.some(other => other.id !== sound.id && other.mediaId === sound.mediaId && other.start >= until(sound)) && (sound.mediaId === 'own-music' || sound.mediaId === 'song' && !sound.reverse && 2400 - sourceFrame(sound, sound.len - 1) > sourceFrame(sound, sound.len - 1) - sourceFrame(sound, 0) + 15
        && !before.text.some(said => !!said.words && said.start >= sound.start && until(said) <= until(sound))); // That one may be the voice.
    if (film > 0 && moved && sounds.some(({ was, now }) => (isCut(was) && !isLocked(was) || !freezes && gone.some(clip => touch(clip, was))) && now.start < film && !sounds.some(({ was: other, now: still }) => other.id !== was.id && (until(other) > lastLeft || !isCut(other) && until(still) > film)) && until(was) - Math.max(lastPicture(before), words(before)) < 60 && until(now) - film - Math.max(0, until(was) - last) >= leeway(was))) return 'lets a sound run on over black';
    if (freezes) return null;
    if (pictures.some(({ was, now }) => now.len !== was.len && (before.media[was.mediaId!].kind !== 'image' || !!was.semanticMask || !seenGone.some(clip => touch(clip, was) && rowOf(was) > rowOf(clip))))) return 'cuts a picture';
    if (sounds.some(({ was, now }) => now.len < was.len && now.start > 0 && (voice(was) || inStepBefore(was) || until(was) - was.start <= 0 || was.mediaId !== 'own-music' && (before.media[was.mediaId!].frames ?? 0) - 1 - sourceFrame(was, was.len - 1) < 15 && !was.reverse))) return 'cuts a sound that has to stay whole';
    if (sounds.some(({ was, now }) => now.start === 0 && was.len - now.len >= leeway(was) && (voice(was) || inStepBefore(was)))) return 'cuts a voice at the start of the film';
    const saidBy = (sound: Pair) => of('text').filter(({ was }) => within(was, sound.was) && !gone.some(clip => touch(clip, was))).map(words => [sound, words] as const);
    return partedBadly(before, kept, sounds.filter(({ was }) => voice(was)).flatMap(saidBy));
}

function spedBadly(before: Timeline, after: Timeline, { id, alone, problems }: { id: string; alone: Timeline; problems: readonly string[] }): string | null {
    const broken = problems.find(problem => !PAST_THE_END.test(problem) && !TOO_LARGE.test(problem) && !validateSequence(alone));
    if (broken) return `makes a film that cannot be saved: ${broken}`;
    const pairs = KINDS.flatMap(kind => (before[kind] as Clip[]).map(was => ({ kind, was, now: (after[kind] as Clip[]).find(item => item.id === was.id)! })));
    if (pairs.some(({ was, now }) => !now || now.trackId !== was.trackId) || everything(after).length !== pairs.length) return 'loses something or sends it to another row';
    const { was: clip, now: sped } = pairs.find(({ was }) => was.id === id)!, others = pairs.filter(({ was }) => was.id !== id), of = (kind: Selection['track']) => others.filter(pair => pair.kind === kind), pictures = of('video'), sounds = of('audio');
    const rowOf = (item: Span) => before.tracks.findIndex(track => track.id === item.trackId), isLocked = (item: Span) => !!before.tracks[rowOf(item)]?.locked, still = ({ mediaId, semanticMask }: Clip) => before.media[mediaId!].kind === 'image' && !semanticMask;
    const { voice, effect, hasPicture } = listen(before), seen = shownIn(before), join = until(clip), by = sped.len - clip.len, same = ({ was, now }: Pair) => was.start === now.start && was.len === now.len;
    if (JSON.stringify(sped) !== JSON.stringify(clipAt(alone, { track: 'video', id }))) return 'changes the clip in another way';
    if (!seen.includes(clip) && !others.every(same)) return 'moves the film with a clip that is not in it';
    const song = (sound: Clip) => ['own-music', 'song'].includes(sound.mediaId!) && sound.in === 0 && !sound.reverse && (sound.rate ?? 1) === 1 && !sound.speedCurve?.length && sound.start + 15 < clip.start && until(sound) > join + 15
        && (sound.mediaId === 'own-music' || sound.len < 1000 && !before.text.some(({ words }) => words));
    const canMove = seen.includes(clip) && by && !pairs.some(({ was }) => isLocked(was)) && sounds.every(({ was }) => effect(was) || song(was)) && sounds.filter(({ was }) => !effect(was)).length < 2 && framesIn(before) + Math.max(0, by) <= SEQUENCE_MAX;
    const beside = pictures.filter(({ was }) => touch(was, clip)), nothingInTheWay = canMove && !beside.length;
    const next = pictures.find(({ was }) => was.start === join && was.trackId === clip.trackId);
    // Clips on two rows by turns: the next one begins behind this one, where nothing else played for half a second.
    const nextBehind = beside.filter(({ was }) => was.start > clip.start && until(was) > join), nothingElse = nextBehind.length === 1 ? uncoveredStretches([{ from: clip.start, to: nextBehind[0].was.start }], beside.map(({ was }) => ({ from: was.start, to: until(was) }))).pop() : undefined;
    const byTurns = canMove && beside.every(({ was }) => seen.includes(was) && !still(was) && rowOf(was) < rowOf(clip)) && !!nothingElse && nothingElse.to === nextBehind[0].was.start && nothingElse.to - nothingElse.from >= 15;
    if (byTurns && by > 0 && nextBehind[0].now.start - nextBehind[0].was.start !== by) return 'covers more of the next clip';
    if (byTurns && black(after) > black(before)) return 'leaves a gap between clips on two rows';
    if (nothingInTheWay && next && next.now.start !== until(sped)) return 'parts the clip from the next one';
    if (nothingInTheWay && black(after) > black(before)) return 'leaves a gap';
    if (others.every(same)) return null;
    if (black(after) > Math.max(black(before), black(alone))) return 'leaves more black than the clip alone';
    if (others.some(pair => isLocked(pair.was) && !same(pair))) return 'moves something on a locked row';
    if (others.some(({ was, now }) => was.start >= join && (now.start - was.start) * by < 0)) return 'sends something later the wrong way';
    if (pictures.some(({ was, now }) => now.len !== was.len && !(still(was) && rowOf(was) !== rowOf(clip)))) return 'cuts or stretches a picture';
    const beginsLater = ({ start, len }: Span) => start >= join || start > clip.start && join - start < Math.min(15, len / 2);
    // A still picture beside another clip gives up the moment that it began early.
    const givesUp = ({ kind, was }: Pair) => kind === 'video' && still(was) && beside.some(({ was: other }) => !still(other) && rowOf(other) >= rowOf(clip)) ? 15 : 1;
    if (others.some(pair => pair.kind !== 'audio' && beginsLater(pair.was) && Math.abs(pair.now.len - pair.was.len) >= givesUp(pair))) return 'cuts or stretches something later';
    if (by > 0 && !clip.speedCurve?.length && !sped.speedCurve?.length && others.some(({ kind, was, now }) => kind !== 'audio' && now.len < was.len)) return 'shows something for less time with a slower clip';
    const startOfMovement = ({ keyframes }: Clip) => keyframes?.length ? keyframes[0].frame : 0;
    if (others.some(({ was, now }) => startOfMovement(was) >= 0 && startOfMovement(now) < 0)) return 'begins a movement before the picture';
    const voices = sounds.filter(({ was }) => voice(was));
    if (voices.some((a, k) => voices.slice(k + 1).some(b => together(a.now, b.now) - together(a.was, b.was) >= 15))) return 'lets two voices speak at once';
    if (sounds.some(({ was, now }) => now.len !== was.len && (voice(was) || hasPicture(was) || effect(was) || (now.len - was.len) * by < 0 || now.start !== was.start && now.in !== was.in
        || was.mediaId !== 'own-music' && !was.reverse && (before.media[was.mediaId!].frames ?? 0) - 1 - sourceFrame(was, was.len - 1) < 15))) return 'cuts or stretches a sound that has to stay as it is';
    const isBehindClip = (under: Clip) => rowOf(under) < rowOf(clip) || rowOf(under) === rowOf(clip) && before.video.indexOf(under) < before.video.indexOf(clip);
    const coversWhatClipHid = (over: Pair, under: Pair) => {
        const from = Math.max(over.now.start, under.now.start), to = Math.min(until(over.now), until(under.now)), ago = under.was.start - under.now.start;
        return still(over.was) && touch(over.was, clip) && isBehindClip(under.was) && (from >= sped.start && to - until(sped) <= Math.max(0, until(over.was) - join) || from + ago >= clip.start && to + ago <= join);
    };
    const isCaption = ({ was }: Pair) => !!(was as { caption?: boolean }).caption, goesWithItsSound = (words: Pair) => isCaption(words) && words.was.len === words.now.len && sounds.some(({ was, now }) => !effect(was) && within(words.was, was) && words.was.start - was.start === words.now.start - now.start);
    const goesWithClipBehind = ({ was }: Pair) => pictures.some(({ was: other }) => rowOf(other) < rowOf(clip) && !still(other) && together(other, was) >= Math.min(15, together(clip, was)) && touch(other, was));
    const isMoment = (a: Pair, b: Pair) => [a, b].some(({ was }) => still(was)) && together(a.now, b.now) < 15;
    const isOneFrame = (a: Pair, b: Pair) => together(a.now, b.now) < 2, goesWithPictureOverMusic = ({ was, now }: Pair, { was: music }: Pair) => hasPicture(was) && was.start !== now.start && !voice(music) && !hasPicture(music);
    const bySeparateClips = (a: Pair, b: Pair) => pairs.some(p => p.kind === 'video' && pairs.some(q => q.kind === 'video' && within(a.was, p.was) && within(b.was, q.was) && !within(a.was, q.was) && !within(b.was, p.was) && touch(p.now, q.now)));
    const mayMeet = (a: Pair, b: Pair) => [a, b].every(pair => pair.kind === 'text' && !isCaption(pair)) ? together(a.now, b.now) < 15 : [a, b].every(isCaption) && bySeparateClips(a, b) ? true : a.kind === 'audio' ? goesWithPictureOverMusic(a, b) || goesWithPictureOverMusic(b, a) : [a, b].every(({ kind, was }) => kind === 'text' || still(was) && touch(was, clip)) && (isOneFrame(a, b) || a.kind === 'video' && isMoment(a, b) || goesWithItsSound(a) || goesWithItsSound(b) || goesWithClipBehind(a) !== goesWithClipBehind(b));
    const isAbove = (over: Clip, under: Clip) => rowOf(over) > rowOf(under) || rowOf(over) === rowOf(under) && seen.findIndex(({ id }) => id === over.id) > seen.findIndex(({ id }) => id === under.id);
    // A still picture in front of the clip may be as small as a logo.
    const hiding = (film: Timeline, under: Clip, but?: string) => shownIn(film).filter(over => over.id !== but && !(still(over) && rowOf(over) > rowOf(clip)) && isAbove(over, under)).map(over => ({ from: over.start, to: until(over) }));
    const meetUnseen = (a: Pair, b: Pair) => {
        const [over, under] = isAbove(a.was, b.was) ? [a.now, b.now] : [b.now, a.now];
        return !uncoveredStretches([{ from: Math.max(over.start, under.start), to: Math.min(until(over), until(under)) }], hiding(after, under, over.id)).length;
    };
    const covers = (a: Pair, b: Pair) => touch(a.now, b.now) && !touch(a.was, b.was) && !isMoment(a, b) && !meetUnseen(a, b) && !coversWhatClipHid(a, b) && !coversWhatClipHid(b, a) && !mayMeet(a, b), shown = pairs.filter(({ kind, was }) => kind === 'video' && seen.includes(was));
    if (shown.some((a, k) => shown.slice(k + 1).some(b => covers(a, b) && !([a, b].some(({ was }) => was.id === id) && touch(clipAt(alone, { track: 'video', id: a.was.id })!, clipAt(alone, { track: 'video', id: b.was.id })!))))) return 'covers a clip that was not covered';
    const seenFor = (film: Timeline, { was }: Pair) => shownIn(film).filter(clip => clip.id === was.id).flatMap(under => uncoveredStretches([{ from: under.start, to: until(under) }], hiding(film, under))).reduce((sum, { from, to }) => sum + to - from, 0);
    if (shown.some(pair => pair.was.id !== id && (by > 0 || !still(pair.was)) && seenFor(after, pair) < Math.min(15, pair.now.len, seenFor(before, pair), seenFor(alone, pair)))) return 'hides a clip that could be seen';
    const fastest = Math.max(sped.rate ?? 1, ...(sped.speedCurve ?? []).map(({ rate }: { rate: number }) => rate)), moment = (item: Clip, frame: number) => sourceFrame(item, Math.min(frame - item.start, item.len - 1));
    const mayBelongToAnother = (item: Span) => pictures.some(({ was }) => touch(was, item)) || sounds.some(({ was }) => touch(was, item) && (!effect(was) || was.mediaId !== 'own-effect' && within(item, was)));
    const givesWay = ({ now }: Pair) => of('text').some(other => other.now.trackId === now.trackId && (until(other.now) === now.start || other.now.start === until(now)));
    if (of('text').some(pair => { const { was, now } = pair; return was.start >= clip.start && until(was) <= join && !isLocked(was) && !mayBelongToAnother(was) && !givesWay(pair) && Math.abs(moment(clip, was.start) - moment(sped, now.start)) > 2 * Math.max(1, fastest); })) return 'puts words on another moment of the clip';
    const isHeard = (picture: Clip) => !!before.media[picture.mediaId!].hasAudio && (picture.volume ?? 1) > 0 && trackAudible(before, picture) && heard(before)[picture.id] !== SILENCE, mayBeSaidByASound = ({ was }: Pair) => sounds.some(sound => !effect(sound.was) && within(was, sound.was));
    /** The picture that something was surely put on: for a caption the only one there that is heard, and for anything else the only one that it begins with. */
    const pictureOf = (item: Pair) => {
        const on = pairs.filter(({ kind, was }) => kind === 'video' && seen.includes(was) && (isCaption(item) ? isHeard(was) && touch(was, item.was) : Math.abs(was.start - item.was.start) < 2));
        return on.length === 1 && within(item.was, on[0].was) && !still(on[0].was) ? on[0] : undefined;
    };
    const isOnCut = ({ was }: Pair) => was.start < join && until(was) >= join, putOn = [...of('text').filter(words => !isCaption(words) || !mayBeSaidByASound(words)), ...sounds.filter(sound => effect(sound.was) && !isOnCut(sound))].filter(({ was }) => !isLocked(was));
    if (putOn.some(item => { const picture = pictureOf(item); return !!picture && picture.was.id !== id && (item.now.start - picture.now.start !== item.was.start - picture.was.start || item.now.len !== item.was.len); })) return 'parts something and the picture that it was put on';
    const clipMaySay = ({ was }: Pair) => !!before.media[clip.mediaId!].hasAudio && touch(clip, was), shortestAround = (words: Pair) => sounds.filter(({ was }) => !effect(was) && within(words.was, was)).sort((a, b) => a.was.len - b.was.len).slice(0, 1);
    const said = of('text').filter(pair => isCaption(pair) && !clipMaySay(pair)).flatMap(words => shortestAround(words).map(sound => [sound, words] as const));
    return partedBadly(before, others, said.filter(([{ was }]) => voice(was)), mayMeet);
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
                ?? (name === 'removeAndClose' ? deletedBadly(timeline, next, result as { targets: Selection[]; unsaved: boolean }) : null)
                ?? ('problems' in (result as object) ? spedBadly(timeline, next, { ...(result as { alone: Timeline; problems: string[] }), id: chosen.id }) : null)
                ?? (marksASeenClip(next, r, used) ? 'marks a clip that can be seen' : null);
            if (wrong) return [`seed ${seed} step ${step} ${name}: ${wrong} | ${trail.slice(-4).join(' ')}`];
            for (const done of 'alone' in (result as object) && next !== (result as { alone: Timeline }).alone ? [name, 'joined'] : [name]) used.set(done, (used.get(done) ?? 0) + 1);
            if (!validateSequence(next)) timeline = frozen(next);
        } catch (error) { return [`seed ${seed} step ${step} ${name} threw: ${(error as Error).message} | ${trail.slice(-4).join(' ')}`]; }
    }
    return [];
}

test('random edits in any order never leave a project that cannot be saved, reopened or drawn', () => {
    const used = new Map<string, number>();
    const faults = Array.from({ length: RUNS }, (_, k) => attack(FIRST_SEED + k, used)).flat();
    if (process.env.RANDOM_EDIT_REPORT) console.info(JSON.stringify([...Object.keys(EDITS), 'covered', 'joined'].map(name => [name, used.get(name) ?? 0])));
    expect(faults).toEqual([]);
});

const filmFiles = Object.fromEntries([...files, ...shots, ...sounds, media('hit', 'audio', 840, true), { ...media('take', 'audio', 900, true), name: 'Voiceover 09:41' }].map(file => [file.id, file]));
/** A film as people make them: clips in a row, or by turns on two rows, with cutaways, titles, captions, a logo or a sticker, music, a voice and effects. */
function filmPeopleMake(r: Random): Timeline {
    const base = (['video', 'video', 'audio', 'audio', 'text'] as const).reduce<Timeline>((made, kind) => addTrack(made, kind), emptyTimeline());
    const rows = (kind: string) => base.tracks.filter(track => track.kind === kind).map(track => track.id), [main, front, top] = rows('video'), [music, voices, effects] = rows('audio'), [titleRow, captionRow] = rows('text');
    const clip = (id: string, mediaId: string, start: number, len: number, trackId: string, more = {}): Clip => ({ id, mediaId, start, len, in: 0, trackId, volume: 1, transition: 0, ...more });
    const words = (id: string, start: number, len: number, trackId: string, more = {}) => ({ id, text: id, start, len, x: .5, y: .5, size: 5, trackId, ...more }), key = (frame: number, x: number) => ({ frame, x, y: .5, scale: .3, rotation: 0, opacity: 1, easing: 'linear' });
    const apart = <T extends Span>(items: readonly T[]) => items.reduce<T[]>((kept, item) => kept.some(other => touch(other, item)) ? kept : [...kept, item], []);
    const byTurns = r.chance(.3), sound = r.pick(['none', 'song', 'hit', 'own-music', 'take', 'take and hit', 'taken out'] as const), isTakenOut = sound === 'taken out';
    const clips = Array.from({ length: r.whole(2, 5) }, () => r.whole(30, 200)).reduce<Clip[]>((done, len, k) => {
        const begun = k ? Math.max(until(done[k - 1]) - (byTurns ? r.whole(0, Math.min(40, len - 10)) : 0), k > 1 ? until(done[k - 2]) : 0, done[k - 1].start + 10) : 0;
        return [...done, clip(`v${k + 1}`, `shot${k}`, begun, len, byTurns && k % 2 ? front : main, { volume: isTakenOut ? 0 : 1, transition: k && !byTurns && r.chance(.3) ? r.pick([10, 30, 60]) : 0 })];
    }, []), last = Math.max(...clips.map(until));
    const cutaways = byTurns ? [] : apart(Array.from({ length: r.whole(0, 3) }, (_, k) => clip(`v${k + 11}`, r.chance(.25) ? 'photo' : `shot${k + 5}`, r.whole(0, last - 30), r.whole(15, 80), front))).filter(item => until(item) <= last);
    const sticker = r.pick([...clips, ...cutaways]), overlays = r.pick([[], [], [clip('v20', 'photo', 0, last, top)], [clip('v20', 'photo', sticker.start, Math.min(40, sticker.len), top, { keyframes: [key(0, -.3), key(10, .8)] })], [clip('v20', 'photo', r.whole(0, last - 20), 20, top)]]);
    const titles = apart([...clips, ...cutaways].filter(() => r.chance(.4)).map((item, k) => words(`t${k + 1}`, item.start + r.pick([0, 0, 5, 15]), r.whole(10, Math.min(60, item.len)), titleRow)).concat(r.chance(.2) ? [words('t20', last - r.whole(0, 14), 60, titleRow)] : []));
    const recording = clip('a1', 'take', r.whole(0, 40), r.whole(60, Math.max(60, last - 10)), voices), song = (id: string) => clip('a2', id, 0, Math.min(last, { song: 2400, hit: 840 }[id] ?? 300), music, { volume: r.pick([.3, 1]) });
    const heardSounds = { none: [], song: [song('song')], hit: [song('hit')], 'own-music': [song('own-music')], take: [recording], 'take and hit': [recording, clip('a2', 'hit', r.whole(0, last - 20), 90, music, { volume: .3 })],
        'taken out': clips.map((item, k) => clip(`a${k + 1}`, item.mediaId!, item.start, item.len + (clips[k + 1]?.transition ?? 0), voices)) }[sound];
    const clicks = [...clips, ...cutaways].filter(() => r.chance(.2)).map((item, k) => clip(`a${k + 11}`, 'own-effect', Math.max(0, item.start + r.pick([-2, 0, 5])), 30, effects));
    const isTimed = r.chance(.5), spoken = sound.startsWith('take') && !isTakenOut ? [recording] : clips;
    const captions = r.chance(.5) ? spoken.flatMap((item, k) => Array.from({ length: Math.floor(item.len / 45) }, (_, n) => words(`t${30 + k * 20 + n}`, item.start + n * 45, 40, captionRow, { caption: true, y: .8, ...(isTimed && { words: [{ text: `t${30 + k * 20 + n}`, start: 0, len: 40 }], wordsEstimated: false }) }))) : [];
    return { ...base, seq: r.pick([401, 402, 403]), media: filmFiles, video: [...clips, ...cutaways, ...overlays], audio: [...heardSounds, ...clicks], text: [...titles, ...captions] };
}
test('a clip at another speed breaks no film of the kind that people make', () => {
    const faults = Array.from({ length: RUNS * 25 }, (_, k) => FIRST_SEED + k).flatMap(seed => {
        const r = randomFrom(seed), timeline = frozen(filmPeopleMake(r)), problem = validateSequence(timeline) as string | null;
        if (problem) return [`seed ${seed} makes no film: ${problem}`];
        const { id } = r.pick(timeline.video.filter(({ mediaId }) => mediaId !== 'photo')), chosen = { track: 'video' as const, id };
        const alone = r.chance(.8) ? speedRate(timeline, chosen, r.pick([.25, .5, .75, 1.25, 1.5, 2, 3, 4])) : speedCurve(timeline, chosen, r.pick(Object.values(SPEED_PRESETS)));
        if ('refused' in alone) return [];
        const next = atSpeed(timeline, chosen, alone) as { timeline: Timeline; alone: Timeline; problems: string[] }, wrong = spedBadly(timeline, next.timeline, { ...next, id });
        return wrong ? [`seed ${seed} ${id}: ${wrong}`] : [];
    });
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
