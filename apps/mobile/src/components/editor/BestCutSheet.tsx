import { sameRetainedCaptions } from '../../lib/bestCutCaptions';
import { OpeningComparison } from './OpeningComparison';
import type { DocumentApplyResult } from '../../lib/editorDocumentGate';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View, Switch } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { Button, Chip, Icon, Text } from '../ui';
import { studioColors as colors } from '../../theme';
import { ApiError, type ApiClient } from '../../lib/api';
import { getCacheUser, subscribeCacheUser } from '../../lib/appCache';
import { BEST_CUT_CONSENT_VERSION, BestCutConsentText } from './BestCutConsentText';
import { AI_CONSENT_TEXT, createConsentGate } from '../../lib/aiConsent';
import { secureStorage } from '../../lib/aiConsentStore';
import { editorDeviceMedia } from '../../lib/editorDeviceMedia';
import { editorImportHasSpace } from '../../lib/editorImportSpace';
import { probeDuration } from '../../lib/editorMediaDuration';
import { libraryMedia } from '../../lib/editorLibraryLength';
import { footageAspect } from '../../lib/bestCutShape';
import type { LibraryChoice } from '../../lib/librarySource';
import { LibraryChooser } from '../LibraryChooser';
import { JobThumb, useAssetLinks } from '../JobThumb';
import { fetchSpeechQuote, speechMessage, type SpeechQuote } from '../../lib/speechAnalysis';
import { fetchBestCutQuote } from './useBestCutAvailability';
import { LegalSheetContent } from '../legal/LegalSheet';
import { BEST_CUT_MAX_SECONDS, createBestCutFlow, bestCutBlocks, bestCutOversized, bestCutPrice, bestCutSizeProblem, type BestCutClip, type BestCutProgress } from '../../lib/bestCutFlow';
import { bestCutProjectClips } from '../../lib/bestCutProjectClips';
import { bestCutWarningKey, buildBestCutPlanResult, type BestCutPauses, type BestCutPlan, type BestCutPreset } from '../../lib/bestCutPlan';
import { bestCutOutputPlans, musicVideoPlan } from '../../lib/bestCutOutputs';
import { applyBestCut, bestCutBefore } from '../../lib/applyBestCut';
import type { Timeline } from '../../lib/nativeEditorModel';
import { createProject as createEditorProject, getDocument, putDocument } from '../../lib/editorProjects';
import { fetchProject } from '../../lib/projects';
import { validateAgentTimeline } from '../../lib/editorAgentOperations';
import { t, plural, rawText } from '../../lib/i18n';
import { BestCutSettings } from './BestCutSettings';
import type { BestCutSettings as Settings } from '../../lib/bestCutSettings';
import { KeyboardScreen } from '../KeyboardScreen';
import { KeyboardFormScrollView } from '../KeyboardFormScrollView';
import { PlaybackPreview } from './EditorPlayback';
import { BestCutProgressCard } from './BestCutProgressCard';
import { createFrameStore } from './editorFrameStore';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';
type Result = { timeline: Timeline; before: Timeline; plan: BestCutPlan | null; uris: Record<string, string>; captionsOmitted?: boolean; refunded?: number };
type Props = { canvasAspect?: Timeline['aspect']; api: ApiClient; projectId: string; quote: SpeechQuote | null; timeline?: Timeline; localMediaUris?: Record<string, string>; revisionMode?: 'shorter' | 'educational' | 'vlog'; onClose(): void; onOpenBatch?(): void; onApply(result: Result): DocumentApplyResult };
type LocalVideo = { uri: string; size?: number | null; durationSeconds?: number | null; mimeType?: string | null; name?: string | null; width?: number | null; height?: number | null };
export function bestCutVideoMime(asset: Pick<LocalVideo, 'mimeType' | 'name' | 'uri'>): 'video/mp4' | 'video/quicktime' | null {
    const raw = String(asset.mimeType || '').split(';')[0].trim().toLowerCase();
    if (raw === 'video/quicktime' || raw === 'video/x-quicktime' || raw === 'public.movie' || raw === 'com.apple.quicktime-movie') return 'video/quicktime';
    if (raw === 'video/mp4' || raw === 'video/x-m4v' || raw === 'video/m4v' || raw === 'public.mpeg-4') return 'video/mp4';
    if (!raw || raw === 'application/octet-stream') {
        return /\.mov(?:\?|$)/i.test(asset.name || asset.uri) ? 'video/quicktime' : 'video/mp4';
    }
    return null;
}
const messageParameters = (parameters: Readonly<Record<string, unknown>>): Record<string, string | number> => {
    const values: Record<string, string | number> = {};
    for (const [key, value] of Object.entries(parameters)) if (typeof value === 'string' || typeof value === 'number') values[key] = value;
    return values;
};
/** A new edit is stored as 16:9 although nobody chose it, so an untouched empty edit starts on "Original". */
function startingShape(timeline: Timeline | undefined, canvasAspect: Timeline['aspect']): Timeline['aspect'] {
    if (!timeline) return '9:16';
    const footage = timeline.media[timeline.video[0]?.mediaId ?? ''], stored = timeline.aspect || '9:16';
    // The same unchosen 16:9 would crop an upright recording to a strip, so upright footage keeps its own shape.
    if (stored === '16:9' && Number(footage?.height) > Number(footage?.width)) return 'source';
    if (timeline.video.length) return stored;
    return canvasAspect === '16:9' ? 'source' : canvasAspect;
}
export function BestCutSheet({ canvasAspect = '16:9', api, projectId, quote: initialQuote, timeline, localMediaUris = {}, revisionMode, onClose, onOpenBatch, onApply }: Props) {
    const reducedMotion = useReducedMotionResolved();
    const insets = useOptionalSafeAreaInsets();
    const links = useAssetLinks(api);
    const [account] = useState(() => getCacheUser() || '');
    const [flow] = useState(() => createBestCutFlow(api, account, randomUUID));
    const [consentGate] = useState(() => { const gate = createConsentGate(secureStorage, BEST_CUT_CONSENT_VERSION); gate.setUser(account); return gate; });
    const [clips, setClips] = useState<BestCutClip[]>([]), [libraryOpen, setLibraryOpen] = useState(false);
    const [quote, setQuote] = useState(initialQuote), [balance, setBalance] = useState<number | null>(null);
    const [script, setScript] = useState(''), [notes, setNotes] = useState(''), [preset, setPreset] = useState<BestCutPreset>(revisionMode === 'shorter' ? 'punchy' : revisionMode ?? 'balanced');
    const [pauses, setPauses] = useState<BestCutPauses>('natural');
    const [shape, setShape] = useState<Timeline['aspect']>(() => startingShape(timeline, canvasAspect));
    const [musicVideo, setMusicVideo] = useState(false), [multipleReels, setMultipleReels] = useState(false), [outputCount, setOutputCount] = useState(2);
    const notificationRequested = useRef(false);
    const [notifyWhenReady, setNotifyWhenReady] = useState(false), [notificationMessage, setNotificationMessage] = useState('');
    const [consent, setConsent] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('');
    const [settings, setSettings] = useState<Settings>({ captions: true, language: 'auto' });
    const [progress, setProgress] = useState<BestCutProgress>({ phase: 'ready', index: 0, fraction: 0, refunded: 0 });
    const [interrupted, setInterrupted] = useState<'cancelled' | null>(null);
    const [result, setResult] = useState<Result | null>(null), [applyBlocked, setApplyBlocked] = useState(false);
    const [scriptOpen, setScriptOpen] = useState(false), [notesOpen, setNotesOpen] = useState(false), [settingsOpen, setSettingsOpen] = useState(false);
    const [choice, setChoice] = useState<{ both: Result; shorter: Result; first: string; second: string; valid(): boolean } | null>(null);
    const selection = JSON.stringify([projectId, clips.map(c => [c.media.id,c.source,c.file?.file,c.duration]), settings, shape, preset, pauses, script, notes, musicVideo, multipleReels]);
    const currentSelection = useRef(selection);
    useEffect(() => { currentSelection.current = selection; }, [selection]);
    const committed = useRef(false);
    const [previewStore] = useState(createFrameStore);
    // The app-wide "Before you create" consent, asked inside this sheet: a second sheet would open hidden under this one.
    const [appConsentOpen, setAppConsentOpen] = useState(false), [readingPrivacy, setReadingPrivacy] = useState(false);
    const appConsentAnswer = useRef<((agreed: boolean) => void) | null>(null);
    const askAppConsent = useCallback(() => new Promise<boolean>(resolve => { appConsentAnswer.current = resolve; setReadingPrivacy(false); setAppConsentOpen(true); }), []);
    const answerAppConsent = (agreed: boolean) => { const resolve = appConsentAnswer.current; appConsentAnswer.current = null; setAppConsentOpen(false); setReadingPrivacy(false); resolve?.(agreed); };
    const abort = useRef(new AbortController()), mounted = useRef(true), working = useRef(false);
    const projectSeeded = useRef(false), clipsChanged = useRef(false), openedWithQuote = useRef(!!initialQuote);
    const [close] = useState(() => onClose);
    const live = useCallback(() => mounted.current && getCacheUser() === account, [account]);
    const onSettingsChange = useCallback((value: Settings) => { setSettings(value); if (!applyBlocked) setResult(null); }, [applyBlocked]);
    useEffect(() => {
        mounted.current = true;
        void consentGate.hasAgreed().then(value => { if (live()) setConsent(value); });
        void api.getBalance().then(value => { if (live()) setBalance(value.balance); }).catch(() => {});
        const off = subscribeCacheUser(() => { abort.current.abort(); void consentGate.forget(); close(); });
        return () => { mounted.current = false; abort.current.abort(); off(); appConsentAnswer.current?.(false); appConsentAnswer.current = null; };
    }, [api, consentGate, close, live]);
    useEffect(() => {
        // Opened before the editor had a price (or after its check failed): fetch it here rather than staying unavailable.
        if (openedWithQuote.current) return;
        const controller = new AbortController();
        void fetchBestCutQuote(api, controller.signal).then(value => { if (value && live()) setQuote(current => current ?? value); }).catch(() => {});
        return () => controller.abort();
    }, [api, live]);
    useEffect(() => {
        if (!timeline?.video.length || projectSeeded.current) return;
        projectSeeded.current = true;
        let active = true;
        void editorDeviceMedia.files(projectId).then(files => {
            if (!active || !live() || clipsChanged.current) return;
            const seeded = bestCutProjectClips(timeline, files);
            if (seeded.length) setClips(seeded);
        }).catch(() => {});
        return () => { active = false; };
    }, [live, projectId, timeline]);
    const editClips = (next: BestCutClip[]) => { clipsChanged.current = true; setClips(next); setResult(null); setMessage(''); setProgress({ phase: 'ready', index: 0, fraction: 0, refunded: 0 }); };
    async function importLocalVideos(assets: LocalVideo[]) {
        const pickedAssets = assets.slice(0, 10 - clips.length);
        const pickedBytes = pickedAssets.reduce((total, asset) => total + (typeof asset.size === 'number' && Number.isFinite(asset.size) && asset.size > 0 ? asset.size : 0), 0);
        if (!editorImportHasSpace(pickedBytes)) { setMessage(t('editorClips.spaceError')); return; }
        const next = [...clips];
        for (const asset of pickedAssets) {
            const pickedProblem = bestCutSizeProblem(asset.size);
            if (pickedProblem) throw pickedProblem;
            const duration = asset.durationSeconds || await probeDuration(asset.uri);
            if (!duration || duration < .5 || duration > BEST_CUT_MAX_SECONDS) throw new ApiError(400, 'source_too_long');
            const id = `l-${randomUUID()}`;
            const type = bestCutVideoMime(asset);
            if (!type) throw new ApiError(400, 'source_unreadable');
            // Copy only: never call preparePicked(), which automatically creates a project backup.
            const file = await editorDeviceMedia.copy(projectId, id, asset.uri, type, duration);
            if (!live()) return;
            if (!file) throw new ApiError(400, 'source_unreadable');
            const copiedProblem = bestCutSizeProblem(file.size);
            if (copiedProblem) {
                void editorDeviceMedia.remove?.(projectId, id);
                throw copiedProblem;
            }
            const cleanName = String(asset.name || t('bestCut.camera')).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60) || t('bestCut.camera');
            const media = {
                id,
                kind: 'video' as const,
                name: cleanName,
                frames: Math.max(1, Math.min(18000, Math.floor(duration * 30))),
                hasAudio: true,
                width: Math.max(0, Math.min(16384, Math.round(Number(asset.width) || 0))),
                height: Math.max(0, Math.min(16384, Math.round(Number(asset.height) || 0))),
            };
            if (validateAgentTimeline(bestCutBefore([...next.map(c => c.media), media]))) {
                void editorDeviceMedia.remove?.(projectId, id);
                throw new ApiError(400, 'source_unsupported');
            }
            next.push({ media, duration, file });
        }
        if (live()) editClips(next);
    }
    async function pick() {
        if (working.current || clips.length >= 10) return;
        working.current = true; setBusy(true); setMessage('');
        try {
            const picked = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: 10 - clips.length,
                // Preserve the camera-roll asset byte-for-byte. Best Cut copies it into the project store; it never
                // needs an ImagePicker compatibility transcode before analysis or editing.
                videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
            });
            if (picked.canceled || !live()) return;
            await importLocalVideos(picked.assets.map(asset => ({ uri: asset.uri, size: asset.fileSize, durationSeconds: asset.duration ? asset.duration / 1000 : null, mimeType: asset.mimeType, name: asset.fileName, width: asset.width, height: asset.height })));
        } catch (error) { if (live()) setMessage(speechMessage(error)); }
        finally { working.current = false; if (live()) setBusy(false); }
    }
    async function pickFiles() {
        if (working.current || clips.length >= 10) return;
        working.current = true; setBusy(true); setMessage('');
        try {
            const picked = await DocumentPicker.getDocumentAsync({ type: ['video/mp4', 'video/quicktime'], multiple: true, copyToCacheDirectory: true });
            if (picked.canceled || !live()) return;
            await importLocalVideos(picked.assets.map(asset => ({ uri: asset.uri, size: asset.size, mimeType: asset.mimeType, name: asset.name })));
        } catch (error) { if (live()) setMessage(speechMessage(error)); }
        finally { working.current = false; if (live()) setBusy(false); }
    }
    async function select(choice: LibraryChoice) {
        if (working.current || clips.length >= 10 || clips.some(c => c.media.id === `j-${choice.jobId}`)) return;
        working.current = true; setBusy(true);
        try {
            const media = await libraryMedia(api, choice, 'video'); if (!live()) return;
            if (!media || !media.frames || media.frames > BEST_CUT_MAX_SECONDS * 30) throw new ApiError(400, 'source_too_long');
            editClips([...clips, { media, duration: media.frames / 30, source: { type: 'job', jobId: choice.jobId } }]); setLibraryOpen(false);
        } catch (error) { if (live()) setMessage(speechMessage(error)); }
        finally { working.current = false; if (live()) setBusy(false); }
    }
    const before = () => bestCutBefore(clips.map(c => c.media));
    const uris = () => Object.fromEntries(clips.flatMap(c => c.file ? [[c.media.id, c.file.file]] : []));
    const enableReadyNotification = async () => {
        try {
            const permission = await Notifications.requestPermissionsAsync();
            if (!live()) return;
            notificationRequested.current = permission.granted;
            setNotifyWhenReady(permission.granted);
            setNotificationMessage(t(permission.granted ? 'editorParity.notificationReadyEnabled' : 'editorParity.notificationsOff'));
        } catch { if (live()) setNotificationMessage(t('editorParity.notificationsUnavailable')); }
    };
    const notifyReady = async () => {
        if (!notificationRequested.current || !live()) return;
        await Notifications.scheduleNotificationAsync({ content: { title: t('editorParity.aiEditReady'), body: t('editorParity.aiEditReadyBody'), data: { path: `/editor/${projectId}` } }, trigger: null }).catch(() => undefined);
    };
    const saveAdditionalReels = async (timelines: readonly Timeline[]) => {
        if (!timelines.length) return;
        const sourceProject = await fetchProject(api, projectId);
        if (!sourceProject?.workspaceId) throw new ApiError(404, 'unavailable');
        for (const [index, outputTimeline] of timelines.entries()) {
            const created = await createEditorProject(api, sourceProject.workspaceId, `Best Cut Reel ${index + 2}`, randomUUID());
            for (const clip of clips) {
                if (!clip.file) continue;
                const copied = await editorDeviceMedia.copy(created.id, clip.media.id, clip.file.file, clip.file.type, clip.duration);
                if (!copied) throw new ApiError(503, 'source_unreadable');
            }
            const head = await getDocument(api, created.id);
            await putDocument(api, created.id, head.revision, {
                ...head.document,
                schema_version: 3,
                project_id: created.id,
                timeline: outputTimeline,
                canvas: { aspect_ratio: outputTimeline.aspect === 'source' ? canvasAspect : outputTimeline.aspect, frame_rate: outputTimeline.fps },
            }, randomUUID());
        }
    };
    async function run() {
        if (working.current || applyBlocked) return; working.current = true; setBusy(true); setMessage(''); setResult(null); setInterrupted(null); abort.current = new AbortController();
        try {
            if (!quote) { setMessage(t('editorSpeech.unavailable')); return; }
            consentGate.setPrompter(async () => consent); await consentGate.ensure('/api/v1/editor/speech-analyses', 'POST');
            // Fail before upload or charge if the source timeline would not be valid for the editor.
            if (validateAgentTimeline(before())) throw new ApiError(400, 'source_unsupported');
            const currentBalance = await api.getBalance(); if (!live()) return; setBalance(currentBalance.balance);
            const output = await flow.run(clips, quote, abort.current.signal, value => { if (live()) setProgress(value); }, settings.language, askAppConsent);
            if (!live()) return;
            if (!output.inputs.length && !musicVideo) return;
            const inputs = musicVideo ? clips.map(clip => output.inputs.find(input => input.mediaId === clip.media.id) ?? ({ mediaId: clip.media.id, analysis: {
                version: 1 as const, assetId: clip.media.id, duration: clip.duration, provider: 'fal-scribe-v2' as const,
                transcript: '', language: 'und', chunks: [{ start: 0, end: Math.min(.1, clip.duration), text: t('editorParity.music') }],
            } })) : output.inputs;
            const musicPlan = musicVideo ? musicVideoPlan(inputs) : null;
            const compare = !musicVideo && !multipleReels && !script.trim() && !notes.trim()
                && ((!revisionMode && preset === 'balanced') || (revisionMode === 'shorter' && preset === 'punchy'))
                && pauses === 'natural' && ['auto', 'en'].includes(settings.language)
                && new Set(clips.map(c => c.media.id)).size === clips.length;
            const planned = musicPlan ? { ok: true as const, plan: musicPlan } : buildBestCutPlanResult(inputs, script, preset, 30, compare, revisionMode === 'shorter', pauses);
            if (!planned.ok) {
                setMessage(planned.code === 'unit_exceeds_budget'
                    ? t('app.smartCut.error.unitExceedsBudget', messageParameters(planned.parameters))
                    : t('bestCut.noChange'));
                return;
            }
            const plan = planned.plan;
            // "Original" is the shape of the footage, not of the project it lands in.
            const aspect: Timeline['aspect'] = shape === 'source' ? await footageAspect(api, clips, abort.current.signal) ?? 'source' : shape;
            if (!live()) return;
            if (abort.current.signal.aborted) { setInterrupted('cancelled'); return; }
            plan.droppedClips = output.silent.length;
            const original = before();
            const plans = bestCutOutputPlans(plan, inputs, multipleReels ? outputCount : 1);
            const compiled = plans.map(outputPlan => ({ plan: outputPlan, value: applyBestCut(original, outputPlan, inputs, musicVideo ? false : settings.captions) }))
                .filter((entry): entry is { plan: BestCutPlan; value: NonNullable<ReturnType<typeof applyBestCut>> } => !!entry.value);
            if (!compiled.length) { setMessage(t('bestCut.noChange')); return; }
            await saveAdditionalReels(compiled.slice(1).map(entry => ({ ...entry.value.timeline, aspect })));
            const primary = compiled[0];
            const value = { before: original, timeline: { ...primary.value.timeline, aspect }, plan: primary.plan, uris: uris(), captionsOmitted: primary.value.captionsOmitted, refunded: output.refunded };
            if (!live() || abort.current.signal.aborted) return;
            if (compare && currentSelection.current !== selection) { setMessage(t('bestCut.stale')); setApplyBlocked(true); return; }
            void notifyReady();
            if (compare && 'opening' in planned && planned.opening && !primary.value.captionsOmitted) {
                const { first, second, plan: shorterPlan } = planned.opening;
                shorterPlan.droppedClips = output.silent.length;
                const cut = applyBestCut(original, shorterPlan, inputs, settings.captions);
                if (cut && !cut.captionsOmitted && sameRetainedCaptions(
                    value.timeline.text, cut.timeline.text, value.plan.ranges[1].start)) {
                    const shorter = { ...value, plan: shorterPlan, timeline: { ...cut.timeline, aspect } };
                    const snapshot = () => JSON.stringify([inputs, value, shorter]);
                    const captured = snapshot();
                    setChoice({ both: value, shorter, first, second, valid: () => currentSelection.current === selection && snapshot() === captured });
                    return;
                }
            }
            if (primary.value.captionsOmitted) setMessage(t('bestCut.captionsOmitted'));
            if (primary.plan.warnings.includes('output_limit_reached')) setResult(value);
            else apply(value);
        } catch (error) {
            if (!live()) return;
            if (error instanceof ApiError && error.code === 'cancelled') { setInterrupted('cancelled'); return; } // Cancel is a choice, not a failure.
            setMessage(speechMessage(error));
            if (error instanceof ApiError && error.code === 'price_changed') {
                const next = await fetchSpeechQuote(api, abort.current.signal, true).catch(() => null);
                if (next && live()) { setQuote(next); setProgress(value => ({ ...value, prices: undefined })); } // A new button tap explicitly reconfirms.
            }
        } finally { working.current = false; if (live()) setBusy(false); }
    }
    const blocks = quote ? bestCutBlocks(quote, clips) : 0;
    const price = quote ? bestCutPrice(quote, blocks, balance ?? 0, progress.prices) : { total: 0, remaining: balance ?? 0, maximum: false };
    const apply = (value: Result) => {
        if (committed.current || !live()) return;
        committed.current = true;
        const outcome = onApply(value);
        if (outcome.status === 'accepted') { onClose(); return; }
        committed.current = false;
        setResult(value); setApplyBlocked(true);
        if (outcome.status === 'refused') setMessage(t(`editorEditGate.${outcome.reason}`));
        else if (outcome.status === 'stale') setMessage(t('bestCut.stale'));
    };
    const locked = busy || applyBlocked, oversized = bestCutOversized(clips);
    const contentInsets = { paddingTop: 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16, paddingBottom: insets.bottom + 16 };
    const seconds = Math.round(clips.reduce((n, c) => n + c.duration, 0));
    const closeSheet = () => { abort.current.abort(); onClose(); };
    if (choice) return <OpeningComparison key={selection} canvasAspect={canvasAspect} refunded={choice.both.refunded} api={api} both={choice.both.timeline} shorter={choice.shorter.timeline}
        first={choice.first} second={choice.second} uris={{ ...localMediaUris, ...choice.both.uris }} onClose={closeSheet}
        onApply={shorter => {
            if (!live() || abort.current.signal.aborted || committed.current) return;
            setChoice(null);
            if (!choice.valid()) { setMessage(t('bestCut.stale')); setApplyBlocked(true); return; }
            apply(shorter ? choice.shorter : choice.both);
        }} />;
    if (appConsentOpen && readingPrivacy) return <Modal visible animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={() => setReadingPrivacy(false)}><LegalSheetContent doc="privacy" onClose={() => setReadingPrivacy(false)} /></Modal>;
    return <Modal visible animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={() => { if (appConsentOpen) { answerAppConsent(false); return; } abort.current.abort(); onClose(); }}><View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.background }}><KeyboardScreen><KeyboardFormScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[{ gap: 16 }, contentInsets]}>
        <View style={styles.header}>
            <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('bestCut.close'))} onPress={closeSheet} style={styles.headerButton}><Icon name="close" size={24} tint={colors.text} /></Pressable>
            <Text variant="title3">{t('editorSimple.aiEdit')}</Text>
            {onOpenBatch ? <Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.batchAiEdit')} onPress={() => { abort.current.abort(); onOpenBatch(); }} style={styles.batchAction}><Text variant="bodyStrong" tone="accent">{t('editorParity.batchAiEdit')}</Text></Pressable> : <View style={styles.headerButton} />}
        </View>
        <View style={styles.heroPreview}>
            {timeline?.video.length ? <PlaybackPreview frameStore={previewStore} timeline={timeline} api={api} playing={false} localMediaUris={localMediaUris} staticPreview compositionFrame={false} />
                : <View style={styles.emptyPreview}><Icon name="sparkle" size={40} tint={colors.accent} /><Text tone="secondary">{t('bestCut.intro')}</Text></View>}
        </View>
        <View style={styles.heroCopy}><Text variant="title1" style={styles.heroTitle}>{t('editorParity.heroPrefix')}<Text variant="title1" tone="accent">{t('editorParity.heroBestCut')}</Text>{t('editorParity.heroSuffix')}</Text><Text tone="secondary">{t('editorParity.heroDescription')}</Text></View>

        <View style={styles.statusCard}>
            <View style={styles.balanceHero}><Text style={styles.balanceNumber}>{balance ?? '—'}</Text><Text variant="bodyStrong" tone="secondary">{t('editorParity.creditsReady')}</Text></View>
            <View style={styles.statusRule} />
            <View style={styles.metrics}>
                <View style={styles.metric}><Text variant="bodyStrong">{clips.length}</Text><Text variant="caption" tone="secondary">{t(clips.length === 1 ? 'editorParity.source' : 'editorParity.sources')}</Text></View>
                <View style={styles.metric}><Text variant="bodyStrong">{seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : '0:00'}</Text><Text variant="caption" tone="secondary">{t('editorParity.length')}</Text></View>
                <View style={styles.metric}><Text variant="bodyStrong">{t('editorParity.minutesApprox', { n: Math.max(1, Math.ceil(seconds / 120)) })}</Text><Text variant="caption" tone="secondary">{t('editorParity.readyIn')}</Text></View>
            </View>
            {quote ? <Text variant="caption" tone="secondary">{price.maximum ? t('bestCut.priceMax', { n: blocks, price: quote.credits, total: price.total }) : t('bestCut.priceExact', { total: price.total })}</Text> : null}
            {balance !== null && price.maximum && balance < price.total ? <Text accessibilityLiveRegion="polite" tone="warning">{t('editorAi.balance')}</Text> : null}
        </View>

        <View style={styles.sourceCard}>
            <View style={styles.sectionHeading}><View><Text variant="bodyStrong">{t('editorParity.sourceVideos')}</Text><Text variant="caption" tone="secondary">{plural('bestCut.clips', clips.length)} · {t('bestCut.seconds', { n: seconds })}</Text></View><Text variant="caption" tone="secondary">{t('editorParity.tenMax')}</Text></View>
            {clips.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.clipStrip}>{clips.map((c, i) => <View key={c.media.id} style={styles.clipPill}>{c.media.id.startsWith('j-') ? <JobThumb links={links} jobId={c.media.id.slice(2)} /> : <Icon name="video" size={20} tint={colors.accent} />}<View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} variant="caption">{c.media.name || t('editorParity.videoNumber', { n: i + 1 })}</Text>{progress.prices?.[i]?.cached ? <Text variant="caption" tone="secondary">{t('bestCut.cached')}</Text> : null}</View><Button iconOnly size="sm" variant="tertiary" icon="close" label={t('bestCut.remove')} onPress={() => editClips(clips.filter(v => v !== c))} disabled={locked} /></View>)}</ScrollView> : <Text variant="caption" tone="secondary">{t('editorParity.addRawTakes')}</Text>}
            {oversized ? <Text accessibilityLiveRegion="polite" tone="warning">{`${oversized.media.name}: ${speechMessage(bestCutSizeProblem(oversized.file?.size))}`}</Text> : null}
            <View style={styles.iconActions}>
                <SourceAction icon="image" label={t('bestCut.camera')} disabled={locked || clips.length >= 10} onPress={() => void pick()} />
                <SourceAction icon="folder" label={t('bestCut.files')} disabled={locked || clips.length >= 10} onPress={() => void pickFiles()} />
                <SourceAction icon="film" label={t('bestCut.library')} disabled={locked || clips.length >= 10} onPress={() => setLibraryOpen(true)} />
            </View>
        </View>

        {/* Quick ideas: the editing styles, one tap, without opening More settings. */}
        <View style={{ gap: 8 }}>
            <Text variant="bodyStrong">{t('editorParity.editingStyle')}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{(['balanced', 'vlog', 'educational', 'punchy', 'steps'] as const).map(p => <Chip disabled={locked} key={p} label={t(`bestCut.${p}`)} selected={p === preset} onPress={() => { if (!locked) { setPreset(p); setResult(null); } }} />)}</ScrollView>
        </View>

        <View style={styles.quickActions}>
            <DisclosureAction icon="listChecks" label={t('bestCut.script')} active={scriptOpen || !!script} onPress={() => setScriptOpen(value => !value)} />
            <DisclosureAction icon="chatText" label={t('bestCut.notes')} active={notesOpen || !!notes} onPress={() => setNotesOpen(value => !value)} />
        </View>
        {scriptOpen ? <View style={styles.inputCard}><Text variant="bodyStrong">{t('bestCut.script')}</Text><TextInput multiline editable={!locked} accessibilityLabel={t('bestCut.script')} placeholder={t('editorParity.scriptPlaceholder')} placeholderTextColor={colors.muted} style={styles.input} value={script} onChangeText={value => { setScript(value); setResult(null); }} maxLength={20000} /></View> : null}
        {notesOpen ? <View style={styles.inputCard}><Text variant="bodyStrong">{t('bestCut.notes')}</Text><TextInput multiline editable={!locked} accessibilityLabel={t('bestCut.notes')} placeholder={t('editorParity.notesPlaceholder')} placeholderTextColor={colors.muted} style={styles.input} value={notes} onChangeText={setNotes} maxLength={2000} /><Text variant="caption" tone="secondary">{t('bestCut.localNotes')}</Text></View> : null}

        <Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.moreAiEditSettings')} onPress={() => setSettingsOpen(value => !value)} style={styles.settingsToggle}><Icon name="sliders" size={24} tint={colors.accent} /><Text variant="bodyStrong" tone="accent">{t('editorParity.moreAiEditSettings')}</Text><Icon name={settingsOpen ? 'caretDown' : 'caretRight'} size={20} tint={colors.accent} /></Pressable>
        {settingsOpen ? <View style={styles.settingsCard}>
            <View style={styles.settingSwitch}><View style={styles.settingCopy}><Text variant="bodyStrong">{t('editorParity.musicVideo')}</Text><Text variant="caption" tone="secondary">{t('editorParity.musicVideoDescription')}</Text></View><Switch accessibilityLabel={t('editorParity.musicVideo')} disabled={locked} value={musicVideo} onValueChange={value => { setMusicVideo(value); setResult(null); }} /></View>
            <View style={styles.settingSwitch}><View style={styles.settingCopy}><Text variant="bodyStrong">{t('editorParity.multipleReels')}</Text><Text variant="caption" tone="secondary">{t('editorParity.multipleReelsDescription')}</Text></View><Switch accessibilityLabel={t('editorParity.multipleReels')} disabled={locked} value={multipleReels} onValueChange={value => { setMultipleReels(value); setResult(null); }} /></View>
            {multipleReels ? <><Text variant="bodyStrong">{t('editorParity.videosFromRecording')}</Text><View style={styles.optionRow}>{([2, 3, 4, 5] as const).map(value => <Chip disabled={locked} key={value} label={String(value)} selected={outputCount === value} onPress={() => { setOutputCount(value); setResult(null); }} />)}</View></> : null}
            <Text variant="bodyStrong">{t('editorParity.videoShape')}</Text><View style={styles.optionRow}>{(['source', '9:16', '16:9', '1:1', '4:5'] as const).map(value => <Chip disabled={locked} key={value} label={value === 'source' ? t('editorParity.original') : value} selected={shape === value} onPress={() => { setShape(value); setResult(null); }} />)}</View>
            <Text variant="bodyStrong">{t('editorParity.pausesBetweenCuts')}</Text><View style={styles.optionRow}>
                {(['snappy', 'natural', 'relaxed'] as const).map(value => <Chip disabled={locked} key={value} label={t(`editorParity.${value}`)} selected={pauses === value} onPress={() => { setPauses(value); setResult(null); }} />)}
            </View>
            {!musicVideo ? <BestCutSettings disabled={locked} showTitle={false} onChange={onSettingsChange} /> : null}
            <Text variant="caption" tone="secondary">{t('editorParity.shapeAppliedHelp')}</Text>
        </View> : null}

        <View style={styles.consentCard}><View style={{ flex: 1, gap: 4 }}><Text variant="bodyStrong">{t('bestCut.agree')}</Text><BestCutConsentText variant="caption" tone="secondary" /></View><Switch accessibilityLabel={rawText(t('bestCut.agree'))} disabled={locked} value={consent} onValueChange={setConsent} /></View>
        {appConsentOpen ? <View style={styles.appConsentCard} accessibilityViewIsModal><Text variant="title2">{AI_CONSENT_TEXT.title}</Text><Text accessibilityLanguage="en">{AI_CONSENT_TEXT.body}</Text>
            <Button variant="tertiary" accessibilityRole="link" label={AI_CONSENT_TEXT.privacyLabel} onPress={() => setReadingPrivacy(true)} />
            <Button label={AI_CONSENT_TEXT.agree} onPress={() => answerAppConsent(true)} />
            <Button variant="secondary" label={AI_CONSENT_TEXT.decline} onPress={() => answerAppConsent(false)} /></View> : null}
        {busy && !appConsentOpen ? (
            <BestCutProgressCard
                progress={progress}
                timeline={timeline?.video.length ? timeline : clips.length ? before() : undefined}
                api={api}
                frameStore={previewStore}
                localMediaUris={{ ...localMediaUris, ...uris() }}
                notifyWhenReady={notifyWhenReady}
                onEnableNotifications={() => void enableReadyNotification()}
                onPauseAddNotes={() => { abort.current.abort(); setNotesOpen(true); }}
                onCancel={() => abort.current.abort()}
            />
        ) : null}
        {!busy && interrupted === 'cancelled' ? <View style={styles.interruptedCard}><Text variant="bodyStrong">{t('editorParity.aiEditPaused')}</Text><Text variant="caption" tone="secondary">{t('editorParity.aiEditPausedDescription')}</Text><Button label={t('editorParity.restartAiEdit')} onPress={() => void run()} /><Button variant="secondary" label={t('editorParity.addNotes')} onPress={() => setNotesOpen(true)} /><Button variant="tertiary" label={t('editorParity.discardAttempt')} onPress={() => { setInterrupted(null); setProgress({ phase: 'ready', index: 0, fraction: 0, refunded: 0 }); setMessage(''); }} /></View> : null}
        {notificationMessage ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{notificationMessage}</Text> : null}
        {progress.refunded > 0 ? <Text>{progress.refunded === 1 ? t('bestCut.oneRefund') : t('bestCut.refunded', { n: progress.refunded })}</Text> : null}
        {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
        {progress.phase === 'no-speech' && !result ? <><Text>{t('bestCut.noSpeech')}</Text><Button label={t('bestCut.chooseAnother')} onPress={() => editClips([])} /><Button label={t('bestCut.tryAnyway')} onPress={() => {
            const original = before(); if (clips.reduce((n, c) => n + c.duration, 0) > BEST_CUT_MAX_SECONDS || validateAgentTimeline(original)) { setMessage(t('bestCut.tryLimit')); return; }
            apply({ before: original, timeline: original, plan: null, uris: uris(), refunded: progress.refunded });
        }} /></> : result ? <>{result.plan ? <><Text>{t('bestCut.summary', { pauses: result.plan.removedPauses, retakes: result.plan.removedRetakes, matched: result.plan.matchedLines })}</Text>
            {result.plan.warnings.map(w => <Text key={w}>{t(bestCutWarningKey(w))}</Text>)}
            {!!result.plan.missingLines.length && <Text>{t('bestCut.missing', { lines: result.plan.missingLines.join(', ') })}</Text>}
            </> : null}<Button label={t('bestCut.apply')} onPress={() => apply(result)} /></> : <><Button label={t('bestCut.title')} accessibilityHint={!consent && !busy ? t('bestCut.needsAgree') : undefined} onPress={() => void run()} disabled={busy || !clips.length || !consent || !!oversized} style={styles.createButton}><Icon name="sparkle" size={24} tint={colors.accentInk} /><Text variant="bodyStrong" tone="onAccent">{t('editorParity.createBestCut')}</Text></Button>{!consent && !busy ? <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite">{t('bestCut.needsAgree')}</Text> : null}</>}
        <Button variant="tertiary" label={t('bestCut.notNow')} onPress={closeSheet} />
    </KeyboardFormScrollView></KeyboardScreen></View>{libraryOpen ? <LibraryChooser editorSheet api={api} kind="video" onClose={() => setLibraryOpen(false)} onPick={choice => { setLibraryOpen(false); void select(choice); }} /> : null}</Modal>;
}

function SourceAction({ icon, label, disabled, onPress }: { icon: 'image' | 'folder' | 'film'; label: string; disabled: boolean; onPress(): void }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.sourceAction, disabled && styles.disabled, pressed && styles.pressed]}><Icon name={icon} size={24} tint={colors.accent} /><Text numberOfLines={2} variant="caption" style={styles.actionLabel}>{label}</Text></Pressable>;
}

function DisclosureAction({ icon, label, active, onPress }: { icon: 'listChecks' | 'chatText'; label: string; active: boolean; onPress(): void }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityState={{ expanded: active }} onPress={onPress} style={({ pressed }) => [styles.disclosure, active && styles.disclosureActive, pressed && styles.pressed]}><Icon name={icon} size={20} tint={colors.accent} /><Text variant="bodyStrong" tone="accent">{label.replace(' (optional)', '')}</Text></Pressable>;
}

const styles = StyleSheet.create({
    header: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    headerButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    batchAction: { minHeight: 44, minWidth: 96, alignItems: 'flex-end', justifyContent: 'center' },
    heroPreview: { height: 190, overflow: 'hidden', borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: '#050506' },
    emptyPreview: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 24 },
    heroCopy: { alignItems: 'center', gap: 6 },
    heroTitle: { textAlign: 'center' },
    statusCard: { gap: 14, padding: 18, borderRadius: 24, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentSoft },
    balanceHero: { alignItems: 'center', gap: 3 },
    balanceNumber: { color: colors.accent, fontSize: 54, lineHeight: 58, fontWeight: '900', fontVariant: ['tabular-nums'] },
    statusRule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
    metrics: { flexDirection: 'row' },
    metric: { flex: 1, alignItems: 'center', gap: 2 },
    sourceCard: { gap: 14, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    clipStrip: { gap: 8 },
    clipPill: { width: 220, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.background },
    iconActions: { flexDirection: 'row', gap: 8 },
    sourceAction: { flex: 1, minHeight: 74, alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 5, borderRadius: 14, backgroundColor: colors.background },
    actionLabel: { textAlign: 'center' },
    quickActions: { flexDirection: 'row', gap: 10 },
    disclosure: { flex: 1, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    disclosureActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
    inputCard: { gap: 10, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    input: { minHeight: 112, color: colors.text, borderColor: colors.borderStrong, borderWidth: 1, borderRadius: 12, padding: 12, textAlignVertical: 'top', backgroundColor: colors.background },
    settingsToggle: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
    settingsCard: { gap: 14, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    settingSwitch: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12 },
    settingCopy: { flex: 1, gap: 3 },
    optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    appConsentCard: { gap: 12, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.surface },
    consentCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 16, borderRadius: 18, backgroundColor: colors.surface },
    interruptedCard: { gap: 10, padding: 18, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    createButton: { minHeight: 62, borderRadius: 31 },
    disabled: { opacity: 0.4 },
    pressed: { opacity: 0.7 },
});
