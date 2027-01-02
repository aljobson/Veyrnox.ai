import { useSessionTask } from '../../auth/sessionTask';
import { Seedance25EditorActions } from '../Seedance25Actions';
import { MotionPanel } from './tools/MotionPanel'; import { MaskPanel } from './tools/MaskPanel';
import { useMotionActions } from './tools/useMotionActions'; import { useMaskActions } from './tools/useMaskActions';
import { captionTextEdit } from '../../lib/editorCaptionEdit';
import { deletedWith, removeAndClose, shortenedVoice } from '../../lib/editorCloseGap';
import { coverAfter } from '../../lib/projectCover';
import { documentProblem } from '../../lib/editorDocumentGate';
import { replaceClipMedia } from '../../lib/editorReplaceClip'; import { useLookActions } from './tools/useLookActions'; import { useAudioSettingsActions } from './tools/useAudioSettingsActions';
import { useOriginalAudio } from './tools/useOriginalAudio'; import { useCaptionActions } from './tools/useCaptionActions';
import { useTextActions } from './tools/useTextActions'; import { createSpeedActions } from './tools/useSpeedActions';
import type { EditorServerExportResolution } from '../../lib/editorExportPreferences';
import type { VoiceoverProps } from './useVoiceoverRecorder';
import { ToolRail } from './tools/ToolRail'; import type { Tool } from './tools/editorTools'; import { clipToolRows, panelTitle } from './clipToolRows';
import type { ToolPanelProps } from './tools/types';
import { MediaPanel } from './tools/MediaPanel'; import { LayersPanel } from './tools/LayersPanel'; import { AudioPanel } from './tools/AudioPanel';
import { TextPanel } from './tools/TextPanel';
import { CaptionsPanel, TranscriptPanel } from './tools/CaptionsPanels';
import { EffectsPanel, TransitionsPanel, FiltersPanel } from './tools/LookPanels';
import { AnimationPanel } from './tools/AnimationPanel';
import { MarkersPanel } from './tools/MarkersPanel'; import { AdjustPanel } from './tools/AdjustPanel'; import { SpeedSection } from './tools/SpeedSection';
import { ScenesPanel } from './tools/ScenesPanel'; import { sceneAnalysisBlocker, useEditorSceneAnalysis } from './tools/useEditorSceneAnalysis';
import { ClipFinderPanel } from './tools/ClipFinderPanel'; import { clipFinderBlocker, useEditorClipFinder } from './tools/useEditorClipFinder';
import { useBestCutEditor } from './useBestCutEditor';
import { EditorSpeechCutSheet } from './EditorSpeechCutSheet';
import { useSpeechCutAvailability } from './useSpeechCutAvailability';
import { EditorAiEditSheet, useAiEditAvailability } from './EditorAiEditSheet';
import { sameRevision, type Freshness } from '../../lib/editorAgentPlan';
import { VoiceoverSheet } from './VoiceoverSheet';
import { VOICEOVER_AVAILABLE } from '../../lib/voiceoverRecorder';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { getCacheUser, subscribeCacheUser } from '../../lib/appCache';
import { addPending } from '../../lib/editorGenerationReturns';
import { placeTitle } from '../../lib/editorTitlePlacement'; import { titlePlace } from '../../../../../app/veyrnox/_lib/editorTitleLayer.mjs';
import { timelineRows } from '../../lib/editorTimelineLayout';
import { addToRow } from '../../lib/editorAddToRow';
import { clampFrame, insertMediaAt } from '../../lib/editorInsertMedia';
import { libraryStems, type EditorStem } from '../../lib/editorStems';
import { kindOf, type Kind } from '../../lib/media';
import { MakePanel } from '../chat/MakePanel';
import { EditorGeneratePanel } from './EditorGeneratePanel';
import { EditorStemSheet } from './EditorStemSheet';
import { useEditorGenerationReturns, type InsertResult } from './useEditorGenerationReturns';
import { Text as StatusText } from '../ui/Text';
import { Command, Action, Choice, PanelNamed, WorkflowPanel } from './EditorControls'; import { EditorPanelHeader, EditorProblemBar } from './EditorPanelHeader';
import { createEditorTrackActions } from './useEditorTrackActions';
import { PlaybackPreview, PlaybackTimeline, PlaybackTransport } from './EditorPlayback';
import { EditorSafeAreaOverlay } from './EditorSafeAreaOverlay'; import { FittedCanvas } from './FittedCanvas';
import { EditorCoverSheet, type EditorCover } from './EditorCoverSheet';
import { EditorCanvasSheet } from './EditorCanvasSheet'; import { EditorShapeRow } from './EditorShapeRow';
import { EditorPolishSheet } from './EditorPolishSheet';
import { EditorZoomSlider } from './EditorZoomSlider';
import { EditorTrimSheet } from './EditorTrimSheet';
import { EditorCleanVoiceSheet } from './EditorCleanVoiceSheet';
import { EditorClipStrip } from './EditorClipStrip';
import { EditorClipThumb } from './EditorClipThumb';
import type { StripTile } from '../../lib/timelineStrip';
import { EditorClipAudioSheet } from './EditorClipAudioSheet';
import { EditorFiltersSheet } from './EditorFiltersSheet';
import { SAFE_AREA_GUIDES, safeAreaPercentStyle, type SafeAreaGuideId } from '../../lib/editorSafeArea';
import { fitPpf, formatTimecode as timecode, moveItems, trimItem, PPF_MIN, PPF_MAX } from '../../lib/editorTimeline';
import { libraryMedia, LIBRARY_STOPPED } from '../../lib/editorLibraryLength';
import { isAccountChanged } from '../../auth/sessionTask';
import { useEditorLeaveGuard } from './useEditorLeaveGuard';
import { EditorSaveSheets } from './EditorSaveSheets';
import { EditorVersionsSheet } from './EditorVersionsSheet';
import { Button } from '../ui/Button'; import { AppearanceContext, useAppearance } from '../ui/AppearanceContext';
import { Icon } from '../ui/Icon';
import { EditorLoadState, useOpening } from './EditorLoadState';
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { BottomBarHeight } from '../../lib/bottomBar';
import { editorLayoutBudget } from '../../lib/editorLayoutBudget';
import { editorTopInset } from '../../lib/editorSafeInsets';
import { editorManualCommitEnabled, EDITOR_SERVER_EXPORT_ENABLED } from '../../lib/editorFlag';
import type { Cut } from '../../lib/smartCutHandoff';
import { requireOnline, OFFLINE_PAID_MESSAGE } from '../../lib/network';
import { exportUnavailable } from '../../lib/editorServerExport';
import { EDITOR_EXPORT_GATE as exportGate } from '../../lib/editorExportGate';
import { ServerExportSheet } from './ServerExportSheet';
import { LocalExportSheet } from './LocalExportSheet';
import { runAfterSheetCloses } from './runAfterSheetCloses';
import { styles } from './fullEditorStyles'; import { EditorToolSheet } from './EditorToolSheet'; import { useRowsScroll } from './useRowsScroll';
import { useOpenPanelLayout } from './useOpenPanelLayout'; import { KeyboardFormScrollView } from '../KeyboardFormScrollView';
import { DOCK_TAB, SimpleEditorBar, SimpleEditorSheet, SimpleEditorTray, type SheetRow, type SimpleSheetName, type SimpleDockTab } from './SimpleEditorChrome';
import { EditorTour } from './EditorTour';
import { useFirstOpenNotices } from './useFirstOpenNotices';
import { randomUUID } from 'expo-crypto';
import { StatusBar } from 'expo-status-bar';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Stack } from 'expo-router';
import { Alert, Linking, Platform, Modal, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { HEADER_MAX_FONT_SCALE, touchTarget } from '../../lib/a11y';
import { formatNumber, plural, t } from '../../lib/i18n';
import { libraryFileKind, type LibraryChoice } from '../../lib/librarySource';
import { DEFAULT_TEXT_STYLE, addMarker, addTrack, canvasAspectSize, canvasOf, clipAt, copySelections, duplicateSelections, framesIn, groupSelections, invalidateChangedSemanticMasks, moveClip, pasteClipboard, pruneEmptiedExtraTracks,
    removeSelections, splitClip, splitClipAtFrames, timelineOf, updateClip, validCustomFonts, type Canvas, type Clip, type EditorTrack, type Media, type Selection, type TextClip, type Timeline, type TrackKind } from
    '../../lib/nativeEditorModel';
import type { SlotKind } from '../../lib/sources';
import { LibraryChooser } from '../LibraryChooser';
import { JobThumb, useAssetLinks } from '../JobThumb';
import { mediaFrames, overlaySpan } from '../../lib/editorOverlay';
import { appendSelectedClipFinderRows } from '../../lib/editorClipAnalysis';
import { canSeparateAudio, separateAudio } from '../../lib/editorSeparateAudio';
import { useFullEditorSession } from './useFullEditorSession';
import { useEditorFonts } from './useEditorFonts';
import { useEditorTimelineWaveforms } from './useEditorTimelineWaveforms';
import { useUnseenClips } from './useUnseenClips';
import { useSpeedFilm } from './useSpeedFilm';
import { AssetPackLibrarySheet } from './assetPacks/AssetPackLibrarySheet';
import { packFileMime, packMediaDetails, type AssetPack, type PackAsset, type PickedPackFile } from '../../lib/editorAssetPackCatalog';
import { editorDeviceMedia } from '../../lib/editorDeviceMedia';
import { editorImportHasSpace } from '../../lib/editorImportSpace';
import { waitForEditorPickedFile } from '../../lib/editorPickedFileReady';
import { pickNativeProjectFile, shareNativeProjectFile } from '../../lib/editorProjectFiles';
import { cleanProjectName, fetchProject, projectsErrorMessage, renameProject } from '../../lib/projects';
import { useEditorSpeechCaptions } from './tools/useEditorSpeechCaptions';
import { editorMotionSelectedRange, useEditorMotionProcessing } from './tools/useEditorMotionProcessing';
import { useEditorPersonMask } from './tools/useEditorPersonMask';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';
type PickedEditorAsset = { uri: string; fileName?: string | null; name?: string; mimeType?: string | null; duration?: number | null; fileSize?: number | null; size?: number | null; width?: number; height?: number };
type FullEditorProps = { projectId: string; jobId?: string; cuts?: readonly Cut[] | null; startAdvanced?: boolean; startBestCut?: boolean; startAdd?: boolean };
const MAX_PICKED = 12;
type Placed = { trackId: string; end: number };
/** The editor is always dark. Shared text, buttons and chips follow this too, so they stay readable when the phone is light. */
export function FullEditorScreen(props: FullEditorProps) {
    const { settings } = useAppearance();
    return <AppearanceContext value={{ ...settings, theme: 'dark' }}><EditorScreen {...props} /></AppearanceContext>;
}
function EditorScreen({ projectId, jobId, cuts, startAdvanced = false, startBestCut = false, startAdd = false }: FullEditorProps) {
    const reducedMotion = useReducedMotionResolved();
    const mounted = useRef(true); const [libraryPending, setLibraryPending] = useState(false); const [viewport, setViewport] = useState(0);
    const [timelineTouch, setTimelineTouch] = useState(false), rows = useRowsScroll(); useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const [voiceoverAt, setVoiceoverAt] = useState<number | null>(null);
    const [assetPackAt, setAssetPackAt] = useState<number | null>(null);
    const [targetTrackId, setTargetTrackId] = useState<string | null>(null), [swapTarget, setSwapTarget] = useState<Selection | null>(null), freshLayer = useRef<string | null>(null);
    const [addTo, setAddTo] = useState<{ kind: TrackKind; trackId: string } | null>(null);
    const [voiceoverMessage, setVoiceoverMessage] = useState<string | null>(null); useAnnouncement(voiceoverMessage); const onVoiceoverAdded = () => {
        setVoiceoverMessage(t('editorVoiceover.added')); setVoiceoverAt(null); };
    const [exportVisible, setExportVisible] = useState(false), [cloudResolution, setCloudResolution] = useState<EditorServerExportResolution>();
    const [localExportVisible, setLocalExportVisible] = useState(false);
    const [canvasVisible, setCanvasVisible] = useState(false); const [shapeOpen, setShapeOpen] = useState(false);
    const [polishVisible, setPolishVisible] = useState(false);
    const [trimVisible, setTrimVisible] = useState(false);
    const [cleanVoiceVisible, setCleanVoiceVisible] = useState(false);
    const [clipAudioVisible, setClipAudioVisible] = useState<'volume' | 'fade' | null>(null);
    const [filtersVisible, setFiltersVisible] = useState(false);
    const [previewFullscreen, setPreviewFullscreen] = useState(false);
    const [previewTurned, setPreviewTurned] = useState(false);
    const [coverRestoreFrame, setCoverRestoreFrame] = useState<number | null>(null);
    const [projectFileBusy, setProjectFileBusy] = useState(false);
    const fileWaitTicket = useRef(0);
    const [fileImport, setFileImport] = useState<{ status: 'idle' | 'waiting' | 'unavailable'; asset?: PickedEditorAsset; swap?: Selection | null }>({ status: 'idle' });
    // Simple view is the default: preview, short timeline and Add / AI Edit / More. "All editing tools" opens the full set.
    const [advanced, setAdvanced] = useState(startAdvanced); const [sheet, setSheet] = useState<SimpleSheetName | null>(null); const [panelOpen, setPanelOpen] = useState(false);
    // The selection whose tool row the person closed with Cut; tapping any clip again makes a new selection and reopens it.
    const [trayClosedFor, setTrayClosedFor] = useState<Selection | null>(null);
    const openedStartAdd = useRef(false);
    const [safeAreaGuideId, setSafeAreaGuideId] = useState<SafeAreaGuideId>('off');
    const session = useFullEditorSession({ projectId, jobId, cuts, onOwnerChange: () => guard.teardown(() => router.back()), onCopy: id => guard.teardown(() => router.replace({ pathname:
        '/editor/[projectId]', params: { projectId: id } })) });
    const manualCommitEnabled = editorManualCommitEnabled();
    const { getEditRevision, beginImport, replacing, leaveEditor, saveStatus, sync, currentDocument, preparePicked, savedDocument, api, router, name, document, dirty, problem, setProblem, tool,
        setTool, selection, setSelection, selections, setSelections, multiSelect, setMultiSelect, clipboard, setClipboard, snap, setSnap, ripple, setRipple, zoom, setZoom, privacyNotice,
        history, frameStore, setFrame, setTextPending, pauseForTextTimeout, playing, setPlaying, projectAssets, localMediaUris, libraryKind, setLibraryKind, markDocument, save, acknowledgePrivacy, travel } = session;
    const inlineTextPending = useCallback((pending: boolean) => setTextPending(pending, 'inline'), [setTextPending]);
    const fullscreenTextPending = useCallback((pending: boolean) => setTextPending(pending, 'fullscreen'), [setTextPending]);
    const [displayName, setDisplayName] = useState(name);
    const [renameOpen, setRenameOpen] = useState(false);
    const [renameDraft, setRenameDraft] = useState(name);
    const [renameBusy, setRenameBusy] = useState(false);
    const syncedName = useRef(name);
    useEffect(() => { if (syncedName.current !== name) { syncedName.current = name; setDisplayName(name); setRenameDraft(name); } }, [name]);
    const firstOpen = useFirstOpenNotices({ draftDecided: sync.draftDecided, saveSheetOpen: !!sync.sheet, privacyNotice, simple: !advanced });
    const bestCut = useBestCutEditor(session, projectId, startBestCut && firstOpen.done); const thumbLinks = useAssetLinks(api);
    const { aiQuote, setAiQuote, aiEditOpen, setAiEditOpen, retained, setRetained } = useAiEditAvailability(api, projectId);
    const [aiAnnouncement, setAiAnnouncement] = useState<string | null>(null); useAnnouncement(aiAnnouncement);
    const [sceneAnnouncement, setSceneAnnouncement] = useState<string | null>(null); useAnnouncement(sceneAnnouncement);
    const [clipAnnouncement, setClipAnnouncement] = useState<string | null>(null); useAnnouncement(clipAnnouncement);
    const [clipPreview, setClipPreview] = useState<{ id: string; endFrame: number } | null>(null);
    const [placement, setPlacement] = useState(0), [noted, setNoted] = useState<string | null>(null);
    // What the Editor did, such as a sound added or music trimmed. It shares the bar with problems but is not one. The count makes the same words heard again.
    const note = (message: string) => { setProblem(message); setNoted(message); setPlacement(value => value + 1); };
    const { speechQuote, setSpeechQuote, speechMode, setSpeechMode } = useSpeechCutAvailability(api, projectId);
    const editFreshness = (): Freshness => ({ projectId, accountId: getCacheUser() ?? '', editRevision: getEditRevision() });
    const guard = useEditorLeaveGuard(leaveEditor, () => {
        if (router.canGoBack()) router.back();
        else router.replace('/editor');
    });
    const [generate, setGenerate] = useState<{ visible: boolean; kind: Kind; frame: number; owner?: string; prompt?: string } | null>(null);
    const [stemChoice, setStemChoice] = useState<{ choice: LibraryChoice; stems: EditorStem[] } | null>(null);
    const isReady = () => currentDocument()?.project_id === projectId && sync.draftDecided && !sync.sheet && !sync.replacing && sync.live(), ready = isReady();
    useEffect(() => {
        if (!startAdd || !ready || openedStartAdd.current) return;
        openedStartAdd.current = true;
        setSheet('add');
    }, [ready, startAdd]);
    const liveProject = useRef(projectId), readiness = useRef(ready); liveProject.current = projectId; readiness.current = ready;
    const openRename = () => { setRenameDraft(displayName); setRenameOpen(true); setProblem(null); };
    const saveRename = async () => {
        const cleaned = cleanProjectName(renameDraft);
        if (!cleaned || renameBusy) { if (!cleaned) setProblem(t('projects.givetheprojectanameofup')); return; }
        const owner = projectId;
        setRenameBusy(true); setProblem(null);
        try {
            const current = await fetchProject(api, owner);
            if (!current) throw new Error('project-unavailable');
            const updated = await renameProject(api, owner, cleaned, current.version);
            if (!mounted.current || liveProject.current !== owner) return;
            setDisplayName(updated?.name ?? cleaned); setRenameDraft(updated?.name ?? cleaned); setRenameOpen(false);
        } catch (error) {
            if (mounted.current && liveProject.current === owner) setProblem(projectsErrorMessage(error));
        } finally {
            if (mounted.current && liveProject.current === owner) setRenameBusy(false);
        }
    };
    useEffect(() => { fileWaitTicket.current++; setFileImport({ status: 'idle' }); setGenerate(null); setStemChoice(null); setAssetPackAt(null); return subscribeCacheUser(() => {
        fileWaitTicket.current++; setFileImport({ status: 'idle' }); setGenerate(null); setStemChoice(null); setAssetPackAt(null); }); }, [projectId]);
    useEffect(() => { if (!ready && assetPackAt !== null) setAssetPackAt(null); }, [assetPackAt, ready]);
    const returns = useEditorGenerationReturns({ api, projectId, announce: tool !== 'generate', get ready() { return isReady(); }, currentDocument, get dirty() { return sync.dirty; }, get
        saving() { return sync.saving; }, get revision() { return sync.revision; }, beginImport, sessionLive: () => sync.live(), insert: insertMedia });
    function insertMedia(media: Media, at: number, select = false, onPlaced?: (trimmed: boolean, at: Placed | null) => void, preferredTrackId?: string, overlay = false): InsertResult {
        const current = currentDocument(); if (!isReady() || !current || current.project_id !== projectId) return 'dropped';
        const result = insertMediaAt(timelineOf(current.timeline), media, at, preferredTrackId, overlay && !preferredTrackId ? 'refuse' : 'next');
        if ('error' in result) { setProblem(result.error === 'full' ? t('editorAi.projectFull') : result.error === 'occupied' ? t('editorPack.cannotAdd')
            : t('editor.unlockoraddatrackfirst', { value1: media.kind === 'audio' ? 'audio' : 'video' }));
            return result.error; }
        const commit = markDocument({ ...current, schema_version: 3, timeline: result.timeline });
        if (commit.status !== 'accepted') return commit;
        if (result.trimmed && (!media.originalAudio || Object.hasOwn(timelineOf(current.timeline).media, media.id))) note(t(media.kind === 'audio' ? 'editor.musicTrimmed' : 'editor.clipShortened'));
        if (select || media.kind === 'audio') { setSelection(result.selection); setSelections([result.selection]); }
        // A busy track put the clip further along: go there, or it looks as if nothing was added.
        const placed = clipAt(result.timeline, result.selection), placedAt = placed?.start;
        onPlaced?.(result.trimmed, placed?.trackId ? { trackId: placed.trackId, end: placed.start + placed.len } : null);
        if (select && (preferredTrackId || media.kind !== 'audio') && placedAt !== undefined && placedAt !== at) setFrame(placedAt);
        return 'placed';
    }
    const onTimelineTouch = (active: boolean) => { rows.hold(active); setTimelineTouch(active); returns.gestureActive(active); };
    const openGenerate = (kind: Kind, prompt = '') => setGenerate({ visible: true, kind, prompt, frame: clampFrame(frameStore.get()), owner: getCacheUser() });
    // Short phones: shrink the preview so the toolbars and tool rail are never pushed off screen.
    const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions(); const insets = useContext(SafeAreaInsetsContext), barHeight = useContext(BottomBarHeight);
    const topInset = editorTopInset(Platform.OS, insets?.top, windowHeight);
    const budget = editorLayoutBudget({ windowWidth, windowHeight, fontScale, topInset, bottomInset: barHeight || (insets?.bottom ?? 0),
        trackCount: document ? timelineOf(document.timeline).tracks.length : 1, soundRows: document ? timelineRows(timelineOf(document.timeline), {}).filter(row => row.sound).length : 0 });
    const { sheetBottom, sheetHeight, previewHeight: openPanelPreview, workspaceRef, onWorkspaceLayout, onPictureLayout } = useOpenPanelLayout(windowHeight, topInset);
    const previewHeight = advanced ? budget.previewHeight : openPanelPreview;
    const timeline = timelineOf(document?.timeline);
    const beginTask = useSessionTask();
    const timelineWaveforms = useEditorTimelineWaveforms(projectId, timeline, localMediaUris, session.generation, session.replacements);
    const { unseen, learn } = useUnseenClips(document?.timeline);
    const applySpeed = useSpeedFilm({ document, currentDocument, markDocument, getEditRevision, unseen, waveforms: timelineWaveforms });
    const fontActions = useEditorFonts({ projectId, timeline, ready, beginImport, currentTimeline: () => timelineOf(currentDocument()?.timeline),
        applyTimeline: next => { const current = currentDocument(); return !current || current.project_id !== projectId ? { status: 'not-live' as const }
            : markDocument({ ...current, schema_version: 3, timeline: next }); } });
    const textActions = useTextActions({ timeline, selection, applyTimeline: next => applyTimeline(next), setProblem,
        frameStore, setSelection, setSelections, setTool });
    const captionActions = useCaptionActions({ timeline, selection, applyTimeline: next => applyTimeline(next), setProblem, note,
        setSelection, setSelections, frameStore, beginImport, currentDocument, getEpoch: () => sync.epoch });
    const motionActions = useMotionActions({ timeline, selection, applyTimeline: next => applyTimeline(next), setProblem, frameStore, setFrame, setPlaying });
    const maskActions = useMaskActions({ timeline, selection, applyTimeline: next => applyTimeline(next), setProblem, frameStore });
    const lookActions = useLookActions({ timeline, selection, applyTimeline: next => applyTimeline(next), setProblem, frameStore });
    const audioActions = useAudioSettingsActions({ timeline, selection, applyTimeline: next => applyTimeline(next), setProblem, note, frameStore });
    const originalAudio = useOriginalAudio({ timeline, localMediaUris, setLocalMediaUris: session.setLocalMediaUris, playing, setProblem: message => { if (sync.live()) setProblem(message); },
        insertMedia: returns.place, frameStore, currentTimeline: () => timelineOf(currentDocument()?.timeline), onPlacement: note });
    const selected = clipAt(timeline, selection);
    const selectedMedia = selected && 'mediaId' in selected && selected.mediaId ? timeline.media[selected.mediaId] : undefined;
    const selectedTrack = selection ? timeline.tracks.find((track) => track.id === selected?.trackId) : undefined;
    const speechSourceUri = selectedMedia && (selectedMedia.kind === 'audio' || selectedMedia.hasAudio) ? localMediaUris[selectedMedia.id] : undefined;
    const speechSource = speechSourceUri && selected && 'mediaId' in selected && selected.mediaId ? { uri: speechSourceUri, mediaId: selected.mediaId,
        startFrame: selected.start, inFrame: selected.in ?? 0, lenFrames: selected.len, fps: timeline.fps, rate: selected.rate, reverse: selected.reverse,
        speedCurve: selected.speedCurve, freezeFrame: selected.freezeFrame } : undefined;
    const speechCaptionActions = useEditorSpeechCaptions({ account: getCacheUser() ?? '', projectId, source: speechSource,
        sourceKey: `${selection?.track ?? ''}:${selection?.id ?? ''}:${selectedMedia?.id ?? ''}:${selected?.start ?? ''}:${selected && 'in' in selected ? selected.in ?? 0 : ''}`
            + `:${selected?.len ?? ''}:${selected && 'rate' in selected ? selected.rate ?? 1 : ''}:${selected && 'reverse' in selected ? selected.reverse === true : ''}`,
        currentTimeline: () => timelineOf(currentDocument()?.timeline), applyTimeline: next => {
            const current = currentDocument();
            return current?.project_id === projectId ? markDocument({ ...current, schema_version: 3, timeline: next }) : { status: 'not-live' };
        } });
    const selectedLocalSource = selection?.track === 'video' && selectedMedia ? localMediaUris[selectedMedia.id] : undefined;
    const nativeMotionSource = selectedMedia?.kind === 'video' ? selectedLocalSource : undefined;
    const personMaskSource = selectedMedia && ['image', 'graphic', 'video'].includes(String(selectedMedia.kind)) ? selectedLocalSource : undefined;
    const nativeMotionKey = `${projectId}:${getCacheUser() ?? ''}:${getEditRevision()}:${selection?.track ?? ''}:${selection?.id ?? ''}:${selectedMedia?.id ?? ''}`;
    const motionProcessingActions = useEditorMotionProcessing({ account: getCacheUser() ?? '', projectId, sourceUri: nativeMotionSource, sourceKind: selectedMedia?.kind,
        sourceMediaId: selectedMedia?.id, sourceKey: nativeMotionKey, sources: localMediaUris,
        range: selected && 'mediaId' in selected ? editorMotionSelectedRange(selected, timeline.fps) : undefined,
        selection, timeline, commit: next => {
            const current = currentDocument(); return !!current && current.project_id === projectId
                && markDocument({ ...current, schema_version: 3, timeline: next }).status === 'accepted';
        }, addLocalUri: (mediaId, uri) => session.setLocalMediaUris(current => ({ ...current, [mediaId]: uri })) });
    const personMaskActions = useEditorPersonMask({ account: getCacheUser() ?? '', projectId, sourceUri: personMaskSource, sourceKey: nativeMotionKey,
        selection, timeline, commit: next => {
            const current = currentDocument(); return !!current && current.project_id === projectId
                && markDocument({ ...current, schema_version: 3, timeline: next }).status === 'accepted';
        }, addLocalUri: (mediaId, uri) => session.setLocalMediaUris(current => ({ ...current, [mediaId]: uri })) });
    const sceneClip = selection?.track === 'video' && selected && 'mediaId' in selected ? selected as Clip : undefined;
    const sceneRunKey = `${projectId}:${getCacheUser() ?? ''}:${getEditRevision()}:${selection?.track ?? ''}:${selection?.id ?? ''}:${sceneClip?.start ?? ''}:${sceneClip?.in ?? ''}:${sceneClip?.len ?? ''}`;
    const scenes = useEditorSceneAnalysis({ api, projectId, media: selectedMedia, clip: sceneClip, localUri: selectedMedia ? localMediaUris[selectedMedia.id] : undefined,
        runKey: sceneRunKey });
    const sceneRows = scenes.resultKey === sceneRunKey ? scenes.rows : [];
    const sceneBlockerCode = sceneAnalysisBlocker(selectedMedia, sceneClip, !!selectedTrack?.locked);
    const sceneBlockerKeys = { select: 'editorScenes.select', transform: 'editorScenes.transform', short: 'editorScenes.short', long: 'editorScenes.long', locked: 'editorScenes.locked' } as const;
    const sceneBlockerBase = sceneBlockerCode ? t(sceneBlockerKeys[sceneBlockerCode]) : null;
    const sceneError = scenes.error === 'source' ? t('editorScenes.sourceError') : scenes.error === 'invalid-input' || scenes.error === 'unsupported-codec' || scenes.error === 'corrupt-media'
        ? t('editorScenes.invalidError') : scenes.error === 'disk-full' ? t('editorScenes.spaceError') : scenes.error ? t('editorScenes.error') : null;
    const sceneMarks = sceneRows.map(row => ({ frame: row.frame, kind: row.kind, selected: row.ticked }));
    const clipRunKey = `${sceneRunKey}:${selectedMedia?.hasAudio ? 'audio' : 'silent'}`;
    const clips = useEditorClipFinder({ api, projectId, media: selectedMedia, clip: sceneClip, timeline,
        localUri: selectedMedia ? localMediaUris[selectedMedia.id] : undefined, runKey: clipRunKey });
    const clipRows = clips.resultKey === clipRunKey ? clips.rows : [];
    const clipBlockerCode = clipFinderBlocker(selectedMedia, sceneClip);
    const clipBlockerBase = clipBlockerCode === 'select' ? t('editorClips.blocker.select')
        : clipBlockerCode === 'transform' ? t('editorClips.blocker.transform')
        : clipBlockerCode === 'short' ? t('editorClips.blocker.short')
        : clipBlockerCode === 'long' ? t('editorClips.blocker.long')
        : clipBlockerCode === 'resolution' ? t('editorClips.blocker.resolution') : null;
    const sceneRunning = scenes.status === 'preparing' || scenes.status === 'analyzing';
    const clipRunning = clips.status === 'preparing' || clips.status === 'reading-picture' || clips.status === 'reading-sound' || clips.status === 'ranking';
    const sceneBusyText = scenes.status === 'preparing' ? t('editorScenes.preparing')
        : t('editorScenes.analyzing', { value1: Math.round(scenes.progress * 100) });
    const clipBusyText = clips.status === 'reading-picture' ? t('editorClips.readingPicture')
        : clips.status === 'reading-sound' ? t('editorClips.readingSound')
        : clips.status === 'ranking' ? t('editorClips.ranking') : t('editorClips.preparing');
    const sceneBlocker = clipRunning ? `${t('editorClips.title')}: ${clipBusyText}` : sceneBlockerBase;
    const clipBlocker = sceneRunning ? `${t('editorScenes.title')}: ${sceneBusyText}` : clipBlockerBase;
    const clipError = clips.error === 'source' ? t('editorClips.sourceError')
        : clips.error === 'resolution' ? t('editorClips.blocker.resolution')
        : clips.error === 'invalid-input' || clips.error === 'unsupported-codec' || clips.error === 'corrupt-media' ? t('editorClips.invalidError')
        : clips.error === 'disk-full' ? t('editorClips.spaceError') : clips.error ? t('editorClips.error') : null;
    useEffect(() => {
        if (!clipPreview) return;
        if (!playing) { setClipPreview(null); return; }
        const stopAtEnd = () => {
            if (frameStore.get() < clipPreview.endFrame) return;
            setPlaying(false); setClipPreview(null);
        };
        stopAtEnd(); return frameStore.subscribe(stopAtEnd);
    }, [clipPreview, frameStore, playing, setPlaying]);
    useEffect(() => { setClipPreview(null); }, [clipRunKey, tool]);
    const opening = useOpening(!!document && sync.opening);
    if (!document || opening) return <EditorLoadState problem={problem} onRetry={session.retryLoad} onBack={() => router.back()} />;
    const canvas = canvasOf(document.canvas);
    const safeGuideSize = canvasAspectSize(canvas.aspect_ratio) ?? { width: 16, height: 9 };
    const safeGuideFrame = safeAreaPercentStyle(safeAreaGuideId, safeGuideSize.width, safeGuideSize.height);
    const total = framesIn(timeline);
    const clipCount = timeline.video.length + timeline.audio.length + timeline.text.length; const selectedGroup = selected?.groupId;
    const availableMedia = [...Object.values(timeline.media), ...projectAssets.filter((asset) => !Object.values(timeline.media).some((item) => item.assetSource?.assetId ===
        asset.assetSource?.assetId))];
    const documentWith = (next: Timeline) => { const current = currentDocument() ?? document;
        return { ...current, schema_version: 3 as const, timeline: invalidateChangedSemanticMasks(timelineOf(current.timeline), next) }; };
    const commitTimeline = (next: Timeline) => markDocument(documentWith(next));
    const applyTimeline = (next: Timeline) => commitTimeline(next).status === 'accepted';
    const applySceneCuts = () => {
        const frames = sceneRows.filter(row => row.ticked).map(row => row.frame), current = currentDocument();
        if (!current || !sceneClip || !selection || scenes.resultKey !== sceneRunKey) { setSceneAnnouncement(t('editorScenes.stale')); scenes.clear(); return; }
        const next = splitClipAtFrames(timelineOf(current.timeline), { track: 'video', id: sceneClip.id }, frames);
        if (!next) { setProblem(t('editorScenes.locked')); return; }
        const result = commitTimeline(next);
        if (result.status !== 'accepted') return;
        const selectedScene = { track: 'video' as const, id: sceneClip.id };
        setSelection(selectedScene); setSelections([selectedScene]); setPlaying(false); setFrame(frames[0] ?? sceneClip.start);
        setSceneAnnouncement(t('editorScenes.applied', { value1: frames.length })); scenes.clear();
    };
    const previewClip = (id: string) => {
        const row = clipRows.find(item => item.id === id);
        if (!row) return;
        if (clipPreview?.id === id && playing) { setPlaying(false); setClipPreview(null); return; }
        setFrame(row.startFrame); setClipPreview({ id, endFrame: row.endFrame }); setPlaying(true);
    };
    const applyFoundClips = () => {
        const current = currentDocument();
        const before = timelineOf(current?.timeline), liveSelected = selection?.track === 'video' ? clipAt(before, selection) : undefined;
        const liveClip = liveSelected && 'mediaId' in liveSelected ? liveSelected as Clip : undefined;
        const liveMedia = liveClip?.mediaId ? before.media[liveClip.mediaId] : undefined;
        const liveSceneKey = `${projectId}:${getCacheUser() ?? ''}:${getEditRevision()}:${selection?.track ?? ''}:${selection?.id ?? ''}:${liveClip?.start ?? ''}:${liveClip?.in ?? ''}:${liveClip?.len ?? ''}`;
        const liveRunKey = `${liveSceneKey}:${liveMedia?.hasAudio ? 'audio' : 'silent'}`;
        if (!current || !liveClip || !liveMedia || clips.resultKey !== clipRunKey || liveRunKey !== clipRunKey) {
            setClipAnnouncement(t('editorClips.stale')); clips.clear(); setClipPreview(null); return;
        }
        const next = appendSelectedClipFinderRows(before, liveMedia.id, clipRows);
        if ('error' in next) { setProblem(t('editorClips.cannotAdd')); return; }
        const existing = new Set(before.video.map(item => item.id));
        const added = next.video.filter(item => !existing.has(item.id));
        const result = markDocument({ ...current, schema_version: 3, timeline: next });
        if (result.status !== 'accepted') return;
        const first = added[0];
        if (first) { const nextSelection = { track: 'video' as const, id: first.id }; setSelection(nextSelection); setSelections([nextSelection]); setFrame(first.start); }
        setPlaying(false); setClipPreview(null); setClipAnnouncement(plural('editorClips.applied', added.length)); clips.clear();
    };
    const trackActions = createEditorTrackActions(timeline, () => timelineOf(currentDocument()?.timeline ?? document.timeline), applyTimeline);
    const toggleTrackMute = (trackId: string) => applyTimeline({ ...timeline, tracks: timeline.tracks.map(track => track.id === trackId ? { ...track, muted: !track.muted } : track) });
    const clipThumb = (mediaId: string) => {
        const media = timeline.media[mediaId];
        if (!media) return null;
        return mediaId.startsWith('j-') ? <JobThumb links={thumbLinks} jobId={mediaId.slice(2)} size={36} />
            : <EditorClipThumb media={media} uri={localMediaUris[mediaId]} cacheKey={projectId} />;
    };
    const clipStrip = (mediaId: string, tiles: readonly StripTile[], words: { plain: ReactNode; over: ReactNode }) => timeline.media[mediaId]
        ? <EditorClipStrip media={timeline.media[mediaId]} uri={localMediaUris[mediaId]} cacheKey={projectId} tiles={tiles} links={thumbLinks} onShape={learn} {...words} /> : words.plain;
    const placeVoiceover: VoiceoverProps['insert'] = media => {
        const liveTimeline = timelineOf(currentDocument()?.timeline);
        const preferred = targetTrackId && liveTimeline.tracks.some(track => track.id === targetTrackId && track.kind === 'audio') ? targetTrackId : undefined;
        // A recording belongs to its moment, so a busy track means another sound track, not a later place.
        const wanted = insertMediaAt(liveTimeline, media, voiceoverAt ?? 0, preferred);
        const result = 'error' in wanted && wanted.error === 'occupied' ? insertMediaAt(liveTimeline, media, voiceoverAt ?? 0) : wanted;
        if ('error' in result) return result.error; const commit = commitTimeline(result.timeline);
        if (commit.status !== 'accepted') return commit;
        setTargetTrackId(null);
        setSelection(result.selection); setSelections([result.selection]); return 'placed';
    };
    const updateCanvas = (patch: Partial<Canvas>) => { const current = currentDocument() ?? document, liveCanvas = canvasOf(current.canvas), liveTimeline = timelineOf(current.timeline);
        const nextCanvas = { ...liveCanvas, ...patch }, nextTimeline = { ...liveTimeline, aspect: nextCanvas.aspect_ratio };
        markDocument({ ...current, schema_version: 3, canvas: nextCanvas, timeline: nextTimeline }); };
    const selectClip = (next: Selection) => { setSelection(next); if (swapTarget) { setSwapTarget(null); setSheet(null); } setSelections((current) => { if (!multiSelect) return [next];
            return current.some((item) => item.track === next.track && item.id === next.id) ? current.filter((item) => item.track !== next.track || item.id !== next.id) : [...current, next];
        }); };
    const canMove = (direction: -1 | 1) => !!selection && !timeline.tracks.find((track) => track.id === clipAt(timeline, selection)?.trackId)?.locked && moveClip(timeline, selection, direction)
        !== null; const moveSelection = (direction: -1 | 1) => { const next = selection && canMove(direction) ? moveClip(timeline, selection, direction) : null;
        if (next) applyTimeline(next); };
    const removeSelection = () => { const targets = deletedWith(timeline, selections.length ? selections : selection ? [selection] : []); if (!targets.length) return;
        const held = targets.find(target => timeline.tracks.some(track => track.id === clipAt(timeline, target)?.trackId && track.locked));
        if (held) { setProblem(t('editor.unlockoraddatrackfirst', { value1: held.track })); return; }
        // An extra track emptied by this delete goes with it (one undo step); the first track of each kind always stays.
        // The advanced view has its own Ripple choice. Everywhere else the film closes up where the clip was.
        const next = advanced ? pruneEmptiedExtraTracks(removeSelections(timeline, targets, ripple), targets.map(target => clipAt(timeline, target)?.trackId))
            : removeAndClose(timeline, targets, { unseen, waveforms: timelineWaveforms, accepts: film => documentProblem(documentWith(film)) === null });
        const { cover } = document, made = documentWith(next);
        if (markDocument(cover ? { ...made, cover: coverAfter(cover, timeline, next) } : made).status !== 'accepted') return;
        if (shortenedVoice(timeline, next)) note(t('editor.musicTrimmed'));
        setSelection(null); setSelections([]); };
    const duplicateSelection = () => { const result = duplicateSelections(timeline, selections.length ? selections : selection ? [selection] : [], advanced && ripple === 'all'); if (!result) return;
        if (!applyTimeline(result.timeline)) return; setSelections(result.selections); setSelection(result.selections.at(-1) ?? null); };
    const separateSelectedAudio = () => { if (!selection) return; const result = separateAudio(timeline, selection);
        if ('refused' in result) { setProblem(result.refused === 'full' ? t('editorAi.projectFull') : result.refused === 'locked' ? t('editor.unlockoraddatrackfirst', { value1: 'video' }) : t(result.refused === 'tooLarge' ? 'editorEditGate.tooLarge' : 'editorEditGate.invalid')); return; }
        if (!applyTimeline(result.timeline)) return; setSelection(result.selection); setSelections([result.selection]); };
    const addOverlay = (kind: 'title' | 'caption', preferredTrackId?: string) => {
        const preferred = preferredTrackId ? timeline.tracks.find((track) => track.id === preferredTrackId && track.kind === 'text' && !track.locked) : undefined;
        if (preferredTrackId && !preferred) { setProblem(t('editor.unlockoraddatrackfirst', { value1: 'text' })); return; }
        const trackId = preferred?.id ?? timeline.tracks.find((track) => track.kind === 'text' && !track.locked)?.id;
        const caption = kind === 'caption';
        const span = caption ? overlaySpan(timeline, frameStore.get(), Math.round(timeline.fps * 2)) : placeTitle(frameStore.get(), mediaFrames(timeline), total);
        const text = { text: caption ? t('editor.captiondefault') : t('editor.yourtitle'), ...span, x: 0.5, y: caption ? 0.92 : 0.85, size: caption ? 4 : 6 };
        const place = caption ? { timeline, trackId, y: text.y } : titlePlace(timeline, text, preferredTrackId) as { timeline: Timeline; trackId?: string; y: number };
        const seq = place.timeline.seq + 1, item: TextClip = { ...text, id: `t${seq}`, y: place.y, trackId: place.trackId,
            style: DEFAULT_TEXT_STYLE, ...(caption ? { caption: true } : {}) }; if (!applyTimeline({ ...place.timeline, seq, text: [...place.timeline.text, item] })) return;
        setSelection({ track: 'text', id: item.id });
        setSelections([{ track: 'text', id: item.id }]); setTool(caption ? 'captions' : 'text'); };
    const addText = () => addOverlay('title'), addTextToTrack = (trackId: string) => addOverlay('title', trackId), addCaption = () => addOverlay('caption');
    // Titles and captions share one edit, so timed words follow the new text whichever panel it is typed in.
    const updateSelectedText = (text: string) => {
        if (selection?.track !== 'text') return;
        const edit = captionTextEdit(timeline, selection.id, text);
        if ('refused' in edit) setProblem(t(edit.refused.key, edit.refused.params)); else applyTimeline(edit.timeline);
    };
    const patchSelected = (patch: Partial<Clip & TextClip>) => { if (!selection) return; applyTimeline(updateClip(timeline, selection, patch)); };
    const adjustStart = (delta: number) => { if (selection) { const next = moveItems(timeline, [selection], selection, delta, undefined, false, frameStore.get());
        // With a clip right beside it there is nowhere to go, and nothing must not become a step to undo.
        if (next && clipAt(next, selection)?.start !== clipAt(timeline, selection)?.start) applyTimeline(next);
        } };
    const adjustLength = (delta: number) => { if (selection) { const next = trimItem(timeline, selection, 'out', delta, false, frameStore.get(), advanced ? ripple : 'lane'); if (next)
        applyTimeline(next); } };
    const speedActions = createSpeedActions({ timeline, selection, applyTimeline, setProblem, note, frameStore, setSelection, setSelections, applySpeed: advanced ? undefined : applySpeed });
    const splitSelection = () => { if (!selection) return;
        if (selectedTrack?.locked) { setProblem(t('editor.unlockoraddatrackfirst', { value1: selection.track })); return; }
        const next = splitClip(timeline, selection, frameStore.get());
        if (!next) { setProblem(t('editor.movetheplayheadinsidetheselectedclip')); return; } if (!applyTimeline(next) || advanced) return;
        // The simple view acts on what is on screen: the playhead now shows the second half. The full view keeps the first for copy and paste.
        const before = new Set(timeline[selection.track].map(item => item.id)), half = next[selection.track].map(item => item.id).find(id => !before.has(id));
        if (!half) return; const shown: Selection = { track: selection.track, id: half }; setSelection(shown); setSelections([shown]); };
    const paste = () => { const result = pasteClipboard(timeline, clipboard, frameStore.get(), advanced && ripple === 'all'); if (!result) return; if (!applyTimeline(result.timeline)) return;
        setSelections(result.selections); setSelection(result.selections.at(-1) ?? null); };
    const toggleMultiSelect = () => { setMultiSelect((value) => !value); if (multiSelect && selection) setSelections([selection]); };
    const setGrouped = (grouped: boolean) => { const targets = selections.length ? selections : selection ? [selection] : []; applyTimeline(groupSelections(timeline, targets, grouped)); };
    const addTimelineTrack = (kind: TrackKind) => { const next = addTrack(timeline, kind); applyTimeline(next); if (kind === 'video') freshLayer.current = next.tracks[next.tracks.length - 1].id; }; const addTimelineMarker = () => applyTimeline(addMarker(timeline, frameStore.get()));
    const swapMedia = (media: Media, target: Selection): InsertResult => {
        const current = currentDocument(); if (!isReady() || !current || current.project_id !== projectId) return 'dropped';
        const result = replaceClipMedia(timelineOf(current.timeline), target, media);
        if ('timeline' in result) { const commit = markDocument({ ...current, schema_version: 3, timeline: result.timeline }); return commit.status === 'accepted' ? 'placed' : commit; }
        setProblem(result.refused === 'full' ? t('editorAi.projectFull') : result.refused === 'locked' ? t('editor.unlockoraddatrackfirst', { value1: target.track })
            : t(result.refused === 'short' ? 'editorSimple.replaceShort' : 'editorSimple.replaceKind'));
        return 'dropped';
    };
    const updateTrack = (track: EditorTrack, patch: Partial<EditorTrack>) => applyTimeline({ ...timeline, tracks: timeline.tracks.map((item) => item.id === track.id ? { ...item, ...patch, id:
        item.id, kind: item.kind } : item) }); // `swap` travels with each import, so a slow or retried one still replaces the clip it was started for.
    const placeMedia = (media: Media, swap: Selection | null, after: Placed | null = null, onPlaced?: (trimmed: boolean, at: Placed | null) => void) => {
        if (swap) return swapMedia(media, swap);
        // An undo or a lock while the next file was copying can take that track away; then this file is placed like a first one.
        if (after && timelineOf(currentDocument()?.timeline).tracks.some(track => track.id === after.trackId && track.kind === 'video' && !track.locked)) return insertMedia(media, after.end, true, onPlaced, after.trackId);
        const mediaTrackKind = media.kind === 'audio' ? 'audio' : 'video';
        const preferred = targetTrackId && timeline.tracks.some(track => track.id === targetTrackId && track.kind === mediaTrackKind) ? targetTrackId
            : mediaTrackKind === 'video' ? timeline.tracks.find(track => track.id === freshLayer.current && !track.locked && !timeline.video.some(clip => clip.trackId === track.id))?.id : undefined; // A layer just made for it.
        const result = insertMedia(media, clampFrame(frameStore.get()), true, onPlaced, preferred);
        if (result === 'placed') { setTargetTrackId(null); if (preferred === freshLayer.current) freshLayer.current = null; }
        return result;
    };
    const addMediaToTimeline = (media: Media) => placeMedia(media, null);
    const importLibrary = async (choice: LibraryChoice, kind: SlotKind) => { const swap = swapTarget, token = beginImport(); if (!token) return; setLibraryKind(null); setSwapTarget(null); setLibraryPending(true); setProblem(null);
        try { if (kind === 'audio' && !swap) { const stems = await libraryStems(api, choice.jobId);
                if (!mounted.current || !readiness.current || liveProject.current !== projectId || !token.valid()) return; if (stems.length) { setStemChoice({ choice, stems }); return; } }
            const media = await libraryMedia(api, choice, kind, () => token.valid()); if (media === LIBRARY_STOPPED || !token.valid()) return;
            if (!media) { setProblem(t('editorCore.lengthUnknown')); return; } placeMedia(media, swap);
        } catch (error) { if (isAccountChanged(error)) sync.accountChanged(); else if (token.valid()) setProblem(t('editorCore.lengthUnknown')); }
        finally { token.end(); if (mounted.current) setLibraryPending(false); } };
    /** `false` when the file itself could not be used; otherwise what the timeline said. */
    const importPicked = async (asset: PickedEditorAsset, requireCopy: boolean, swap: Selection | null, after: Placed | null = null, onPlaced?: (trimmed: boolean, at: Placed | null) => void): Promise<InsertResult | false> => {
        if (!editorImportHasSpace(asset.fileSize ?? asset.size)) { setProblem(t('editorClips.spaceError')); return false; }
        const token = beginImport(); if (!token) return false; try { const mime = String(asset.mimeType || '').toLowerCase();
            const kind = mime.startsWith('audio/') ? 'audio' : mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : null;
            if (!kind) { setProblem(t('editor.chooseavideoimageoraudiofile')); return false; } const id = `l-${randomUUID()}`; const durationSeconds = await preparePicked(asset, id, kind, requireCopy);
            if (!token.valid() || durationSeconds === null) return false; const media: Media = { id, name: String(asset.fileName || asset.name || `Device ${kind}`).slice(0, 120),
                kind, frames: Math.max(1, Math.floor(durationSeconds * timeline.fps)), hasAudio: kind !== 'image',
                width: Math.max(0, Math.round(asset.width || 0)), height: Math.max(0, Math.round(asset.height || 0)), }; return placeMedia(media, swap, after, onPlaced); } finally { token.end(); } };
    const choosePhotos = async () => { const swap = swapTarget; setSwapTarget(null); setProblem(null); try {
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images', 'videos'], allowsMultipleSelection: !swap, selectionLimit: swap ? 1 : MAX_PICKED, orderedSelection: !swap, quality: 1,
                // Keep the Photos asset in its current representation. `Compatible` asks iOS to convert HEVC/HEIF
                // media before Veyrnox sees it, which silently loses the original bytes and may reduce quality.
                preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
                videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
            }); // Several picks play one after another, in the order they were ticked.
            let after: Placed | null = null, unreadable = false;
            for (const asset of result.canceled ? [] : result.assets.slice(0, swap ? 1 : MAX_PICKED)) {
                // One unreadable file is skipped. A full project ends it, before the rest are copied for nothing.
                const added = await importPicked(asset, false, swap, after, (_trimmed, at) => { after = at; }).catch(() => { unreadable = true; return false as const; });
                if (added !== false && added !== 'placed') return;
            }
            if (unreadable) setProblem(t('editorCore.lengthUnknown')); // last: the next file going in clears an earlier message
        } catch { setProblem(t('editor.couldnotopenPhotosCheckVeyrnoxaccess')); } finally { setTargetTrackId(null); } };
    const prepareFilesAsset = async (asset: PickedEditorAsset, swap: Selection | null) => {
        const ticket = ++fileWaitTicket.current, owner = getCacheUser();
        const live = () => ticket === fileWaitTicket.current && mounted.current && readiness.current && liveProject.current === projectId && owner === getCacheUser() && sync.live();
        setProblem(null); setFileImport({ status: 'waiting', asset, swap });
        const readinessResult = await waitForEditorPickedFile(asset.uri, { live });
        if (!live() || readinessResult === 'cancelled') return;
        if (readinessResult === 'unavailable') { setFileImport({ status: 'unavailable', asset, swap }); return; }
        const imported = await importPicked(asset, true, swap);
        if (!live()) return;
        setFileImport(imported ? { status: 'idle' } : { status: 'unavailable', asset, swap });
    };
    const pickFiles = async (swap: Selection | null) => { if (fileImport.status === 'waiting') return; setSwapTarget(null); setProblem(null); try {
            const result = await DocumentPicker.getDocumentAsync({ type: ['video/*', 'audio/*', 'image/jpeg', 'image/png', 'image/webp'], copyToCacheDirectory: true });
            if (!result.canceled && result.assets[0]) await prepareFilesAsset(result.assets[0], swap); } catch { setProblem(t('editor.couldnotopenFilesTryagain')); }
        finally { setTargetTrackId(null); } };
    const chooseFiles = () => pickFiles(swapTarget);
    const shareProjectFile = async () => {
        const current = currentDocument(), expected = editFreshness(); if (!current || projectFileBusy) return;
        setProjectFileBusy(true); setProblem(null);
        const live = () => mounted.current && readiness.current && sameRevision(expected, editFreshness());
        try {
            const result = await shareNativeProjectFile(current, displayName, live);
            if (live()) { if (result === 'unavailable') setProblem(t('editorSimple.projectFileShareUnavailable')); else note(t('editorSimple.projectFileShared')); }
        } catch { if (live()) setProblem(t('editorSimple.projectFileShareFailed')); }
        finally { if (mounted.current) setProjectFileBusy(false); }
    };
    const openProjectFile = async () => {
        if (projectFileBusy) return; const token = beginImport(); if (!token) return;
        setProjectFileBusy(true); setProblem(null);
        try {
            const result = await pickNativeProjectFile(() => token.valid());
            if (!token.valid() || result === null) return;
            if ('refused' in result) { setProblem(t(result.refused === 'tooLarge' ? 'editorSimple.projectFileTooLarge' : 'editorSimple.projectFileOpenFailed')); return; }
            const current = currentDocument(); if (!current || current.project_id !== projectId) return;
            const commit = markDocument({ ...current, schema_version: 3, timeline: result.timeline });
            if (commit.status === 'accepted') note(t('editorSimple.projectFileOpened')); else setProblem(t('editorSimple.projectFileOpenFailed'));
        } finally { token.end(); if (mounted.current) setProjectFileBusy(false); }
    };
    const openAssetPacks = () => { setPlaying(false); setSheet(null); setAssetPackAt(clampFrame(frameStore.get())); };
    const addPackAsset = async (pack: AssetPack, asset: PackAsset, picked: PickedPackFile,
        progress: (stage: 'copying' | 'verifying' | 'placing') => void, operationLive: () => boolean) => {
        const token = beginImport(); if (!token) return 'changed' as const;
        const id = `l-${randomUUID()}`;
        try {
            const seconds = await preparePicked({ uri: picked.uri, mimeType: packFileMime(picked) }, id, asset.kind, { requireCopy: true, backup: false,
                expectedSha256: asset.sha256, expectedKind: asset.kind, onProgress: progress, live: operationLive });
            if (!token.valid() || !operationLive()) { await editorDeviceMedia.remove(projectId, id); session.setLocalMediaUris(current => {
                    const next = { ...current }; delete next[id]; return next;
                }); return 'changed' as const; }
            if (seconds === null) { await editorDeviceMedia.remove(projectId, id); return isReady() ? 'invalidFile' as const : 'changed' as const; }
            progress('placing'); const media: Media = { id, name: asset.name, kind: asset.kind, frames: Math.max(1, Math.floor(seconds * timeline.fps)),
                hasAudio: asset.kind !== 'image', width: 0, height: 0, ...packMediaDetails(pack, asset) };
            const mediaTrackKind = media.kind === 'audio' ? 'audio' : 'video';
            const liveTimeline = timelineOf(currentDocument()?.timeline);
            const preferred = targetTrackId && liveTimeline.tracks.some(track => track.id === targetTrackId && track.kind === mediaTrackKind) ? targetTrackId : undefined;
            const result = insertMedia(media, assetPackAt ?? clampFrame(frameStore.get()), true, undefined, preferred, true);
            if (result !== 'placed') {
                await editorDeviceMedia.remove(projectId, id); session.setLocalMediaUris(current => { const next = { ...current }; delete next[id]; return next; });
                if (!token.valid() || !operationLive() || result === 'dropped' || typeof result === 'object' && result.status === 'not-live') return 'changed' as const;
                if (result === 'full') return 'projectFull' as const;
                if (typeof result === 'object' && result.status === 'refused' && result.reason === 'tooLarge') return 'tooLarge' as const;
                return 'cannotAdd' as const;
            }
            return 'placed' as const;
        } finally { token.end(); setTargetTrackId(null); }
    };
    const openWorkflow = async (path: string) => { setPlaying(false); const saved = await save(); if (saved) router.push(path as never); };
    const openSimpleEditorTool = (next: SimpleSheetName) => {
        setTargetTrackId(null); setSwapTarget(null); setProblem(null);
        // Another tab closes the open panel, which would otherwise cover the tools it brings up. The same tab only closes the panel.
        if (panelOpen) {
            setPanelOpen(false);
            if (simpleDockTab === DOCK_TAB.get(next)) { if (sheet === 'add') setSheet(null); return; }
            if (next === 'cut' && selection) { setSheet(null); setTrayClosedFor(null); return; }
        }
        if (next === 'cut' && selection && (sheet === null || sheet === 'cut')) { setSheet(null); setTrayClosedFor(trayClosedFor === selection ? null : selection); return; }
        if (next !== 'ai') { setSheet(current => current === next ? null : next); return; }
        setPlaying(false);
        setSheet(null);
        bestCut.launch();
    };
    const confirmManualCredits = (credits: number, action: 'save' | 'export') => credits === 0 ? Promise.resolve(true) : new Promise<boolean>(resolve => Alert.alert(
        t(action === 'save' ? 'editorManualCommit.saveTitle' : 'editorManualCommit.exportTitle'),
        t('editorManualCommit.body', { credits }), [
            { text: t('editorScenes.cancel'), style: 'cancel', onPress: () => resolve(false) },
            { text: t('editorManualCommit.continue', { credits }), onPress: () => resolve(true) },
        ], { cancelable: true, onDismiss: () => resolve(false) }));
    const prepareManualEdit = async (action: 'save' | 'export'): Promise<number | null | 'failed'> => {
        if (!manualCommitEnabled) return 0;
        try {
            setProblem(null);
            const credits = await sync.quotePaid();
            return await confirmManualCredits(credits, action) ? credits : null;
        } catch {
            setProblem(t('editorManualCommit.connectionFailed')); return 'failed';
        }
    };
    const commitPreparedManualEdit = async (credits: number): Promise<number | null> => {
        if (!manualCommitEnabled) return getEditRevision();
        try {
            const result = await sync.savePaid(credits);
            if (!result.committed) {
                setProblem(t(sync.failureCode === 'price_changed' ? 'editorManualCommit.priceChanged' : 'editorManualCommit.failed'));
                return null;
            }
            // Covered source sets cost zero, so settle their bookkeeping
            // immediately. They must keep the existing Expo share fallback
            // instead of requiring the paid native completion controller.
            if (credits === 0) {
                if (await sync.beginPaidDelivery() === null) return null;
                if (await sync.finalizePaid() === null) return null;
            }
            // LocalExportSheet tracks local edit freshness, not the server's
            // document revision. A paid save advances only the latter.
            return getEditRevision();
        } catch {
            setProblem(t('editorManualCommit.connectionFailed')); return null;
        }
    };
    const commitManualEdit = async (action: 'save' | 'export'): Promise<number | null> => {
        const credits = await prepareManualEdit(action);
        if (credits === null || credits === 'failed') return null;
        const reserved = await commitPreparedManualEdit(credits);
        if (reserved === null) return null;
        if (credits === 0) return reserved;
        try {
            const authorized = await sync.beginPaidDelivery();
            if (authorized === null) return null;
            return await sync.finalizePaid();
        }
        catch { setProblem(t('editorManualCommit.connectionFailed')); return null; }
    };
    const openCloudExport = async (resolution?: EditorServerExportResolution) => { setPlaying(false); const rawFonts = (timeline as unknown as { fonts?: unknown }).fonts, declaredFonts = validCustomFonts(timeline);
        if (rawFonts !== undefined && (!Array.isArray(rawFonts) || rawFonts.length !== declaredFonts.length)) { setProblem(t('editorEditGate.invalid')); return; }
        if (declaredFonts.length) { setProblem(t('editorFont.exportNote')); return; }
        if (!exportGate.available) { if (await save()) setProblem(t(exportGate.messageKey)); return; } try { requireOnline(); } catch {
        setProblem(OFFLINE_PAID_MESSAGE); return; } if (exportUnavailable()) { setProblem(t('handoff.exportUnavailable')); return; }
        // Cloud rendering owns its own admission price. The manual-edit fee
        // rollout must not hide the existing cloud-export entry point.
        if (dirty && !(await save())) return;
        setCloudResolution(resolution); setExportVisible(true); };
    const openExport = () => {
        setPlaying(false);
        setLocalExportVisible(true);
    };
    const openCover = () => { setPlaying(false); setSheet(null); setCoverRestoreFrame(clampFrame(frameStore.get())); };
    const closeCover = () => { if (coverRestoreFrame !== null) setFrame(coverRestoreFrame); setCoverRestoreFrame(null); };
    const saveCover = (cover: EditorCover) => {
        const current = currentDocument();
        if (!current || current.project_id !== projectId) return;
        const result = markDocument({ ...current, cover });
        if (result.status === 'accepted') setCoverRestoreFrame(null);
    };
    // Simple view: three entries open sheets that reuse the same handlers as the full tool set.
    const showPanel = (next: Tool) => { setTool(next); setPanelOpen(true); };
    const leaveInsertTray = () => setSheet('cut');
    const addRows: SheetRow[] = [
        { id: 'library-video', icon: 'video', label: t('editor.libraryvideo'), disabled: libraryPending || replacing, onPress: () => { leaveInsertTray(); setLibraryKind('video'); } },
        { id: 'library-image', icon: 'image', label: t('editor.libraryimage'), disabled: libraryPending || replacing, onPress: () => { leaveInsertTray(); setLibraryKind('image'); } },
        { id: 'library-audio', icon: 'audio', label: t('editor.libraryaudio'), disabled: libraryPending || replacing, onPress: () => { leaveInsertTray(); setLibraryKind('audio'); } },
        { id: 'photos', icon: 'image', label: t('editor.photosvideos'), hint: t('editorSimple.photosHint'), disabled: replacing, afterClose: true, onPress: () => { leaveInsertTray(); void choosePhotos(); } },
        { id: 'files', icon: 'folder', label: t('editor.files'), hint: t('editorSimple.filesHint'), disabled: replacing || fileImport.status === 'waiting', afterClose: true, onPress: () => { leaveInsertTray(); void chooseFiles(); } },
        { id: 'asset-packs', icon: 'squares', label: t('editorPack.title'), disabled: replacing, onPress: () => { leaveInsertTray(); openAssetPacks(); } },
        ...(VOICEOVER_AVAILABLE ? [{ id: 'voiceover', icon: 'microphone', label: t('editorVoiceover.open'), hint: t('editorSimple.voiceoverHint'), disabled: replacing, onPress: () => { setPlaying(false);
            setVoiceoverAt(clampFrame(frameStore.get())); setVoiceoverMessage(null); } }] : []), ]; const aiRows: SheetRow[] = [
        ...(bestCut.available ? [{ id: 'best-cut', icon: 'sparkle', label: t('bestCut.title'), disabled: !ready, onPress: () => { setSheet(null); bestCut.launch(); } }] : []),
        ...(speechQuote ? (['silences', 'retakes', 'fillers'] as const).map(mode => ({ id: `speech-${mode}`, icon: 'sparkle', label: t(`editorSpeech.${mode}`), disabled: !ready, onPress: () => {
            setPlaying(false); setSheet(null); setSpeechMode(mode); } })) : []),
        ...(aiQuote ? [{ id: 'describe', icon: 'magicWand', label: t('editorAi.describe'), disabled: !ready, onPress: () => { setPlaying(false); setAiAnnouncement(null); setAiEditOpen(true); } }] : []),
        { id: 'smart-cut', icon: 'sparkle', label: t('editorSimple.smartCut'), hint: t('editorSimple.smartCutHint'), onPress: () => void openWorkflow('/smart-cut') },
        { id: 'make-clip', icon: 'play', label: t('editorSimple.makeClip'), hint: t('editorSimple.makeClipHint'), onPress: () => { showPanel('generate'); openGenerate('video'); } },
        { id: 'make-audio', icon: 'audio', label: t('editorSimple.makeAudio'), hint: t('editorSimple.makeAudioHint'), onPress: () => { showPanel('generate'); openGenerate('audio'); } },
        { id: 'captions', icon: 'chatText', label: t('editor.captions'), hint: t('editorSimple.captionsHint'), onPress: () => showPanel('captions') }, ]; const moreRows: SheetRow[] = [
        { id: 'canvas', icon: 'sliders', label: t('editor.shape'), hint: t('editor.projectSettings'), onPress: () => { setPanelOpen(false); if (advanced) setCanvasVisible(true); else setShapeOpen(true); } },
        { id: 'text', icon: 'textSize', label: t('editor.addText'), hint: t('editorSimple.textHint'), onPress: () => { addText(); setPanelOpen(true); } },
        { id: 'scenes', icon: 'filmReel', label: t('editor.scenes'), hint: t('editorScenes.private'), onPress: () => showPanel('scenes') },
        { id: 'clips', icon: 'film', label: t('editorClips.find'), hint: t('editorClips.private'), onPress: () => showPanel('clips') },
        { id: 'export', icon: 'arrowUp', label: t('editor.export'), hint: t('editorLocalExport.help', { format: 'MP4' }), onPress: openExport },
        { id: 'project-file-share', icon: 'shareNetwork', label: t('editorSimple.projectFileShare'), hint: t('editorSimple.projectFileShareHint'), disabled: !ready || projectFileBusy,
            onPress: () => void shareProjectFile() },
        { id: 'project-file-open', icon: 'folder', label: t('editorSimple.projectFileOpen'), hint: t('editorSimple.projectFileOpenHint'), disabled: !ready || projectFileBusy, afterClose: true,
            onPress: () => void openProjectFile() },
        { id: 'versions', icon: 'seekBack', label: t('editorSave.versions'), hint: t('editorSimple.versionsHint'), onPress: sync.openVersions },
        { id: 'all-tools', icon: 'squares', label: t('editorSimple.allTools'), hint: t('editorSimple.allToolsHint'), onPress: () => setAdvanced(true) }, ];
    const filtersRow: SheetRow = { id: 'filters', icon: 'contrast', label: t('editor.filters'), onPress: () => { setPanelOpen(false); setFiltersVisible(true); } };
    const firstTrack = timeline.tracks.find(track => track.kind === 'video'), mainTrack = timeline.video.length && !firstTrack?.locked && !firstTrack?.hidden ? firstTrack : undefined;
    const cutRows: SheetRow[] = [
        { id: 'insert', icon: 'folderPlus', label: t('editorSimple.add'), hint: t('editorSimple.addTitle'), onPress: () => { if (mainTrack) addFromTimeline('video', mainTrack.id); else setSheet('add'); } },
        filtersRow,
        { id: 'transitions', icon: 'arrowsHorizontal', label: t('editor.transitions'), onPress: () => showPanel('transitions') },
        { id: 'polish', icon: 'magicWand', label: t('editorSimple.polish'), onPress: () => { setPanelOpen(false); setPolishVisible(true); } },
        { id: 'more', icon: 'squares', label: t('editorSimple.more'), onPress: () => setSheet('more') },
    ];
    const separateRows: SheetRow[] = canSeparateAudio(timeline, selection) ? [{ id: 'separate-audio', icon: 'waveform', label: t('editorParity.separateAudio'), onPress: separateSelectedAudio }] : [];
    const selectedCutRows: SheetRow[] = [
        ...(selection?.track === 'text' ? [{ id: 'clip-text', icon: 'penNib', label: t('editorSimple.editText'), onPress: () => showPanel('text') }] : []),
        { id: 'split', icon: 'scissors', label: t('editor.split'), onPress: splitSelection },
        ...separateRows,
        { id: 'replace', icon: 'folderPlus', label: t('editorSimple.replace'), disabled: selection?.track === 'text' || libraryPending || replacing || !selectedMedia,
            onPress: () => { setSwapTarget(selection); setSheet('add'); } },
        { id: 'trim', icon: 'sliders', label: t('editorSimple.trim'), onPress: () => { setPanelOpen(false); setTrimVisible(true); } },
        { id: 'flip-x', icon: 'arrowsHorizontal', label: t('editorMotion.flipX'), disabled: selection?.track !== 'video',
            onPress: () => motionActions.transform('flipX', !((selected as Clip | undefined)?.transform?.flipX ?? false)) },
        { id: 'flip-y', icon: 'seekForward', label: t('editorMotion.flipY'), disabled: selection?.track !== 'video',
            onPress: () => motionActions.transform('flipY', !((selected as Clip | undefined)?.transform?.flipY ?? false)) },
        { id: 'volume', icon: 'speaker', label: t('editor.volume'), disabled: selection?.track === 'text', onPress: () => { setPanelOpen(false); setClipAudioVisible('volume'); } },
        { id: 'fade', icon: 'contrast', label: t('editorSimple.fade'), disabled: selection?.track === 'text', onPress: () => { setPanelOpen(false); setClipAudioVisible('fade'); } },
        ...(selection?.track === 'video' ? [filtersRow] : []),
        ...clipToolRows({ timeline, selection, selected, showPanel }),
        { id: 'duplicate', icon: 'duplicate', label: t('editor.duplicate'), onPress: duplicateSelection },
        { id: 'clip-ai', icon: 'sparkle', label: t('editorSimple.aiEdit'), onPress: () => { setPlaying(false); setAiAnnouncement(null); setSheet('ai'); } },
        { id: 'clip-transitions', icon: 'arrowsHorizontal', label: t('editor.transitions'), onPress: () => showPanel('transitions') },
        { id: 'delete', icon: 'close', label: t('editor.delete'), onPress: removeSelection },
        { id: 'done', icon: 'check', label: t('editorSimple.done'), onPress: () => { setSelection(null); setSelections([]); setPanelOpen(false); setSheet(null); } },
    ];
    const soundRows: SheetRow[] = [
        ...separateRows,
        { id: 'new-audio-track', icon: 'plus', label: t('editorParity.newAudioTrack'), onPress: () => { setTargetTrackId(null); addTimelineTrack('audio'); } },
        { id: 'add-sound', icon: 'audio', label: t('studioSkills.addsound'), disabled: libraryPending || replacing, onPress: () => setLibraryKind('sound') },
        { id: 'music', icon: 'audio', label: t('editorSimple.music'), hint: t('editorSimple.musicHint'), disabled: replacing, onPress: () => setLibraryKind('music') },
        ...(VOICEOVER_AVAILABLE ? [{ id: 'voiceover', icon: 'microphone', label: t('editorVoiceover.open'), hint: t('editorSimple.voiceoverHint'), disabled: replacing,
            onPress: () => { setPlaying(false); setVoiceoverAt(clampFrame(frameStore.get())); setVoiceoverMessage(null); } }] : []),
        { id: 'clean-voice', icon: 'waveform', label: t('editorSimple.cleanVoice'), hint: selection && (selection.track === 'audio' || selectedMedia?.hasAudio)
            ? t('editorSimple.cleanVoiceHint') : t('editorSimple.cleanVoiceSelect'), onPress: () => { setPanelOpen(false); setCleanVoiceVisible(true); } },
    ];
    const textRows: SheetRow[] = [
        { id: 'new-text-layer', icon: 'plus', label: t('editorParity.newTextLayer'), onPress: () => { addText(); setPanelOpen(true); } },
        { id: 'edit-text', icon: 'penNib', label: t('editorSimple.editText'), onPress: () => showPanel('text') },
        { id: 'title', icon: 'textSize', label: t('editorSimple.title'), onPress: () => { addText(); setPanelOpen(true); } },
        { id: 'captions', icon: 'chatText', label: t('editor.captions'), onPress: () => showPanel('captions') },
        { id: 'report', icon: 'flag', label: t('editorSimple.reportIssue'), onPress: () => void openWorkflow('/help') },
        { id: 'settings', icon: 'gear', label: t('editorSimple.openSettings'), onPress: () => void Linking.openSettings() },
    ];
    const layerRows: SheetRow[] = [
        { id: 'new-layer', icon: 'plus', label: t('editorParity.newLayer'), onPress: () => { setTargetTrackId(null); addTimelineTrack('video'); } },
        { id: 'photo', icon: 'image', label: t('editorSimple.photo'), disabled: libraryPending || replacing, onPress: () => setLibraryKind('image') },
        { id: 'video', icon: 'video', label: t('editorSimple.video'), disabled: libraryPending || replacing, onPress: () => setLibraryKind('video') },
        { id: 'all-layers', icon: 'squares', label: t('editorSimple.allLayers'), onPress: () => showPanel('layers') },
        { id: 'media', icon: 'image', label: t('editor.media2'), onPress: () => showPanel('media') },
    ];
    const selectionTools = selection !== null && trayClosedFor !== selection;
    const simpleDockTab: SimpleDockTab | null = sheet === 'ai' ? 'ai' : sheet === 'cut' ? 'cut'
        : sheet === 'sound' ? 'audio' : sheet === 'text' ? 'text' : sheet === 'layers' ? 'media'
        : panelOpen && (tool === 'audio' || tool === 'text' || tool === 'media') ? tool : panelOpen && tool === 'layers' ? 'media' : selectionTools ? 'cut' : null;
    const swapRows = swapTarget && selectedMedia ? addRows.filter(row => row.id === `library-${selectedMedia.kind}` || row.id === 'files' || (row.id === 'photos' && selectedMedia.kind !== 'audio')) : null;
    const simpleTrayRows = sheet === 'add' ? swapRows ?? addRows : sheet === 'sound' ? soundRows : sheet === 'text' ? textRows : sheet === 'layers' ? layerRows
        // The tool row waits for a tab tap; a selected clip shows its own tools straight away.
        : sheet === 'cut' ? selection ? selectedCutRows : cutRows : sheet === null && selectionTools ? selectedCutRows : null;
    const openVoiceover = () => { setPlaying(false); setVoiceoverAt(clampFrame(frameStore.get())); setVoiceoverMessage(null); };
    const addFromTimeline = (kind: TrackKind, trackId: string) => {
        setPlaying(false); setSwapTarget(null);
        const target = timeline.tracks.find(track => track.id === trackId && track.kind === kind && !track.locked);
        if (!target) { setProblem(t('editor.unlockoraddatrackfirst', { value1: kind })); return; }
        // A sheet over the timeline, not the tool row: a row slides the tracks up under the finger that just tapped +.
        setTargetTrackId(trackId); setPanelOpen(false); setAddTo({ kind, trackId }); if (sheet === 'add') setSheet(null);
    };
    const addToRows: SheetRow[] = !addTo ? [] : addToRow(addTo.kind, [...soundRows, ...addRows,
        { id: 'add-text', icon: 'textSize', label: t('editor.addText'), onPress: () => { setTargetTrackId(null); addTextToTrack(addTo.trackId); setPanelOpen(true); } }])
        .map(row => ({ ...row, afterClose: true, onPress: () => { setTargetTrackId(addTo.trackId); row.onPress(); setSheet(null); } }));
    const brandProps = { title: t('editor.brandkit'), body: t('editor.managelogosfontscoloursandapprovedassets'),
        action: t('editor.openBrandkit'), onPress: () => void openWorkflow('/brand-kit') };
    const panelProps: ToolPanelProps = { lookActions, motionActions, maskActions, fontActions, speechCaptionActions, motionProcessingActions, personMaskActions,
        audioActions, originalAudio, timeline, selection, selected, textActions, captionActions, patchSelected, applyTimeline, availableMedia, addMediaToTimeline, libraryPending, replacing,
        setLibraryKind, choosePhotos, chooseFiles, filesPending: fileImport.status === 'waiting', openAssetPacks, selections, selectClip, openVoiceover, openGenerate, addTimelineTrack,
        addText, updateSelectedText, addCaption, setFrame, addTimelineMarker, setPlaying, currentDocument, selectedMedia, selectedTrack,
        canMove, moveSelection, removeSelection, adjustStart, adjustLength, speedActions, document, markDocument, canvas, updateCanvas, updateTrack,
        pictures: { uris: localMediaUris, links: thumbLinks, cacheKey: projectId, playhead: frameStore.get } };
    // Account saving off or unreadable: the save button has its own row, so its longer text is never cut and Export never moves.
    // Until something is known to be saved it is a quiet Save, and in its own row it shows the same words as VoiceOver.
    const nothingToSay = !dirty && saveStatus === '';
    const saveButton = <Pressable testID={sync.phoneOnly ? undefined : 'editor-save-state'} accessibilityRole="button" accessibilityLabel={dirty ? t('projects.save') : saveStatus || t('projects.save')} accessibilityLiveRegion={Platform.OS === 'android' && !sync.saveError ? 'polite' : undefined}
        disabled={nothingToSay} accessibilityState={{ disabled: nothingToSay }} onPress={() => void (manualCommitEnabled ? commitManualEdit('save') : save())} style={({ pressed }) => [styles.simpleSaveButton, sync.phoneOnly && styles.simpleSaveWide, !dirty && !sync.saving && styles.simpleSaveIdle, pressed && styles.pressed]}>
        <Text numberOfLines={sync.phoneOnly ? undefined : 1} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={[styles.simpleSaveText, sync.phoneOnly && styles.simpleSaveWideText]}>{sync.saving ? t('editor.saving') : dirty || nothingToSay ? t('projects.save') : sync.phoneOnly ? saveStatus : t('editor.saved')}</Text>
    </Pressable>;
    if (bestCut.focused && bestCut.result && !bestCut.sheet && ready) return bestCut.result;
    return <View pointerEvents={firstOpen.closing ? 'none' : 'auto'} style={[styles.screen, {
        paddingTop: topInset,
        paddingLeft: insets?.left ?? 0,
        paddingRight: insets?.right ?? 0,
    }]}>
        <StatusBar style="light" />
        <LocalExportSheet visible={localExportVisible} api={api} account={getCacheUser() ?? ''} projectId={projectId} name={displayName} revision={getEditRevision()} timeline={timeline} canvas={canvas} localMediaUris={localMediaUris}
            onClose={() => setLocalExportVisible(false)} onCloud={resolution => { setLocalExportVisible(false); void openCloudExport(resolution); }}
            onPublish={() => runAfterSheetCloses(() => router.push('/publish/compose'))} onPrepare={() => prepareManualEdit('export')} onCommit={commitPreparedManualEdit}
            deliveryKey={sync.deliveryKey} onBeginDelivery={() => sync.beginPaidDelivery()}
            onFinalize={key => key ? sync.finishExport(key) : sync.finalizePaid()} onCancel={key => key ? sync.returnExport(key) : sync.cancelPaid()} />
        <EditorCanvasSheet visible={canvasVisible} canvas={canvas} timeline={timeline} onClose={() => setCanvasVisible(false)} onCanvas={updateCanvas} onTimeline={applyTimeline} />
        <EditorPolishSheet visible={polishVisible} timeline={timeline} onClose={() => setPolishVisible(false)} onApply={applyTimeline} />
        <EditorTrimSheet visible={trimVisible} timeline={timeline} selection={selection} playhead={frameStore.get()} onClose={() => setTrimVisible(false)} onApply={applyTimeline} ripple={advanced ? ripple : 'lane'}
            canMove={canMove} onMove={moveSelection} />
        <EditorCleanVoiceSheet visible={cleanVoiceVisible} clip={selected && selection?.track !== 'text' ? selected as Clip : null}
            available={!!selection && selection.track !== 'text' && (selection.track === 'audio' || !!selectedMedia?.hasAudio)} actions={audioActions} onClose={() => setCleanVoiceVisible(false)} />
        <EditorClipAudioSheet visible={clipAudioVisible !== null} clip={selected && selection?.track !== 'text' ? selected as Clip : null} fps={timeline.fps}
            focus={clipAudioVisible ?? 'volume'} onClose={() => setClipAudioVisible(null)} onPatch={patchSelected} />
        <EditorFiltersSheet visible={filtersVisible} clip={selected && selection?.track === 'video' ? selected as Clip : null} onClose={() => setFiltersVisible(false)}
            timeline={timeline} pictures={panelProps.pictures} actions={lookActions} severalClips={timeline.video.length > 1} />
        {EDITOR_SERVER_EXPORT_ENABLED ? <ServerExportSheet api={api} router={router} now={Date.now} projectId={projectId} name={displayName} document={document} localMediaUris={localMediaUris} dirty={dirty} visible={exportVisible} requestedResolution={cloudResolution}
            onOpen={() => setExportVisible(true)} onClose={() => setExportVisible(false)} onFallback={() => { setExportVisible(false); setProblem(t('handoff.exportUnavailable')); }} /> : null}
        <Stack.Screen options={{ headerShown: false, gestureEnabled: !timelineTouch && !selection /* a selected clip is about to be dragged: swipe-back must not steal that drag; Done and the leave guard still exit */ }} />
        <View style={[styles.projectBar, !advanced && styles.simpleProjectBar]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} onPress={guard.done} style={({ pressed }) => [styles.headerButton, !advanced && styles.simpleHeaderButton, pressed && styles.pressed]}>
                <Icon name="arrowLeft" size={28} tint={styles.headerButtonIcon.color} />
            </Pressable>
            {advanced ? <View style={styles.cutBadge}><Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.cutMark}>{t('editor.v')}</Text><Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.cutLabel}>{t('editor.cUT')}</Text></View> : null}
            {!advanced ? <Pressable accessibilityRole="button" accessibilityLabel={t('editorCover.open')} onPress={openCover} style={({ pressed }) => [styles.coverButton, styles.simpleHeaderButton, pressed && styles.pressed]}>
                <Icon name="image" size={24} tint={styles.coverButtonIcon.color} />
            </Pressable> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={`${t('projects.rename')} ${displayName}`} onPress={openRename} style={({ pressed }) => [styles.titleGroup, touchTarget, pressed && styles.pressed]}>
                <View style={styles.titleRow}><Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.title}>{displayName}</Text><Icon name="penNib" size={16} tint={styles.titleEdit.color} /></View>
                {advanced ? <StatusText variant="inherit" maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} accessibilityLiveRegion={Platform.OS === 'android' && !sync.saveError ? 'polite' : undefined} style={styles.status}>{saveStatus}</StatusText> : null}
            </Pressable>
            {advanced ? <Button label={t('editorSave.versions')} variant="tertiary" size="sm" containerStyle={{ marginVertical: -2 }} onPress={sync.openVersions} /> : null}
            {!advanced && !sync.phoneOnly ? saveButton : null}
            <Pressable accessibilityRole="button" accessibilityLabel={advanced ? t('editor.done') : t('editor.export')} onPress={advanced ? guard.done : openExport}
                style={({ pressed }) => [styles.headerAction, !advanced && styles.simpleHeaderAction, pressed && styles.pressed]}><Text numberOfLines={1} maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.headerActionText}>{advanced ? t('editor.done') : t('editor.export')}</Text></Pressable>
        </View>
        {!advanced && sync.phoneOnly ? <View testID="editor-save-state" style={styles.simpleSaveRow}>{saveButton}</View> : null}
        {problem ? <EditorProblemBar key={placement} message={problem} note={problem === noted} onClose={() => setProblem(null)} /> : null}
        {fileImport.status !== 'idle' ? <View testID="editor-files-recovery" style={styles.workflowCard}>
            <StatusText variant="inherit" accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.body}>{t(fileImport.status === 'waiting' ? 'files.preparing' : 'editor.filesUnavailable')}</StatusText>
            {fileImport.status === 'unavailable' && fileImport.asset ? <View style={styles.simpleActions}>
                <Action label={t('editor.retryNow')} onPress={() => void prepareFilesAsset(fileImport.asset!, fileImport.swap ?? null)} />
                <Action label={t('editor.files')} onPress={() => void pickFiles(fileImport.swap ?? null)} />
            </View> : null}
        </View> : null}
        {advanced ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.commandStrip} contentContainerStyle={styles.commandContent}>
            <Command icon="undo" label={t('editor.undo')} disabled={!history.canUndo} onPress={() => travel('undo')} />
            <Command icon="redo" label={t('editor.redo')} disabled={!history.canRedo} onPress={() => travel('redo')} />
            <View style={styles.commandDivider} />
            <Command icon="selectMany" label={t('editor.selectmultiple')} selected={multiSelect} onPress={toggleMultiSelect} />
            <Command icon="duplicate" label={t('editor.duplicate')} disabled={!selection} onPress={duplicateSelection} />
            <Command icon="scissors" label={t('editor.split')} disabled={!selection} onPress={splitSelection} />
            <Command icon="copy" label={t('editor.copy')} disabled={!selection} onPress={() => setClipboard(copySelections(timeline, selections.length ? selections : selection ? [selection] : []))}
                />
            <Command icon="paste" label={t('editor.pasteatplayhead')} disabled={!clipboard} onPress={paste} />
            <Command icon="trash" label={t('editor.delete')} danger disabled={!selection} onPress={removeSelection} />
            <Command icon="link" label={t('editor.group')} disabled={selections.length < 2} onPress={() => setGrouped(true)} />
            <Command icon="unlink" label={t('editor.ungroup')} disabled={!selectedGroup} onPress={() => setGrouped(false)} />
            <View style={styles.commandDivider} />
            <Command icon="video" label={t('editor.addvideotrack')} onPress={() => addTimelineTrack('video')} />
            <Command icon="audio" label={t('editor.addaudiotrack')} onPress={() => addTimelineTrack('audio')} />
            <Command icon="textT" label={t('editor.addtexttrack')} onPress={() => addTimelineTrack('text')} />
            <Command icon="minusCircle" label={t('editor.removeemptytrack')} disabled={!trackActions.emptyCount} onPress={trackActions.removeEmptyTracks} />
            <Command icon="flag" label={t('editor.addmarker')} onPress={addTimelineMarker} />
            <Command icon="textSize" label={t('editor.addtext')} onPress={addText} />
            <View style={styles.commandDivider} />
            <Command icon="export" label={t('editor.export')} onPress={openExport} />
            <Command icon="coins" label={t('editor.credits')} onPress={() => void openWorkflow('/credits')} />
            <View style={styles.commandDivider} />
            <Command icon="layout" label={t('editorSimple.simpleView')} onPress={() => setAdvanced(false)} />
        </ScrollView> : null}
        {advanced ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.optionStrip} contentContainerStyle={styles.optionContent}>
            <Choice label={t('editor.snap')} selected={snap} onPress={() => setSnap((value) => !value)} compact />
            <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.optionLabel}>{t('editor.ripple')}</Text>
            {(['none', 'lane', 'all'] as const).map((value) => <Choice key={value} label={value === 'none' ? t('editor.off') : value === 'lane' ? t('editor.selectedtrack') :
                t('editor.alltracks')} selected={ripple === value} onPress={() => setRipple(value)} compact />)}
            <View style={styles.optionSpacer} />
            <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.optionLabel}>{t('editor.zoom')}</Text>
            <Action label={t('editorCore.zoomOut')} disabled={zoom <= PPF_MIN} onPress={() => setZoom(value => Math.max(PPF_MIN, value / 2))} compact />
            <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.zoomValue}>{t('editorCore.zoomValue', { value1: formatNumber(zoom, 2) })}</Text>
            <Action label={t('editorCore.zoomIn')} disabled={zoom >= PPF_MAX} onPress={() => setZoom(value => Math.min(PPF_MAX, value * 2))} compact />
            <Action label={t('editorCore.fit')} onPress={() => setZoom(fitPpf(viewport, total))} compact />
        </ScrollView> : null}
        <View testID="editor-workspace" ref={workspaceRef} onLayout={onWorkspaceLayout} style={[styles.editorWorkspace, advanced && budget.wideShort && styles.editorWorkspaceWide]}>
        <View style={[styles.previewArea, !advanced && styles.simplePreviewArea, !advanced && !panelOpen && styles.simpleFill, advanced && budget.wideShort && styles.previewAreaWide]}>
            {bestCut.result ? <Action label={t('bestCut.result')} onPress={bestCut.review} /> : null}
            {bestCut.refund && bestCut.refund > 0 ? <Text style={styles.optionLabel}>{bestCut.refund === 1 ? t('bestCut.oneRefund') : t('bestCut.refunded', { n: bestCut.refund })}</Text> : null}
            {advanced && budget.showPreviewHeading ? <View style={styles.previewHeading}>
                <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.eyebrow}>{t('editor.pREVIEW')}</Text>
                <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.previewMeta}>{clipCount ? plural('editor.clipsOnTimelineCount', clipCount) : t('editor.emptysequence')}</Text>
            </View> : null}
            {safeGuideSize.height > safeGuideSize.width && (advanced || !panelOpen) ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.safeAreaStrip} contentContainerStyle={[styles.safeAreaControls, !advanced && styles.simpleSafeAreaControls]}>
                <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.optionLabel}>{t('editor.safeArea')}</Text>
                {SAFE_AREA_GUIDES.map(guide => <Choice key={guide.id} label={t(guide.labelKey.replace('app.editor.safeArea.', 'editor.safeArea.'))} selected={safeAreaGuideId === guide.id}
                    onPress={() => setSafeAreaGuideId(guide.id)} compact />)}
            </ScrollView> : null}
            {safeGuideFrame && (advanced || !panelOpen) ? <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.safeAreaHelp}>{t('editor.safeArea.help')}</Text> : null}
            <View testID="editor-preview-frame" onLayout={onPictureLayout} style={[styles.previewFrame, advanced || panelOpen ? { height: previewHeight } : [styles.simpleFill, styles.simplePreviewFrame, sync.phoneOnly && styles.simplePreviewBelowSave]]}>
                <FittedCanvas roomStyle={styles.canvasRoom} style={styles.canvas} ratio={previewTurned ? safeGuideSize.height / safeGuideSize.width : safeGuideSize.width / safeGuideSize.height}>
                    <View style={previewTurned ? styles.previewTurned : styles.previewUpright}>
                    <PlaybackPreview frameStore={frameStore} timeline={timeline} api={api} playing={playing && !previewFullscreen} localMediaUris={localMediaUris} fontReady={fontActions.has}
                        surfaceActive={!previewFullscreen && !aiEditOpen} onTextPending={inlineTextPending} onTextTimeout={pauseForTextTimeout} staticPreview preloadSound
                        nativeIdentity={{ account: getCacheUser() ?? '', project: projectId, beginTask }}
                        compositionFrame={safeGuideFrame === null}
                        motionHandle={(advanced || panelOpen) && tool === 'motion' ? { selection, actions: motionActions } : undefined} />
                    <EditorSafeAreaOverlay id={safeAreaGuideId} width={safeGuideSize.width} height={safeGuideSize.height} />
                    </View>
                </FittedCanvas>
                {!advanced && !panelOpen ? <View testID="editor-preview-quick-actions" style={[styles.previewQuickActions, sync.phoneOnly && styles.previewQuickSnug]}>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${t('editor.rotation')} +90°`} accessibilityState={{ disabled: selection?.track !== 'video' || !selected }} hitSlop={4}
                        disabled={selection?.track !== 'video' || !selected} onPress={() => motionActions.transform('rotation', (((selected as Clip)?.transform?.rotation ?? 0) + 90) % 360)}
                        style={({ pressed }) => [styles.previewQuickButton, (selection?.track !== 'video' || !selected) && styles.disabled, pressed && styles.pressed]}><Icon name="seekForward" size={24} tint={styles.previewQuickIcon.color} /></Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('editorCore.fit')} accessibilityState={{ disabled: selection?.track !== 'video' || !selected }} hitSlop={4}
                        disabled={selection?.track !== 'video' || !selected} onPress={() => motionActions.transform('scale', 1)}
                        style={({ pressed }) => [styles.previewQuickButton, (selection?.track !== 'video' || !selected) && styles.disabled, pressed && styles.pressed]}><Icon name="expand" size={24} tint={styles.previewQuickIcon.color} /></Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={`${t('editor.shape')} · 9:16`} accessibilityState={{ selected: canvas.aspect_ratio === '9:16' }} hitSlop={4}
                        onPress={() => updateCanvas({ aspect_ratio: '9:16' })} style={({ pressed }) => [styles.previewQuickButton, canvas.aspect_ratio === '9:16' && styles.previewQuickSelected, pressed && styles.pressed]}><Icon name="phone" size={24} tint={styles.previewQuickIcon.color} /></Pressable>
                </View> : null}
            </View>
            {!advanced && !panelOpen ? <EditorShapeRow canvas={canvas} timeline={timeline} open={shapeOpen} onOpen={setShapeOpen} onCanvas={updateCanvas} onSettings={() => setCanvasVisible(true)} /> : null}
            <PlaybackTransport focusPlay={bestCut.focusPlay} frameStore={frameStore} total={total} fps={timeline.fps} playing={playing} simple={!advanced} canUndo={history.canUndo} canRedo={history.canRedo}
                onUndo={() => travel('undo')} onRedo={() => travel('redo')} onSeek={setFrame} onPlaying={setPlaying} />
        </View>
        <View testID="editor-timeline-section" style={[styles.timelineSection, !advanced && styles.simpleTimelineSection, advanced && (budget.wideShort ? styles.timelineSectionWide
            : { flexShrink: 1, flexGrow: 0, maxHeight: budget.timelineMax, minHeight: Math.min(budget.timelineMax, 119) })]}>
            <View style={[styles.timelineHeading, !advanced && styles.simpleTimelineHeading]}>
                <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.eyebrow}>{t('editor.tIMELINE')}</Text>
                {advanced ? <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.timelineHelp}>{multiSelect ? t('editor.selectedtapclipstoadd', { value1: selections.length }) : selection
                    ? t('editor.tapacommandtoeditselection') : t('editor.tapacliptoselect')}</Text> : <View style={styles.simpleTimelineTools}>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('editorCore.zoomOut')} accessibilityState={{ disabled: zoom <= PPF_MIN }} disabled={zoom <= PPF_MIN}
                        onPress={() => setZoom(value => Math.max(PPF_MIN, value / 2))} style={({ pressed }) => [styles.timelineQuickButton, zoom <= PPF_MIN && styles.disabled, pressed && styles.pressed]}><Text style={styles.timelineQuickIcon}>−</Text></Pressable>
                    <EditorZoomSlider value={zoom} min={PPF_MIN} max={PPF_MAX} onChange={setZoom} />
                    <Pressable accessibilityRole="button" accessibilityLabel={t('editorCore.zoomIn')} accessibilityState={{ disabled: zoom >= PPF_MAX }} disabled={zoom >= PPF_MAX}
                        onPress={() => setZoom(value => Math.min(PPF_MAX, value * 2))} style={({ pressed }) => [styles.timelineQuickButton, zoom >= PPF_MAX && styles.disabled, pressed && styles.pressed]}><Text style={styles.timelineQuickIcon}>+</Text></Pressable>
                </View>}
            </View>
            {advanced ? <ScrollView {...rows.props} testID="editor-timeline-scroll" nestedScrollEnabled scrollEnabled={!timelineTouch} style={{ maxHeight: budget.timelineScrollMax }}
                showsVerticalScrollIndicator>
                <PlaybackTimeline unseen={unseen} waveforms={timelineWaveforms} clipThumb={clipThumb} clipStrip={clipStrip} rowsScroll={rows.rowsScroll} onGestureActive={onTimelineTouch} timeline={timeline} selections={selections} ppf={zoom} total={total} frameStore={frameStore}
                    playing={playing} snap={snap} ripple={advanced ? ripple : 'lane'} analysisMarks={tool === 'scenes' ? sceneMarks : []}
                    clipRanges={tool === 'clips' ? clipRows.map(row => ({ id: row.id, startFrame: row.startFrame, endFrame: row.endFrame, rank: row.rank, selected: row.ticked })) : []}
                    onTrackPress={trackActions.pressTrack} onToggleTrackMute={toggleTrackMute} onAddToTrack={addFromTimeline} onViewport={setViewport} onSeek={value => { setPlaying(false);
                    setFrame(value); }} onSelect={selectClip} onApply={applyTimeline} />
            </ScrollView> : <ScrollView {...rows.props} testID="editor-timeline-tracks" nestedScrollEnabled scrollEnabled={!timelineTouch} style={styles.simpleTracks} showsVerticalScrollIndicator>
                <PlaybackTimeline unseen={unseen} waveforms={timelineWaveforms} clipThumb={clipThumb} clipStrip={clipStrip}
                rowsScroll={rows.rowsScroll} onGestureActive={onTimelineTouch} timeline={timeline} selections={selections} ppf={zoom} total={total}
                frameStore={frameStore} playing={playing} snap={snap} ripple={advanced ? ripple : 'lane'} analysisMarks={tool === 'scenes' ? sceneMarks : []}
                centred onNewLayer={() => { setTargetTrackId(null); addTimelineTrack('video'); }} clipRanges={tool === 'clips' ? clipRows.map(row => ({ id: row.id, startFrame: row.startFrame, endFrame: row.endFrame, rank: row.rank, selected: row.ticked })) : []}
                onTrackPress={trackActions.pressTrack} onToggleTrackMute={toggleTrackMute} onAddToTrack={addFromTimeline} onViewport={setViewport} onSeek={value => {
                setPlaying(false); setFrame(value); }} onSelect={selectClip} onApply={applyTimeline} />
            </ScrollView>}
        </View>
        {advanced || panelOpen ? <EditorToolSheet inline={advanced} wide={advanced && budget.wideShort} minHeight={budget.wideShort ? undefined : budget.panelMin} bottom={sheetBottom} height={sheetHeight}
            rail={advanced ? <ToolRail tool={tool} setTool={setTool} /> : undefined}>
        {!advanced && panelOpen ? <EditorPanelHeader title={panelTitle(tool)} onClose={() => setPanelOpen(false)} /> : null}
        <PanelNamed.Provider value={!advanced}>
        <KeyboardFormScrollView testID="editor-tool-panel" style={styles.inspector} contentContainerStyle={styles.inspectorContent}>
            {selectedMedia?.kind === 'video' && (tool === 'media' || tool === 'generate') ? <Seedance25EditorActions key={selectedMedia.id} uri={localMediaUris[selectedMedia.id]} assetId={selectedMedia.id.startsWith('j-') ? selectedMedia.id.slice(2) : undefined} /> : null}
            {tool === 'canvas' ? <AdjustPanel {...panelProps} /> : null}
            {tool === 'media' ? <MediaPanel {...panelProps} /> : null}
            {tool === 'layers' ? <LayersPanel {...panelProps} /> : null}
            {tool === 'audio' ? <AudioPanel {...panelProps} /> : null}
            {tool === 'generate' ? <EditorGeneratePanel rows={returns.rows} note={returns.note} onOpen={() => openGenerate('video')} onAdd={id => void returns.addAtPlayhead(id,
                clampFrame(frameStore.get()))} onDismiss={id => void returns.dismiss(id)} /> : null}
            {tool === 'text' ? <TextPanel {...panelProps} /> : null}
            {tool === 'captions' ? <CaptionsPanel {...panelProps} /> : null}
            {tool === 'transcript' ? <TranscriptPanel {...panelProps} /> : null}
            {tool === 'scenes' ? <ScenesPanel availability={scenes.availability} blocker={sceneBlocker} status={scenes.status} progress={scenes.progress} rows={sceneRows} error={sceneError}
                onDetect={() => { if (clipRunning) return; setPlaying(false); setSceneAnnouncement(null); void scenes.detect(); }} onCancel={scenes.cancel} onToggle={scenes.toggle}
                onPreview={frame => { setPlaying(false); setFrame(frame); }} onApply={applySceneCuts} /> : null}
            {tool === 'clips' ? <ClipFinderPanel availability={clips.availability} blocker={clipBlocker} status={clips.status} progress={clips.progress} fps={timeline.fps}
                rows={clipRows} error={clipError} hadAudio={clips.hadAudio} previewingId={clipPreview?.id}
                onFind={() => { if (sceneRunning) return; setPlaying(false); setClipPreview(null); setClipAnnouncement(null); void clips.find(); }} onCancel={clips.cancel} onToggle={clips.toggle}
                onPreview={previewClip} onApply={applyFoundClips} /> : null}
            {tool === 'effects' ? <EffectsPanel {...panelProps} /> : null}
            {tool === 'transitions' ? <TransitionsPanel {...panelProps} /> : null}
            {tool === 'filters' ? <FiltersPanel {...panelProps} /> : null}
            {tool === 'motion' ? <MotionPanel {...panelProps} /> : null}{tool === 'mask' ? <MaskPanel {...panelProps} /> : null}
            {tool === 'animation' ? <AnimationPanel {...panelProps} /> : null}
            {tool === 'brand' ? <WorkflowPanel {...brandProps} /> : null}
            {tool === 'markers' ? <MarkersPanel {...panelProps} /> : null}
            {tool === 'adjust' ? <AdjustPanel {...panelProps} /> : null}
            {tool === 'speed' ? <SpeedSection timeline={timeline} selection={selection} actions={panelProps.speedActions} /> : null}
        </KeyboardFormScrollView>
        </PanelNamed.Provider>
        </EditorToolSheet> : null}
        </View>
        {firstOpen.shown === 'tour' ? <EditorTour onDone={firstOpen.finishTour} /> : null}
        {advanced ? null : <SimpleEditorBar active={simpleDockTab} trayOpen={!!simpleTrayRows} onOpen={openSimpleEditorTool} />}
        {advanced || !simpleTrayRows ? null : <SimpleEditorTray rows={simpleTrayRows} />}
        {coverRestoreFrame !== null ? <EditorCoverSheet initial={document.cover ?? { frame: coverRestoreFrame, text: '', text_color: '#FFFFFF' }} frameStore={frameStore} total={total}
            timeline={timeline} aspectRatio={safeGuideSize.width / safeGuideSize.height} api={api} localMediaUris={localMediaUris} fontReady={fontActions.has}
            onFrame={value => { setPlaying(false); setFrame(value); }} onCancel={closeCover} onSave={saveCover} /> : null}
        <Modal visible={previewFullscreen} animationType={modalAnimationType(reducedMotion, 'fade')} presentationStyle="fullScreen" onRequestClose={() => setPreviewFullscreen(false)}>
            <View style={[styles.fullscreenPreview, { paddingTop: topInset, paddingBottom: insets?.bottom ?? 0 }]}>
                <Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.closeFullscreenPreview')} onPress={() => setPreviewFullscreen(false)} style={styles.fullscreenClose}><Icon name="close" size={28} tint={styles.headerButtonIcon.color} /></Pressable>
                <FittedCanvas roomStyle={styles.fullscreenRoom} style={styles.fullscreenCanvas} ratio={safeGuideSize.width / safeGuideSize.height}>
                    {previewFullscreen ? <PlaybackPreview frameStore={frameStore} timeline={timeline} api={api} playing={playing} localMediaUris={localMediaUris} fontReady={fontActions.has}
                        surfaceActive={previewFullscreen} onTextPending={fullscreenTextPending} onTextTimeout={pauseForTextTimeout} staticPreview preloadSound
                        nativeIdentity={{ account: getCacheUser() ?? '', project: projectId, beginTask }} compositionFrame={safeGuideFrame === null} /> : null}
                    <EditorSafeAreaOverlay id={safeAreaGuideId} width={safeGuideSize.width} height={safeGuideSize.height} />
                </FittedCanvas>
                <PlaybackTransport focusPlay={bestCut.focusPlay} frameStore={frameStore} total={total} fps={timeline.fps} playing={playing} simple canUndo={history.canUndo} canRedo={history.canRedo}
                    onUndo={() => travel('undo')} onRedo={() => travel('redo')} onSeek={setFrame} onPlaying={setPlaying} />
            </View>
        </Modal>
        {bestCut.sheet}
        {speechMode && speechQuote ? <EditorSpeechCutSheet api={api} quote={speechQuote} mode={speechMode} snapshot={() => ({ timeline: timelineOf(currentDocument()?.timeline), freshness:
            editFreshness(), selection })}
            apply={(next, expected) => { if (!isReady()) return { status: 'not-live' };
                if (!sameRevision(expected, editFreshness())) return { status: 'stale' };
                const result = commitTimeline(next); if (result.status !== 'accepted') return result;
                setAiAnnouncement(t('editorSpeech.applied')); return result; }}
            onClose={() => setSpeechMode(null)} onUnavailable={() => { setSpeechMode(null); setSpeechQuote(null); }} /> : null}
        {(aiEditOpen || retained) && aiQuote ? <EditorAiEditSheet hidden={!aiEditOpen} selection={selection?.track === 'video' || selection?.track === 'audio'
            ? {kind:selection.track,id:selection.id} : undefined} api={api} quote={aiQuote} fontReady={fontActions.has} snapshot={() => {
            const current = currentDocument();
            return { timeline: timelineOf(current?.timeline), canvas: canvasOf(current?.canvas), freshness: editFreshness() };
        }}
            apply={(next, expected) => { if (!isReady()) return { status: 'not-live' };
                if (!sameRevision(expected, editFreshness())) return { status: 'stale' };
                const result = commitTimeline(next); if (result.status !== 'accepted') return result;
                setAiAnnouncement(t('editorAi.applied')); return result; }}
            onClose={(keep = false) => { setRetained(keep); setAiEditOpen(false); }} onUnavailable={() => { setAiEditOpen(false); setAiQuote(null); }} /> : null}
        {sheet === 'ai' ? <SimpleEditorSheet title={t('editorSimple.aiTitle')} rows={aiRows} describe onDescribe={(id, prompt) => {
            if (id === 'make-clip' || id === 'make-audio') { showPanel('generate'); openGenerate(id === 'make-clip' ? 'video' : 'audio', prompt); }
            else aiRows.find(row => row.id === id)?.onPress();
        }} onClose={() => setSheet(null)} /> : null}
        {addTo ? <SimpleEditorSheet title={t('editorSimple.addTitle')} rows={addToRows} onClose={() => { setAddTo(null); setTargetTrackId(null); }} /> : null}
        {sheet === 'more' ? <SimpleEditorSheet title={t('editorSimple.moreTitle')} rows={moreRows} onClose={() => setSheet(null)} /> : null}
        {generate ? <MakePanel visible={generate.visible && ready} initialKind={generate.kind} initialPrompt={generate.prompt} onClose={() => setGenerate(value => value && { ...value, visible:
            false })} resultNote={t('editorAi.note', { time: timecode(generate.frame, timeline.fps) })} onJobStarted={(id, model) => {
            const kind = kindOf(model.modality); if (!kind || generate.owner !== getCacheUser()) return;
            void addPending(projectId, { jobId: id, kind, frame: generate.frame, name: model.name, createdAt: Date.now() }).then(() => { if (mounted.current && liveProject.current === projectId
                && generate.owner === getCacheUser() && currentDocument()?.project_id === projectId) void returns.refresh(); });
        }} /> : null}
        {stemChoice ? <EditorStemSheet api={api} {...stemChoice} ready={ready} beginImport={beginImport} onAdd={addMediaToTimeline} onClose={() => { setStemChoice(null); setTargetTrackId(null); }} /> : null}
        {voiceoverAt !== null ? <VoiceoverSheet key={projectId} projectId={projectId} startFrame={voiceoverAt} fps={timeline.fps} ready={ready} beginImport={beginImport}
            preparePicked={preparePicked} insert={placeVoiceover} onAdded={onVoiceoverAdded} onClose={() => { setVoiceoverAt(null); setTargetTrackId(null); }} /> : null}
        <AssetPackLibrarySheet key={`asset-pack-${projectId}`} visible={assetPackAt !== null && ready} playhead={timecode(assetPackAt ?? 0, timeline.fps)} onClose={() => { setAssetPackAt(null); setTargetTrackId(null); }} onAdd={addPackAsset} />
        <EditorSaveSheets sync={sync} held={firstOpen.shown !== 'save'} /><EditorVersionsSheet sync={sync} api={api} projectId={projectId} />
        {libraryKind ? <LibraryChooser editorSheet api={api} kind={libraryKind} onClose={() => { setLibraryKind(null); setTargetTrackId(null); setSwapTarget(null); }} onPick={(choice) => importLibrary(choice, libraryFileKind(libraryKind))} /> : null}
        <Modal visible={renameOpen} transparent animationType={modalAnimationType(reducedMotion, 'fade')} onRequestClose={() => { if (!renameBusy) setRenameOpen(false); }} accessibilityViewIsModal>
            <View style={styles.noticeBackdrop}><View style={styles.renameCard}>
                <Text accessibilityRole="header" style={styles.noticeTitle}>{t('projects.rename')}</Text>
                <TextInput autoFocus accessibilityLabel={t('projects.projectname')} value={renameDraft} maxLength={120} returnKeyType="done" submitBehavior="submit"
                    editable={!renameBusy} onChangeText={setRenameDraft} onSubmitEditing={() => void saveRename()} style={styles.input} />
                <View style={styles.renameActions}>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('projects.cancel')} disabled={renameBusy} onPress={() => setRenameOpen(false)} style={[styles.renameSecondary, touchTarget, renameBusy && styles.disabled]}>
                        <Text style={styles.actionText}>{t('projects.cancel')}</Text>
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('projects.save')} accessibilityState={{ disabled: renameBusy || !cleanProjectName(renameDraft) }}
                        disabled={renameBusy || !cleanProjectName(renameDraft)} onPress={() => void saveRename()} style={[styles.primary, styles.renamePrimary, touchTarget, (renameBusy || !cleanProjectName(renameDraft)) && styles.disabled]}>
                        <Text style={styles.primaryText}>{t('projects.save')}</Text>
                    </Pressable>
                </View>
            </View></View>
        </Modal>
        {/* Required privacy acknowledgement: escape must not imply consent. */}
        <Modal visible={firstOpen.shown === 'privacy'} transparent animationType={modalAnimationType(reducedMotion, 'fade')} onRequestClose={acknowledgePrivacy} accessibilityViewIsModal><View style={styles.noticeBackdrop}><View
            style={styles.noticeCard}><Text accessibilityRole="header" style={styles.noticeTitle}>{t('editor.privacyTitle')}</Text><Text
            style={styles.body}>{t('editor.privacySummary')}</Text><Pressable accessibilityRole="button" accessibilityLabel={t('editor.privacyConfirm')} style={[styles.primary, touchTarget]}
            onPress={acknowledgePrivacy}><Text style={styles.primaryText}>{t('editor.privacyConfirm')}</Text></Pressable></View></View></Modal>
    </View>;
}
