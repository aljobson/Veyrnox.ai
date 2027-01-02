import { sameRetainedCaptions } from '../../lib/bestCutCaptions';
import { OpeningComparison } from './OpeningComparison';
import type { DocumentApplyResult } from '../../lib/editorDocumentGate';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, View, Switch } from 'react-native';
import { randomUUID } from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Notifications from 'expo-notifications';
import { Button, Icon, Text } from '../ui';
import { ds, studioColors as colors } from '../../theme';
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
import { fetchSpeechQuote, type SpeechQuote } from '../../lib/speechAnalysis';
import { fetchBestCutQuote } from './useBestCutAvailability';
import { LegalSheetContent } from '../legal/LegalSheet';
import { BEST_CUT_MAX_SECONDS, createBestCutFlow, bestCutBlocks, bestCutPrice, bestCutSizeProblem, type BestCutClip, type BestCutProgress } from '../../lib/bestCutFlow';
import { bestCutProjectClips, MAX_BEST_CUT_CLIPS } from '../../lib/bestCutProjectClips';
import { stillSkipped, bestCutBlocker, bestCutMessage, bestCutReason, durationProblem, type SkippedClip } from '../../lib/bestCutProblems';
import { keepSilentClips, silentReserveSeconds } from '../../lib/bestCutKeepClips';
import { bestCutWarningKey, buildBestCutPlanResult, type BestCutPlan } from '../../lib/bestCutPlan';
import { bestCutOutputPlans, musicVideoPlan } from '../../lib/bestCutOutputs';
import { applyBestCut, bestCutBefore } from '../../lib/applyBestCut';
import type { Timeline } from '../../lib/nativeEditorModel';
import { createProject as createEditorProject, getDocument, putDocument } from '../../lib/editorProjects';
import { fetchProject } from '../../lib/projects';
import { validateAgentTimeline } from '../../lib/editorAgentOperations';
import { t, rawText } from '../../lib/i18n';
import { readBestCutSettings, type BestCutSettings as Settings } from '../../lib/bestCutSettings';
import { AddWords, BestCutSetupPage, type BestCutField, type BestCutSetup } from './BestCutSetupPage';
import { BestCutSources } from './BestCutSources';
import { styles } from './bestCutStyles';
import { KeyboardScreen } from '../KeyboardScreen';
import { KeyboardFormScrollView } from '../KeyboardFormScrollView';
import { PlaybackPreview } from './EditorPlayback';
import { BestCutProgressCard } from './BestCutProgressCard';
import { createFrameStore } from './editorFrameStore';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { useKeyboardOpen, useSidewaysPhone } from '../../lib/useKeyboardOpen';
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
    // Fixed buttons would leave a phone held sideways no room for the form, so there they scroll with it.
    const typing = useKeyboardOpen(), sideways = useSidewaysPhone();
    const [account] = useState(() => getCacheUser() || '');
    const [flow] = useState(() => createBestCutFlow(api, account, randomUUID));
    const [consentGate] = useState(() => { const gate = createConsentGate(secureStorage, BEST_CUT_CONSENT_VERSION); gate.setUser(account); return gate; });
    const [clips, setClips] = useState<BestCutClip[]>([]), [libraryOpen, setLibraryOpen] = useState(false);
    const [skipped, setSkipped] = useState<readonly SkippedClip[]>([]), [pieces, setPieces] = useState(0);
    const [quote, setQuote] = useState(initialQuote), [balance, setBalance] = useState<number | null>(null);
    const [setup, setSetup] = useState<BestCutSetup>(() => ({
        script: '', notes: '', preset: revisionMode === 'shorter' ? 'punchy' : revisionMode ?? 'balanced', pauses: 'natural',
        shape: startingShape(timeline, canvasAspect), musicVideo: false, videos: 1,
    }));
    const { script, notes, preset, pauses, shape, musicVideo, videos } = setup, multipleReels = videos > 1;
    const [page, setPage] = useState<'start' | 'setup'>('start'), [openFields, setOpenFields] = useState<readonly BestCutField[]>([]);
    const notificationRequested = useRef(false);
    const [notifyWhenReady, setNotifyWhenReady] = useState(false), [notificationMessage, setNotificationMessage] = useState('');
    const [consent, setConsent] = useState(false), [busy, setBusy] = useState(false), [running, setRunning] = useState(false), [message, setMessage] = useState('');
    const [settings, setSettings] = useState<Settings>({ captions: true, language: 'auto' });
    const [progress, setProgress] = useState<BestCutProgress>({ phase: 'ready', index: 0, fraction: 0, refunded: 0 });
    const [interrupted, setInterrupted] = useState<'cancelled' | null>(null);
    const [result, setResult] = useState<Result | null>(null), [applyBlocked, setApplyBlocked] = useState(false);
    const [choice, setChoice] = useState<{ both: Result; shorter: Result; first: string; second: string; valid(): boolean } | null>(null);
    const selection = JSON.stringify([projectId, clips.map(c => [c.media.id,c.source,c.file?.file,c.duration]), settings, setup]);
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
    // The settings card reports its saved choice each time it opens, so only a real change throws a finished cut away.
    const usedSettings = useRef(settings);
    const onSettingsChange = useCallback((value: Settings) => {
        if (value.captions === usedSettings.current.captions && value.language === usedSettings.current.language) return;
        usedSettings.current = value; setSettings(value); if (!applyBlocked) setResult(null);
    }, [applyBlocked]);
    // Saved choices apply even when nobody opens the settings page.
    useEffect(() => { void readBestCutSettings().then(value => { if (live()) onSettingsChange(value); }).catch(() => {}); }, [live, onSettingsChange]);
    const changeSetup = (patch: Partial<BestCutSetup>) => { setSetup(value => ({ ...value, ...patch })); setResult(null); };
    const openField = (field: BestCutField) => { setOpenFields(fields => fields.includes(field) ? fields : [...fields, field]); setPage('setup'); };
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
            setSkipped(seeded.skipped); setPieces(seeded.pieces);
            if (seeded.clips.length) setClips(seeded.clips);
        }).catch(() => {});
        return () => { active = false; };
    }, [live, projectId, timeline]);
    const editClips = (next: BestCutClip[]) => { clipsChanged.current = true; setSkipped(current => stillSkipped(current, next.filter(clip => !clips.includes(clip)).map(clip => clip.media.name || ''))); setClips(next); setPieces(0); setResult(null); setMessage(''); setProgress({ phase: 'ready', index: 0, fraction: 0, refunded: 0 }); };
    async function importLocalVideos(assets: LocalVideo[]) {
        const pickedAssets = assets.slice(0, MAX_BEST_CUT_CLIPS - clips.length);
        const pickedBytes = pickedAssets.reduce((total, asset) => total + (typeof asset.size === 'number' && Number.isFinite(asset.size) && asset.size > 0 ? asset.size : 0), 0);
        if (!editorImportHasSpace(pickedBytes)) { setMessage(t('editorClips.spaceError')); return; }
        const next = [...clips], left: SkippedClip[] = assets.slice(pickedAssets.length).map(asset => ({ name: pickedName(asset), reason: t('bestCut.skipLimit'), picked: true }));
        // One video that cannot be used is named and left out; the others picked with it are still added.
        for (const asset of pickedAssets) {
            try { await importVideo(asset, next); }
            catch (error) { if (!live()) return; left.push({ name: pickedName(asset), reason: bestCutReason(error), picked: true }); }
            if (!live()) return;
        }
        if (next.length > clips.length) editClips(next);
        setSkipped(current => [...current.filter(item => !item.picked), ...left]);
    }
    const pickedName = (asset: LocalVideo) => String(asset.name || t('bestCut.camera')).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60) || t('bestCut.camera');
    async function importVideo(asset: LocalVideo, next: BestCutClip[]) {
        const pickedProblem = bestCutSizeProblem(asset.size);
        if (pickedProblem) throw pickedProblem;
        const duration = asset.durationSeconds || await probeDuration(asset.uri) || 0;
        const lengthProblem = durationProblem(duration);
        if (lengthProblem) throw lengthProblem;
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
        const media = {
            id,
            kind: 'video' as const,
            name: pickedName(asset),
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
    async function pick() {
        if (working.current || clips.length >= MAX_BEST_CUT_CLIPS) return;
        working.current = true; setBusy(true); setMessage('');
        try {
            const picked = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: MAX_BEST_CUT_CLIPS - clips.length,
                // Preserve the camera-roll asset byte-for-byte. Best Cut copies it into the project store; it never
                // needs an ImagePicker compatibility transcode before analysis or editing.
                videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
            });
            if (picked.canceled || !live()) return;
            await importLocalVideos(picked.assets.map(asset => ({ uri: asset.uri, size: asset.fileSize, durationSeconds: asset.duration ? asset.duration / 1000 : null, mimeType: asset.mimeType, name: asset.fileName, width: asset.width, height: asset.height })));
        } catch (error) { if (live()) setMessage(bestCutMessage(error)); }
        finally { working.current = false; if (live()) setBusy(false); }
    }
    async function pickFiles() {
        if (working.current || clips.length >= MAX_BEST_CUT_CLIPS) return;
        working.current = true; setBusy(true); setMessage('');
        try {
            const picked = await DocumentPicker.getDocumentAsync({ type: ['video/mp4', 'video/quicktime'], multiple: true, copyToCacheDirectory: true });
            if (picked.canceled || !live()) return;
            await importLocalVideos(picked.assets.map(asset => ({ uri: asset.uri, size: asset.size, mimeType: asset.mimeType, name: asset.name })));
        } catch (error) { if (live()) setMessage(bestCutMessage(error)); }
        finally { working.current = false; if (live()) setBusy(false); }
    }
    async function select(choice: LibraryChoice) {
        if (working.current || clips.length >= MAX_BEST_CUT_CLIPS || clips.some(c => c.media.id === `j-${choice.jobId}`)) return;
        working.current = true; setBusy(true);
        try {
            const media = await libraryMedia(api, choice, 'video'); if (!live()) return;
            if (!media || !media.frames || media.frames > BEST_CUT_MAX_SECONDS * 30) throw new ApiError(400, 'source_too_long');
            editClips([...clips, { media, duration: media.frames / 30, source: { type: 'job', jobId: choice.jobId } }]); setLibraryOpen(false);
        } catch (error) { if (live()) setMessage(bestCutMessage(error)); }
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
        if (working.current || applyBlocked) return; working.current = true; setBusy(true); setRunning(true); setPage('start'); setMessage(''); setResult(null); setInterrupted(null); abort.current = new AbortController();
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
            const silent = musicVideo ? [] : clips.filter(clip => output.silent.includes(clip.media.id));
            const compare = !musicVideo && !silent.length && !multipleReels && !script.trim() && !notes.trim()
                && ((!revisionMode && preset === 'balanced') || (revisionMode === 'shorter' && preset === 'punchy'))
                && pauses === 'natural' && ['auto', 'en'].includes(settings.language)
                && new Set(clips.map(c => c.media.id)).size === clips.length;
            const planned = musicPlan ? { ok: true as const, plan: musicPlan } : buildBestCutPlanResult(inputs, script, preset, 30, compare, revisionMode === 'shorter', pauses, silentReserveSeconds(silent));
            if (!planned.ok) {
                setMessage(planned.code === 'unit_exceeds_budget'
                    ? t('app.smartCut.error.unitExceedsBudget', messageParameters(planned.parameters))
                    : t('bestCut.noChange'));
                return;
            }
            const film = silent.length ? keepSilentClips(planned.plan, inputs, clips, output.silent, preset) : { plan: planned.plan, inputs };
            if (!film) { setMessage(t('bestCut.noChange')); return; }
            // "Original" is the shape of the footage, not of the project it lands in.
            const aspect: Timeline['aspect'] = shape === 'source' ? await footageAspect(api, clips, abort.current.signal) ?? 'source' : shape;
            if (!live()) return;
            if (abort.current.signal.aborted) { setInterrupted('cancelled'); return; }
            const original = before();
            const plans = bestCutOutputPlans(film.plan, film.inputs, videos);
            const compiled = plans.map(outputPlan => ({ plan: outputPlan, value: applyBestCut(original, outputPlan, film.inputs, musicVideo ? false : settings.captions) }))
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
            setMessage(bestCutMessage(error));
            if (error instanceof ApiError && error.code === 'price_changed') {
                const next = await fetchSpeechQuote(api, abort.current.signal, true).catch(() => null);
                if (next && live()) { setQuote(next); setProgress(value => ({ ...value, prices: undefined })); } // A new button tap explicitly reconfirms.
            }
        } finally { working.current = false; if (live()) { setBusy(false); setRunning(false); } }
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
    const locked = busy || applyBlocked, blocker = clips.length ? bestCutBlocker(clips) : null;
    const sides = { paddingLeft: insets.left + ds.space.lg, paddingRight: insets.right + ds.space.lg };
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
    const noSpeech = progress.phase === 'no-speech' && !result;
    const systemBack = () => { if (appConsentOpen) answerAppConsent(false); else if (page === 'setup' && !running) setPage('start'); else closeSheet(); };
    const consentCard = <View style={styles.consent}>
        <View style={styles.shrink}><Text variant="bodyStrong">{t('bestCut.agree')}</Text><BestCutConsentText variant="caption" tone="secondary" /></View>
        <Switch accessibilityLabel={rawText(t('bestCut.agree'))} disabled={locked} value={consent} onValueChange={setConsent} />
    </View>;
    const outcome = <>
        {interrupted === 'cancelled' ? <View style={styles.card}>
            <Text variant="bodyStrong">{t('editorParity.aiEditPaused')}</Text><Text variant="caption" tone="secondary">{t('editorParity.aiEditPausedDescription')}</Text>
            <Button label={t('editorParity.restartAiEdit')} disabled={!clips.length || !consent || !!blocker} onPress={() => void run()} />
            <Button variant="secondary" label={t('editorParity.addNotes')} onPress={() => openField('notes')} />
            <Button variant="tertiary" label={t('editorParity.discardAttempt')} onPress={() => { setInterrupted(null); setProgress({ phase: 'ready', index: 0, fraction: 0, refunded: 0 }); setMessage(''); }} />
        </View> : null}
        {progress.refunded > 0 ? <Text>{progress.refunded === 1 ? t('bestCut.oneRefund') : t('bestCut.refunded', { n: progress.refunded })}</Text> : null}
        {noSpeech ? <View style={styles.card}>
            <Text>{t('bestCut.noSpeech')}</Text>
            <Button label={t('bestCut.chooseAnother')} onPress={() => editClips([])} />
            <Button variant="secondary" label={t('bestCut.tryAnyway')} onPress={() => {
                const original = before(); if (clips.reduce((n, c) => n + c.duration, 0) > BEST_CUT_MAX_SECONDS || validateAgentTimeline(original)) { setMessage(t('bestCut.tryLimit')); return; }
                apply({ before: original, timeline: original, plan: null, uris: uris(), refunded: progress.refunded });
            }} />
        </View> : null}
        {result?.plan ? <View style={styles.card}>
            <Text>{t('bestCut.summary', { pauses: result.plan.removedPauses, retakes: result.plan.removedRetakes, matched: result.plan.matchedLines })}</Text>
            {result.plan.warnings.map(w => <Text key={w}>{t(bestCutWarningKey(w))}</Text>)}
            {result.plan.missingLines.length ? <Text>{t('bestCut.missing', { lines: result.plan.missingLines.join(', ') })}</Text> : null}
        </View> : null}
    </>;
    const startPage = <>
        {/* What happened comes first: every page opens at its top, and the preview alone fills a small phone. */}
        {outcome}
        <View style={styles.heroPreview}>
            {timeline?.video.length ? <PlaybackPreview frameStore={previewStore} timeline={timeline} api={api} playing={false} localMediaUris={localMediaUris} staticPreview compositionFrame={false} />
                : <View style={styles.emptyPreview}><Icon name="sparkle" size={40} tint={colors.accent} /><Text tone="secondary" style={styles.centred}>{t('bestCut.intro')}</Text></View>}
        </View>
        <View style={styles.heroCopy}>
            <Text variant="title1" style={styles.centred}>{t('editorParity.heroPrefix')}<Text variant="title1" tone="accent">{t('editorParity.heroBestCut')}</Text>{t('editorParity.heroSuffix')}</Text>
            <Text tone="secondary" style={styles.centred}>{t('editorParity.heroDescription')}</Text>
        </View>
        <View style={styles.links}>
            <AddWords field="script" added={!!script.trim()} style={styles.link} onPress={() => openField('script')} />
            <AddWords field="notes" added={!!notes.trim()} style={styles.link} onPress={() => openField('notes')} />
        </View>
        <BestCutSources api={api} clips={clips} skipped={skipped} pieces={pieces} prices={progress.prices} locked={locked} onRemove={clip => editClips(clips.filter(value => value !== clip))}
            onCamera={() => void pick()} onFiles={() => void pickFiles()} onLibrary={() => setLibraryOpen(true)} />
        {consentCard}
    </>;
    const runningPage = appConsentOpen ? <View style={styles.outlined} accessibilityViewIsModal>
        <Text variant="title2">{AI_CONSENT_TEXT.title}</Text><Text accessibilityLanguage="en">{AI_CONSENT_TEXT.body}</Text>
        <Button variant="tertiary" accessibilityRole="link" label={AI_CONSENT_TEXT.privacyLabel} onPress={() => setReadingPrivacy(true)} />
        <Button label={AI_CONSENT_TEXT.agree} onPress={() => answerAppConsent(true)} />
        <Button variant="secondary" label={AI_CONSENT_TEXT.decline} onPress={() => answerAppConsent(false)} />
    </View> : <>
        <BestCutProgressCard progress={progress} timeline={timeline?.video.length ? timeline : clips.length ? before() : undefined} api={api} frameStore={previewStore}
            localMediaUris={{ ...localMediaUris, ...uris() }} notifyWhenReady={notifyWhenReady} onEnableNotifications={() => void enableReadyNotification()}
            onPauseAddNotes={() => { abort.current.abort(); openField('notes'); }} onCancel={() => abort.current.abort()} />
        {notificationMessage ? <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">{notificationMessage}</Text> : null}
    </>;
    // The price, and whatever stops the button working, stay beside it on both pages.
    const footer = <View testID="best-cut-footer" style={[styles.footer, sideways ? null : sides, { paddingBottom: insets.bottom + ds.space.sm }]}>
        {page === 'start' ? <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('editorParity.moreAiEditSettings'))} onPress={() => setPage('setup')} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
            <Icon name="sliders" size={20} tint={colors.accent} /><Text variant="bodyStrong" tone="accent">{t('editorParity.moreAiEditSettings')}</Text>
        </Pressable> : null}
        {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
        {blocker ? <Text variant="caption" accessibilityLiveRegion="polite" tone="warning">{blocker}</Text> : null}
        {balance !== null && price.maximum && balance < price.total ? <Text variant="caption" accessibilityLiveRegion="polite" tone="warning">{t('editorAi.balance')}</Text> : null}
        <View style={styles.footerRow}>
            {page === 'setup' ? <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('common.back'))} onPress={() => setPage('start')} style={({ pressed }) => [styles.back, pressed && styles.pressed]}><Icon name="arrowLeft" size={24} tint={colors.text} /></Pressable> : null}
            {result ? <Button label={t('bestCut.apply')} onPress={() => apply(result)} containerStyle={styles.fill} style={styles.create} />
                : noSpeech || (interrupted && page === 'start') ? null
                : <Button label={t('bestCut.title')} accessibilityHint={!consent && !busy ? t('bestCut.needsAgree') : undefined} onPress={() => void run()} loading={busy} disabled={!clips.length || !consent || !!blocker} containerStyle={styles.fill} style={styles.create}>
                    <Icon name="sparkle" size={24} tint={colors.accentInk} /><Text variant="bodyStrong" tone="onAccent">{t('editorParity.createBestCut')}</Text>
                </Button>}
        </View>
        {!consent && !busy ? <Text variant="caption" tone="secondary" style={styles.centred} accessibilityLiveRegion="polite">{t('bestCut.needsAgree')}</Text> : null}
        {quote ? <Text variant="caption" tone="secondary" style={styles.centred}>{price.maximum ? t('bestCut.priceMax', { n: blocks, price: quote.credits, total: price.total }) : t('bestCut.priceExact', { total: price.total })}</Text> : null}
        {balance !== null ? <Text variant="caption" tone="secondary" style={styles.centred}>{t('bestCut.balance', { n: balance })}</Text> : null}
    </View>;
    return <Modal visible animationType={modalAnimationType(reducedMotion, 'slide')} onRequestClose={systemBack}>
        <View onAccessibilityEscape={systemBack} style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.background }}><KeyboardScreen>
            <View style={[styles.header, sides]}>
                <Pressable accessibilityRole="button" accessibilityLabel={rawText(t('bestCut.close'))} onPress={closeSheet} style={styles.headerButton}><Icon name="close" size={24} tint={colors.text} /></Pressable>
                <Text variant="title3">{t('editorSimple.aiEdit')}</Text>
                {onOpenBatch ? <Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.batchAiEdit')} onPress={() => { abort.current.abort(); onOpenBatch(); }} style={styles.batchAction}><Text variant="bodyStrong" tone="accent">{t('editorParity.batchAiEdit')}</Text></Pressable> : <View style={{ width: 44 }} />}
            </View>
            {/* A new key for each view, so every one of them opens at its top. */}
            <KeyboardFormScrollView key={running ? 'running' : page} keyboardShouldPersistTaps="handled" contentContainerStyle={[{ gap: ds.space.lg, paddingTop: 16, paddingBottom: 16 }, sides]}>
                {running ? runningPage : page === 'start' ? startPage : <>
                    <BestCutSetupPage setup={setup} onChange={changeSetup} openFields={openFields} onOpenField={openField} locked={locked} onSettingsChange={onSettingsChange} />
                    {consentCard}
                </>}
                {sideways && !running ? footer : null}
            </KeyboardFormScrollView>
            {/* Fixed buttons would sit between the keyboard and the box being typed in. */}
            {running || typing || sideways ? null : footer}
        </KeyboardScreen></View>
        {libraryOpen ? <LibraryChooser editorSheet api={api} kind="video" onClose={() => setLibraryOpen(false)} onPick={choice => { setLibraryOpen(false); void select(choice); }} /> : null}
    </Modal>;
}
