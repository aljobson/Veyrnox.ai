import { validSavedAt } from '../../../../../../app/veyrnox/_lib/music/video/startingSong.mjs';
import { getCacheUser, subscribeCacheUser, userDocStorage } from '../../appCache';
import { LOOKS, templateById, validMusicVideoMode, type Board, type MusicVideoMode, type Part, type Singer, type VideoResolution } from './shared';

// The unsent form, per account. It holds no key and no price. The copy in memory is the one that is read while rendering;
// the file brings it back after a restart and is wiped with the account's other documents on sign-out.
export interface DraftSong { readonly versionId: string; readonly songId: string; readonly jobId: string; readonly title: string; readonly singer?: Singer | null }
export interface VideoDraft { readonly savedAt?: string; readonly song: DraftSong; readonly part: Part; readonly lookId: string | null; readonly look: string; readonly mvMode: MusicVideoMode; readonly character: string; readonly lyricGuide: boolean; readonly board: Board; readonly templateId?: string | null; readonly resolution?: VideoResolution; readonly pressed?: string; readonly pressedForm?: string; readonly bought?: string }
export interface RedoDraft { readonly chosen: readonly number[]; readonly texts: Readonly<Record<string, string>>; readonly look: string; readonly pressed?: string; readonly pressedForm?: string }

const slot = (account: string) => `music-video-draft.${account}`;
let memory: { account: string; draft: VideoDraft | null; redo: Map<string, RedoDraft> } | null = null;
subscribeCacheUser(() => { memory = null; });
const mine = (account: string) => {
    if (memory?.account !== account) memory = { account, draft: null, redo: new Map() };
    return memory;
};
const isText = (v: unknown): v is string => typeof v === 'string';

function parse(raw: string | null, account: string): VideoDraft | null {
    try {
        const { owner, draft: d } = JSON.parse(raw ?? 'null') ?? {};
        if (owner !== account || !d || ![d.song?.versionId, d.song?.songId, d.song?.jobId, d.song?.title].every(isText)) return null;
        if (!Array.isArray(d.board?.shots) || !d.board.shots.every(isText) || !Array.isArray(d.board.edited)) return null;
        if (!Number.isFinite(d.part?.startMs) || !Number.isInteger(d.part?.lengthSeconds) || !['9:16', '16:9'].includes(d.part?.aspect)) return null;
        return { ...d, savedAt: validSavedAt(d.savedAt) ? d.savedAt : undefined, song: { ...d.song, singer: d.song.singer === 'female' || d.song.singer === 'male' ? d.song.singer : null }, lookId: LOOKS.includes(d.lookId) ? d.lookId : null, look: isText(d.look) ? d.look : '', mvMode: validMusicVideoMode(d.mvMode), character: isText(d.character) ? d.character : '', lyricGuide: d.lyricGuide !== false, templateId: templateById(d.templateId) ? d.templateId : null, resolution: d.resolution === '1080p' ? '1080p' : '720p', pressedForm: isText(d.pressedForm) ? d.pressedForm : undefined, pressed: isText(d.pressed) ? d.pressed : undefined, bought: isText(d.bought) ? d.bought : undefined };
    } catch { return null; }
}
// Writes land in order, and never after the account is gone.
let tail: Promise<unknown> = Promise.resolve();
// The caller learns that its own write failed; the next one is not held up by it.
const queue = (account: string, work: () => Promise<unknown>): Promise<unknown> => {
    const mineOnly = tail.then(() => { if (getCacheUser() !== account) throw new Error('account_changed'); return work(); });
    tail = mineOnly.catch(() => undefined);
    return mineOnly;
};
const ignore = () => undefined;

/** Brings back the form of an earlier run of the app. */
export async function loadVideoDraft(account: string): Promise<VideoDraft | null> {
    if (mine(account).draft) return mine(account).draft;
    await tail;
    const saved = parse(await userDocStorage.get(slot(account)).catch(() => null), account);
    if (getCacheUser() !== account) return null;
    if (!mine(account).draft) mine(account).draft = saved;
    return mine(account).draft;
}
export const readVideoDraft = (account: string): VideoDraft | null => mine(account).draft;
type Form = Pick<VideoDraft, 'song' | 'part' | 'look' | 'mvMode' | 'character' | 'lyricGuide' | 'board' | 'templateId' | 'resolution'>;
// The template and the quality are added only when they are not the defaults, so a form kept by an older app (no
// template, 720p) still matches the quote it was sent with.
const form = (d: Form) => JSON.stringify([d.song.versionId, d.part.startMs, d.part.lengthSeconds, d.part.aspect, d.mvMode, d.character, d.lyricGuide, d.look, d.board.shots,
    ...(d.templateId || d.resolution === '1080p' ? [d.templateId ?? null, d.resolution ?? '720p'] : [])]);
/** The quote exactly this form was sent with, if it was. A form that was changed and changed back is that form again. */
export function pressedWith(account: string, draft: Form): string | null {
    const old = readVideoDraft(account);
    return old?.pressed && old.pressedForm === form(draft) ? old.pressed : null;
}
/** The video that exactly this form bought. Kept with the form, so it does not depend on how long outcomes are kept. */
export function boughtWith(account: string, draft: Form): string | null {
    const old = readVideoDraft(account);
    return old?.bought && old.pressedForm === form(draft) ? old.bought : null;
}
function write(account: string, next: VideoDraft): Promise<unknown> {
    mine(account).draft = next;
    return queue(account, async () => {
        await userDocStorage.set(slot(account), JSON.stringify({ owner: account, draft: next }));
        if (getCacheUser() !== account) await userDocStorage.remove(slot(account));
    });
}
export function saveVideoDraft(account: string, draft: VideoDraft): void {
    const old = readVideoDraft(account);
    // An unsent form that was not kept is only an unsent form.
    write(account, { ...draft, savedAt: old && form(old) === form(draft) ? old.savedAt : new Date().toISOString(), pressed: old?.pressed, pressedForm: old?.pressedForm, bought: old?.bought }).catch(ignore);
}
/** Resolves when the form on this phone knows the quote it is about to be sent with. Rejects when it could not be kept: then nothing may be sent. */
export async function markDraftPressed(account: string, draft: VideoDraft, quoteId: string): Promise<void> {
    const before = readVideoDraft(account), next = { ...draft, savedAt: new Date().toISOString(), pressed: quoteId, pressedForm: form(draft), bought: undefined };
    try { await write(account, next); }
    catch (error) { if (mine(account).draft === next) mine(account).draft = before; throw error; }
}
/** The press of this quote was bought, wherever it was settled. Another quote's press says nothing of this form. */
export async function markDraftBought(account: string, quoteId: string, requestId: string): Promise<void> {
    const draft = await loadVideoDraft(account);
    if (draft?.pressed === quoteId && getCacheUser() === account) await write(account, { ...draft, bought: requestId }).catch(ignore);
}
export function clearVideoDraft(account: string): void {
    mine(account).draft = null;
    queue(account, () => userDocStorage.remove(slot(account))).catch(ignore);
}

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
