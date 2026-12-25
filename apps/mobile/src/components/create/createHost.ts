import { useEffect, useRef, type ReactNode } from 'react';
import { subscribeRequestedCreateType, takeRequestedCreateType, type FormType, type RequestedType } from '../../lib/createType';
import type { CreateRoute } from './useModelSwitch';
import type { CreateEntry } from './createEntry';
import { getCacheUser } from '../../lib/appCache';
import { phoneDraft } from '../../lib/createDraftStore';
import { draftSavesSettled, draftTurn } from '../../lib/createDraftTurn';

/** What the Create tab adds to the form it shows. The pushed page has none. */
export interface CreateHost {
    /** Shows another model in place, without leaving the tab. */
    readonly open: (entry: CreateEntry) => void;
    /** Image or Video before the form has a model to carry words from. */
    readonly type: FormType;
    readonly openType: (type: FormType, words?: string) => void;
    /** The form could not load: try again, or go back to a model that works. */
    readonly recover: () => void;
    /** True once, when the person first opens the tab. */
    readonly askConsent: boolean;
    readonly onConsentAsked: () => void;
    /** A question that comes before the first creation. It takes the place of the empty result panel. */
    readonly question: ReactNode;
    readonly below: ReactNode;
}
export const entryOf = (route: CreateRoute): CreateEntry => route.params as unknown as CreateEntry;

type Waiting = { readonly blocked: boolean; readonly words: string; readonly onHold?: (words: string) => void };
const FREE: Waiting = { blocked: false, words: '' };

/**
 * Answers Image or Video chosen on the Song or Music Video page, also when it was chosen before this screen existed.
 * A form is active only in front: a model switch that starts while another page covers it is dropped.
 * A form that is sending or uploading answers when that is done. Words typed in it in the meantime are newer, so they stay.
 */
export function useRequestedType(openType: (type: FormType, words: string) => unknown, active: boolean, form: Waiting = FREE) {
    const latest = useRef({ openType, form });
    useEffect(() => { latest.current = { openType, form }; });
    const held = useRef<(RequestedType & { readonly over: string; readonly owner: string | undefined }) | null>(null);
    const { blocked } = form;
    useEffect(() => {
        if (!active) return;
        const answer = () => {
            const asked = takeRequestedCreateType(), now = latest.current;
            if (asked) held.current = { ...asked, over: now.form.words, owner: getCacheUser() };
            const next = held.current;
            if (!next) return;
            if (blocked) { if (asked) now.form.onHold?.(asked.words); return; }
            held.current = null;
            if (next.owner === getCacheUser()) void now.openType(next.type, next.over === now.form.words ? next.words : '');
        };
        answer();
        return subscribeRequestedCreateType(answer);
    }, [active, blocked]);
}

const REFRESH_MS = 60_000;
type Form = {
    turn: { readonly current: object }; blocked: () => boolean; hasFiles: boolean; hasWords: boolean;
    opens: (modelId: string) => boolean; takeWords: (words: string) => void; resaveDraft: () => void; refresh: (blocked: () => boolean) => void;
};
/**
 * Coming back to the tab. Words typed in a page that was open on top are newer, so the form takes them over; a page that was
 * only looked at, or whose words were sent, gives way to what is still on screen here. Prices are read again after a while.
 * With files here the form stays as it is and takes only the words: a draft holds no files, so opening it would lose them.
 * Nothing changes while a request, a retry or a result is on screen.
 */
export function useCreateTabReturn(open: CreateHost['open'] | undefined, front: boolean, form: Form) {
    const latest = useRef(form);
    useEffect(() => { latest.current = form; });
    const seen = useRef(false), read = useRef(0);
    useEffect(() => {
        if (!open || !front) return;
        if (!seen.current) { seen.current = true; read.current = Date.now(); return; }
        let live = true;
        const owner = getCacheUser();
        const still = () => live && owner === getCacheUser() && !latest.current.blocked();
        // The page that closed saves its last words in the same moment: look after it has.
        const timer = setTimeout(async () => {
            if (!still()) return;
            const turn = draftTurn(latest.current.turn.current);
            if (turn === 'theirs') {
                await draftSavesSettled();
                const draft = await phoneDraft(owner);
                // Typed here in the meantime: those words are the newest now.
                if (!still() || draftTurn(latest.current.turn.current) !== 'theirs') return;
                if (draft && latest.current.opens(draft.modelId)) {
                    if (!latest.current.hasFiles) { open({ modelId: draft.modelId }); return; }
                    if (draft.prompt) latest.current.takeWords(draft.prompt);
                }
            } else if (turn === 'untouched' && latest.current.hasWords) latest.current.resaveDraft();
            if (Date.now() - read.current < REFRESH_MS) return;
            read.current = Date.now();
            latest.current.refresh(() => !still());
        }, 0);
        return () => { live = false; clearTimeout(timer); };
    }, [open, front]);
}
