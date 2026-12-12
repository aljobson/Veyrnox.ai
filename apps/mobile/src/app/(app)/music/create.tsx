import { HeaderCredits } from '../../../components/HeaderChips';
import { PromptBox } from '../../../components/create/PromptBox';
import { OptionChip, OptionChipRow } from '../../../components/create/OptionChip';
import { OptionSheet } from '../../../components/create/OptionSheet';
import { ComposerStatus } from '../../../components/create/ComposerStatus';
import { useEffect, useRef, useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Keyboard, Switch, View } from 'react-native';
import { Button, Chip, Text, TextField, themedStyles, useThemedStyles } from '../../../components/ui';
import { MusicQuoteCard } from '../../../components/music/MusicQuoteCard';
import { MusicQueue } from '../../../components/music/MusicQueue';
import { MusicLyricsPanel, type MusicLyricTools } from '../../../components/music/MusicLyricsPanel';
import { MusicNotice } from '../../../components/music/MusicNotice';
import { MusicAdvancedControls } from '../../../components/music/MusicAdvancedControls';
import { MusicSunoControls, MusicSunoDuration } from '../../../components/music/MusicSunoControls';
import { MusicInspirationCard } from '../../../components/music/MusicInspirationCard';
import { MusicLyricistProfiles } from '../../../components/music/MusicLyricistProfiles';
import { useAuth } from '../../../auth/AuthProvider';
import { getCacheUser } from '../../../lib/appCache';
import { canMergeSmartDirectionText, EMPTY_MUSIC_SMART_DIRECTION, mergeSmartDirectionText, MusicSmartDirectionControls, type MusicSmartDirection } from '../../../components/music/MusicSmartDirectionControls';
import { terminalGeneration } from '../../../lib/music/queue';
import { useMusicCreate } from '../../../lib/music/useMusicCreate';
import { capMusicTitle, effectiveLyricsLimit, isSunoModel, modelCounterLimit, modelState, quoteBlockers, sunoDescribeControls } from '../../../lib/music/createForm';
import { formatLocale, t } from '../../../lib/i18n';
import { ds } from '../../../theme';
import { SafeKeyboardFormScrollView } from '../../../components/SafeContentScrollView';
import { handoffTitle, resolveMusicCreateHandoff } from '../../../lib/music/createHandoff';
import { consumeMusicLyricReview, MUSIC_LYRIC_REQUEST_MAX, musicLyricSelectionFits, stageMusicLyricHandoff, type MusicLyricSelection } from '../../../lib/music/lyricAssistantHandoff';
import { expandMusicStyle } from '../../../lib/music/musicStyleDirection';
import type { MusicInspirationSource } from '../../../lib/music';
const KNOWN = new Set(['empty_prompt', 'lyrics_required', 'style_required', 'over_length', 'bpm_invalid', 'locked_plan', 'unavailable', 'rights', 'no_slot', 'not_affordable', 'quote_expired', 'quote_stale', 'daily_allowance_stale', 'contract_stale', 'draft_stale', 'quote_already_used', 'conflict', 'prompt_not_allowed', 'model_unavailable', 'plan_unavailable']);
const messageKey = (code: string) => code === 'rights' ? 'rights_required' : KNOWN.has(code) ? code : 'error';
export default function MusicCreate() {
    const { api, flow, state, pending, queue } = useMusicCreate(), s = useThemedStyles(sheets);
    const { generation: sessionGeneration = 0 } = useAuth();
    const router = useRouter();
    const { sample, challenge, lyricHandoff, templatePrompt, templateTitle } = useLocalSearchParams<{ sample?: string; challenge?: string; lyricHandoff?: string; templatePrompt?: string; templateTitle?: string }>();
    const [sheet, setSheet] = useState<string | null>(null);
    const [lyricRequest, setLyricRequest] = useState('');
    // A template picked while the form already has text is offered, never applied silently or dropped silently.
    const [offer, setOffer] = useState<null | { prompt: string; title: string }>(null);
    const [lyricReview, setLyricReview] = useState<null | { lyrics: string; sourceLyrics: string; draftId: string | null; draftRevision: number }>(null);
    const [lyricNotice, setLyricNotice] = useState<string | null>(null);
    const handledLyricTokens = useRef(new Set<string>());
    const seeded = useRef<typeof flow | null>(null), touched = useRef<typeof flow | null>(null);
    // Finished results stay until the person starts a new song, then they clear away.
    // Coming back to the screen starts clean: results finished before this visit are not shown again.
    const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set(queue.entries.filter(entry => terminalGeneration(entry.view.state) || entry.missing).map(entry => entry.id)));
    const edit: typeof flow.edit = (...args) => {
        touched.current = flow;
        const finished = queue.entries.filter(entry => terminalGeneration(entry.view.state) || entry.missing).map(entry => entry.id);
        if (finished.some(id => !hidden.has(id))) setHidden(new Set([...hidden, ...finished]));
        flow.edit(...args);
    };
    useEffect(() => {
        if (seeded.current === flow || state.status !== 'on' || (!sample && !challenge && !templatePrompt)) return;
        seeded.current = flow;
        const handoff = resolveMusicCreateHandoff({ sampleId: sample, challengeId: challenge, templatePrompt, templateTitle, entitlements: state.entitlements,
            input: state.input, rights: state.rights, touched: touched.current === flow, pending: Boolean(pending), translate: t });
        if (handoff) flow.edit(handoff);
        else if (templatePrompt?.trim() && !sample && !challenge) setOffer({ prompt: templatePrompt.trim().slice(0, 500), title: handoffTitle(templateTitle) });
    }, [flow, sample, challenge, templatePrompt, templateTitle, state.status, state.input, state.rights, state.entitlements, pending]);
    const lock = useRef(false);
    const [direction, setDirection] = useState<MusicSmartDirection>(EMPTY_MUSIC_SMART_DIRECTION);
    const [directionError, setDirectionError] = useState('');
    // The chips are merged into the text, so an emptied text box (cleared after a generation) clears them too.
    const emptyText = state.input.prompt === '' && state.input.styles === '';
    useEffect(() => {
        if (!emptyText) return;
        setDirection(EMPTY_MUSIC_SMART_DIRECTION); setDirectionError('');
    }, [emptyText]);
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
        if (current.conflict || current.busy) { if (current.conflict) setSheet(null); return; }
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
    const updateDirection = (next: MusicSmartDirection, instrumentalOverride?: boolean) => {
        const max = input.mode === 'simple' ? (model ? modelCounterLimit(model, 'prompt') ?? 500 : 500)
            : Math.min(model && suno ? modelCounterLimit(model, 'styles') ?? e?.custom_drafts.styles_max ?? 500 : 500, e?.custom_drafts.styles_max ?? 500);
        const sourceText = input.mode === 'simple' ? input.prompt : input.styles;
        if (!canMergeSmartDirectionText(sourceText, next, max)) {
            setDirectionError('Your music direction is full. Shorten it before adding another Smart Direction choice.');
            return;
        }
        const voiceChanged = instrumentalOverride !== undefined || next.voice !== direction.voice;
        setDirectionError('');
        setDirection(next);
        const textPatch = input.mode === 'simple'
            ? { prompt: mergeSmartDirectionText(input.prompt, next, max) }
            : { styles: mergeSmartDirectionText(input.styles, next, max) };
        const voicePatch = instrumentalOverride !== undefined
            ? { instrumental: instrumentalOverride, vocalGender: 'auto' as const }
            : !voiceChanged ? {}
            : next.voice === 'Instrumental' ? { instrumental: true, vocalGender: 'auto' as const }
                : next.voice === 'Female vocal' ? { instrumental: false, vocalGender: 'female' as const }
                    : next.voice === 'Male vocal' ? { instrumental: false, vocalGender: 'male' as const }
                        : { instrumental: model?.controls.instrumental === 'required', vocalGender: 'auto' as const };
        edit({ ...textPatch, ...voicePatch });
    };
    const setInstrumentalDirection = (instrumental: boolean) => updateDirection(
        { ...direction, voice: instrumental ? 'Instrumental' : '' },
        instrumental,
    );
    const switchMode = (mode: 'simple' | 'custom') => {
        if (!e) return;
        const prompt = mergeSmartDirectionText(input.prompt, EMPTY_MUSIC_SMART_DIRECTION, 500);
        const styles = mergeSmartDirectionText(input.styles, EMPTY_MUSIC_SMART_DIRECTION, e.custom_drafts.styles_max);
        edit({ mode, prompt, styles });
        setDirection(EMPTY_MUSIC_SMART_DIRECTION);
    };
    const advancedToggle = <OptionChipRow>
        {e && e.models.filter(m => m.generation_modes.includes(input.mode)).length > 1 && <OptionChip icon="cpu" setting={t('create.model')} value={model?.name ?? t('chat.model.title')} onPress={() => setSheet('model')} />}
        <OptionChip icon="microphone" setting={t('music.about.vocals')} value={t(input.instrumental ? 'music.create.instrumental' : 'music.about.vocals')} onPress={() => setSheet('vocals')} />
        {(!suno || describe.duration) && <OptionChip icon="hourglass" setting={t('music.create.suno.duration')} value={t('music.create.duration', { seconds: input.duration })} onPress={() => setSheet('duration')} />}
        <OptionChip icon="penNib" setting={t('modelPage.fact.mode')} value={t(input.mode === 'custom' ? 'music.create.custom' : 'music.create.simple')} selected={input.mode === 'custom'} onPress={() => setSheet('mode')} />
        <OptionChip icon="sliders" setting={t('create.composer.more')} onPress={() => setSheet('more')} />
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
    const showReview = !pending || (!ambiguous && blockers.length > 0);
    const instrumentalRow = (disabled?: boolean) => <View style={s.switchRow}>
        <Text>{t('music.create.instrumental')}</Text><Switch accessibilityLabel={t('music.create.instrumental')}
            disabled={disabled} value={input.instrumental} onValueChange={setInstrumentalDirection} />
    </View>;
    const actions = ready && e ? <View style={s.footer}>
        {showReview ? <Button label={t('music.create.review')} disabled={state.busy || ambiguous || !!state.conflict || (input.mode === 'custom' && !state.draft)
            || quoteBlockers({ input, entitlements: e, rights: state.rights, activeCount: flow.tracker.activeCount() }).length > 0}
            onPress={() => { Keyboard.dismiss(); void flow.review(); }} /> : null}
        {pending && !showReview ? <Button label={ambiguous ? t('music.create.check') : t('music.create.confirm', { credits: pending.quote.total_credits })}
            disabled={state.busy || blockers.length > 0} onPress={() => {
                if (lock.current) return;
                lock.current = true;
                void flow.confirm().finally(() => { lock.current = false; });
            }} /> : null}
    </View> : null;
    const lyricTools: MusicLyricTools | undefined = input.mode === 'custom' && !input.instrumental && state.draft && lyricLimit
        ? { editDisabled: lyricistOff, onEditSelection: (selection, request) => void openLyricAssistant(request, selection) } : undefined;
    return <SafeKeyboardFormScrollView style={s.screen} contentContainerStyle={s.content} gutter={ds.space.gutter} footer={actions}>
        <Stack.Screen options={{ title: t('music.create.title'), headerRight: () => <HeaderCredits /> }} />
        {state.status === 'off' ? <MusicNotice message={t('music.off')} />
            : state.status === 'loading' ? <Text>{t('music.loading')}</Text>
                : state.status === 'error' ? <MusicNotice message={t('music.loadError')} retry={() => void flow.load()} />
                    : e && e.models.length === 0 ? <MusicNotice message={t('music.create.unavailable')} />
                        : e ? <>
                        {input.mode === 'simple' ? <>
                            <PromptBox accessibilityLabel={t('music.create.prompt')} placeholder={t('music.create.prompt')} value={input.prompt}
                                counter={t('music.create.counter', { count: input.prompt.length, max: suno && model ? modelCounterLimit(model, 'prompt') ?? 500 : 500 })}
                                maxLength={suno && model ? modelCounterLimit(model, 'prompt') ?? undefined : 500} onChangeText={prompt => edit({ prompt })} />
                            {advancedToggle}
                        </> : suno && model ? <>
                            <PromptBox><MusicLyricsPanel value={input.lyrics} max={modelCounterLimit(model, 'lyrics') ?? undefined} onChange={lyrics => edit({ lyrics })} tools={lyricTools} /></PromptBox>
                            {advancedToggle}
                        </> : <>
                            <PromptBox><MusicLyricsPanel value={input.lyrics} max={Math.min(3000, e.custom_drafts.lyrics_max)} onChange={lyrics => edit({ lyrics })}
                                tools={{ ...lyricTools, onExpandStyle: () => {
                                    const styles = expandMusicStyle(input.styles, Math.min(500, e.custom_drafts.styles_max));
                                    if (styles !== input.styles) edit({ styles });
                                } }} /></PromptBox>
                            {advancedToggle}
                        </>}
                        {input.mode === 'custom' && state.draft && state.saveStatus !== 'idle'
                            ? <Text accessibilityLiveRegion="polite">{t(state.saveStatus === 'saving' ? 'music.draft.saving' : 'music.draft.saved')}</Text> : null}
                        {restoredNotice}
                        {/* The server quote: what the daily allowance covers, the balance after and when it expires. */}
                        {pending && !ambiguous ? <MusicQuoteCard quote={pending.quote} /> : null}
                        <ComposerStatus messages={[
                            error ? { text: error, danger: true, action: input.mode === 'custom' && !state.draft ? <Button variant="tertiary" label={t('recovery.retry')} onPress={() => void flow.loadDraft()} /> : null } : null,
                            pending && blockers.length ? { text: t(`music.create.${messageKey(blockers[0])}`),
                                // Opens the in-app store screen. The form lives in the session, so it is still here on return.
                                action: blockers[0] === 'not_affordable' ? <Button variant="tertiary" label={t('lowBalance.buy')} onPress={() => router.push('/credits')} /> : null } : null,
                            flow.tracker.activeCount() >= e.concurrency_limit ? { text: t('music.create.no_slot') } : null,
                            directionError ? { text: directionError, danger: true } : null,
                            lyricNotice ? { text: lyricNotice } : null,
                            lyricReview ? { text: t('music.lyricAssistant.reviewTitle'), action: <Button variant="tertiary" label={t('music.create.review')} onPress={() => setSheet('more')} /> } : null,
                            input.mode === 'custom' && !input.instrumental && !input.lyrics.trim() ? { text: t('music.create.lyrics_required') } : null,
                            input.mode === 'custom' && !input.instrumental && !state.rights ? { text: t('music.create.rights_required') } : null,
                        ]} />
        {offer ? <View style={s.startFrom}>
            <MusicNotice message={t(input.mode === 'simple' ? 'musicLicensed.keptNotice' : 'musicLicensed.keptNoticeLyrics')} />
            {input.mode === 'simple' ? <Button size="sm" label={t('musicLicensed.replace')} disabled={Boolean(pending)}
                onPress={() => { edit({ prompt: offer.prompt, title: offer.title }); setOffer(null); }} /> : null}
            <Button size="sm" variant="tertiary" label={t('beatLabs.cancel')} onPress={() => setOffer(null)} />
        </View> : null}

                        <OptionSheet title={t('chat.model.title')} visible={sheet === 'model'} onClose={() => setSheet(null)}>
                        {e.models.filter(m => m.generation_modes.includes(input.mode)).length > 1 ? <View style={s.chips}>
                            {suno ? <Text variant="footnote" tone="secondary">{t('music.create.suno.offer')}</Text> : null}
                            {e.models.filter(m => m.generation_modes.includes(input.mode)).map(m => {
                                const status = modelState(m, e);
                                return <Chip key={m.id} selected={input.model_id === m.id}
                                    label={status === 'locked_plan' ? t('music.create.paidModel', { model: m.name }) : m.name}
                                    disabled={status !== 'usable'} accessibilityState={{ disabled: status !== 'usable' }}
                                    onPress={() => { if (status === 'usable') {
                                        edit({ model_id: m.id, ...(m.controls.instrumental === 'required' ? { instrumental: true, vocalGender: 'auto' as const } : {}) });
                                        if (m.controls.instrumental === 'required') setDirection(current => ({ ...current, voice: 'Instrumental' }));
                                    } }} />;
                            })}
                        </View> : null}
                        </OptionSheet>
                        <OptionSheet title={t('music.about.vocals')} visible={sheet === 'vocals'} onClose={() => setSheet(null)}>
                            {model?.controls.instrumental ? instrumentalRow(model.controls.instrumental === 'required') : null}
                            <MusicSmartDirectionControls only="voice" value={direction} onChange={updateDirection} voiceLocked={model?.controls.instrumental === 'required'} />
                        </OptionSheet>
                        <OptionSheet title={t('music.create.custom')} visible={sheet === 'mode'} onClose={() => setSheet(null)}>
                            <Button variant="secondary" accessibilityRole="button" accessibilityState={{ expanded: input.mode === 'custom' }}
                                label={t(input.mode === 'custom' ? 'music.create.moreOptions.hide' : 'music.create.moreOptions.show')}
                                onPress={() => switchMode(input.mode === 'custom' ? 'simple' : 'custom')} />
                        </OptionSheet>
                        <OptionSheet title={t('music.create.suno.duration')} visible={sheet === 'duration'} onClose={() => setSheet(null)}>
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
                        <OptionSheet title={t('create.composer.more')} visible={sheet === 'more'} onClose={() => setSheet(null)}>
                        {pending ? blockers.map(reason => <Text key={reason}>{t(`music.create.${messageKey(reason)}`)}</Text>) : null}
                        {e.daily_allowance?.unavailable ? <MusicNotice message={t('music.create.dailyAllowanceUnavailable')} />
                            : e.daily_allowance?.enabled ? <View style={s.content}>
                                <Text>{e.daily_allowance.candidates_remaining === 0
                                    ? t('music.create.dailyAllowanceExhausted')
                                    : t(e.daily_allowance.candidates_remaining === 1
                                        ? 'music.create.dailyAllowanceStatus.one' : 'music.create.dailyAllowanceStatus.other',
                                    { count: e.daily_allowance.candidates_remaining ?? 0 })}</Text>
                                {e.daily_allowance.reset_at ? <Text>{t('music.create.dailyAllowanceReset', {
                                    time: new Date(e.daily_allowance.reset_at).toLocaleTimeString(formatLocale()),
                                })}</Text> : null}
                            </View> : null}
                        <View style={s.startFrom} accessibilityRole="toolbar">
                            <Button size="sm" variant="secondary" icon="audio" label={t('musicDiscover.title')} onPress={() => router.push('/music/discover' as never)} />
                            <Button size="sm" variant="secondary" icon="audio" label={t('musicLicensed.entry')} onPress={() => router.push('/music/licensed' as never)} />
                        </View>
                            {input.mode === 'simple' && inspirationSources.length ? <MusicInspirationCard api={api} sources={inspirationSources}
                                onApply={prompt => edit({ prompt: prompt.slice(0, model ? modelCounterLimit(model, 'prompt') ?? 500 : 500) })} /> : null}
                            <MusicSmartDirectionControls only="rest" value={direction} onChange={updateDirection} voiceLocked={model?.controls.instrumental === 'required'} />
                            {input.mode === 'custom' && suno && model ? <MusicSunoControls input={input} model={model} rights={state.rights} onChange={edit} showVocalGender={false} showLyrics={false} onRights={rights => edit({}, rights)} /> : null}
                            {input.mode === 'custom' && !suno ? <>
                                <TextField label={t('music.create.styles')} value={input.styles} maxLength={Math.min(500, e.custom_drafts.styles_max)} onChangeText={styles => edit({ styles })} />
                                {!input.instrumental ? <Button variant="secondary" accessibilityRole="checkbox" accessibilityState={{ checked: state.rights }} label={t('music.create.rights')} onPress={() => edit({}, !state.rights)} /> : null}
                            </> : null}
                        {input.mode === 'custom' && !input.instrumental ? <MusicLyricistProfiles api={api} lyrics={input.lyrics}
                            sessionGeneration={sessionGeneration} onOpenChat={id => router.push({ pathname: '/chat/[id]', params: { id } })} /> : null}
                        {input.mode === 'custom' && !input.instrumental && state.draft && model && lyricLimit ? <View style={s.assistant}>
                            <Text variant="title3">{t('music.lyricAssistant.title')}</Text>
                            <Text>{t('music.lyricAssistant.help')}</Text>
                            <TextField accessibilityLabel={t('music.lyricAssistant.request')} label={t('music.lyricAssistant.request')}
                                value={lyricRequest} maxLength={MUSIC_LYRIC_REQUEST_MAX} multiline onChangeText={setLyricRequest} />
                            <View style={s.row}>
                                <Button variant="secondary" label={t('music.lyricAssistant.manageProfiles')} onPress={() => router.push('/chat/personas')} />
                                <Button variant="secondary" label={t('music.lyricAssistant.work')} disabled={!lyricRequest.trim() || lyricistOff}
                                    onPress={() => void openLyricAssistant()} />
                            </View>
                        </View> : null}
                        {lyricNotice ? <MusicNotice message={lyricNotice} /> : null}
                        {lyricReview && input.mode === 'custom' && !input.instrumental ? <View style={s.assistant}>
                            <Text variant="title3">{t('music.lyricAssistant.reviewTitle')}</Text>
                            <Text variant="bodyStrong">{t('music.lyricAssistant.proposal')}</Text>
                            <Text selectable>{lyricReview.lyrics}</Text>
                            <Text variant="bodyStrong">{t('music.lyricAssistant.currentDraft')}</Text>
                            <Text selectable>{input.lyrics || t('music.lyricAssistant.emptyDraft')}</Text>
                            <Text>{t('music.lyricAssistant.reviewHelp')}</Text>
                            <View style={s.row}>
                                <Button label={t('music.lyricAssistant.apply')} onPress={() => {
                                    const activeLimit = e && model ? effectiveLyricsLimit(model, e) : null;
                                    if (!activeLimit || Array.from(lyricReview.lyrics).length > activeLimit) {
                                        setLyricReview(null); setLyricNotice(t('music.lyricAssistant.overLength')); return;
                                    }
                                    if (input.mode !== 'custom' || input.instrumental || !state.draft || state.draft.id !== lyricReview.draftId
                                        || state.draft.revision !== lyricReview.draftRevision || input.lyrics !== lyricReview.sourceLyrics) {
                                        setLyricReview(null); setLyricNotice(t('music.lyricAssistant.stale')); return;
                                    }
                                    edit({ lyrics: lyricReview.lyrics }, false); setLyricReview(null); setLyricNotice(t('music.lyricAssistant.applied'));
                                }} />
                                <Button variant="secondary" label={t('music.lyricAssistant.discard')} onPress={() => setLyricReview(null)} />
                            </View>
                        </View> : null}
                        {directionError ? <MusicNotice message={directionError} /> : null}
                        {describe.title && model ? <TextField label={t('music.create.songTitle')} value={input.title}
                            onChangeText={title => edit({ title: capMusicTitle(title, modelCounterLimit(model, 'title') ?? 80, true) })} /> : null}
                        {!suno ? <>
                            <TextField label={t('music.create.songTitle')} value={input.title} onChangeText={title => edit({ title: capMusicTitle(title, Math.min(80, e.custom_drafts.title_max), false) })} />
                            {input.mode === 'simple' && model ? <MusicAdvancedControls input={input} controls={model.controls} onChange={edit} /> : null}
                        </> : null}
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
                        <MusicQueue entries={queue.entries.filter(entry => !hidden.has(entry.id))} activeCount={flow.tracker.activeCount()} limit={e.concurrency_limit}
                            api={api} refresh={flow.tracker.refresh} afterCancel={flow.refreshEntitlements} />
                    </> : null}
    </SafeKeyboardFormScrollView>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg }, content: { gap: ds.space.md }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: ds.space.sm },
    startFrom: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    switchRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm, paddingRight: ds.space.xs },
    grow: { flex: 1 },
    prompt: { minHeight: 160, textAlignVertical: 'top', paddingBottom: ds.space.md },
    footer: { gap: ds.space.sm },
    assistant: { gap: ds.space.sm, padding: ds.space.md, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: ds.radius.md } }));
