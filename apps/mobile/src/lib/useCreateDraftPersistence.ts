import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { OptionValues } from '../components/CreateOptions';
import type { ApiClient } from './api';
import { getCacheUser } from './appCache';
import { captureHandoffOwner } from './accountHandoffStore';
import { startDraftRecovery } from './createDraftRecoveryFence';
import { captureSignupDecision } from './signupDraft';
import { draftIsOnPhone, saveDraft } from './createDraftStore';
import { claimDraftTurn, draftTurn, draftSavesSettled, trackDraftSave } from './createDraftTurn';
import type { DraftForm } from './draftWords';
import { SAVED_DRAFT_VERSION, draftIsEmpty, type CreateDraft } from './createOptions';
import type { Cinema } from './cinemaCamera';
import type { Picks } from './oddlingsBuilder';

type Form = { model: { id: string } | null; prompt: string; duration: number | null; opts: OptionValues; cameraOn: boolean; cinema: Cinema; characterOn: boolean; character: Picks };
type Services = { api: Pick<ApiClient, 'request'>; beginSessionTask: () => { current: () => boolean } };

export function useCreateDraftPersistence({ model, prompt, duration, opts, cameraOn, cinema, characterOn, character }: Form, sceneServices: RefObject<Services>, front = true) {
    // The newest unsaved draft, so leaving the screen (to buy credits, say) never loses the last words typed.
    const unsaved = useRef<{ draft: CreateDraft; owner: string | undefined; current: () => boolean; arrivalShown: boolean; edited: boolean; form: DraftForm } | null>(null);
    const draftReady = useRef(false), arrivalShown = useRef(false);
    const draftForm = useRef<DraftForm>(new Set());
    const turn = useRef({});
    const draftRecovery = useRef<ReturnType<typeof startDraftRecovery> | null>(null);
    const [readyVersion, setReadyVersion] = useState(0);
    // The draft the phone is known to hold, for the saved tick. Any later edit makes it differ, so the tick goes by itself.
    const [savedKey, setSavedKey] = useState<string | null>(null);
    const now: CreateDraft | null = model ? { v: SAVED_DRAFT_VERSION, modelId: model.id, prompt, duration, aspect: opts.aspect, count: opts.count, seed: opts.seed, negative: opts.negative, voice: opts.voice, audioSeconds: opts.audioSeconds, loop: opts.loop === true, cinemaOn: cameraOn, cinema, characterOn, character } : null;
    const editDraft = useCallback((change: () => void) => { draftRecovery.current?.edit(); change(); }, []);
    const beginRecovery = useCallback(() => {
        draftReady.current = false; arrivalShown.current = false; draftForm.current = new Set();
        const recovery = startDraftRecovery(getCacheUser()); draftRecovery.current = recovery;
        return recovery;
    }, []);
    const finishRecovery = useCallback((shown: boolean) => {
        arrivalShown.current = shown; draftReady.current = true;
        // Recovery can finish without changing any field, especially when the person typed while it was pending.
        setReadyVersion(value => value + 1);
    }, []);
    // Words and settings are kept as they change, so a closed app or a call does not lose them.
    useEffect(() => {
        if (!model || !draftReady.current || !draftRecovery.current?.current()) return;
        // A form that finishes opening behind another one has nothing newer to say.
        if (!front && draftTurn(turn.current) !== 'mine') return;
        const draft = now!;
        const owner = getCacheUser(), ownerCurrent = captureHandoffOwner();
        const session = sceneServices.current.beginSessionTask();
        const decision = captureSignupDecision();
        const shown = arrivalShown.current, edited = draftRecovery.current.edited(), form = draftForm.current;
        // An empty form that never held words writes nothing, so it must not cancel another form's save.
        const newest = draftIsEmpty(draft) && !form.size ? () => true : claimDraftTurn(turn.current, edited);
        const current = () => ownerCurrent() && session.current() && decision() && newest();
        unsaved.current = { draft, owner, current, arrivalShown: shown, edited, form };
        const id = setTimeout(() => {
            // Already saved by a flush, or taken away by an account change.
            if (unsaved.current?.draft !== draft) return;
            unsaved.current = null;
            if (current()) trackDraftSave(saveDraft(draft, undefined, owner, sceneServices.current.api, current, shown, edited, undefined, form))
                .then(async () => { if (!draftIsEmpty(draft) && await draftIsOnPhone(draft, owner) && current()) setSavedKey(JSON.stringify(draft)); }).catch(() => undefined);
        }, 600);
        return () => clearTimeout(id);
    }, [model, prompt, duration, opts, cameraOn, cinema, characterOn, character, readyVersion, sceneServices]); // eslint-disable-line react-hooks/exhaustive-deps -- `front` is read, but coming back alone is no change to save
    const flushDraft = useCallback(async () => {
        const draft = unsaved.current;
        unsaved.current = null;
        if (draft?.current()) await trackDraftSave(saveDraft(draft.draft, undefined, draft.owner, sceneServices.current.api, draft.current, draft.arrivalShown, draft.edited, undefined, draft.form)).catch(() => undefined);
    }, [sceneServices]);
    // Closing the screen saves what was typed in the last moments too.
    useEffect(() => () => void flushDraft(), [flushDraft]);
    // Leaving the screen saves at once, so the next form reads these words.
    useEffect(() => { if (!front) void flushDraft(); }, [front, flushDraft]);
    async function keepBeforeOffer() {
        if (!now) return false;
        const owner = getCacheUser();
        await flushDraft();
        await draftSavesSettled();
        return draftIsEmpty(now) || (owner === getCacheUser() && await draftIsOnPhone(now, owner));
    }
    const resaveDraft = useCallback(() => setReadyVersion(value => value + 1), []);
    const forgetSaved = useCallback(() => setSavedKey(null), []);
    const saved = savedKey !== null && now !== null && savedKey === JSON.stringify(now);
    return { saved, forgetSaved, turn, resaveDraft, unsaved, draftReady, draftForm, editDraft, beginRecovery, finishRecovery, keepBeforeOffer, flushDraft };
}
