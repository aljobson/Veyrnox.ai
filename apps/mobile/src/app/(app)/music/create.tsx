import { shortfall } from '../../../lib/lowBalance';
import { needsPlanForQuote, requestOffer } from '../../../lib/paywallPrompt';
import { keepSongIdea, readSongIdea } from '../../../lib/music/songIdea';
import { headerCreditsOptions } from '../../../components/HeaderChips';
import { PromptBox } from '../../../components/create/PromptBox';
import { OptionChip, OptionChipRow, ToggleChip } from '../../../components/create/OptionChip';
import { MusicModeSwitch } from '../../../components/music/MusicModeSwitch';
import { OptionSheet } from '../../../components/create/OptionSheet';
import { ComposerStatus } from '../../../components/create/ComposerStatus';
import { CreateAction } from '../../../components/create/CreateAction';
import { CreateTypeTabs, type CreateType } from '../../../components/create/CreateTypeTabs';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Keyboard, View } from 'react-native';
import { Button, Chip, Text, themedStyles, useThemedStyles } from '../../../components/ui';
import { MusicQuoteCard } from '../../../components/music/MusicQuoteCard';
import { MusicYourSongs } from '../../../components/music/MusicYourSongs';
import { MusicLyricsPanel } from '../../../components/music/MusicLyricsPanel';
import type { MusicLyricToolSet } from '../../../components/music/MusicLyricTools';
import { MusicCoWrite, MusicLyricReviewBody } from '../../../components/music/MusicCoWrite';
import { MusicOwnedSourcesCard } from '../../../components/music/MusicOwnedSourcesCard';
import { MusicReferenceLinksCard } from '../../../components/music/MusicReferenceLinksCard';
import { MusicRightsTick } from '../../../components/music/MusicRightsTick';
import { MusicStyleSheet } from '../../../components/music/MusicStyleSheet';
import { MusicNotice } from '../../../components/music/MusicNotice';
import { MusicSunoDuration } from '../../../components/music/MusicSunoControls';
import { useAuth } from '../../../auth/AuthProvider';
import { getCacheUser } from '../../../lib/appCache';
import { canMergeSmartDirectionText, mergeSmartDirectionText, type MusicSmartDirection } from '../../../components/music/MusicSmartDirectionControls';
import { terminalGeneration } from '../../../lib/music/queue';
import { useMusicCreate } from '../../../lib/music/useMusicCreate';
import { effectiveLyricsLimit, isSunoModel, modelCounterLimit, modelState, quoteBlockers, songLanguageOverhead, sunoDescribeControls } from '../../../lib/music/createForm';
import { formatLocale, plural, t } from '../../../lib/i18n';
import { ds } from '../../../theme';
import { SafeKeyboardFormScrollView } from '../../../components/SafeContentScrollView';
import { resolveMusicCreateHandoff } from '../../../lib/music/createHandoff';
import { consumeMusicLyricReview, musicLyricSelectionFits, stageMusicLyricHandoff, type MusicLyricSelection } from '../../../lib/music/lyricAssistantHandoff';
import { expandMusicStyle, musicDirectionMissing, musicVoiceSettings, replaceMusicStyleText, splitMusicStyleDirection } from '../../../lib/music/musicStyleDirection';
import { nextMusicPrompt } from '../../../lib/music/musicWriting';
import { requestCreateType } from '../../../lib/createType';
import { oneCreateBox } from '../../../lib/oneCreateBox';
import { musicReferencesEnabled } from '../../../lib/music/referenceLinks';
import { CreateBox } from '../../../components/create/CreateBox';
import { MusicStudioButton, MusicTypeRow, useBoxFiles } from '../../../components/create/MusicBoxParts';
import type { MusicInspirationSource } from '../../../lib/music';
import type { MusicSunoModel } from '../../../lib/music/types';
const KNOWN = new Set(['empty_prompt', 'lyrics_required', 'style_required', 'over_length', 'bpm_invalid', 'locked_plan', 'unavailable', 'rights', 'no_slot', 'not_affordable', 'quote_expired', 'quote_stale', 'daily_allowance_stale', 'contract_stale', 'draft_stale', 'quote_already_used', 'conflict', 'prompt_not_allowed', 'model_unavailable', 'plan_unavailable']);
const messageKey = (code: string) => code === 'rights' ? 'rights_required' : KNOWN.has(code) ? code : 'error';
// What is still missing before a price, in the website's order and words.
const HINTS = { style_required: 'app.music.suno.hint.style_required', lyrics_required: 'app.music.suno.hint.lyrics_required', rights: 'app.music.suno.hint.rights_required' } as const;
const HINT_ORDER = ['style_required', 'lyrics_required', 'rights'] as const;
const PRICE_PAUSE_MS = 700;
type Sheet = 'model' | 'version' | 'duration' | 'style' | 'language' | 'review';
// Create sessions survive Back. Sound controls rewrite the prompt, so track its origin instead of comparing text.
type SongFlow = ReturnType<typeof useMusicCreate>['flow'];
const templateStarts = new WeakSet<SongFlow>();

export default function MusicCreate() {
    const { api, flow, state, pending, queue } = useMusicCreate(), s = useThemedStyles(sheets);
    const { generation: sessionGeneration = 0 } = useAuth();
    const router = useRouter();
    const { sample, challenge, lyricHandoff, templatePrompt, templateTitle } = useLocalSearchParams<{ sample?: string; challenge?: string; lyricHandoff?: string; templatePrompt?: string; templateTitle?: string }>();
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const closeSheet = () => setSheet(null);
    // Opened for one sound, challenge or template: choosing another type would throw that start away, so the choice is not offered.
    const [started] = useState(() => !!(sample || challenge || templatePrompt));
    // The one Create box (ADR-0406) hands plain words over, and they go along again: only a named start would be thrown away.
    const oneBox = oneCreateBox(), plainWords = oneBox && !!templatePrompt && !templateTitle && !sample && !challenge;
    // Chat comes back without the route's words, so the choices follow how the page was opened.
    const [plainStart] = useState(plainWords);
    // Words that came in while the form had others. Until the person takes them or writes, these are what they brought.
    const [brought, setBrought] = useState<null | { over: string; words: string }>(null);
    const [lyricRequest, setLyricRequest] = useState('');
    // A template picked while the form already has text is offered, never applied silently or dropped silently.
    const [offer, setOffer] = useState<null | { prompt: string; title?: string }>(null);
    const [lyricReview, setLyricReview] = useState<null | { lyrics: string; sourceLyrics: string; draftId: string | null; draftRevision: number }>(null);
    const [lyricNotice, setLyricNotice] = useState<string | null>(null);
    const handledLyricTokens = useRef(new Set<string>());
    const seeded = useRef<{ flow: SongFlow; key: string } | null>(null), touched = useRef<typeof flow | null>(null);
    // Finished results stay until the person starts a new song, then they clear away.
    // Coming back to the screen starts clean: results finished before this visit are not shown again.
    const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set(queue.entries.filter(entry => terminalGeneration(entry.view.state) || entry.missing).map(entry => entry.id)));
    const edit: typeof flow.edit = (...args) => {
        touched.current = flow;
        setDirectionError('');
        const finished = queue.entries.filter(entry => terminalGeneration(entry.view.state) || entry.missing).map(entry => entry.id);
        if (finished.some(id => !hidden.has(id))) setHidden(new Set([...hidden, ...finished]));
        flow.edit(...args);
    };
    // Replace a template start before displaying the old price. Never discard an uncertain submission.
    useLayoutEffect(() => {
        const key = JSON.stringify([sample, challenge, templatePrompt, templateTitle]);
        if (state.status !== 'on' || (seeded.current?.flow === flow && seeded.current.key === key)) return;
        seeded.current = { flow, key };
        setOffer(null);
        const route = { sampleId: sample, templatePrompt, templateTitle, entitlements: state.entitlements, translate: t };
        const handoff = resolveMusicCreateHandoff({ ...route, challengeId: challenge, input: state.input, rights: state.rights,
            touched: touched.current === flow, pending: Boolean(pending) });
        if (handoff) {
            if (sample || templatePrompt?.trim()) templateStarts.add(flow);
            else templateStarts.delete(flow);
            flow.edit(handoff);
            return;
        }
        // Resolve the incoming Describe text separately. Switching modes through edit keeps the Lyrics draft.
        const start = resolveMusicCreateHandoff({ ...route, input: { mode: 'simple', prompt: '', title: '', lyrics: '', styles: '' },
            rights: false, touched: false, pending: false });
        if (!start) return;
        // Plain words bring no title, so the title typed here stays.
        const next = plainWords ? { prompt: start.prompt } : start;
        // Words that came back unchanged from another choice in the one box.
        const over = splitMusicStyleDirection(state.input.prompt).text;
        if (plainWords && state.input.mode === 'simple' && over.trim() === next.prompt) return;
        if (templateStarts.has(flow) && pending?.phase !== 'AMBIGUOUS') flow.edit({ mode: 'simple', ...next });
        else { setOffer(next); if (plainWords) setBrought({ over, words: next.prompt }); }
    }, [flow, sample, challenge, templatePrompt, templateTitle, state.status, state.input, state.rights, state.entitlements, pending, plainWords]);
    const lock = useRef(false);
    // Confirm takes the place of Get price, so the second half of a quick double tap lands on it. A price counts as seen after a moment.
    const seenQuote = useRef<string | null>(null), quoteId = pending?.quote.quote_id;
    useLayoutEffect(() => {
        seenQuote.current = null;
        if (!quoteId) return;
        const timer = setTimeout(() => { seenQuote.current = quoteId; }, PRICE_PAUSE_MS);
        return () => clearTimeout(timer);
    }, [quoteId]);
    const [directionError, setDirectionError] = useState('');
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!pending || pending.phase === 'AMBIGUOUS') return;
        const timer = setTimeout(() => setNow(Date.now()), Math.min(2147483647, Math.max(0, Date.parse(pending.quote.expires_at) - Date.now()) + 1));
        return () => clearTimeout(timer);
    }, [pending]);
    const e = state.entitlements, input = state.input;
    const inspirationSources = (e?.inspiration_sources ?? []).filter((source): source is MusicInspirationSource => source === 'audio' || source === 'image');
    const model = e?.models.find(m => m.id === input.model_id);
    const suno = isSunoModel(model), describe = sunoDescribeControls(input, model);
    const ambiguous = pending?.phase === 'AMBIGUOUS';
    const blockers = e && pending ? quoteBlockers({ input: pending.input, entitlements: e, rights: !pending.input.instrumental,
        activeCount: flow.tracker.activeCount(), quote: pending.quote, now, ambiguous }) : [];
    const error = state.error && t(`music.create.${messageKey(state.error)}`);
    const lyricLimit = e && model ? effectiveLyricsLimit(model, e) : null;
    useEffect(() => {
        if (typeof lyricHandoff !== 'string' || handledLyricTokens.current.has(lyricHandoff)
            || state.status !== 'on' || input.mode !== 'custom' || !state.draft || !lyricLimit) return;
        handledLyricTokens.current.add(lyricHandoff);
        router.setParams({ lyricHandoff: undefined });
        const result = consumeMusicLyricReview(lyricHandoff, { sourceLyrics: input.lyrics, lyricLimit,
            draftId: state.draft.id, draftRevision: state.draft.revision });
        if (result.ok) { setLyricReview({ lyrics: result.lyrics, sourceLyrics: input.lyrics,
            draftId: state.draft.id, draftRevision: state.draft.revision }); setLyricNotice(null); }
        else { setLyricReview(null); setLyricNotice(t(result.reason === 'over_length'
            ? 'music.lyricAssistant.overLength' : 'music.lyricAssistant.stale')); }
    }, [input.mode, input.lyrics, lyricHandoff, lyricLimit, router, state.draft, state.status]);

    useEffect(() => {
        if (!lyricReview) return;
        const activeLimit = e && model ? effectiveLyricsLimit(model, e) : null;
        if (input.mode !== 'custom' || input.instrumental || !state.draft || state.draft.id !== lyricReview.draftId
            || state.draft.revision !== lyricReview.draftRevision || input.lyrics !== lyricReview.sourceLyrics) {
            setLyricReview(null); setLyricNotice(t('music.lyricAssistant.stale')); return;
        }
        if (!activeLimit || Array.from(lyricReview.lyrics).length > activeLimit) {
            setLyricReview(null); setLyricNotice(t('music.lyricAssistant.overLength'));
        }
    }, [e, input.instrumental, input.lyrics, input.mode, lyricReview, model, state.draft]);

    async function openLyricAssistant(request = lyricRequest, selection?: MusicLyricSelection) {
        // Save pending words first, so a late autosave cannot make the returning proposal look stale.
        const owner = getCacheUser();
        await flow.flushAutosave();
        // An account switch during the save disposes this session: never stage or open the old account's words for the new one.
        if (flow.isDisposed() || !owner || getCacheUser() !== owner) return;
        const current = flow.snapshot();
        // The save can open the choice card: its answer comes first, and nothing goes to Chat.
        if (current.conflict || current.busy) return;
        if (!current.draft || !lyricLimit) return;
        // Only stages a Chat draft. Nothing is sent or charged until the person presses Send in Chat.
        const token = stageMusicLyricHandoff({ sourceLyrics: current.input.lyrics, lyricLimit, request, selection,
            draftId: current.draft.id, draftRevision: current.draft.revision });
        if (!token) { setLyricNotice(t(selection && !musicLyricSelectionFits(current.input.lyrics, selection) ? 'music.lyricTools.selectionTooFar' : Array.from(current.input.lyrics).length > lyricLimit
            ? 'music.lyricAssistant.overLength' : 'music.lyricAssistant.requestRequired')); return; }
        setLyricNotice(null);
        setLyricReview(null);
        router.push({ pathname: '/chat/new', params: { lyricHandoff: token } });
    }
    // Each side keeps its own words and Smart direction choices: the choices are part of the text, as on the website.
    const simple = input.mode === 'simple', styled = simple ? input.prompt : input.styles;
    const split = splitMusicStyleDirection(styled), direction: MusicSmartDirection = split.direction;
    const langOverhead = songLanguageOverhead(e, input.songLanguage, input.instrumental);
    const basePromptMax = suno && model ? modelCounterLimit(model, 'prompt') ?? Infinity : 500;
    const promptMax = Number.isFinite(basePromptMax) ? Math.max(0, basePromptMax - langOverhead) : basePromptMax;
    const editPromptMax = Number.isFinite(basePromptMax) ? Math.min(basePromptMax, Math.max(promptMax, Array.from(input.prompt).length)) : basePromptMax;
    const setWords = (text: string) => {
        templateStarts.delete(flow);
        edit({ prompt: replaceMusicStyleText(input.prompt, text, editPromptMax) });
    };
    const voiceLocked = model?.controls.instrumental === 'required';
    const updateDirection = (choice: MusicSmartDirection, instrumentalOverride?: boolean) => {
        const next = voiceLocked ? { ...choice, voice: 'Instrumental' } : choice;
        const max = simple ? (model ? modelCounterLimit(model, 'prompt') ?? 500 : 500)
            : Math.min(model && suno ? modelCounterLimit(model, 'styles') ?? e?.custom_drafts.styles_max ?? 500 : 500, e?.custom_drafts.styles_max ?? 500);
        if (!canMergeSmartDirectionText(styled, next, max)) {
            setDirectionError('Your music direction is full. Shorten it before adding another Smart Direction choice.');
            return;
        }
        const text = mergeSmartDirectionText(styled, next, max), voice = musicVoiceSettings(next.voice);
        edit({ ...(simple ? { prompt: text } : { styles: text }),
            ...(instrumentalOverride !== undefined ? { instrumental: instrumentalOverride, vocalGender: 'auto' as const }
                : next.voice === direction.voice ? {} : { ...voice, instrumental: voice.instrumental || voiceLocked }) });
    };
    const openType = (type: CreateType) => {
        if (type === 'musicVideo') { router.replace('/music/videos/new'); return; }
        if (type === 'song') return;
        // The form lives in the session, so the words are still here on return.
        requestCreateType(type); router.dismissTo('/create');
    };
    const engines = e?.models.filter(m => m.generation_modes.includes(input.mode)) ?? [];
    const versions = !simple && suno ? model?.controls.suno_model ?? [] : [];
    const versionName = (id: MusicSunoModel) => model?.controls.suno_model_labels?.[id] ?? id;
    const songLanguages = e?.song_languages ?? [];
    const selectedLanguage = !input.instrumental && input.songLanguage && input.songLanguage !== 'auto'
        ? songLanguages.find(item => item.code === input.songLanguage)?.label ?? t('music.create.songLanguageAuto')
        : t('music.create.songLanguageAuto');
    const attachAudio = simple && e?.features?.sources ? <MusicOwnedSourcesCard api={api} title={t('music.create.attachAudio')} /> : null;
    const links = <MusicReferenceLinksCard api={api} sourcesEnabled={Boolean(e?.features?.sources)} />;
    const boxFiles = useBoxFiles(<>{attachAudio}{links}</>);
    const hasBoxFiles = oneBox && (!!attachAudio || musicReferencesEnabled());
    const types = started && !plainStart ? null : oneBox ? <MusicTypeRow making="song" words={!simple ? '' : brought && split.text === brought.over ? brought.words : split.text} />
        : <CreateTypeTabs value="song" onChange={openType} onStudio={() => router.push('/beats')} />;
    const chips = <OptionChipRow>
        {engines.length > 1 ? <OptionChip icon="cube" setting={t('create.model')} value={model?.name ?? t('chat.model.title')} onPress={() => setSheet('model')} /> : null}
        <ToggleChip icon={input.instrumental ? 'musicNote' : 'microphone'} setting={t('music.create.instrumental')} value={t(input.instrumental ? 'music.create.instrumental' : 'music.about.vocals')}
            on={input.instrumental} disabled={!model?.controls.instrumental || voiceLocked} onChange={on => updateDirection({ ...direction, voice: on ? 'Instrumental' : '' }, on)} />
        {!input.instrumental && songLanguages.length > 0 ? <OptionChip icon="globe" setting={t('music.create.songLanguage')} value={selectedLanguage} onPress={() => setSheet('language')} /> : null}
        {simple && suno && !describe.duration ? <OptionChip icon="timer" setting={t('music.create.suno.duration')} value={t('music.create.suno.gender.auto')} disabled disabledHint={t('music.create.suno.autoLength')} onPress={() => undefined} />
            : <OptionChip icon="timer" setting={t('music.create.suno.duration')} value={`${input.duration}s`} spoken={t('music.create.duration', { seconds: input.duration })} onPress={() => setSheet('duration')} />}
        {versions.length > 1 ? <OptionChip icon="sparkle" setting={t('music.create.suno.model')} value={versionName(input.sunoModel)} onPress={() => setSheet('version')} /> : null}
        <OptionChip icon="sliders" setting={t('music.create.suno.style')} onPress={() => setSheet('style')} />
        {hasBoxFiles ? boxFiles.chip : null}
    </OptionChipRow>;
    // Saved words never fill a new song silently: the screen says they were restored and offers a clean start.
    const restoredNotice = input.mode === 'custom' && state.restored ? <View style={s.startFrom}>
        <MusicNotice message={t('music.create.draftRestored')} />
        <Button size="sm" variant="secondary" label={t('music.create.startFresh')} disabled={Boolean(pending) || state.busy}
            onPress={() => { flow.startFresh(); setLyricReview(null); }} />
    </View> : null;
    // No new Lyricist request while a save choice is open or the screen is busy.
    const lyricistOff = !!state.conflict || state.busy;
    const ready = state.status === 'on' && Boolean(e && e.models.length);
    // The form is on screen, and in the one box the choices with it.
    const drawn = state.status !== 'off' && state.status !== 'loading' && state.status !== 'error' && !!e?.models.length;
    const locked = !!e && modelState(model, e) === 'locked_plan';
    const short = blockers.includes('not_affordable');
    const expired = blockers.includes('quote_expired');
    const showReview = !pending || (!ambiguous && blockers.some(b => b !== 'not_affordable'));
    useEffect(() => {
        const owner = getCacheUser();
        if (!owner || !ready || started || touched.current === flow || !simple || input.prompt) return;
        let live = true;
        void readSongIdea(owner).then(idea => {
            if (live && idea === undefined) setDirectionError(t('tryCreate.saveFailed'));
            if (live && idea && touched.current !== flow && !flow.isDisposed()) {
                const saved = e?.models.find(item => item.id === idea.modelId && item.generation_modes.includes('simple'));
                templateStarts.delete(flow);
                flow.edit({ prompt: idea.prompt, ...(saved ? { model_id: saved.id } : {}) });
            }
        });
        return () => { live = false; };
    }, [ready, started, flow, simple, input.prompt, sessionGeneration, e]);
    const lyricsMax = suno && model ? modelCounterLimit(model, 'lyrics') ?? undefined : Math.min(3000, e?.custom_drafts.lyrics_max ?? 3000);
    const sung = !simple && !input.instrumental;
    const reasons = e ? quoteBlockers({ input, entitlements: e, rights: state.rights, activeCount: flow.tracker.activeCount() }) : [];
    const canReview = ready && !state.busy && !ambiguous && !state.conflict && (simple || !!state.draft)
        && !reasons.some(reason => reason !== 'locked_plan');
    const auto = !offer && canReview && !locked && !state.error && (!pending || expired);
    useEffect(() => {
        if (!auto) return;
        const timer = setTimeout(() => { void flow.review(); }, 1200);
        return () => clearTimeout(timer);
    }, [auto, flow, input, state.rights]);
    async function openOffer() {
        const owner = getCacheUser();
        if (!owner || !e || !model || lock.current) return;
        lock.current = true;
        try {
            if (simple && !await keepSongIdea(owner, input.prompt, model.id)) { setDirectionError(t('tryCreate.saveFailed')); return; }
            if (flow.isDisposed() || owner !== getCacheUser() || flow.snapshot().input !== input) return;
            requestOffer('song', {
                musicLocked: locked, price: pending?.quote.total_credits ?? model.total_credits, balance: pending?.quote.balance ?? e.balance });
        } finally { lock.current = false; }
    }
    // A voice alone does not describe a song, also when it is the only thing in the text.
    const undescribed = musicDirectionMissing(styled);
    const missing = simple ? undefined : HINT_ORDER.find(reason => reason === 'style_required' ? undescribed : reasons.includes(reason));
    const saved = !simple && state.draft && state.saveStatus === 'saved' ? t('music.draft.saved') : undefined;
    const allowance = e?.daily_allowance;
    const allowanceText = allowance?.unavailable ? t('music.create.dailyAllowanceUnavailable') : allowance?.enabled ? [
        allowance.candidates_remaining === 0 ? t('music.create.dailyAllowanceExhausted')
            : t(allowance.candidates_remaining === 1 ? 'music.create.dailyAllowanceStatus.one' : 'music.create.dailyAllowanceStatus.other', { count: allowance.candidates_remaining ?? 0 }),
        allowance.reset_at ? t('music.create.dailyAllowanceReset', { time: new Date(allowance.reset_at).toLocaleTimeString(formatLocale()) }) : '',
    ].filter(Boolean).join(' ') : '';
    const actions = ready && e && (!offer || ambiguous) ? <View style={s.footer}>
        <ComposerStatus messages={[
            error ? { text: error, danger: true, action: !simple && !state.draft ? <Button variant="tertiary" label={t('recovery.retry')} onPress={() => void flow.loadDraft()} /> : null } : null,
            locked ? { text: t('music.create.locked_plan') } : pending && blockers.length ? { text: blockers[0] === 'not_affordable' && pending.quote.balance < pending.quote.total_credits
                ? plural('create.short', shortfall(pending.quote.balance, pending.quote.total_credits), { have: String(pending.quote.balance), need: String(pending.quote.total_credits) })
                : t(`music.create.${messageKey(blockers[0])}`),
                // Opens the in-app store screen. The form lives in the session, so it is still here on return.
                action: blockers[0] === 'not_affordable' ? <Button variant="tertiary" label={t('lowBalance.buy')} onPress={() => router.push('/credits')} /> : null } : null,
            flow.tracker.activeCount() >= e.concurrency_limit ? { text: t('music.create.no_slot') } : null,
            directionError ? { text: directionError, danger: true } : null,
            lyricNotice ? { text: lyricNotice } : null,
            lyricReview ? { text: t('music.lyricAssistant.reviewTitle'), action: <Button variant="tertiary" label={t('music.lyricAssistant.reviewInMusic')} onPress={() => setSheet('review')} /> } : null,
            reasons.includes('over_length') ? { text: t('music.create.over_length'), danger: true } : null,
            missing ? { text: t(HINTS[missing]) } : null,
            !simple && state.draft && state.saveStatus === 'saving' ? { text: t('music.draft.saving') } : null,
            allowanceText ? { text: allowanceText } : null,
        ]} />
        {locked && model ? <CreateAction action={{ label: t('paywallOffer.createPrice', { credits: model.total_credits }),
            disabled: !canReview, onPress: () => void openOffer() }} /> :
        showReview ? <CreateAction action={{ label: error ? t('recovery.retry') : canReview ? t('editorAi.quoting') : t('chat.make.button'),
            disabled: !canReview || !error, onPress: () => { Keyboard.dismiss(); void flow.review(); } }} /> : null}
        {pending && !showReview && !locked ? <CreateAction action={{ label: ambiguous ? t('music.create.check') : pending.quote.total_credits === 0 ? t('library.costFree') : t('paywallOffer.createPrice', { credits: pending.quote.total_credits }),
            disabled: state.busy || blockers.some(reason => reason !== 'not_affordable'), onPress: () => {
                if ((short || needsPlanForQuote(pending.quote.balance, pending.quote.total_credits)) && !ambiguous) { void openOffer(); return; }
                if (lock.current || (!ambiguous && seenQuote.current !== pending.quote.quote_id)) return;
                lock.current = true;
                void flow.confirm().finally(() => { lock.current = false; });
            } }} /> : null}
    </View> : null;
    const draftReady = sung && !!state.draft && !!lyricLimit;
    const lyricTools: MusicLyricToolSet = { editDisabled: lyricistOff,
        onEditSelection: draftReady ? (selection, request) => void openLyricAssistant(request, selection) : undefined,
        coWrite: sung ? close => <MusicCoWrite api={api} lyrics={input.lyrics} sessionGeneration={sessionGeneration} request={lyricRequest} onRequest={setLyricRequest} disabled={lyricistOff}
            onWork={draftReady ? () => { close(); void openLyricAssistant(); } : undefined}
            onProfiles={() => { close(); router.push('/chat/personas'); }} onOpenChat={id => { close(); router.push({ pathname: '/chat/[id]', params: { id } }); }} /> : undefined,
        onExpandStyle: suno || !e ? undefined : () => {
            const styles = expandMusicStyle(input.styles, Math.min(500, e.custom_drafts.styles_max));
            if (styles !== input.styles) edit({ styles });
        } };
    const applyReview = () => {
        if (!lyricReview) return;
        closeSheet();
        const activeLimit = e && model ? effectiveLyricsLimit(model, e) : null;
        if (!activeLimit || Array.from(lyricReview.lyrics).length > activeLimit) {
            setLyricReview(null); setLyricNotice(t('music.lyricAssistant.overLength')); return;
        }
        if (simple || input.instrumental || !state.draft || state.draft.id !== lyricReview.draftId
            || state.draft.revision !== lyricReview.draftRevision || input.lyrics !== lyricReview.sourceLyrics) {
            setLyricReview(null); setLyricNotice(t('music.lyricAssistant.stale')); return;
        }
        edit({ lyrics: lyricReview.lyrics }, false); setLyricReview(null); setLyricNotice(t('music.lyricAssistant.applied'));
    };
    return <SafeKeyboardFormScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.gutter} footer={actions}>
        <Stack.Screen options={{ title: t('create.goal.song'), ...headerCreditsOptions() }} />
        {oneBox && drawn ? null : types}{oneBox && !drawn && types ? <MusicStudioButton /> : null}
        {state.status === 'off' ? <MusicNotice message={t('music.off')} />
            : state.status === 'loading' ? <Text>{t('music.loading')}</Text>
                : state.status === 'error' ? <MusicNotice message={t('music.loadError')} retry={() => void flow.load()} />
                    : e && e.models.length === 0 ? <MusicNotice message={t('music.create.unavailable')} />
                        : e ? <>
                        {offer ? <View style={s.footer}>
                            <MusicNotice message={t(plainWords ? 'musicLicensed.keptWords' : 'musicLicensed.keptNotice')} />
                            <Button size="sm" label={t(plainWords ? 'beat.pattern.replaceAction' : 'musicLicensed.replace')} disabled={ambiguous}
                                onPress={() => {
                                    if (flow.attempts.snapshot()?.phase === 'AMBIGUOUS') return;
                                    templateStarts.add(flow);
                                    edit({ mode: 'simple', ...offer });
                                    setOffer(null);
                                }} />
                            <Button size="sm" variant="tertiary" label={t('beatLabs.cancel')} onPress={() => setOffer(null)} />
                        </View> : null}
                        <MusicModeSwitch mode={input.mode} onChange={mode => edit({ mode })} />
                        <CreateBox on={oneBox}>
                        {simple ? <PromptBox accessibilityLabel={t('music.create.prompt')} placeholder={t('music.create.prompt')} value={split.text}
                            enhanceLabel={t('app.music.suno.surprise')} enhanceIcon="magicWand" onEnhance={() => setWords(nextMusicPrompt(split.text))}
                            counter={t('music.create.counter', { count: Array.from(input.prompt).length + (input.prompt.trim() ? langOverhead : 0), max: Number.isFinite(basePromptMax) ? basePromptMax : 500 })}
                            maxLength={Number.isFinite(editPromptMax) ? editPromptMax : undefined} onChangeText={setWords} />
                            : <>
                                {restoredNotice}
                                <MusicLyricsPanel value={input.lyrics} max={lyricsMax} onChange={lyrics => edit({ lyrics })} tools={lyricTools} saved={saved} />
                            </>}
                        {oneBox ? types : null}
                        {chips}
                        {hasBoxFiles ? boxFiles.panel : null}
                        {simple && suno && !describe.duration ? <Text variant="footnote" tone="secondary">{t('music.create.suno.autoLength')}</Text> : null}
                        {sung ? <MusicRightsTick checked={state.rights} onChange={rights => { setLyricNotice(null); edit({}, rights); }} /> : null}
                        {/* The server quote: what the daily allowance covers, the balance after and when it expires. */}
                        {pending && !ambiguous && !offer ? <MusicQuoteCard quote={pending.quote} /> : null}
                        </CreateBox>
                        <OptionSheet title={t('chat.model.title')} visible={sheet === 'model'} onClose={closeSheet}>
                        {engines.length > 1 ? <View style={s.chips}>
                            {suno ? <Text variant="footnote" tone="secondary">{t('music.create.suno.offer')}</Text> : null}
                            {engines.map(m => {
                                const status = modelState(m, e);
                                return <Chip key={m.id} selected={input.model_id === m.id}
                                    label={status === 'locked_plan' ? t('music.create.paidModel', { model: m.name }) : m.name}
                                    disabled={status === 'unavailable'} accessibilityState={{ disabled: status === 'unavailable' }}
                                    onPress={() => { if (status !== 'unavailable') {
                                        edit({ model_id: m.id, ...(m.controls.instrumental === 'required' ? { instrumental: true, vocalGender: 'auto' as const } : {}) });
                                    } }} />;
                            })}
                        </View> : null}
                        </OptionSheet>
                        <OptionSheet title={t('music.create.suno.model')} visible={sheet === 'version'} onClose={closeSheet}>
                            <View style={s.chips}>{versions.map(id => <Chip key={id} selected={input.sunoModel === id} label={versionName(id)} onPress={() => edit({ sunoModel: id })} />)}</View>
                        </OptionSheet>
                        <OptionSheet title={t('music.create.songLanguage')} visible={sheet === 'language'} onClose={closeSheet}>
                            <Text variant="footnote" tone="secondary">{t('music.create.songLanguageHint')}</Text>
                            <View style={s.chips}>
                                <Chip selected={!input.songLanguage || input.songLanguage === 'auto'} label={t('music.create.songLanguageAuto')}
                                    onPress={() => { edit({ songLanguage: 'auto' }); closeSheet(); }} />
                                {songLanguages.map(lang => <Chip key={lang.code} selected={input.songLanguage === lang.code} label={lang.label}
                                    onPress={() => { edit({ songLanguage: lang.code }); closeSheet(); }} />)}
                            </View>
                        </OptionSheet>
                        <OptionSheet title={t('music.create.suno.duration')} visible={sheet === 'duration'} onClose={closeSheet}>
                            {suno && model?.controls.duration_seconds ? <MusicSunoDuration value={input.duration} bounds={model.controls.duration_seconds}
                                onChange={duration => edit({ duration })} /> : <View style={s.switchRow}>
                                <Text style={s.grow}>{t('music.create.duration', { seconds: input.duration })}</Text>
                                <Chip label="−5" accessibilityLabel={t('music.create.shorter')} disabled={!model?.controls.duration_seconds || input.duration <= model.controls.duration_seconds.min}
                                    accessibilityState={{ disabled: !model?.controls.duration_seconds || input.duration <= model.controls.duration_seconds.min }} onPress={() => edit({ duration: input.duration - 5 })} />
                                <Chip label="+5" accessibilityLabel={t('music.create.longer')} disabled={!model?.controls.duration_seconds || input.duration >= model.controls.duration_seconds.max}
                                    accessibilityState={{ disabled: !model?.controls.duration_seconds || input.duration >= model.controls.duration_seconds.max }} onPress={() => edit({ duration: input.duration + 5 })} />
                            </View>}
                            {model?.controls.duration_price_block_seconds === 60 ? <Text>{t('music.create.durationPriceHint')}</Text> : null}
                            {input.duration > 60 ? <Text>{t('music.create.longerGenerationHint')}</Text> : null}
                        </OptionSheet>
                        <MusicStyleSheet visible={sheet === 'style'} onClose={closeSheet} api={api} input={input} model={model} entitlements={e} sources={inspirationSources}
                            direction={direction} directionError={directionError} onDirection={updateDirection} onChange={edit} />
                        <OptionSheet title={t('music.lyricAssistant.reviewTitle')} visible={sheet === 'review' && !!lyricReview && sung} onClose={closeSheet}>
                            {lyricReview ? <MusicLyricReviewBody lyrics={lyricReview.lyrics} current={input.lyrics} onApply={applyReview} onDiscard={() => { closeSheet(); setLyricReview(null); }} /> : null}
                        </OptionSheet>
                        {state.conflict ? <View style={s.content}>
                            <Text>{t('music.create.conflict')}</Text>
                            <Text selectable>{state.conflict.title}</Text><Text selectable>{state.conflict.lyrics}</Text><Text selectable>{state.conflict.styles}</Text>
                            <Text>{state.conflict.model_id}</Text>
                            <Button label={t('music.create.useServer')} onPress={flow.useServer} />
                            <Button label={t('music.create.keepMine')} onPress={() => { flow.keepMine(); void flow.review(); }} />
                        </View> : null}
                        {state.previousText ? <View style={s.content}>
                            <MusicNotice message={t('music.create.draft_refreshed')} />
                            <Button variant="secondary" label={t('music.create.copy_previous_text')} onPress={flow.copyPreviousText} />
                        </View> : null}
                        {ambiguous && pending ? <>
                            <MusicQuoteCard quote={pending.quote} />
                            <Text>{t('music.create.recovery')}</Text><Text>{pending.input.title}</Text>
                            <MusicLyricsPanel value={pending.input.lyrics} instrumental={pending.input.instrumental} />
                            <Text>{t('music.create.discardBody')}</Text>
                            <Button variant="secondary" label={t('music.create.discard')} disabled={state.busy} onPress={() => flow.attempts.dismiss()} />
                        </> : null}
                        {oneBox ? null : <>{attachAudio}{links}</>}
                        <View style={s.startFrom} accessibilityRole="toolbar">
                            <Button size="sm" variant="secondary" icon="audio" label={t('musicDiscover.title')} onPress={() => router.push('/music/discover' as never)} />
                            <Button size="sm" variant="secondary" icon="audio" label={t('musicLicensed.entry')} onPress={() => router.push('/music/licensed' as never)} />
                            {oneBox ? <MusicStudioButton /> : null}
                        </View>
                        <MusicYourSongs entries={queue.entries.filter(entry => !hidden.has(entry.id))} activeCount={flow.tracker.activeCount()} limit={e.concurrency_limit}
                            api={api} refresh={flow.tracker.refresh} afterCancel={flow.refreshEntitlements} />
                    </> : null}
    </SafeKeyboardFormScrollView>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg }, content: { gap: ds.space.md },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: ds.space.sm },
    startFrom: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    switchRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm, paddingRight: ds.space.xs },
    grow: { flex: 1 },
    footer: { gap: ds.space.sm } }));
