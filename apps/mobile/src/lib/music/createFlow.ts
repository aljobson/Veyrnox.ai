import { ApiError, type ApiClient } from '../api';
import { conflictDraft, createQuoteWithContractRefresh, getCustomDraft, getEntitlements, isContractStale, saveCustomDraft, startGeneration } from './client';
import { beforeOrder, createOrderAttempts, resending } from './orderAttempts';
import { createGenerationTracker } from './queue';
import { buildCustomQuote, buildSimpleQuote, clampDuration, effectiveInput, normalizeInput, quoteBlockers } from './createForm';
import { createQuoteGate } from './shared';
import { isMusicOff, probeMusic } from './probe';
import { isOffline } from '../networkState';
import { musicVoiceSettings, splitMusicStyleDirection } from './musicStyleDirection';
import type { MusicDraft, MusicEntitlements, MusicGeneration, MusicInputSnapshot, MusicQuote } from './types';
const empty: MusicInputSnapshot = { mode: 'simple', model_id: '', prompt: '', title: '', lyrics: '', styles: '', instrumental: true, duration: 60,
    variety: 50, styleInfluence: 0, excludeStyles: '', sunoModel: 'v6', vocalGender: 'auto', weirdness: 0.5,
    bpm: '', keyScale: '', timeSignature: '' };
/** What each side of the form keeps for itself. The length and the styles to leave out belong to both. */
const SIDE_FIELDS = ['instrumental', 'vocalGender', 'sunoModel', 'styleInfluence', 'weirdness', 'variety'] as const;
type Side = Pick<MusicInputSnapshot, 'model_id' | typeof SIDE_FIELDS[number]>;
const sideOf = ({ model_id, instrumental, vocalGender, sunoModel, styleInfluence, weirdness, variety }: MusicInputSnapshot): Side =>
    ({ model_id, instrumental, vocalGender, sunoModel, styleInfluence, weirdness, variety });
/** Where a Suno song with the person's own lyrics starts, as on the web. */
const SUNO_LYRICS_START = { instrumental: false, sunoModel: 'v6', vocalGender: 'auto', styleInfluence: 50, weirdness: 0.5, variety: 25 } as const;
type State = Readonly<{
    status: 'loading' | 'on' | 'off' | 'error'; entitlements: MusicEntitlements | null;
    input: MusicInputSnapshot; rights: boolean; draft: MusicDraft | null; conflict: MusicDraft | null;
    busy: boolean; error: string | null; previousText: Pick<MusicInputSnapshot, 'title' | 'lyrics' | 'styles'> | null;
    // True while the form shows words that came from the saved server draft, so the screen can say so and offer Start fresh.
    restored: boolean;
    // Background save of the custom draft (gap 5): 'saving' while a save runs, 'saved' after one succeeds.
    saveStatus: 'idle' | 'saving' | 'saved';
}>;
/** Same pause as web (useMusicCustomDraft.js): the custom draft is saved this long after the last edit. */
export const MUSIC_AUTOSAVE_DELAY_MS = 650;
const AUTOSAVE_FIELDS = ['title', 'lyrics', 'styles', 'model_id', 'songLanguage'] as const;
type DraftWords = Pick<MusicInputSnapshot, typeof AUTOSAVE_FIELDS[number]>;
const draftWords = ({ title, lyrics, styles, model_id, songLanguage }: DraftWords): DraftWords => ({ title, lyrics, styles, model_id, ...(songLanguage !== undefined ? { songLanguage } : {}) });
const TEXT_FIELDS = ['title', 'lyrics', 'styles'] as const;
type TextField = typeof TEXT_FIELDS[number];
/** Saved words that differ from the given ones: only the person may decide which of the two to keep. */
const hasOtherWords = (saved: MusicDraft, mine: Pick<DraftWords, TextField>) => TEXT_FIELDS.some(key => saved[key]) && TEXT_FIELDS.some(key => saved[key] !== mine[key]);
export function createMusicCreateFlow(api: ApiClient, tracker: ReturnType<typeof createGenerationTracker>) {
    const attempts = createOrderAttempts<MusicQuote, MusicInputSnapshot, MusicGeneration>({ name: 'create', slot: 'create',
        send: (order, key) => startGeneration(order.repeated ? resending(api) : api, order.quoteId, key, order.contract) }), gate = createQuoteGate();
    let state: State = { status: 'loading', entitlements: null, input: empty, rights: false, draft: null, conflict: null, busy: false, error: null, previousText: null, restored: false, saveStatus: 'idle' };
    let disposed = false, loading = false, confirming = false, refreshing = false;
    // Autosave: one save in flight at most; edits made meanwhile are saved by the next run.
    let autosaveTimer: ReturnType<typeof setTimeout> | null = null, autosaveDirty = false, autosaveFailed = false;
    let autosaveRun: Promise<void> | null = null, contractRefreshed = false, reviewSaving = false;
    // Why the saved draft did not load. Without it nothing in the custom form can be saved.
    let draftError: string | null = null;
    // Leaving custom mode: its unsaved words wait here for their save, apart from anything typed in simple mode.
    let leaving: DraftWords | null = null;
    // Waiting for the return to custom mode: a choice the person has to make, or words typed before the draft loaded.
    let parked: { conflict: MusicDraft | null } | null = null;
    // The custom form as the person left it. Simple mode shares its fields and clears them after a song.
    let leftForm: (Pick<DraftWords, TextField> & { simpleTitle: boolean }) | null = null;
    // Not the person's edits in custom mode: a title typed in simple mode, and fields emptied after a custom song.
    let simpleTitle = false;
    const emptied = new Set<TextField>();
    // The settings of the side that is not on screen, so a look at the other side changes nothing.
    const sides: Partial<Record<MusicInputSnapshot['mode'], Side>> = {};
    const listeners = new Set<() => void>();
    const emit = () => listeners.forEach(fn => fn());
    const update = (patch: Partial<State>) => {
        if (disposed) return;
        state = { ...state, ...patch };
        // The error and its Retry stay in the custom form until the draft loads, whatever the person does there.
        if (draftError && !state.error && !state.draft && state.input.mode === 'custom') state = { ...state, error: draftError };
        emit();
    };
    const errorCode = (error: unknown) => error instanceof ApiError
        ? error.code === 'concurrency_limit' ? 'no_slot' : error.code === 'insufficient_balance' ? 'not_affordable' : error.code
        : error instanceof Error ? error.message : 'network';
    function off() { draftError = null; gate.invalidate(); attempts.invalidate(); tracker.off(); update({ status: 'off', busy: false, error: null }); }
    const stopTracker = tracker.subscribe(() => { if (tracker.snapshot().state === 'off' && state.status !== 'off') off(); });
    function fail(error: unknown) {
        if (isMusicOff(error)) { off(); return; }
        const conflict = conflictDraft(error);
        update({ error: conflict ? 'conflict' : errorCode(error), conflict: conflict ?? state.conflict });
    }
    function edit(patch: Partial<MusicInputSnapshot>, rights = state.rights) {
        gate.invalidate(); attempts.invalidate();
        const before = state.input, shownConflict = state.conflict;
        const stay = before.mode === 'custom' && (patch.mode ?? before.mode) === 'custom';
        let input = { ...before, ...patch };
        const e = state.entitlements;
        if (e) {
            if (patch.mode && !e.models.find(m => m.id === input.model_id)?.generation_modes.includes(patch.mode)) {
                input.model_id = e.models.find(m => m.available && m.generation_modes.includes(input.mode))?.id ?? '';
            }
            const model = e.models.find(m => m.id === input.model_id);
            if (model) {
                const switched = !!patch.mode && patch.mode !== before.mode;
                if (switched) sides[before.mode] = sideOf(before);
                const kept = switched && patch.mode ? sides[patch.mode] : undefined;
                if (kept?.model_id === model.id) input = { ...input, ...kept, ...patch, model_id: model.id };
                else if (switched && patch.mode === 'custom' && model.provider_contract === 'crun-suno-v1') input = { ...input, ...SUNO_LYRICS_START };
                input = normalizeInput(input, model);
            }
        }
        if (input.title !== before.title) simpleTitle = input.mode !== 'custom';
        if (input.mode === 'custom') TEXT_FIELDS.forEach(key => { if (input[key] !== before[key]) emptied.delete(key); });
        // Typing on does not answer the choice between the saved words and these.
        const open = stay ? shownConflict : null;
        update({ input, rights, busy: false, error: open ? 'conflict' : null, conflict: open, ...(patch.mode === 'simple' ? { restored: false } : {}) });
        if (input.mode !== 'custom') { if (before.mode === 'custom') leaveCustom(before, shownConflict); return; }
        // Opening custom mode counts as an edit only when it brings different words; simple-mode typing alone never does.
        const edited = AUTOSAVE_FIELDS.some(key => key in patch && (before.mode === 'custom' || patch[key] !== before[key]));
        // New words may refresh a stale contract once more; a server that keeps refusing is never asked in a loop.
        if (edited) { autosaveDirty = true; autosaveFailed = false; contractRefreshed = false; }
        if (before.mode !== 'custom') enterCustom();
        if (edited || leaving) scheduleAutosave();
    }
    /** The form's words for a save; a field the app emptied keeps its saved words until the person types there. */
    function formWords(input = state.input): DraftWords {
        const word = (key: TextField) => (emptied.has(key) && state.draft?.[key]) || input[key];
        const songLanguage = input.instrumental ? (input.songLanguage && input.songLanguage !== 'auto' ? 'auto' : undefined) : input.songLanguage;
        return { title: word('title'), lyrics: word('lyrics'), styles: word('styles'), model_id: input.model_id, ...(songLanguage !== undefined ? { songLanguage } : {}) };
    }
    function leaveCustom(before: MusicInputSnapshot, conflict: MusicDraft | null) {
        leftForm = { title: before.title, simpleTitle, lyrics: before.lyrics, styles: before.styles };
        if (conflict || (autosaveDirty && !state.draft)) { parked = { conflict }; leaving = null; }
        else if (autosaveDirty) leaving = formWords(before);
        autosaveDirty = false;
        void runAutosave();
    }
    function enterCustom() {
        if (leftForm) {
            const { title, lyrics, styles } = leftForm, now = state.input;
            const back = simpleTitle && !leftForm.simpleTitle && !!title;
            if (back) simpleTitle = false;
            update({ input: { ...now, title: back ? title : now.title, lyrics: now.lyrics || lyrics, styles: now.styles || styles } });
            leftForm = null;
        }
        if (!parked) return;
        if (parked.conflict) update({ conflict: parked.conflict, error: 'conflict' });
        parked = null; autosaveDirty = true; scheduleAutosave();
    }
    /** The person chose which words to keep: nothing older may be saved or come back after that. */
    function chosen() { clearAutosaveTimer(); autosaveDirty = false; contractRefreshed = false; leaving = null; parked = null; simpleTitle = false; emptied.clear(); }
    /** A saved title belongs to the custom form, also when it was first typed in simple mode: simple mode may no longer change it. */
    function titleSaved(title: string) {
        if (!title) return;
        if (state.input.mode === 'custom') { if (state.input.title === title) simpleTitle = false; }
        else if (leftForm?.title === title) leftForm = { ...leftForm, simpleTitle: false };
    }
    const canAutosave = () => !disposed && state.status === 'on' && (state.input.mode === 'custom' || !!leaving) && !!state.draft
        && !!state.entitlements?.custom_drafts.available && !state.conflict;
    function clearAutosaveTimer() { if (autosaveTimer) { clearTimeout(autosaveTimer); autosaveTimer = null; } }
    function scheduleAutosave() {
        clearAutosaveTimer();
        if (!canAutosave()) return;
        autosaveTimer = setTimeout(() => { autosaveTimer = null; void runAutosave(); }, MUSIC_AUTOSAVE_DELAY_MS);
    }
    function runAutosave(): Promise<void> {
        clearAutosaveTimer();
        if (autosaveRun || reviewSaving) return autosaveRun ?? Promise.resolve();
        if (!(autosaveDirty || leaving) || !canAutosave() || isOffline()) {
            if (state.saveStatus === 'saving') update({ saveStatus: 'idle' }); // nothing is being saved any more
            return Promise.resolve();
        }
        const left = leaving, draft = state.draft!, input = left ?? formWords();
        if (left) leaving = null; else autosaveDirty = false;
        autosaveFailed = false;
        // Unsaved again: back in the form's queue, or in the leaving queue when the form no longer shows these words.
        const requeue = () => { if (left || state.input.mode !== 'custom') leaving ??= input; else autosaveDirty = true; };
        const park = (conflict: MusicDraft) => { parked = { conflict }; leaving = null; update({ saveStatus: 'idle' }); };
        update({ saveStatus: 'saving' });
        autosaveRun = (async () => {
            try {
                const saved = await saveCustomDraft(api, { provider_contract: draft.provider_contract, draft_id: draft.id,
                    revision: draft.revision, model_id: input.model_id, lyrics: input.lyrics, styles: input.styles, title: input.title,
                    ...(input.songLanguage !== undefined ? { song_language: input.songLanguage } : {}) });
                if (disposed) return;
                contractRefreshed = false; titleSaved(input.title);
                // Never let an older save's result overwrite newer local text; keep the highest revision seen.
                const current = state.draft ?? draft;
                update({ draft: { ...saved, revision: Math.max(current.revision, saved.revision) }, saveStatus: autosaveDirty || leaving ? 'saving' : 'saved' });
            } catch (error) {
                if (disposed) return;
                if (isMusicOff(error)) { off(); return; }
                const conflict = conflictDraft(error);
                // In simple mode the choice would replace the wrong form, so it waits for the return to custom mode.
                if (conflict && state.input.mode !== 'custom') { park(conflict); return; }
                if (conflict) { autosaveDirty = true; fail(error); update({ saveStatus: 'idle' }); return; }
                if (isContractStale(error) && !contractRefreshed) {
                    // As review() does: take the fresh draft identity and keep the words on screen.
                    contractRefreshed = true; requeue();
                    try {
                        const fresh = await getCustomDraft(api);
                        if (disposed) return;
                        const shown = state.input.mode === 'custom';
                        const ask = (!!leaving && hasOtherWords(fresh, leaving)) || (shown && hasOtherWords(fresh, formWords()));
                        update({ draft: fresh });
                        // Each contract has its own saved words and revisions, so compare the words.
                        if (ask && !shown) { park(fresh); return; }
                        if (ask) { autosaveDirty = true; update({ conflict: fresh, error: 'conflict' }); }
                    } catch { autosaveFailed = true; contractRefreshed = false; }
                    update({ saveStatus: 'idle' }); return;
                }
                // Network and other errors are silent; the next edit or flush retries.
                requeue(); autosaveFailed = true; update({ saveStatus: 'idle' });
            } finally {
                autosaveRun = null;
                if (!autosaveFailed) { if (leaving) void runAutosave(); else if (autosaveDirty) scheduleAutosave(); }
            }
        })();
        return autosaveRun;
    }
    /** Saves pending edits now (screen closed or app sent to background). */
    async function flushAutosave() {
        clearAutosaveTimer();
        while (autosaveRun) await autosaveRun;
        autosaveFailed = false;
        if (leaving) { await runAutosave(); while (autosaveRun) await autosaveRun; }
        if (!autosaveFailed) await runAutosave();
    }
    /** Saved words that name a voice sing with it: the Vocals choice and the words never say different things. */
    function withSavedVoice(input: MusicInputSnapshot): MusicInputSnapshot {
        const { voice } = splitMusicStyleDirection(input.styles).direction;
        const model = state.entitlements?.models.find(m => m.id === input.model_id);
        return voice && model ? normalizeInput({ ...input, ...musicVoiceSettings(voice) }, model) : input;
    }
    /** The saved draft's model, only while it can still make a custom song. */
    const savedModel = (draft: MusicDraft) => state.entitlements?.models.find(m => m.id === draft.model_id && m.available && m.generation_modes.includes('custom'));
    async function loadDraft() {
        if (disposed || state.status !== 'on' || state.draft || state.input.mode !== 'custom' || !state.entitlements?.custom_drafts.available) return;
        const token = gate.start(); draftError = null; update({ busy: true, error: null });
        try {
            const draft = await getCustomDraft(api);
            if (disposed || state.status !== 'on') return;
            // Left meanwhile: the next visit loads it again, so its words are never skipped unseen.
            if (!gate.isLatestStart(token) || state.draft || state.input.mode !== 'custom') return;
            const form = state.input, typed = autosaveDirty && Boolean(form.lyrics || form.styles || (form.title && !simpleTitle));
            if (typed && hasOtherWords(draft, form)) { update({ draft, conflict: draft, error: 'conflict' }); return; }
            if (typed || !TEXT_FIELDS.some(key => draft[key])) { update({ draft }); return; }
            autosaveDirty = false;
            if (draft.title) simpleTitle = false;
            const model = savedModel(draft);
            update({ draft, restored: true, input: withSavedVoice({ ...form, lyrics: draft.lyrics, styles: draft.styles, title: draft.title || form.title,
                ...(model ? { model_id: model.id } : {}) }) });
        } catch (error) {
            if (disposed) return;
            if (isMusicOff(error)) fail(error);
            // Also when the person typed meanwhile: their words stay unsaved until a Retry loads the draft.
            else if (gate.isLatestStart(token)) { draftError = errorCode(error); update({}); }
        } finally {
            if (gate.isLatestStart(token)) update({ busy: false });
            if (autosaveDirty) scheduleAutosave(); // typed while the draft loaded
        }
    }
    return {
        attempts, tracker, snapshot: () => state,
        subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
        async load() {
            if (disposed || loading || state.status === 'off' || state.status === 'on') return;
            loading = true; update({ status: 'loading' });
            // First the order that may still wait for its answer: a phone that cannot tell must not sell it again.
            const result = await probeMusic(async () => { await attempts.restore(); return getEntitlements(api); }); loading = false;
            if (disposed || tracker.snapshot().state === 'off') return;
            if (result.state === 'off' || (result.state === 'on' && !result.data.available)) { off(); return; }
            if (result.state === 'error') { update({ status: 'error', error: result.code }); return; }
            // A plan-only catalog still needs an editable form. quoteBlockers keeps it out of review.
            const model = result.data.models.find(m => m.available && m.generation_modes.includes('simple'))
                ?? result.data.models.find(m => m.requires_paid_plan && m.generation_modes.includes('simple'));
            update({ status: 'on', entitlements: result.data, input: model
                // Suno sings by default, as on the web; models without a voice stay instrumental through normalizeInput.
                ? normalizeInput({ ...empty, ...(model.provider_contract === 'crun-suno-v1' ? { variety: 25, styleInfluence: 50, instrumental: false } : {}),
                    model_id: model.id, duration: model.controls.duration_seconds?.default
                    ?? model.limits?.duration_seconds.default ?? empty.duration }, model) : empty });
        },
        edit, loadDraft, flushAutosave,
        /** Clears the restored draft's words and settings from the form; the next review saves the new words over it. */
        startFresh() {
            emptied.clear();
            const suno = state.entitlements?.models.find(m => m.id === state.input.model_id)?.provider_contract === 'crun-suno-v1';
            edit({ title: '', lyrics: '', styles: '', ...(suno ? SUNO_LYRICS_START : {}) }, false); update({ restored: false });
        },
        async refreshEntitlements() {
            if (disposed || refreshing || state.status !== 'on' || !state.entitlements) return;
            refreshing = true;
            try {
                const result = await probeMusic(() => getEntitlements(api));
                if (disposed || state.status !== 'on') return;
                if (result.state === 'off' || (result.state === 'on' && !result.data.available)) { off(); return; }
                // A background refresh failure must not replace submission recovery state.
                if (result.state === 'error') return;
                const previous = state.entitlements.models.find(m => m.id === state.input.model_id);
                const model = result.data.models.find(m => m.id === state.input.model_id);
                const duration = model ? clampDuration(state.input.duration, model) : state.input.duration;
                if (duration !== state.input.duration || modelChanged(previous, model)) {
                    gate.invalidate();
                    // invalidate keeps ambiguous and in-flight attempts, including their original input/key.
                    attempts.invalidate();
                }
                update({ entitlements: result.data, input: { ...state.input, duration } });
            } finally { refreshing = false; }
        },
        async review() {
            if (disposed || state.status !== 'on' || !state.entitlements || state.conflict || confirming || attempts.snapshot()?.phase === 'AMBIGUOUS') return;
            // Review saves the words itself; an autosave in flight finishes first so the two never race.
            while (autosaveRun) { await autosaveRun; if (disposed || state.status !== 'on' || !state.entitlements || state.conflict) return; }
            const e = state.entitlements, input = state.input, rights = state.rights;
            const blockers = quoteBlockers({ input, entitlements: e, rights, activeCount: tracker.activeCount() });
            if (blockers.length) { update({ error: blockers[0] }); return; }
            const model = e.models.find(m => m.id === input.model_id)!;
            const captured = effectiveInput(input, model);
            let preparedInput = captured;
            const token = gate.start(); attempts.invalidate(); update({ busy: true, error: null, conflict: null });
            try {
                let refreshed = false, replaced = false;
                const refreshedPayload = async () => {
                    if (refreshed) throw new ApiError(409, 'contract_stale');
                    refreshed = true;
                    const fresh = await getEntitlements(api);
                    const freshModel = fresh.models.find(m => m.id === captured.model_id && m.available && m.generation_modes.includes(captured.mode));
                    if (!freshModel) throw new ApiError(409, 'model_unavailable');
                    const nextInput = effectiveInput({ ...captured, model_id: freshModel.id }, freshModel);
                    if (captured.mode === 'simple') {
                        preparedInput = nextInput;
                        update({ entitlements: fresh, input: { ...state.input, instrumental: nextInput.instrumental,
                            duration: nextInput.duration, model_id: nextInput.model_id } });
                        return buildSimpleQuote(nextInput, fresh);
                    }
                    const serverDraft = await getCustomDraft(api);
                    // Edited or left custom mode meanwhile: the review is abandoned, and the newer words must not be replaced.
                    if (!gate.isCurrent(token)) throw new ApiError(409, 'contract_stale');
                    const activeInput = effectiveInput({ ...captured, model_id: freshModel.id, title: serverDraft.title,
                        lyrics: serverDraft.lyrics, styles: serverDraft.styles }, freshModel);
                    preparedInput = activeInput; replaced = true; simpleTitle = false; emptied.clear();
                    update({ entitlements: fresh, draft: serverDraft, previousText: {
                        title: captured.title, lyrics: captured.lyrics, styles: captured.styles,
                    }, input: { ...state.input, model_id: freshModel.id, title: serverDraft.title,
                        lyrics: serverDraft.lyrics, styles: serverDraft.styles,
                        instrumental: activeInput.instrumental, duration: activeInput.duration } });
                    return buildCustomQuote(activeInput, fresh, serverDraft, rights);
                };
                let payload;
                if (input.mode === 'custom') {
                    if (!state.draft) throw new Error('draft_required');
                    let draft: MusicDraft | undefined;
                    // This save covers every pending autosave; edits made while it runs autosave afterwards.
                    clearAutosaveTimer(); autosaveDirty = false; autosaveFailed = false; leaving = null; reviewSaving = true;
                    // Not saved after all: the next flush retries once, with the words on screen by then.
                    const owe = () => {
                        if (state.input.mode !== 'custom') leaving ??= formWords(input);
                        else if (!autosaveDirty) { autosaveDirty = true; autosaveFailed = true; }
                    };
                    try {
                        const saveLang = input.instrumental ? (input.songLanguage && input.songLanguage !== 'auto' ? 'auto' : undefined) : input.songLanguage;
                        draft = await saveCustomDraft(api, { provider_contract: state.draft.provider_contract, draft_id: state.draft.id,
                            revision: state.draft.revision, model_id: input.model_id, lyrics: input.lyrics,
                            styles: input.styles, title: input.title,
                            ...(saveLang !== undefined ? { song_language: saveLang } : {}) });
                        titleSaved(input.title);
                    } catch (error) {
                        const conflict = conflictDraft(error), left = state.input.mode !== 'custom';
                        // A conflict is the person's choice, never a retry; after leaving it waits for the return.
                        if (conflict) { if (left) { parked = { conflict }; leaving = null; } else if (!gate.isCurrent(token)) fail(error); throw error; }
                        if (left || !isContractStale(error)) { owe(); throw error; }
                        try { payload = await refreshedPayload(); } catch (failure) { if (!replaced) owe(); throw failure; }
                    } finally {
                        reviewSaving = false;
                        if (autosaveDirty && !autosaveFailed) scheduleAutosave();
                        else if (!leaving && state.saveStatus === 'saving') update({ saveStatus: draft ? 'saved' : 'idle' });
                    }
                    if (disposed) return;
                    // A stale save still reached the server: keep what it stored there, and the newer text in the form.
                    if (draft && (!gate.unchanged(token) || state.status !== 'on')) {
                        update({ draft: { ...draft, revision: Math.max(state.draft.revision, draft.revision) } });
                        return;
                    }
                    if (draft) { update({ draft }); payload = buildCustomQuote(captured, e, draft, rights); }
                } else payload = buildSimpleQuote(captured, e);
                if (!gate.isCurrent(token)) return;
                const quote = await createQuoteWithContractRefresh(api, payload!, refreshedPayload);
                if (disposed || !gate.isCurrent(token) || state.status !== 'on') return;
                // CRUN simple instrumental quotes with a chosen duration (e.g. 180s) or title promote providerMode to
                // 'custom' in music_create_quote, returning mode: 'custom' on a valid 201 quote for a Describe request.
                const describeCustomInstrumental = captured.mode === 'simple'
                    && quote.mode === 'custom'
                    && quote.provider_contract === 'crun-suno-v1'
                    && captured.instrumental;
                if (quote.model_id !== captured.model_id || (quote.mode !== captured.mode && !describeCustomInstrumental)) {
                    throw new ApiError(201, 'bad_response');
                }
                attempts.prepare(quote, { ...preparedInput, ...(preparedInput.mode === 'simple'
                    ? { prompt: preparedInput.prompt.trim(), title: preparedInput.title.trim() } : {}) });
            } catch (error) { if (!disposed && (isMusicOff(error) || gate.isCurrent(token))) fail(error); }
            finally {
                if (gate.isLatestStart(token)) update({ busy: false });
                if (leaving) void runAutosave();
            }
        },
        async confirm() {
            const pending = attempts.snapshot(), e = state.entitlements;
            if (disposed || state.status !== 'on' || !pending || !e || confirming) return;
            // Today's form and model limits cannot decide the answer to an order that was already sent.
            const blockers = pending.quote ? quoteBlockers({ input: pending.input, entitlements: e, rights: !pending.input.instrumental,
                quote: pending.quote, activeCount: tracker.activeCount() }) : [];
            if (blockers.length) { update({ error: blockers[0] }); return; }
            const revision = gate.current();
            confirming = true; update({ busy: true, error: null });
            try {
                await beforeOrder('/api/v1/music/generations', !pending.quote);
                // Words changed while the connection was tried took their price with them.
                if (disposed || attempts.snapshot() !== pending) return;
                const result = await attempts.confirm();
                if (disposed || !result) return;
                const sent = pending.input ?? { ...empty, instrumental: false };
                tracker.add(result, sent);
                // The generation owns the text it was sent with; clear only that, never edits made while it was in flight.
                const same = (a: string, b: string) => a.trim() === b.trim();
                const now = state.input;
                // A simple song never used the custom form's words.
                const keep = sent.mode === 'simple' && now.mode === 'custom';
                const clear = (k: 'prompt' | 'title' | 'lyrics' | 'styles' | 'excludeStyles') => same(now[k], sent[k]) && !(keep && k !== 'prompt') ? '' : now[k];
                if (sent.mode === 'custom') for (const key of TEXT_FIELDS) {
                    const custom: string = (now.mode === 'custom' ? now : leftForm)?.[key] ?? '';
                    if (!custom || !same(custom, sent[key])) continue;
                    emptied.add(key);
                    if (now.mode !== 'custom' && leftForm) leftForm = { ...leftForm, [key]: '' };
                }
                if (now.mode !== 'custom' && same(now.title, sent.title)) simpleTitle = true;
                const next = { ...now, prompt: clear('prompt'), title: clear('title'), lyrics: clear('lyrics'),
                    styles: clear('styles'), excludeStyles: clear('excludeStyles') };
                update({ entitlements: { ...state.entitlements!, balance: result.balance_after },
                    input: next.prompt === '' && next.styles === '' ? { ...next, vocalGender: 'auto' } : next, previousText: null });
                void getEntitlements(api).then((fresh) => {
                    // The accepted generation owns the post-debit balance. A
                    // concurrent entitlement read may have started from an
                    // older replica/snapshot. Reject only that exact old quote
                    // balance; preserve any genuinely newer balance instead.
                    const balance = fresh.balance === pending.quote?.balance && result.balance_after !== pending.quote.balance
                        ? result.balance_after : fresh.balance;
                    if (!disposed) update({ entitlements: { ...fresh, balance } });
                }).catch(() => { /* keep the confirmed balance projection */ });
            } catch (error) {
                if (!disposed) {
                    if (!gate.unchanged(revision)) attempts.invalidate();
                    if (error instanceof ApiError && error.code === 'daily_allowance_stale') {
                        attempts.invalidate();
                        try { update({ entitlements: await getEntitlements(api) }); } catch { /* keep the last safe projection */ }
                    }
                    fail(error);
                }
            }
            finally { confirming = false; update({ busy: false }); }
        },
        startOver() { if (!confirming) { attempts.startOver(); update({ error: null }); } },
        useServer() {
            const draft = state.conflict; if (!draft) return;
            const model = savedModel(draft);
            edit({ title: draft.title, lyrics: draft.lyrics, styles: draft.styles, ...(model ? { model_id: model.id } : {}) });
            update({ input: withSavedVoice(state.input) });
            // The saved words are already on the server; nothing to autosave.
            chosen();
            update({ draft, conflict: null, error: null, saveStatus: 'saved' });
        },
        keepMine() {
            const draft = state.conflict; if (!draft) return;
            gate.invalidate(); attempts.invalidate(); update({ draft, conflict: null, error: null });
            chosen(); autosaveDirty = true; scheduleAutosave();
        },
        copyPreviousText() {
            if (!state.previousText) return;
            edit(state.previousText);
            update({ previousText: null });
        },
        isDisposed: () => disposed,
        dispose() { disposed = true; clearAutosaveTimer(); gate.invalidate(); attempts.reset(); tracker.dispose(); stopTracker(); listeners.clear(); },
    };
}

function modelChanged(previous: MusicEntitlements['models'][number] | undefined, next: MusicEntitlements['models'][number] | undefined): boolean {
    return JSON.stringify(previous) !== JSON.stringify(next);
}
