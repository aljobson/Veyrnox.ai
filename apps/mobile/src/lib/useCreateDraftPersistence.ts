import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { OptionValues } from '../components/CreateOptions';
import type { ApiClient } from './api';
import { getCacheUser } from './appCache';
import { captureHandoffOwner } from './accountHandoffStore';
import { startDraftRecovery } from './createDraftRecoveryFence';
import { captureSignupDecision } from './signupDraft';
import { saveDraft } from './createDraftStore';
import type { DraftForm } from './draftWords';
import { SAVED_DRAFT_VERSION, type CreateDraft } from './createOptions';
import type { Cinema } from './cinemaCamera';
import type { Picks } from './oddlingsBuilder';

type Form = { model: { id: string } | null; prompt: string; duration: number | null; opts: OptionValues; cameraOn: boolean; cinema: Cinema; characterOn: boolean; character: Picks };
type Services = { api: Pick<ApiClient, 'request'>; beginSessionTask: () => { current: () => boolean } };

export function useCreateDraftPersistence({ model, prompt, duration, opts, cameraOn, cinema, characterOn, character }: Form, sceneServices: RefObject<Services>) {
    // The newest unsaved draft, so leaving the screen (to buy credits, say) never loses the last words typed.
    const unsaved = useRef<{ draft: CreateDraft; owner: string | undefined; current: () => boolean; arrivalShown: boolean; edited: boolean; form: DraftForm } | null>(null);
    const draftReady = useRef(false), arrivalShown = useRef(false);
    const draftForm = useRef<DraftForm>(new Set());
    const draftRecovery = useRef<ReturnType<typeof startDraftRecovery> | null>(null);
    const [readyVersion, setReadyVersion] = useState(0);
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
        const draft: CreateDraft = { v: SAVED_DRAFT_VERSION, modelId: model.id, prompt, duration, aspect: opts.aspect, count: opts.count, seed: opts.seed, negative: opts.negative, voice: opts.voice, audioSeconds: opts.audioSeconds, loop: opts.loop === true, cinemaOn: cameraOn, cinema, characterOn, character };
        const owner = getCacheUser(), ownerCurrent = captureHandoffOwner();
        const session = sceneServices.current.beginSessionTask();
        const decision = captureSignupDecision();
        const current = () => ownerCurrent() && session.current() && decision();
        const shown = arrivalShown.current, edited = draftRecovery.current.edited(), form = draftForm.current;
        unsaved.current = { draft, owner, current, arrivalShown: shown, edited, form };
        const id = setTimeout(() => {
            unsaved.current = null;
            if (current()) saveDraft(draft, undefined, owner, sceneServices.current.api, current, shown, edited, undefined, form).catch(() => undefined);
        }, 600);
        return () => clearTimeout(id);
    }, [model, prompt, duration, opts, cameraOn, cinema, characterOn, character, readyVersion, sceneServices]);
    const flushDraft = useCallback(async () => {
        const draft = unsaved.current;
        unsaved.current = null;
        if (draft?.current()) await saveDraft(draft.draft, undefined, draft.owner, sceneServices.current.api, draft.current, draft.arrivalShown, draft.edited, undefined, draft.form).catch(() => undefined);
    }, [sceneServices]);
    // Closing the screen saves what was typed in the last moments too.
    useEffect(() => () => void flushDraft(), [flushDraft]);
    return { unsaved, draftReady, draftForm, editDraft, beginRecovery, finishRecovery, flushDraft };
}
