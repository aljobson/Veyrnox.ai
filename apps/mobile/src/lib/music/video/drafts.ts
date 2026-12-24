import { validSavedAt } from '../../../../../../app/veyrnox/_lib/music/video/startingSong.mjs';
import { getCacheUser, subscribeCacheUser, userDocStorage } from '../../appCache';
import { LOOKS, chosenModelId, migrateLegacyForm, templateById, validMusicVideoMode, validResolution, type Board, type MusicVideoMode, type Part, type Singer } from './shared';
import { plainT } from './text';

// The unsent form, per account. It holds no key and no price. The copy in memory is the one that is read while rendering;
// the file brings it back after a restart and is wiped with the account's other documents on sign-out.
/** Format 2 is the prompt, character and style rules of MUSIC-VIDEO-FORM-01. A form without it was saved by an earlier build. */
export const DRAFT_FORMAT = 2;
export interface DraftSong { readonly versionId: string; readonly songId: string; readonly jobId: string; readonly title: string; readonly singer?: Singer | null;
    /** The person's own upload: versionId is its source id, and it has no song and no job. */ readonly own?: boolean }
export interface VideoWords { readonly prompt: string; readonly character: string }
export interface VideoDraft {
    readonly format?: number; readonly savedAt?: string; readonly song: DraftSong; readonly part: Part; readonly lookId: string | null; readonly look: string; readonly modelId?: string | null; readonly mvMode: MusicVideoMode; readonly character: string; readonly lyricGuide: boolean; readonly board: Board; readonly templateId?: string | null;
    readonly pressed?: string; readonly pressedForm?: string; readonly pressedStyle?: string; readonly bought?: string; readonly pressedWords?: VideoWords;
}
export interface RedoDraft { readonly chosen: readonly number[]; readonly texts: Readonly<Record<string, string>>; readonly look: string; readonly pressed?: string; readonly pressedForm?: string }

const slot = (account: string) => `music-video-draft.${account}`;
const wordsSlot = (account: string) => `music-video-words.${account}`;
const WORDS_KEEP = 100;
let memory: { account: string; draft: VideoDraft | null; redo: Map<string, RedoDraft>; words: Map<string, VideoWords>; wordsLoaded: boolean; idea: string | null } | null = null;
let generation = 0;
subscribeCacheUser(() => { generation++; memory = null; });
function session(account: string) {
    const started = generation;
    return () => generation === started && getCacheUser() === account;
}

async function owned(key: string, account: string) {
    const raw = await userDocStorage.get(key);
    let owner;
    try { owner = JSON.parse(raw ?? 'null')?.owner; } catch { return raw; }
    if (owner != null && owner !== account) throw new Error('owner_mismatch');
    return raw;
}

async function persist(key: string, data: string, current: () => boolean) {
    if (!current()) throw new Error('account_changed');
    await userDocStorage.set(key, data);
    if (!current()) {
        await userDocStorage.remove(key);
        throw new Error('account_changed');
    }
}
const mine = (account: string) => {
    if (memory?.account !== account) memory = { account, draft: null, redo: new Map(), words: new Map(), wordsLoaded: false, idea: null };
    return memory;
};
const isText = (v: unknown): v is string => typeof v === 'string';

function parse(raw: string | null, account: string): VideoDraft | null {
    try {
        const { owner, draft: d } = JSON.parse(raw ?? 'null') ?? {};
        if (owner !== account || !d || ![d.song?.versionId, d.song?.songId, d.song?.jobId, d.song?.title].every(isText)) return null;
        if (!Array.isArray(d.board?.shots) || !d.board.shots.every(isText) || !Array.isArray(d.board.edited)) return null;
        if (!Number.isFinite(d.part?.startMs) || !Number.isInteger(d.part?.lengthSeconds) || !['9:16', '16:9'].includes(d.part?.aspect)) return null;
        const base = {
            ...d, savedAt: validSavedAt(d.savedAt) ? d.savedAt : undefined,
            song: { ...d.song, singer: d.song.singer === 'female' || d.song.singer === 'male' ? d.song.singer : null, own: d.song.own === true || undefined },
            part: { startMs: d.part.startMs, lengthSeconds: d.part.lengthSeconds, aspect: d.part.aspect, resolution: validResolution(d.part.resolution) },
            lookId: LOOKS.includes(d.lookId) ? d.lookId : null, look: isText(d.look) ? d.look : '', modelId: chosenModelId(d.modelId), mvMode: validMusicVideoMode(d.mvMode),
            character: isText(d.character) ? d.character : '', lyricGuide: d.lyricGuide !== false, templateId: templateById(d.templateId) ? d.templateId : null,
            pressedForm: isText(d.pressedForm) ? d.pressedForm : undefined, pressedStyle: isText(d.pressedStyle) ? d.pressedStyle : undefined,
            pressed: isText(d.pressed) ? d.pressed : undefined, bought: isText(d.bought) ? d.bought : undefined,
        };
        // A press sent by an earlier build keeps its own key, so the quote it bought still matches (see pressedWith).
        if (d.format === DRAFT_FORMAT || isText(d.pressed)) return { ...base, format: d.format === DRAFT_FORMAT ? DRAFT_FORMAT : undefined };
        // An unsent form from an earlier build may hold a style's own text in the prompt box: it becomes the style with an empty prompt (A9).
        const migrated = migrateLegacyForm({ lookId: base.lookId, look: base.look, templateId: base.templateId }, plainT);
        return { ...base, ...migrated, format: DRAFT_FORMAT };
    } catch { return null; }
}
// Writes land in order, and never after the account is gone.
let tail: Promise<unknown> = Promise.resolve();
// The caller learns that its own write failed; the next one is not held up by it.
const queue = (account: string, work: (current: () => boolean) => Promise<unknown>): Promise<unknown> => {
    const current = session(account);
    const mineOnly = tail.then(() => { if (!current()) throw new Error('account_changed'); return work(current); });
    tail = mineOnly.catch(() => undefined);
    return mineOnly;
};
const ignore = () => undefined;

/** Brings back the form of an earlier run of the app. */
export async function loadVideoDraft(account: string): Promise<VideoDraft | null> {
    const current = session(account);
    if (!current()) return null;
    if (mine(account).draft) return mine(account).draft;
    await tail;
    if (!current()) return null;
    const saved = parse(await userDocStorage.get(slot(account)).catch(() => null), account);
    if (!current()) return null;
    if (!mine(account).draft) mine(account).draft = saved;
    return mine(account).draft;
}
export const readVideoDraft = (account: string): VideoDraft | null => mine(account).draft;

/** Words typed before any song holds them. Kept while the app runs, so making a song first does not lose them. */
export const readVideoIdea = (account: string): string | null => mine(account).idea;
export function saveVideoIdea(account: string, words: string | null): void { mine(account).idea = words || null; }

type Form = Pick<VideoDraft, 'song' | 'part' | 'lookId' | 'look' | 'modelId' | 'mvMode' | 'character' | 'lyricGuide' | 'board' | 'templateId'>;
// The key of a form made by an earlier build: the same text as before, so a press it bought still matches.
const legacyForm = (d: Form) => JSON.stringify([d.song.versionId, d.part.startMs, d.part.lengthSeconds, d.part.aspect, d.mvMode, d.character, d.lyricGuide, d.look, d.board.shots,
    ...(d.templateId ? [d.templateId] : [])]);
// The template and the style are added to the key, and so is the resolution: the quote says what was sent.
// A non-default model is appended only when chosen so existing default-model drafts keep their exact key.
const currentForm = (d: Form) => {
    const model = chosenModelId(d.modelId);
    return JSON.stringify([d.song.versionId, d.part.startMs, d.part.lengthSeconds, d.part.aspect, d.part.resolution, d.mvMode, d.character, d.lyricGuide,
        d.lookId ?? null, d.templateId ?? null, d.look, d.board.shots, ...(model ? [model] : [])]);
};
// The style and template a press is sent with. A press from an earlier build was keyed without them, so they are kept beside it.
const styleOf = (d: Pick<Form, 'lookId' | 'templateId'>) => JSON.stringify([d.lookId ?? null, d.templateId ?? null]);
// The style of a press from an earlier build. A form that still has the press's text is the form that was sent, so its style is too.
// An edit saves over the stored form, so the style is taken before the edit (see saveVideoDraft), never after.
const styleAtPress = (old: VideoDraft): string | undefined => old.pressedStyle ?? (old.pressedForm === legacyForm(old) ? styleOf(old) : 'unknown');
/** This form is the one the press was sent with. A press from an earlier build also needs the style and template it was sent with. */
const sentAs = (old: VideoDraft, draft: Form): boolean => (old.format === DRAFT_FORMAT
    ? old.pressedForm === currentForm(draft)
    : draft.part.resolution === '720p' && old.pressedForm === legacyForm(draft) && styleAtPress(old) === styleOf(draft));
/** The quote exactly this form was sent with, if it was. A form that was changed and changed back is that form again. */
export function pressedWith(account: string, draft: Form): string | null {
    const old = readVideoDraft(account);
    return old?.pressed && sentAs(old, draft) ? old.pressed : null;
}
/** The video that exactly this form bought. Kept with the form, so it does not depend on how long outcomes are kept. */
export function boughtWith(account: string, draft: Form): string | null {
    const old = readVideoDraft(account);
    return old?.bought && sentAs(old, draft) ? old.bought : null;
}
function write(account: string, next: VideoDraft): Promise<unknown> {
    mine(account).draft = next;
    return queue(account, async current => {
        await owned(slot(account), account);
        await persist(slot(account), JSON.stringify({ owner: account, draft: next }), current);
    });
}
export async function videoDraftOnPhone(account: string, draft: VideoDraft): Promise<boolean> {
    const current = session(account);
    if (!current()) return false;
    saveVideoDraft(account, draft);
    await tail;
    if (!current()) return false;
    const saved = parse(await userDocStorage.get(slot(account)).catch(() => null), account);
    return current() && !!saved && currentForm(saved) === currentForm(draft);
}

export function saveVideoDraft(account: string, draft: VideoDraft): void {
    const old = readVideoDraft(account);
    // A press from an earlier build keeps its own key until the form is pressed again. Its style is read from the form before this save replaces it.
    const earlierPress = Boolean(old?.pressed) && old?.format !== DRAFT_FORMAT;
    const format = earlierPress ? undefined : DRAFT_FORMAT;
    // An unsent form that was not kept is only an unsent form.
    const same = Boolean(old && currentForm(old) === currentForm(draft));
    const pressedStyle = earlierPress && old ? styleAtPress(old) : undefined;
    write(account, { ...draft, format, savedAt: same ? old?.savedAt : new Date().toISOString(), pressed: old?.pressed, pressedForm: old?.pressedForm, pressedStyle, bought: old?.bought, pressedWords: old?.pressedWords }).catch(ignore);
}
/** Resolves when the form on this phone knows the quote it is about to be sent with. Rejects when it could not be kept: then nothing may be sent. */
export async function markDraftPressed(account: string, draft: VideoDraft, quoteId: string): Promise<void> {
    const before = readVideoDraft(account);
    const next: VideoDraft = { ...draft, format: DRAFT_FORMAT, savedAt: new Date().toISOString(), pressed: quoteId, pressedForm: currentForm(draft), pressedStyle: undefined, bought: undefined, pressedWords: { prompt: draft.look, character: draft.character } };
    try { await write(account, next); }
    catch (error) { if (memory?.draft === next) memory.draft = before; throw error; }
}
/** The press of this quote was bought, wherever it was settled. Another quote's press says nothing of this form. */
export async function markDraftBought(account: string, quoteId: string, requestId: string): Promise<void> {
    const current = session(account);
    if (!current()) return;
    await loadVideoDraft(account);
    if (!current()) return;
    const draft = readVideoDraft(account);
    if (draft?.pressed !== quoteId) return;
    await write(account, { ...draft, bought: requestId }).catch(ignore);
}
export function clearVideoDraft(account: string): void {
    mine(account).draft = null;
    queue(account, () => userDocStorage.remove(slot(account))).catch(ignore);
}

// The words of each video, so that a redo keeps the prompt and character of that video (A10). Newest 100 are kept.
/** Brings back the saved words of this account (call before readVideoWords on a new run of the app). */
export async function loadVideoWords(account: string): Promise<void> {
    const current = session(account);
    if (!current()) return;
    const store = mine(account);
    if (store.wordsLoaded) return;
    await tail;
    if (!current()) return;
    const saved = await storedWords(account).catch(() => null);
    if (!saved || !current()) return;
    for (const [id, words] of saved) if (!store.words.has(id)) store.words.set(id, words);
    store.wordsLoaded = true;
}
// The stored list as it is when the write happens. A failed read throws, so nothing is written over the list; unreadable content counts as empty.
async function storedWords(account: string): Promise<Map<string, VideoWords>> {
    const raw = await owned(wordsSlot(account), account);
    const words = new Map<string, VideoWords>();
    let list: unknown = [];
    try {
        const doc = JSON.parse(raw ?? 'null');
        list = doc?.owner === account ? doc.words : [];
    } catch { list = []; }
    if (!Array.isArray(list)) return words;
    for (const entry of list) {
        if (!Array.isArray(entry) || !isText(entry[0])) continue;
        const saved = entry[1] as Partial<VideoWords> | null | undefined;
        const { prompt, character } = saved ?? {};
        words.set(entry[0], { prompt: isText(prompt) ? prompt : '', character: isText(character) ? character : '' });
    }
    return words;
}
export function saveVideoWords(account: string, videoId: string, words: VideoWords | null | undefined): void {
    if (!videoId || !words) return;
    const store = mine(account);
    const entry: VideoWords = { prompt: words.prompt ?? '', character: words.character ?? '' };
    store.words.delete(videoId);
    store.words.set(videoId, entry);
    while (store.words.size > WORDS_KEEP) store.words.delete(store.words.keys().next().value as string);
    queue(account, async current => {
        // Merged with the list as stored now, so the videos of earlier runs of the app are kept. This run's entries win; this video is the newest.
        const merged = await storedWords(account);
        if (!current()) return;
        for (const [id, saved] of store.words) { merged.delete(id); merged.set(id, saved); }
        merged.delete(videoId);
        merged.set(videoId, entry);
        while (merged.size > WORDS_KEEP) merged.delete(merged.keys().next().value as string);
        await persist(wordsSlot(account), JSON.stringify({ owner: account, words: [...merged] }), current);
    }).catch(ignore);
}
export const readVideoWords = (account: string, videoId: string): VideoWords | null => mine(account).words.get(videoId) ?? null;

const redoForm = (d: Pick<RedoDraft, 'chosen' | 'texts' | 'look'>) => JSON.stringify([[...d.chosen].sort(), d.texts, d.look]);
export const readRedoDraft = (account: string, id: string): RedoDraft | null => mine(account).redo.get(id) ?? null;
export function redoPressedWith(account: string, id: string, draft: RedoDraft): string | null {
    const old = readRedoDraft(account, id);
    return old?.pressed && old.pressedForm === redoForm(draft) ? old.pressed : null;
}
export function saveRedoDraft(account: string, id: string, draft: RedoDraft): void {
    const old = readRedoDraft(account, id);
    mine(account).redo.set(id, draft.pressed ? { ...draft, pressedForm: redoForm(draft) } : { ...draft, pressed: old?.pressed, pressedForm: old?.pressedForm });
}
export const clearRedoDraft = (account: string, id: string): void => { mine(account).redo.delete(id); };
