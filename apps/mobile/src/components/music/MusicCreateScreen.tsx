import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { ApiError } from '../../lib/api';
import { t } from '../../lib/i18n';
import { MENU_ICONS } from '../../lib/menuIcons';
import {
    createMusicQuote,
    fetchMusicEntitlements,
    fetchMusicGeneration,
    isMusicGenerationTerminal,
    musicErrorMessage,
    readPendingMusicSubmit,
    retryPendingMusicPair,
    submitNewMusicPair,
    type MusicCandidateState,
    type MusicEntitlements,
    type MusicGeneration,
    type MusicModel,
    type MusicQuote,
    type MusicRequestState,
    type PendingMusicSubmit,
} from '../../lib/music';
import { colors, isDark } from '../../theme';

type Busy = 'loading' | 'quoting' | 'confirming' | 'recovering' | '';
type Recovery = 'loading' | 'clear' | 'locked';
type OwnedPending = { readonly owner: string; readonly record: PendingMusicSubmit };
type SongMode = 'describe' | 'lyrics';
type SongAttachment = { readonly name: string; readonly uri: string; readonly size: number };

const SONG_STYLES = ['Pop', 'Electronic', 'Hip-hop', 'R&B', 'Cinematic', 'Rock'] as const;
const SONG_STARTERS = [
    'A late-night electronic anthem with warm bass, crisp drums and a hopeful lift.',
    'A cinematic pop song that starts intimate and opens into a huge final chorus.',
    'A confident club track with a memorable vocal hook, clean percussion and bright synths.',
] as const;

function buildSongDirection(mode: SongMode, description: string, lyrics: string, style: string, vocals: boolean): string {
    const base = mode === 'lyrics'
        ? [lyrics.trim(), style.trim() ? `Style: ${style.trim()}` : ''].filter(Boolean).join('\n\n')
        : description.trim();
    const performance = vocals ? 'Vocals requested.' : 'Instrumental.';
    return [base, style.trim() && mode === 'describe' ? `Style: ${style.trim()}` : '', performance]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 500);
}

const stateLabel = (state: MusicCandidateState): string => t(`music.create.status.${state}`);
const requestStateLabel = (state: MusicRequestState): string => t(`music.create.requestStatus.${state}`);

export function MusicCreateScreen() {
    const { api, userId } = useAuth();
    const [entitlements, setEntitlements] = useState<MusicEntitlements | null>(null);
    const [selectedModelId, setSelectedModelId] = useState('');
    const [mode, setMode] = useState<SongMode>('describe');
    const [prompt, setPrompt] = useState('');
    const [lyrics, setLyrics] = useState('');
    const [style, setStyle] = useState('');
    const [vocals, setVocals] = useState(true);
    const [styleOpen, setStyleOpen] = useState(false);
    const [attachment, setAttachment] = useState<SongAttachment | null>(null);
    const [attachmentError, setAttachmentError] = useState('');
    const [title, setTitle] = useState('');
    const [duration, setDuration] = useState(60);
    const [quote, setQuote] = useState<MusicQuote | null>(null);
    const [generation, setGeneration] = useState<MusicGeneration | null>(null);
    const [pending, setPending] = useState<OwnedPending | null>(null);
    const [recovery, setRecovery] = useState<Recovery>('loading');
    const [busy, setBusy] = useState<Busy>('loading');
    const [error, setError] = useState('');
    const [recoveryError, setRecoveryError] = useState('');
    const [refreshIssue, setRefreshIssue] = useState(false);
    const [balance, setBalance] = useState<number | null>(null);
    const submitLock = useRef(false);
    const quoteRequestVersion = useRef(0);
    const recoveryRequestVersion = useRef(0);
    const activeUserId = useRef(userId);
    useLayoutEffect(() => { activeUserId.current = userId; }, [userId]);

    const selectedModel = useMemo(
        () => entitlements?.models.find((model) => model.id === selectedModelId) ?? null,
        [entitlements, selectedModelId],
    );
    const recoveryLocked = recovery !== 'clear' || pending !== null;
    const direction = buildSongDirection(mode, prompt, lyrics, style, vocals);
    const inputSignature = JSON.stringify([direction, title.trim(), selectedModelId, duration]);
    const [quoteSignature, setQuoteSignature] = useState('');
    const formLocked = recoveryLocked || Boolean(busy);
    const canReview = Boolean(selectedModel?.available && direction.length > 0 && direction.length <= 500
        && title.trim().length <= 80 && !recoveryLocked && !generation && !busy);

    const load = useCallback(async () => {
        setBusy('loading');
        setError('');
        try {
            const next = await fetchMusicEntitlements(api);
            setEntitlements(next);
            setBalance(next.balance);
            const initial = next.models.find((model) => model.available) ?? next.models[0];
            setSelectedModelId(initial?.id ?? '');
            if (initial) setDuration(initial.duration.default);
        } catch (reason) {
            setEntitlements(null);
            setError(reason instanceof ApiError && reason.code === 'network'
                ? t('music.error.loadNetwork')
                : musicErrorMessage(reason));
        } finally {
            setBusy('');
        }
    }, [api]);

    useEffect(() => { void Promise.resolve().then(() => void load()); }, [load]);

    const loadRecovery = useCallback(async () => {
        const requestVersion = ++recoveryRequestVersion.current;
        const owner = userId;
        setPending(null);
        setQuote(null);
        setQuoteSignature('');
        setRecovery('loading');
        setRecoveryError('');
        if (!owner) {
            setRecovery('locked');
            setRecoveryError(musicErrorMessage(new ApiError(401, 'not_authenticated')));
            return;
        }
        try {
            const record = await readPendingMusicSubmit(owner);
            if (recoveryRequestVersion.current !== requestVersion || activeUserId.current !== owner) return;
            setPending(record ? { owner, record } : null);
            setRecovery('clear');
        } catch (reason) {
            if (recoveryRequestVersion.current !== requestVersion || activeUserId.current !== owner) return;
            setRecovery('locked');
            setRecoveryError(musicErrorMessage(reason));
        }
    }, [userId]);

    useEffect(() => { void Promise.resolve().then(() => void loadRecovery()); }, [loadRecovery]);

    const generationId = generation?.id ?? '';
    const generationTerminal = generation ? isMusicGenerationTerminal(generation) : true;

    const refreshBalance = useCallback(async (owner: string) => {
        const next = await fetchMusicEntitlements(api);
        if (activeUserId.current !== owner) return;
        setEntitlements(next);
        setBalance(next.balance);
    }, [api]);

    useEffect(() => {
        if (!generationId || generationTerminal) return undefined;
        let stopped = false;
        let active = AppState.currentState === 'active';
        let timer: ReturnType<typeof setTimeout> | undefined;
        let failures = 0;
        let unchanged = 0;
        let lastSignature = '';
        let inFlight = false;

        const schedule = (delay: number) => {
            if (timer) clearTimeout(timer);
            if (!stopped && active && !inFlight) timer = setTimeout(() => { void poll(); }, delay);
        };
        const poll = async () => {
            if (stopped || !active || inFlight) return;
            inFlight = true;
            let nextDelay: number | null = null;
            try {
                const next = await fetchMusicGeneration(api, generationId);
                if (stopped) return;
                failures = 0;
                setRefreshIssue(false);
                const signature = `${next.rawState}:${next.candidates.map((candidate) => `${candidate.rawState}:${candidate.errorCode ?? ''}`).join('|')}`;
                unchanged = signature === lastSignature || next.state === 'unknown' ? unchanged + 1 : 0;
                lastSignature = signature;
                setGeneration((current) => ({
                    ...next,
                    ...(next.balanceAfter === undefined && current?.balanceAfter !== undefined ? { balanceAfter: current.balanceAfter } : {}),
                }));
                if (!isMusicGenerationTerminal(next)) nextDelay = Math.min(8000, 1800 * (unchanged + 1));
            } catch {
                if (stopped) return;
                failures += 1;
                setRefreshIssue(true);
                nextDelay = Math.min(8000, 1800 * (failures + 1));
            } finally {
                inFlight = false;
                if (nextDelay !== null) schedule(nextDelay);
            }
        };
        const subscription = AppState.addEventListener('change', (state) => {
            active = state === 'active';
            if (!active && timer) clearTimeout(timer);
            if (active) schedule(250);
        });
        schedule(800);
        return () => {
            stopped = true;
            if (timer) clearTimeout(timer);
            subscription.remove();
        };
    }, [api, generationId, generationTerminal]);

    useEffect(() => {
        if (!generationId || !generationTerminal || !userId) return;
        void refreshBalance(userId).catch(() => undefined);
    }, [generationId, generationTerminal, refreshBalance, userId]);

    function invalidateQuote(change: () => void) {
        quoteRequestVersion.current += 1;
        change();
        setQuote(null);
        setQuoteSignature('');
        setError('');
    }

    function selectModel(model: MusicModel) {
        if (!model.available || recoveryLocked || generation) return;
        invalidateQuote(() => {
            setSelectedModelId(model.id);
            setDuration(model.duration.default);
        });
    }

    async function reviewQuote() {
        if (!canReview || !selectedModel) return;
        setBusy('quoting');
        setError('');
        const requestVersion = ++quoteRequestVersion.current;
        const requestedSignature = inputSignature;
        try {
            const next = await createMusicQuote(api, {
                prompt: direction,
                title,
                modelId: selectedModel.id,
                durationSeconds: duration,
            });
            if (quoteRequestVersion.current !== requestVersion) return;
            setQuote(next);
            setQuoteSignature(requestedSignature);
        } catch (reason) {
            setQuote(null);
            setQuoteSignature('');
            setError(musicErrorMessage(reason));
        } finally {
            setBusy('');
        }
    }

    async function refreshPendingAfterFailure(reason: unknown, owner: string) {
        if (activeUserId.current !== owner) return;
        if (!owner) {
            setRecovery('locked');
            setError(musicErrorMessage(reason));
            return;
        }
        try {
            const record = await readPendingMusicSubmit(owner);
            if (activeUserId.current !== owner) return;
            setPending(record ? { owner, record } : null);
            setRecovery('clear');
            setError(musicErrorMessage(reason, record !== null));
            setQuote(null);
            setQuoteSignature('');
            setRecoveryError('');
            if (!record) await refreshBalance(owner).catch(() => undefined);
        } catch (readError) {
            if (activeUserId.current !== owner) return;
            setRecovery('locked');
            setRecoveryError(musicErrorMessage(readError));
        }
    }

    async function confirmQuote() {
        if (!quote || !quote.affordable || !userId || busy || recoveryLocked || quoteSignature !== inputSignature || submitLock.current) return;
        const owner = userId;
        submitLock.current = true;
        setBusy('confirming');
        setError('');
        try {
            const accepted = await submitNewMusicPair(api, owner, quote.id);
            const authoritative = await fetchMusicGeneration(api, accepted.id).catch(() => {
                setRefreshIssue(true);
                return accepted;
            });
            if (activeUserId.current !== owner) return;
            setGeneration({ ...authoritative, ...(accepted.balanceAfter === undefined ? {} : { balanceAfter: accepted.balanceAfter }) });
            if (accepted.balanceAfter !== undefined) setBalance(accepted.balanceAfter);
            setQuote(null);
            setQuoteSignature('');
            setPending(null);
            setRecovery('clear');
        } catch (reason) {
            await refreshPendingAfterFailure(reason, owner);
        } finally {
            submitLock.current = false;
            setBusy('');
        }
    }

    async function checkAgain() {
        if (!pending || !userId || pending.owner !== userId || busy || submitLock.current) return;
        const owner = userId;
        const record = pending.record;
        submitLock.current = true;
        setBusy('recovering');
        setError('');
        try {
            const accepted = await retryPendingMusicPair(api, owner, record);
            const authoritative = await fetchMusicGeneration(api, accepted.id).catch(() => {
                setRefreshIssue(true);
                return accepted;
            });
            if (activeUserId.current !== owner) return;
            setGeneration({ ...authoritative, ...(accepted.balanceAfter === undefined ? {} : { balanceAfter: accepted.balanceAfter }) });
            if (accepted.balanceAfter !== undefined) setBalance(accepted.balanceAfter);
            setPending(null);
            setRecovery('clear');
            setQuote(null);
            setQuoteSignature('');
        } catch (reason) {
            await refreshPendingAfterFailure(reason, owner);
        } finally {
            submitLock.current = false;
            setBusy('');
        }
    }

    function startAnother() {
        if (!generation || !isMusicGenerationTerminal(generation) || recoveryLocked) return;
        setGeneration(null);
        setMode('describe');
        setPrompt('');
        setLyrics('');
        setStyle('');
        setVocals(true);
        setStyleOpen(false);
        setAttachment(null);
        setAttachmentError('');
        setTitle('');
        setQuote(null);
        setQuoteSignature('');
        setError('');
        setRefreshIssue(false);
        if (userId) void refreshBalance(userId).catch(() => undefined);
    }

    const setDurationWithinModel = (next: number) => {
        if (!selectedModel) return;
        invalidateQuote(() => setDuration(Math.max(selectedModel.duration.min, Math.min(selectedModel.duration.max, next))));
    };

    function selectMode(next: SongMode) {
        invalidateQuote(() => setMode(next));
    }

    function improvePrompt() {
        invalidateQuote(() => {
            if (mode === 'lyrics') {
                setStyle((current) => current.trim() || 'Cinematic pop, warm vocal, clear chorus, polished modern production');
                return;
            }
            setPrompt((current) => {
                const clean = current.trim();
                if (!clean) return SONG_STARTERS[Math.floor(Math.random() * SONG_STARTERS.length)];
                const suffix = 'Build toward a memorable hook with clear dynamics and a polished final chorus.';
                return `${clean}${/[.!?]$/.test(clean) ? '' : '.'} ${suffix}`.slice(0, 500);
            });
        });
    }

    async function pickAudio() {
        setAttachmentError('');
        try {
            const result = await DocumentPicker.getDocumentAsync({
                type: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave'],
                copyToCacheDirectory: true,
            });
            if (result.canceled) return;
            const file = result.assets[0];
            if (!file || !Number.isFinite(file.size) || !file.size || file.size > 20 * 1024 * 1024) {
                setAttachmentError(t('music.create.audioSizeError'));
                return;
            }
            setAttachment({ name: file.name, uri: file.uri, size: file.size });
        } catch {
            setAttachmentError(t('music.create.audioPickerError'));
        }
    }

    return (
        <View style={styles.screen}>
            <StatusBar style={isDark ? 'light' : 'dark'} />
            <Stack.Screen options={{ title: t('music.home.createTitle') }} />
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                {recoveryError ? (
                    <View style={styles.recoveryCard}>
                        <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.errorText}>{recoveryError}</Text>
                        <Text style={styles.muted}>{t('music.error.recoverySupport')}</Text>
                        <Pressable accessibilityRole="button" onPress={() => void loadRecovery()} disabled={recovery === 'loading'} style={styles.secondary}>
                            {recovery === 'loading' ? <ActivityIndicator color={colors.accent} /> : <Text style={styles.secondaryText}>{t('music.create.retryRecovery')}</Text>}
                        </Pressable>
                    </View>
                ) : null}
                {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}

                {pending?.owner === userId ? (
                    <View style={styles.recoveryCard}>
                        <Text style={styles.cardTitle}>{t('music.create.recoveryTitle')}</Text>
                        <Text style={styles.cardBody}>{t('music.create.recoveryBody')}</Text>
                        <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={() => void checkAgain()}
                            style={({ pressed }) => [styles.primary, busy && styles.disabled, pressed && styles.pressed]}>
                            {busy === 'recovering' ? <ActivityIndicator color={colors.accentInk} /> : <Text style={styles.primaryText}>{t('music.create.checkAgain')}</Text>}
                        </Pressable>
                    </View>
                ) : null}

                {generation ? (
                    <View style={styles.results}>
                        <Text style={styles.sectionLabel}>{t('music.create.results')}</Text>
                        <Text style={styles.pairState}>{t('music.create.pairState', { status: requestStateLabel(generation.state) })}</Text>
                        {refreshIssue ? <Text style={styles.warning}>{t('music.create.refreshIssue')}</Text> : null}
                        {generation.candidates.map((candidate) => (
                            <View key={candidate.jobId} style={styles.candidate}>
                                <View><Text style={styles.cardTitle}>{t('music.create.version', { label: candidate.label })}</Text><Text style={styles.cardBody}>{stateLabel(candidate.state)}</Text></View>
                                <View style={[styles.statusPill, (candidate.state === 'failed' || candidate.state === 'refunded') && styles.statusDanger]}><Text style={styles.statusText}>{stateLabel(candidate.state)}</Text></View>
                            </View>
                        ))}
                        {isMusicGenerationTerminal(generation) ? (
                            <Pressable accessibilityRole="button" onPress={startAnother} style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}><Text style={styles.secondaryText}>{t('music.create.another')}</Text></Pressable>
                        ) : <ActivityIndicator color={colors.accent} />}
                    </View>
                ) : busy === 'loading' ? (
                    <View style={styles.center}><ActivityIndicator color={colors.accent} /><Text style={styles.muted}>{t('music.create.loading')}</Text></View>
                ) : !entitlements ? (
                    <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.secondary}><Text style={styles.secondaryText}>{t('music.create.retry')}</Text></Pressable>
                ) : !entitlements.available ? (
                    <View style={styles.empty}><Text style={styles.cardTitle}>{t('music.create.unavailableTitle')}</Text><Text style={styles.cardBody}>{t('music.create.unavailableBody')}</Text></View>
                ) : entitlements.models.length === 0 ? (
                    <View style={styles.empty}><Text style={styles.cardTitle}>{t('music.create.noModelsTitle')}</Text><Text style={styles.cardBody}>{t('music.create.noModelsBody')}</Text></View>
                ) : (
                    <View style={styles.form}>
                        <View accessibilityRole="tablist" accessibilityLabel={t('music.create.modeLabel')} style={styles.modeTabs}>
                            <Pressable accessibilityRole="tab" accessibilityState={{ selected: mode === 'describe' }} disabled={formLocked}
                                onPress={() => selectMode('describe')} style={[styles.modeTab, mode === 'describe' && styles.modeTabSelected]}>
                                <Text style={[styles.modeTabText, mode === 'describe' && styles.modeTabTextSelected]}>{t('music.create.describe')}</Text>
                            </Pressable>
                            <Pressable accessibilityRole="tab" accessibilityState={{ selected: mode === 'lyrics' }} disabled={formLocked}
                                onPress={() => selectMode('lyrics')} style={[styles.modeTab, mode === 'lyrics' && styles.modeTabSelected]}>
                                <Text style={[styles.modeTabText, mode === 'lyrics' && styles.modeTabTextSelected]}>{t('music.create.lyrics')}</Text>
                            </Pressable>
                        </View>

                        <View style={styles.composer}>
                            <TextInput
                                multiline
                                value={mode === 'describe' ? prompt : lyrics}
                                maxLength={mode === 'describe' ? 500 : 3000}
                                editable={!formLocked}
                                placeholder={mode === 'describe' ? t('music.create.directionPlaceholder') : t('music.create.lyricsPlaceholder')}
                                placeholderTextColor={colors.muted}
                                accessibilityLabel={mode === 'describe' ? t('music.create.direction') : t('music.create.lyrics')}
                                onChangeText={(value) => invalidateQuote(() => mode === 'describe' ? setPrompt(value) : setLyrics(value))}
                                style={[styles.input, styles.prompt, styles.composerInput]}
                            />
                            <View style={styles.composerFooter}>
                                <Pressable accessibilityRole="button" accessibilityLabel={t('music.create.improve')} disabled={formLocked}
                                    onPress={improvePrompt} style={({ pressed }) => [styles.magicButton, pressed && styles.pressed]}>
                                    <Image source={MENU_ICONS.sparkle} style={styles.magicIcon} tintColor={colors.text} contentFit="contain" alt="" />
                                </Pressable>
                                <Text style={styles.counter}>{mode === 'describe' ? prompt.length : lyrics.length}/{mode === 'describe' ? 500 : 3000}</Text>
                            </View>
                        </View>

                        <View style={styles.smartControls} accessibilityLabel={t('music.create.smartControls')}>
                            <Pressable accessibilityRole="button" accessibilityState={{ selected: vocals }} disabled={formLocked}
                                onPress={() => invalidateQuote(() => setVocals((current) => !current))} style={[styles.smartControl, vocals && styles.smartControlSelected]}>
                                <Text style={styles.smartGlyph}>♩</Text>
                                <Text style={styles.smartText}>{vocals ? t('music.create.vocals') : t('music.create.instrumental')}</Text>
                            </Pressable>
                            <Pressable accessibilityRole="button" disabled={formLocked}
                                onPress={() => invalidateQuote(() => { setStyle(''); setStyleOpen(false); })} style={[styles.smartControl, !style && styles.smartControlSelected]}>
                                <Text style={styles.smartGlyph}>◷</Text>
                                <Text style={styles.smartText}>{t('music.create.auto')}</Text>
                            </Pressable>
                            <Pressable accessibilityRole="button" accessibilityState={{ expanded: styleOpen }} disabled={formLocked}
                                onPress={() => setStyleOpen((current) => !current)} style={[styles.smartControl, Boolean(style) && styles.smartControlSelected]}>
                                <Text style={styles.smartGlyph}>☷</Text>
                                <Text style={styles.smartText}>{style || t('music.create.style')}</Text>
                            </Pressable>
                        </View>

                        {styleOpen ? (
                            <View style={styles.styleChoices} accessibilityLabel={t('music.create.styleChoices')}>
                                {SONG_STYLES.map((choice) => (
                                    <Pressable key={choice} accessibilityRole="button" accessibilityState={{ selected: style === choice }}
                                        onPress={() => invalidateQuote(() => { setStyle(choice); setStyleOpen(false); })}
                                        style={[styles.styleChoice, style === choice && styles.styleChoiceSelected]}>
                                        <Text style={[styles.styleChoiceText, style === choice && styles.styleChoiceTextSelected]}>{choice}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        ) : null}

                        {mode === 'lyrics' ? (
                            <TextInput value={style} maxLength={120} editable={!formLocked} placeholder={t('music.create.stylePlaceholder')} placeholderTextColor={colors.muted}
                                accessibilityLabel={t('music.create.styleDirection')} onChangeText={(value) => invalidateQuote(() => setStyle(value))} style={styles.input} />
                        ) : null}

                        {!quote ? (
                            <Pressable accessibilityRole="button" accessibilityLabel={t('music.create.createSong')} disabled={!canReview} onPress={() => void reviewQuote()}
                                style={({ pressed }) => [styles.createSong, !canReview && styles.disabled, pressed && canReview && styles.pressed]}>
                                {busy === 'quoting' ? <ActivityIndicator color={colors.accentInk} /> : <Text style={styles.createSongText}>{t('music.create.createSong')}</Text>}
                            </Pressable>
                        ) : null}

                        <View style={styles.audioAttachment}>
                            <View style={styles.audioAttachmentRow}>
                                <Pressable accessibilityRole="button" disabled={formLocked} onPress={() => void pickAudio()} style={styles.audioButton}>
                                    <Image source={MENU_ICONS.paperclip} style={styles.audioIcon} tintColor={colors.text} contentFit="contain" alt="" />
                                    <Text style={styles.audioButtonText}>{attachment ? t('music.create.replaceAudio') : t('music.create.attachAudio')}</Text>
                                </Pressable>
                                {attachment ? (
                                    <Pressable accessibilityRole="button" accessibilityLabel={t('music.create.removeAudio')} disabled={formLocked}
                                        onPress={() => { setAttachment(null); setAttachmentError(''); }} hitSlop={10}>
                                        <Text style={styles.removeAudio}>{t('music.create.remove')}</Text>
                                    </Pressable>
                                ) : null}
                            </View>
                            <Text style={styles.audioHint}>{attachment
                                ? `${attachment.name} · ${(attachment.size / 1024 / 1024).toFixed(1)} MB`
                                : t('music.create.audioHint')}</Text>
                            {attachmentError ? <Text accessibilityRole="alert" style={styles.errorText}>{attachmentError}</Text> : null}
                        </View>

                        <View style={styles.sectionRow}>
                            <Text style={styles.sectionLabel}>{t('music.create.model')}</Text>
                            <Text style={styles.balance}>{balance === null ? '—' : t('music.create.creditAmount', { credits: balance })}</Text>
                        </View>
                        <View style={styles.modelList}>
                            {entitlements.models.map((model) => {
                                const selected = model.id === selectedModelId;
                                return (
                                        <Pressable key={model.id} accessibilityRole="button" accessibilityState={{ selected, disabled: !model.available || formLocked }} disabled={!model.available || formLocked}
                                        onPress={() => selectModel(model)} style={[styles.model, selected && styles.modelSelected, !model.available && styles.disabled]}>
                                        <View style={styles.modelCopy}><Text style={styles.modelName}>{model.name}</Text><Text style={styles.modelMeta}>{t('music.create.modelMeta', { credits: model.totalCredits, seconds: selected ? duration : model.duration.default })}</Text></View>
                                        <Text style={styles.modelBadge}>{model.available ? (selected ? t('music.create.selected') : '') : t(model.requiresPaidPlan ? 'music.create.paidPlan' : 'music.create.locked')}</Text>
                                    </Pressable>
                                );
                            })}
                        </View>

                        <Text style={styles.label}>{t('music.create.titleLabel')}</Text>
                        <TextInput value={title} maxLength={80} editable={!formLocked} placeholder={t('music.create.titlePlaceholder')} placeholderTextColor={colors.muted}
                            accessibilityLabel={t('music.create.titleLabel')} onChangeText={(value) => invalidateQuote(() => setTitle(value))} style={styles.input} />

                        {selectedModel ? (
                            <View style={styles.durationCard}>
                                <View><Text style={styles.label}>{t('music.create.duration')}</Text><Text style={styles.durationValue}>{t('music.create.durationValue', { seconds: duration })}</Text></View>
                                <View style={styles.stepper}>
                                    <Pressable accessibilityRole="button" accessibilityLabel={t('music.create.shorter')} disabled={duration <= selectedModel.duration.min || formLocked}
                                        onPress={() => setDurationWithinModel(duration - 10)} style={[styles.stepButton, duration <= selectedModel.duration.min && styles.disabled]}><Text style={styles.stepText}>−</Text></Pressable>
                                    <Pressable accessibilityRole="button" accessibilityLabel={t('music.create.longer')} disabled={duration >= selectedModel.duration.max || formLocked}
                                        onPress={() => setDurationWithinModel(duration + 10)} style={[styles.stepButton, duration >= selectedModel.duration.max && styles.disabled]}><Text style={styles.stepText}>+</Text></Pressable>
                                </View>
                            </View>
                        ) : null}

                        {quote ? (
                            <View style={styles.quote}>
                                <Text style={styles.cardTitle}>{t('music.create.quoteTitle')}</Text>
                                <View style={styles.quoteLine}><Text style={styles.cardBody}>{t('music.create.quoteLine', { credits: quote.creditsPerCandidate })}</Text><Text style={styles.quoteTotal}>{t('music.create.quoteTotal', { credits: quote.totalCredits })}</Text></View>
                                <Text style={styles.cardBody}>{t('music.create.balanceAfter', { credits: quote.balanceAfter })}</Text>
                                <Text style={styles.cardBody}>{t('music.create.expires', { time: new Date(quote.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}</Text>
                                {!quote.affordable ? <Text style={styles.warning}>{t('music.create.notAffordable')}</Text> : null}
                                <Pressable accessibilityRole="button" disabled={!quote.affordable || Boolean(busy) || recoveryLocked || quoteSignature !== inputSignature} onPress={() => void confirmQuote()}
                                    style={({ pressed }) => [styles.primary, (!quote.affordable || Boolean(busy) || recoveryLocked || quoteSignature !== inputSignature) && styles.disabled, pressed && quote.affordable && !busy && !recoveryLocked && quoteSignature === inputSignature && styles.pressed]}>
                                    {busy === 'confirming' ? <ActivityIndicator color={colors.accentInk} /> : <Text style={styles.primaryText}>{t('music.create.confirm')}</Text>}
                                </Pressable>
                            </View>
                        ) : null}
                        <Text style={styles.footnote}>{t('music.create.privateNote')}</Text>
                    </View>
                )}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16, paddingTop: 12, paddingBottom: 48, gap: 16 },
    center: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 12 },
    muted: { color: colors.muted, fontSize: 14 },
    error: { color: colors.danger, fontSize: 14, lineHeight: 21, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.danger, backgroundColor: colors.surface },
    errorText: { color: colors.danger, fontSize: 14, lineHeight: 21 },
    empty: { gap: 8, padding: 20, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: colors.surface },
    recoveryCard: { gap: 12, padding: 18, borderRadius: 18, borderWidth: 1, borderColor: colors.money, backgroundColor: colors.surface },
    form: { gap: 12, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    modeTabs: { flexDirection: 'row', gap: 6, padding: 5, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
    modeTab: { minHeight: 48, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 12, paddingHorizontal: 12 },
    modeTabSelected: { borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    modeTabText: { color: colors.muted, fontSize: 16, fontWeight: '800' },
    modeTabTextSelected: { color: colors.text },
    composer: { minHeight: 220, overflow: 'hidden', borderRadius: 24, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.background },
    composerInput: { minHeight: 164, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent', paddingHorizontal: 18, paddingTop: 18 },
    composerFooter: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    magicButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
    magicIcon: { width: 24, height: 24 },
    smartControls: { flexDirection: 'row', gap: 8 },
    smartControl: { minHeight: 58, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 9, borderRadius: 17, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
    smartControlSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    smartGlyph: { color: colors.text, fontSize: 20, lineHeight: 24 },
    smartText: { flexShrink: 1, color: colors.text, fontSize: 13, fontWeight: '800' },
    styleChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
    styleChoice: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    styleChoiceSelected: { borderColor: colors.accent, backgroundColor: colors.accent },
    styleChoiceText: { color: colors.body, fontSize: 13, fontWeight: '800' },
    styleChoiceTextSelected: { color: colors.accentInk },
    createSong: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 17, backgroundColor: colors.accent },
    createSongText: { color: colors.accentInk, fontSize: 17, fontWeight: '900' },
    audioAttachment: { gap: 10, padding: 14, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: colors.background },
    audioAttachmentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    audioButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    audioIcon: { width: 20, height: 20 },
    audioButtonText: { color: colors.text, fontSize: 14, fontWeight: '900' },
    audioHint: { color: colors.muted, fontSize: 12, lineHeight: 18 },
    removeAudio: { color: colors.accent, fontSize: 12, fontWeight: '900' },
    sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    sectionLabel: { color: colors.accent, fontSize: 11, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' },
    balance: { color: colors.money, fontSize: 12, fontWeight: '800' },
    label: { color: colors.body, fontSize: 13, fontWeight: '800', marginTop: 4 },
    input: { minHeight: 48, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.background, color: colors.text, fontSize: 16 },
    prompt: { minHeight: 132, textAlignVertical: 'top' },
    counter: { color: colors.muted, fontSize: 11 },
    modelList: { gap: 8 },
    model: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
    modelSelected: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    modelCopy: { flex: 1, gap: 3 },
    modelName: { color: colors.text, fontSize: 15, fontWeight: '800' },
    modelMeta: { color: colors.muted, fontSize: 12 },
    modelBadge: { color: colors.accent, fontSize: 11, fontWeight: '900' },
    durationCard: { minHeight: 70, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
    durationValue: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 3 },
    stepper: { flexDirection: 'row', gap: 8 },
    stepButton: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    stepText: { color: colors.text, fontSize: 24, fontWeight: '700' },
    primary: { minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 13, backgroundColor: colors.accent },
    primaryText: { color: colors.accentInk, fontSize: 15, fontWeight: '900', textAlign: 'center' },
    secondary: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
    secondaryText: { color: colors.text, fontSize: 14, fontWeight: '800', textAlign: 'center' },
    quote: { gap: 10, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.background },
    quoteLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    quoteTotal: { color: colors.money, fontSize: 14, fontWeight: '900' },
    cardTitle: { color: colors.text, fontSize: 17, fontWeight: '900' },
    cardBody: { color: colors.body, fontSize: 13, lineHeight: 19 },
    warning: { color: colors.money, fontSize: 13, lineHeight: 19 },
    footnote: { color: colors.muted, fontSize: 11, lineHeight: 17, textAlign: 'center' },
    results: { gap: 12, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    pairState: { color: colors.muted, fontSize: 13, textTransform: 'capitalize' },
    candidate: { minHeight: 78, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background },
    statusPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.accent },
    statusDanger: { borderColor: colors.danger },
    statusText: { color: colors.body, fontSize: 11, fontWeight: '800' },
    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.72, transform: [{ scale: 0.99 }] },
});
