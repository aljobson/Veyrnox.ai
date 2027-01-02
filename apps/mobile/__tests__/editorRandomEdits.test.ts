import { validateSequence } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { ANIMATIONS, evaluatedReveal, evaluatedTransform } from '../../../app/veyrnox/_lib/editorAnimation.mjs';
import { EFFECT_TYPES, TRANSITION_TYPES } from '../../../app/veyrnox/_lib/editorEffects.mjs';
import { BLENDS } from '../../../app/veyrnox/_lib/editorSequenceValidation.mjs';
import { TITLE_STYLES } from '../../../app/veyrnox/_lib/editorPresets.mjs';
import { timelineSize } from '../../../app/veyrnox/_lib/editorRender.mjs';
import { sequenceTransitionAfter } from '../../../app/veyrnox/_lib/editorSequence.mjs';
import { sequenceLayers } from '../../../app/veyrnox/_lib/editorSequenceRender.mjs';
import { sourceFrame } from '../../../app/veyrnox/_lib/editorSpeed.mjs';
import { TEXT_FONTS } from '../../../app/veyrnox/_lib/editorTextStyle.mjs';
import { captionsLook, captionTextEdit, treatAsCaptions, wordsDistribute } from '../src/lib/editorCaptionEdit';
import { deletedWith, removeAndClose } from '../src/lib/editorCloseGap';
import { uncoveredStretches, unseenClips } from '../src/lib/editorUnseen';
import { insertMediaAt } from '../src/lib/editorInsertMedia';
import { backgroundSet, blendSet, colourSet, cropSet, effectSet, filterSet, transitionSet } from '../src/lib/editorLookEdit';
import { maskShape, motionKeyAdd, motionKeysClear, motionPresetApply, parameterKeyAdd, transformEdit } from '../src/lib/editorMotionEdit';
import { originalAudioMedia } from '../src/lib/editorOriginalAudio';
import { editorPreviewPlan } from '../src/lib/editorPreviewPlan';
import { separateAudio } from '../src/lib/editorSeparateAudio';
import { freezeInsert, speedCurve, speedRate, speedReverse, type SpeedResult } from '../src/lib/editorSpeedEdit';
import { speedFilm } from '../src/lib/editorSpeedFilm';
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
/** What the phone heard in each clip: silence, talk, or nothing yet. */
const heard = (tl: Timeline): Record<string, number[]> => tl.seq % 3 ? Object.fromEntries([...tl.video, ...tl.audio].map(({ id }) => [id, tl.seq % 3 === 1 ? [] : [1]])) : {};
/** A new speed in the simple view, where the film moves with the clip. Now and then only the clip changes, as in the advanced view. */
function atSpeed(tl: Timeline, c: Selection, alone: SpeedResult) {
    if (c.track !== 'video' || 'refused' in alone || tl.seq % 5 === 0) return alone;
    const problems: string[] = [], accepts = (film: Timeline) => { const problem = validateSequence(film) as string | null; if (problem) problems.push(problem); return !problem; };
    return { timeline: speedFilm(tl, alone.timeline, c.id, { unseen: unseenClips(tl, SHAPES), waveforms: heard(tl), accepts }), alone: alone.timeline, problems };
}
const EDITS: Record<string, Edit> = {
    insert: (tl, _, r) => insertMediaAt(tl, r.pick(files), r.whole(0, framesIn(tl) + 60), undefined, r.pick(['refuse', 'next'] as const)),
    title: (tl, _, r) => titlePresetInsert(tl, r.pick(TITLE_STYLES).name, r.whole(0, framesIn(tl)), 'Hello there world'),
    split: (tl, c, r) => splitClip(tl, c, frameIn(tl, c, r)),
    removeAndClose: (tl, c, r) => {
        const targets = r.chance(.3) && tl.video.length ? [c, { track: 'video' as const, id: r.pick(tl.video).id }] : [c];
        let unsaved = false;
        const accepts = (film: Timeline) => validateSequence(film) === null || !(unsaved = true);
        return { targets: deletedWith(tl, targets), timeline: removeAndClose(tl, targets, { unseen: unseenClips(tl, SHAPES), waveforms: heard(tl), accepts }), unsaved };
    },
    insertSound: (tl, _, r) => insertMediaAt(tl, r.pick(sounds), r.whole(0, framesIn(tl)), undefined, 'next'),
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
/** What the sounds of a film are. The Editor has rules of its own for this. */
function listen(film: Timeline) {
    const voice = ({ mediaId }: Clip) => mediaId === 'take' || film.media[mediaId!].kind === 'video', again = (sound: Clip) => film.audio.filter(other => other.id !== sound.id && other.mediaId === sound.mediaId);
    return { voice, hasPicture: (sound: Clip) => film.video.some(clip => inStep(sound, clip) === true),
        // One of the Editor's own, or short and heard more than once from the same point. One that lies across a cut belongs to the cut, and may play over anything.
        effect: (sound: Clip) => sound.mediaId === 'own-effect' || sound.len <= 60 && !voice(sound) && again(sound).length > 0 && again(sound).every(other => other.len <= 60 && sourceFrame(other, 0) === sourceFrame(sound, 0)),
        // Half a second, or as long as the join after its picture takes.
        leeway: (sound: Clip) => Math.max(15, ...film.video.filter(clip => inStep(sound, clip) === true).map(clip => 1 + sequenceTransitionAfter(film, clip))) };
}
/** What an edit did wrong to things that belong together, or null. `said` is each recording with the words that it may say. */
function partedBadly(before: Timeline, pairs: readonly Pair[], said: readonly (readonly [Pair, Pair])[], mayMeet = (_a: Pair, _b: Pair) => false): string | null {
    const { effect, leeway } = listen(before), of = (kind: Selection['track']) => pairs.filter(pair => pair.kind === kind), sounds = of('audio');
    if (sounds.some(({ was: s0, now: s1 }) => of('video').some(({ was: c0, now: c1 }) => inStep(s0, c0) === true && inStep(s1, c1) === false))) return 'puts a sound out of step with its picture';
    // Words that a recording says stay where it says them.
    if (said.some(([sound, words]) => sound.now.start > 0 && words.was.start - sound.was.start !== words.now.start - sound.now.start)) return 'parts a recording and its captions';
    // Music that plays on with the film may do so with what it already played with, but one song still gives way to the next.
    const songs = ['song', 'own-music'], lasts = ({ start, len }: Clip, other: Clip) => other.start < start + len && until(other) >= start + len && (until(other) === start + len || !songs.includes(other.mediaId!) || other.start <= start + len / 2);
    const now = (a: Pair, b: Pair) => a.now.len > a.was.len && lasts(a.was, b.was) ? { ...a.now, len: a.was.len } : a.now;
    // The pieces of one file are one sound: what lay on one of them may come to lie on the next.
    const heardSounds = sounds.filter(({ was }) => !effect(was)), more = (a: Pair, b: Pair) => together(now(a, b), now(b, a)) - together(a.was, b.was);
    const moreOf = (a: Pair, { was }: Pair) => heardSounds.filter(other => other.was.id !== a.was.id && other.was.mediaId === was.mediaId).reduce((sum, other) => sum + more(a, other), 0);
    if (heardSounds.some((a, k) => heardSounds.slice(k + 1).some(b => !mayMeet(a, b) && Math.min(more(a, b), moreOf(a, b), moreOf(b, a)) >= Math.max(leeway(a.was), leeway(b.was))))) return 'plays two sounds at once';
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
    const words = (timeline: Timeline) => Math.max(0, ...timeline.text.map(until)), film = Math.max(lastPicture(after), words(after)), lastLeft = Math.max(0, ...shownIn(before).filter(clip => !picked(clip)).map(until), ...of('text').map(({ was }) => until(was)));
    const last = seenGone.every(clear) && !sounds.some(({ was }) => until(was) > lastLeft && !['song', 'own-music'].includes(was.mediaId!)) ? Math.max(lastPicture(before), words(before)) : lastLeft;
    const isCut = (sound: Clip) => !before.audio.some(other => other.id !== sound.id && other.mediaId === sound.mediaId && other.start >= until(sound)) && (sound.mediaId === 'own-music' || sound.mediaId === 'song' && !sound.reverse && 2400 - sourceFrame(sound, sound.len - 1) > sourceFrame(sound, sound.len - 1) - sourceFrame(sound, 0) + 15
        && !before.text.some(said => !!said.words && said.start >= sound.start && until(said) <= until(sound))); // That one may be the voice.
    if (film > 0 && moved && sounds.some(({ was, now }) => (isCut(was) && !isLocked(was) || !freezes && gone.some(clip => touch(clip, was))) && now.start < film && !sounds.some(({ was: other, now: still }) => other.id !== was.id && (until(other) > lastLeft || !isCut(other) && until(still) > film)) && until(now) - film - Math.max(0, until(was) - last) >= leeway(was))) return 'lets a sound run on over black';
    if (freezes) return null;
    if (pictures.some(({ was, now }) => now.len !== was.len && (before.media[was.mediaId!].kind !== 'image' || !!was.semanticMask || !seenGone.some(clip => touch(clip, was) && rowOf(was) > rowOf(clip))))) return 'cuts a picture';
    if (sounds.some(({ was, now }) => now.len < was.len && now.start > 0 && (voice(was) || inStepBefore(was) || until(was) - was.start <= 0 || was.mediaId !== 'own-music' && (before.media[was.mediaId!].frames ?? 0) - 1 - sourceFrame(was, was.len - 1) < 15 && !was.reverse))) return 'cuts a sound that has to stay whole';
    if (sounds.some(({ was, now }) => now.start === 0 && was.len - now.len >= leeway(was) && (voice(was) || inStepBefore(was)))) return 'cuts a voice at the start of the film';
    const saidBy = (sound: Pair) => of('text').filter(({ was }) => within(was, sound.was) && !gone.some(clip => touch(clip, was))).map(words => [sound, words] as const);
    return partedBadly(before, kept, sounds.filter(({ was }) => voice(was)).flatMap(saidBy));
}

/** What a new speed did wrong, or null: either only the clip changed, or the film moved with it and nothing else came to harm. */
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
    // A film with nothing in the way: no other picture on the clip, no locked row, and no sound but effects and one song that plays across it.
    const song = (sound: Clip) => ['own-music', 'song'].includes(sound.mediaId!) && sound.in === 0 && !sound.reverse && (sound.rate ?? 1) === 1 && !sound.speedCurve?.length && sound.start + 15 < clip.start && until(sound) > join + 15
        && (sound.mediaId === 'own-music' || sound.len < 1000 && !before.text.some(({ words }) => words));
    const plain = seen.includes(clip) && by && !pairs.some(({ was }) => isLocked(was)) && !pictures.some(({ was }) => touch(was, clip)) && sounds.every(({ was }) => effect(was) || song(was)) && sounds.filter(({ was }) => !effect(was)).length < 2 && framesIn(before) + Math.max(0, by) <= SEQUENCE_MAX;
    const next = pictures.find(({ was }) => was.start === join && was.trackId === clip.trackId);
    if (plain && next && next.now.start !== until(sped)) return 'parts the clip from the next one';
    if (plain && black(after) > black(before)) return 'leaves a gap';
    if (others.every(same)) return null;
    if (black(after) > Math.max(black(before), black(alone))) return 'leaves more black than the clip alone';
    if (others.some(pair => isLocked(pair.was) && !same(pair))) return 'moves something on a locked row';
    if (others.some(({ was, now }) => was.start >= join && (now.start - was.start) * by < 0)) return 'sends something later the wrong way';
    if (pictures.some(({ was, now }) => now.len !== was.len && !(still(was) && rowOf(was) !== rowOf(clip)))) return 'cuts or stretches a picture';
    if (others.some(({ kind, was, now }) => kind !== 'audio' && was.start >= join && now.len !== was.len)) return 'cuts or stretches something later';
    if (sounds.some(({ was, now }) => now.len !== was.len && (voice(was) || hasPicture(was) || effect(was) || (now.len - was.len) * by < 0 || now.start !== was.start && now.in !== was.in
        || was.mediaId !== 'own-music' && !was.reverse && (before.media[was.mediaId!].frames ?? 0) - 1 - sourceFrame(was, was.len - 1) < 15))) return 'cuts or stretches a sound that has to stay as it is';
    // A still picture that lies on the clip may come to lie over what the clip already hid. Of two clips on one row the later one in the list is in front.
    const hides = (under: Clip) => rowOf(under) < rowOf(clip) || rowOf(under) === rowOf(clip) && before.video.indexOf(under) < before.video.indexOf(clip);
    const onClip = (over: Pair, under: Pair) => {
        const from = Math.max(over.now.start, under.now.start), to = Math.min(until(over.now), until(under.now)), ago = under.was.start - under.now.start;
        return still(over.was) && touch(over.was, clip) && hides(under.was) && (from >= sped.start && to <= until(sped) || from + ago >= clip.start && to + ago <= join);
    };
    // A caption goes with the added sound that says it, and may come to lie on other words. So may words and still pictures on the clip where only one of them goes with a clip that plays behind it. A single frame is not seen.
    const isCaption = ({ was }: Pair) => !!(was as { caption?: boolean }).caption, ofSound = (words: Pair) => isCaption(words) && words.was.len === words.now.len && sounds.some(({ was, now }) => !effect(was) && within(words.was, was) && words.was.start - was.start === words.now.start - now.start);
    const ofLower = ({ was }: Pair) => pictures.some(({ was: other }) => rowOf(other) < rowOf(clip) && !still(other) && together(other, was) >= Math.min(15, together(clip, was)) && touch(other, was));
    const mayMeet = (a: Pair, b: Pair) => a.kind === 'audio' ? ofPicture(a, b) || ofPicture(b, a) : [a, b].every(({ kind, was }) => kind === 'text' || still(was) && touch(was, clip)) && (together(a.now, b.now) < 2 || ofSound(a) || ofSound(b) || ofLower(a) !== ofLower(b));
    // The sound of a picture that moves goes with it, also over music that plays on.
    const ofPicture = ({ was, now }: Pair, { was: music }: Pair) => hasPicture(was) && was.start !== now.start && !voice(music) && !hasPicture(music);
    const covers = (a: Pair, b: Pair) => touch(a.now, b.now) && !touch(a.was, b.was) && !onClip(a, b) && !onClip(b, a) && !mayMeet(a, b), shown = pairs.filter(({ kind, was }) => kind === 'video' && seen.includes(was));
    if (shown.some((a, k) => shown.slice(k + 1).some(b => covers(a, b) && !([a, b].some(({ was }) => was.id === id) && touch(clipAt(alone, { track: 'video', id: a.was.id })!, clipAt(alone, { track: 'video', id: b.was.id })!))))) return 'covers a clip that was not covered';
    // Words that lie on the clip and nowhere else stay on the same moment of it, when nothing else can be what says them.
    const fastest = Math.max(sped.rate ?? 1, ...(sped.speedCurve ?? []).map(({ rate }: { rate: number }) => rate)), moment = (item: Clip, frame: number) => sourceFrame(item, Math.min(frame - item.start, item.len - 1));
    const alongside = (item: Span) => pictures.some(({ was }) => touch(was, item)) || sounds.some(({ was }) => touch(was, item) && (!effect(was) || was.mediaId !== 'own-effect' && within(item, was)));
    if (of('text').some(({ was, now }) => was.start >= clip.start && until(was) <= join && !isLocked(was) && !alongside(was) && Math.abs(moment(clip, was.start) - moment(sped, now.start)) > 2 * Math.max(1, fastest))) return 'puts words on another moment of the clip';
    // Of several sounds under a caption the shortest says it, unless the clip does.
    const captions = of('text').filter(pair => isCaption(pair) && !(before.media[clip.mediaId!].hasAudio && touch(clip, pair.was)));
    const said = captions.flatMap(words => sounds.filter(({ was }) => !effect(was) && within(words.was, was)).sort((a, b) => a.was.len - b.was.len).slice(0, 1).map(sound => [sound, words] as const));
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
