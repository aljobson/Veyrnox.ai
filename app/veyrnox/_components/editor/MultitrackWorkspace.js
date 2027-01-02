'use client';
import { helperCopy } from '../../../../lib/i18n/helperCopy.mjs';
import { HelperNotice } from '../../../../components/HelperNotice.jsx';
import { useI18n } from '../../../../components/I18nProvider';
import { tOr, pluralKey } from '../../../../lib/i18n/translate.mjs';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { saveDeviceLibrary, loadDeviceLibrary } from '../../_lib/deviceLibrary.mjs';
import { librarySourceFromId } from '../../_lib/editorLibraryCollection.mjs';
import { loadLibraryBlob } from '../../_lib/editorLibrary.mjs';
import { gatewayFetch } from '../../_lib/gateway';
import { CommandIcon } from './CommandIcon';
import { EditorToolRail } from './EditorToolRail';
import { EditorHelperHost } from './EditorHelperLauncher';
import { OriginalAudioPanel } from './OriginalAudioPanel';
import { restoreOriginalAudio } from '../../_lib/editorOriginalAudio.mjs';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { selectionMembers, linkedSelection, copySelection, pasteSelection, groupSelection, deleteSelection, moveSelection, reorderSequenceTrack, pasteFrame } from '../../_lib/editorSelection.mjs';
import { newAudioOverlap, rippleReachedOtherTracks } from '../../_lib/editorEditNotices.mjs';
import { restoreTimelineMedia } from '../../_lib/editorRestoreMedia.mjs';
import { mediaToRelink } from '../../_lib/editorProject.mjs';
import { loadProjectAssetBlob } from '../../_lib/editorProjectAssets.mjs';
import { loadEditorLibraryItem } from '../../_lib/editorLibraryCollection.mjs';
import { Button } from '../Button';
import { GuidanceCard } from './GuidanceCard';
import { timelineGuidance } from '../../_lib/editorGuidance.mjs';
import { Logo } from '../Logo';
import { Modal } from '../Modal';
import { ProjectBar } from './ProjectBar';
import { KeepMountedPanel } from './KeepMountedPanel';
import { EditorIntentBox } from './EditorIntentBox';
import { EditorEmptyState } from './EditorEmptyState';
import { GenerationPanel } from './GenerationPanel';
import { AdvancedMediaBin } from './AdvancedMediaBin';
import { matchLocalFile } from '../../_lib/editorProject.mjs';
import { ExportPanel } from './ExportPanel';
import { ProInterchangeControls } from './ProInterchangeControls';
import { ServerRenderPanel } from './ServerRenderPanel';
import { CatalogPanel } from './CatalogPanel';
import { CaptionPanel } from './CaptionPanel';
import { FilterPanel } from './FilterPanel';
import { TranscriptPanel } from './TranscriptPanel';
import { ScenesPanel } from './ScenesPanel';
import { Seedance25EditorActions } from '../Seedance25Actions';
import { ClipFinderPanel } from './ClipFinderPanel';
import { AgentPanel } from './AgentPanel';
import { AnimationCatalogPanel } from './AnimationCatalogPanel';
import { TextStyleCatalog } from './TextStyleCatalog';
import { getStoredUserId,onSessionChange } from '../../../lib/authClient';
import { BrandKitPanel } from './BrandKitPanel';
import { ReviewPanel } from './ReviewPanel';
import { useEditorSharedEnabled } from './SharedToolsFlag';
import { SmartPictureControls } from './SmartPictureControls';
import { AssetPackPanel } from './AssetPackPanel';
import { MotionProcessingControls } from './MotionProcessingControls';
import {PersonProcessingControls} from './PersonProcessingControls';
import {useLocalMediaBlob} from './useLocalMediaBlob';
import {CustomFontPanel} from './CustomFontPanel';
import {useEditorCompletionFlags} from './CompletionFlags';
import {createFontRegistry,missingCustomFont} from '../../_lib/editorCustomFonts.mjs';
import { WorkspaceLayout,WORKSPACE_LAYOUT,workspaceColumns } from './WorkspaceLayout';
import { createPreviewProxy,proxyCacheProblem } from '../../_lib/editorProxy.mjs';
import { AudioProcessingControls } from './AudioProcessingControls';
import { VoiceoverRecorder } from './VoiceoverRecorder';
import { AudioEffectsControls } from './AudioEffectsControls';
import { AUDIO_DEFAULTS } from '../../_lib/editorAudioSettings.mjs';
import { parameterKeyframe } from '../../_lib/editorAnimation.mjs';
import { BackgroundControls } from './BackgroundControls';
import { SpeedControls } from './SpeedControls'; import { useSpeedFilm } from './useSpeedFilm';
import { VisualControls, SoundControls, TextControls, NumberControl } from './EditorControls';
import { CanvasHandles } from './CanvasHandles';
import { SafeAreaOverlay } from './SafeAreaOverlay';
import { SAFE_AREA_GUIDES } from '../../_lib/editorSafeAreas.mjs';
import { TrackTimeline } from './TrackTimeline';
import { EditorTransport } from './EditorTransport';
import { ShortcutGuide } from './ShortcutGuide';
import { emptySequence, upgradeSequence, sequenceEnd, SEQUENCE_MAX, addSequenceMedia, addSequenceClip, addSequenceTrack, removeSequenceTrack, updateSequenceTrack, addSequenceMarker, updateSequenceMarker, removeSequenceMarker, moveSequence, trimSequence, splitSequenceClip, updateSequenceClip, replaceSequenceClipMedia, trackFor, removeSequenceMedia, setSequenceRate, setSequenceSpeedCurve, reverseSequenceClip, insertSequenceFreeze, extractSequenceAudio, updateMediaDetails } from '../../_lib/editorSequence.mjs';
import { validateSequenceDiagnostic as validateSequence } from '../../_lib/editorSequenceValidation.mjs';
import { createHistory, commitHistory, undoHistory, redoHistory, retainedMedia } from '../../_lib/editorHistory.mjs';
import { checkLocalFile, editorJobHandoffFromUrl, probeMedia, checkProbe, mediaFromProbe, libraryMediaId, localMediaId } from '../../_lib/editorMedia.mjs';
import { createPreviewer } from '../../_lib/editorPreview.mjs'; import { addTitle } from '../../_lib/editorTitleLayer.mjs';
import { createAudioPlayer } from '../../_lib/editorPlayback.mjs';
import { timelineSize } from '../../_lib/editorRender.mjs';
import { customCanvasParts, formatCustomCanvasAspect } from '../../_lib/editorCanvasFormat.mjs';
import { exportBlocker, exportTimeline, exportFileName } from '../../_lib/editorExport.mjs';
import { exportWithEncoderFallback } from '../../_lib/editorExportEncoder.mjs';
import { fitTimelineZoom, stepTimelineZoom, autoFitZoom } from '../../_lib/editorTransport.mjs';
import { editorDraftScope, editorHasWork, readEditorDraft, removeEditorDraft, writeEditorDraft } from '../../_lib/editorDraft.mjs';
import { behindSubjectCandidates } from '../../_lib/editorBehindSubject.mjs';
// Closed UI option sets: IDs are persisted; only labels are translated.
const ASPECTS = ['source', '16:9', '9:16', '1:1', '4:5'];
const MOBILE_STAGES = [{ id: 'media', key: 'app.publish.composer.media' }, { id: 'preview', key: 'app.editor.workspace.preview' }, { id: 'timeline', key: 'app.editor.workspace.timeline' }, { id: 'inspector', key: 'app.editor.workspace.adjust' }];
const field = 'w-full rounded-lg border border-vx-border bg-vx-base p-2 text-sm';
const EDITOR_PALETTE={
    '--vx-base':'13 14 18','--vx-panel':'23 24 29','--vx-border':'47 49 57','--vx-border-boost':'74 77 88','--vx-field':'108 111 124',
    '--vx-fg':'244 245 247','--vx-fg-body':'211 213 220','--vx-fg-muted':'160 163 174','--vx-fg-faint':'132 135 146','--vx-accent':'62 230 196','--vx-accent-hover':'111 242 216','--vx-accent-ink':'6 35 31',
    '--vx-money':'228 169 60','--vx-money-ink':'35 23 3','--vx-danger':'255 92 71','--vx-danger-ink':'40 6 2','--vx-warn':'139 167 255'
};
export function MultitrackWorkspace({ onCredits, idlePanel }) {
    const { t, locale } = useI18n();
    const number = value => locale === 'en' ? value : Number(value).toLocaleString(localeTag(locale));
    const {organization,localInference,scenes,clipper,agent,proInterchange,serverRender}=useEditorCompletionFlags(),[scenePreview,setScenePreview]=useState([]),fontRegistry=useRef(null);
    const sharedTools=useEditorSharedEnabled(),[projectContext,setProjectContext]=useState(null);
    const serverUploadCache = useRef(new Map());
    const [serverRenderState, setServerRenderState] = useState(null), [serverRenderBalance, setServerRenderBalance] = useState(null);
    const [fitScreen,setFitScreen]=useState(true);
    const [layout,setLayout]=useState({...WORKSPACE_LAYOUT});
    const [proxies,setProxies]=useState(()=>new Map()),[proxyJob,setProxyJob]=useState(null),[previewStatus,setPreviewStatus]=useState({sources:[]}),proxyGeneration=useRef(0),sourceGeneration=useRef(0),privateSession=useRef(false);
    const [history, setHistory] = useState(() => createHistory(emptySequence())), ref = useRef(history);
    const tl = history.now, total = sequenceEnd(tl), blobs = useRef(new Map()), canvas = useRef(null), preview = useRef(null), player = useRef(null), abort = useRef(null), alive = useRef(true), request = useRef(0);
    const [frame, setFrame] = useState(0), [selected, setSelected] = useState(null), [selection, setSelection] = useState([]), [clipboard, setClipboard] = useState(null), [playing, setPlaying] = useState(false), [preparing, setPreparing] = useState(false), [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false), [exporting, setExporting] = useState(false), [progress, setProgress] = useState(0), [exportPreview, setExportPreview] = useState(null), [exportError, setExportError] = useState(''), [result, setResult] = useState(null), [tick, setTick] = useState(0), [loaded, setLoaded] = useState([]);
    const [draftCandidate,setDraftCandidate]=useState(undefined),[draftStatus,setDraftStatus]=useState('');
    const draftIdentity=useRef(null),draftTimer=useRef(null);
    const [ppf, setPpf] = useState(2), [timelineViewport,setTimelineViewport]=useState(800),[shortcuts,setShortcuts]=useState(false),[exportOpen,setExportOpen]=useState(false),[mobileStage,setMobileStage]=useState('preview'), [snap, setSnap] = useState(true), [ripple, setRipple] = useState('none'), [binWidth, setBinWidth] = useState(320), [panel, setPanel] = useState('Media'), [height, setHeight] = useState(720), [blocker, setBlocker] = useState(''), [exportName, setExportName] = useState('veyrnox-studio-edit');
    const [safeAreaGuideId, setSafeAreaGuideId] = useState('off');
    const initialCustomAspect = customCanvasParts(tl.aspect);
    const [customCanvasWidth, setCustomCanvasWidth] = useState(() => String(initialCustomAspect?.width ?? 4));
    const [customCanvasHeight, setCustomCanvasHeight] = useState(() => String(initialCustomAspect?.height ?? 5));
    const addMediaInput = useRef(null), jobHandoffStarted = useRef(false);
    // The tools share one scroll box, so a new tool must not inherit the last one's position. On a phone the tool list and the open tool
    // share one scrolling panel, so a newly chosen tool is brought into view instead of opening unseen below the list.
    const toolScroll = useRef(null), toolsOpened = useRef(false);
    useEffect(()=>{const box=toolScroll.current;if(!box)return;box.scrollTop=0;if(toolsOpened.current&&typeof matchMedia==='function'&&matchMedia('(max-width: 767px)').matches)box.scrollIntoView({block:'start'});toolsOpened.current=true;},[panel]);
    const selectPanel = useCallback(next => {
        if (next === panel) {
            const box = toolScroll.current;
            if (box) { box.scrollTop = 0; if (typeof matchMedia === 'function' && matchMedia('(max-width: 767px)').matches) box.scrollIntoView({ block: 'start' }); }
        }
        setPanel(next);
    }, [panel]);
    const [intentRequest, setIntentRequest] = useState(null), [moreTools, setMoreTools] = useState(false);
    const guidance = timelineGuidance(tl);
    const translatedGuidance = guidance && { ...guidance, title: tOr(t, `app.editor.workspace.guidance.${guidance.id}.title`, guidance.title), body: tOr(t, `app.editor.workspace.guidance.${guidance.id}.body`, guidance.body), action: t('app.editor.workspace.guidance.action') };
    const size = useMemo(() => timelineSize(tl, 720), [tl]), item = selected ? tl[selected.track]?.find(c => c.id === selected.id) : null;
    const selectedBlob=useLocalMediaBlob(blobs,item?.mediaId,loaded);
    useEffect(() => {
        const custom = customCanvasParts(tl.aspect);
        if (custom) { setCustomCanvasWidth(String(custom.width)); setCustomCanvasHeight(String(custom.height)); }
    }, [tl.aspect]);
    useEffect(()=>{fontRegistry.current=createFontRegistry();return()=>fontRegistry.current.clear();},[]);
    const pause = useCallback(() => { request.current++; player.current?.stop(); setPlaying(false); setPreparing(false); }, []);
    const replace = useCallback(next => { ref.current = next; setHistory(next); }, []);
    const apply = useCallback(operation => {
        if (abort.current) return null;
        const next = operation(ref.current.now); if (next?.error) { setNotice(next.error); return null; }
        const bad = validateSequence(next); if (bad) { setNotice(bad); return null; }
        pause(); setNotice(newAudioOverlap(ref.current.now, next) ? t('app.editor.workspace.audioOverlap') : ''); setResult(null); replace(commitHistory(ref.current, next)); return next;
    }, [pause, replace, t]), applySpeed = useSpeedFilm(apply);
    const load = useCallback(next => { sourceGeneration.current++;privateSession.current=Object.values(next.media).some(m=>m.assetSource || m.id.startsWith('j-') || librarySourceFromId(m.id));restoreOriginalAudio(next,blobs.current);setLoaded([...blobs.current.keys()]); abort.current?.abort();proxyGeneration.current++;setProxies(new Map());setPreviewStatus({sources:[]}); pause(); preview.current?.dispose(); preview.current = null; replace(createHistory(upgradeSequence(next))); setSelected(null); setSelection([]); setClipboard(null); setFrame(0); setResult(null); }, [pause, replace]);
    useEffect(()=>{
        let actor=getStoredUserId() || 'guest';const scope=editorDraftScope(window.location.href);
        const activateDraftIdentity=nextActor=>{actor=nextActor;draftIdentity.current={actor,scope};const saved=readEditorDraft(window.localStorage,actor,scope);setDraftCandidate(saved || null);setDraftStatus(saved?'recovery':'');};
        let active=true;queueMicrotask(()=>{if(active)activateDraftIdentity(actor);});
        const unsubscribe=onSessionChange(session=>{const next=session?.user?.id || 'guest';if(!active || next===actor)return;clearTimeout(draftTimer.current);activateDraftIdentity(next);});
        return()=>{active=false;clearTimeout(draftTimer.current);unsubscribe();};
    },[]);
    useEffect(()=>{
        if(draftCandidate!==null || !draftIdentity.current)return;
        let active=true;const report=value=>queueMicrotask(()=>{if(active)setDraftStatus(value);});
        clearTimeout(draftTimer.current);
        const {actor,scope}=draftIdentity.current;
        if(projectContext?.id && !projectContext.dirty && !projectContext.busy && !projectContext.error){removeEditorDraft(window.localStorage,actor,scope);report('project');return()=>{active=false;};}
        if(!editorHasWork(ref.current.now)){removeEditorDraft(window.localStorage,actor,scope);report('');return()=>{active=false;};}
        report('saving');
        draftTimer.current=setTimeout(()=>{
            try{writeEditorDraft(window.localStorage,actor,scope,ref.current.now);report('saved');}
            catch{report('failed');}
        },700);
        return()=>{active=false;clearTimeout(draftTimer.current);};
    },[history,draftCandidate,projectContext]);
    useEffect(()=>{
        const unsafe=draftStatus==='failed' || !!(projectContext?.dirty && (projectContext.busy || projectContext.error));
        if(!unsafe)return;
        const warn=event=>{event.preventDefault();event.returnValue='';};
        window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
    },[draftStatus,projectContext]);
    function recoverDraft(){
        if(!draftCandidate)return;
        load(draftCandidate.timeline);setDraftCandidate(null);setDraftStatus('recovered');
        void restoreDraftMedia(draftCandidate.timeline);
    }
    // The draft holds the timeline only. Fetch its files; anything unreachable stays listed as "Relink needed".
    async function restoreDraftMedia(timeline){
        const epoch=sourceGeneration.current,actor=getStoredUserId() || 'guest';
        const isCurrent=()=>alive.current && epoch===sourceGeneration.current && actor===(getStoredUserId() || 'guest');
        // Not "busy": the edit stays usable, as it already is with files still to relink.
        const fetching=t('app.editor.project.fetching');
        const need=mediaToRelink(timeline,new Set(blobs.current.keys()));
        if(need.library.length || need.assets.length)setNotice(fetching);
        const result=await restoreTimelineMedia(timeline,blobs.current,{isCurrent,
            loadLibrary:item=>loadEditorLibraryItem(gatewayFetch,item,{actor,isCurrent}),
            loadAsset:item=>loadProjectAssetBlob(gatewayFetch,{projectId:item.projectId,assetId:item.assetId})});
        if(alive.current)setNotice(current=>current===fetching?'':current);
        if(!result)return;
        setLoaded([...blobs.current.keys()]);relinked();
        if(result.missing.length)setNotice(t(pluralKey(t,locale,'app.editor.project.missing',result.missing.length),{count:number(result.missing.length)}));
    }
    function discardDraft(){
        if(draftIdentity.current)removeEditorDraft(window.localStorage,draftIdentity.current.actor,draftIdentity.current.scope);
        setDraftCandidate(null);setDraftStatus('');
    }
    const loadProjectFile = useCallback(next => {
        if (projectContext?.id) return false;
        const remap = new Map(), media = {};
        const sameSource = (a, b) => a && b && ['kind', 'frames', 'width', 'height', 'sourceName', 'name'].every(key => a[key] === b[key]);
        for (const [id, source] of Object.entries(next.media)) {
            const mapped = blobs.current.has(id) && !sameSource(tl.media[id], source) ? localMediaId() : id;
            remap.set(id, mapped); media[mapped] = mapped === id ? source : { ...source, id: mapped };
        }
        const imported = { ...next, media, video: next.video.map(clip => ({ ...clip, mediaId: remap.get(clip.mediaId) })), audio: next.audio.map(clip => ({ ...clip, mediaId: remap.get(clip.mediaId) })) };
        sourceGeneration.current++; privateSession.current = Object.values(imported.media).some(m => m.assetSource || m.id.startsWith('j-') || librarySourceFromId(m.id));
        restoreOriginalAudio(imported, blobs.current); setLoaded([...blobs.current.keys()]); abort.current?.abort(); proxyGeneration.current++; setProxies(new Map()); setPreviewStatus({ sources: [] }); pause(); preview.current?.dispose(); preview.current = null;
        replace(commitHistory(ref.current, imported)); setSelected(null); setSelection([]); setClipboard(null); setFrame(0); setResult(null); setNotice('');
        return true;
    }, [pause, projectContext?.id, replace, tl.media]);
    useEffect(()=>{let actor=getStoredUserId();return onSessionChange(session=>{const next=session?.user?.id || null;if(next===actor)return;actor=next;serverUploadCache.current.clear();sourceGeneration.current++;fontRegistry.current?.clear();setTick(n=>n+1);if(privateSession.current){blobs.current.clear();load(emptySequence());setNotice(t("app.editor.workspace.accountChanged"));}});},[load,t]);
    const relinked = useCallback(() => {proxyGeneration.current++;setProxies(new Map()); preview.current?.dispose(); preview.current = null; setLoaded([...blobs.current.keys()]); setTick(n => n + 1); }, []);
    useEffect(() => { alive.current = true; return () => { alive.current = false; abort.current?.abort(); preview.current?.dispose(); preview.current = null; player.current?.dispose(); player.current = null; }; }, []);
    // Mix the sound for Play a moment after the last edit, so pressing Play does not wait for it. Short projects only.
    useEffect(() => {
        if (playing || preparing || !total || total > 120 * 30 || !loaded.length) return undefined;
        const timer = setTimeout(() => { player.current ||= createAudioPlayer(); player.current.prepare(tl, blobs.current).catch(() => {}); }, 1500);
        return () => clearTimeout(timer);
    }, [tl, total, loaded, tick, playing, preparing]);
    // A different edit makes the background mix useless; pressing Play does not (Play joins it).
    useEffect(() => () => player.current?.cancelPrepare(), [tl, loaded, tick]);
    useEffect(() => { exportBlocker().then(reason => alive.current && setBlocker(reason || '')); }, []);
    useEffect(() => { const ids = retainedMedia(history); for (const id of Object.keys(clipboard?.media || {})) ids.add(id); for (const id of blobs.current.keys()) if (!ids.has(id)) blobs.current.delete(id); preview.current?.retain(ids, new Set(history.now.video.map(c => c.id))); }, [history, clipboard]);
    useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
    useEffect(() => () => { if (exportPreview) URL.revokeObjectURL(exportPreview); }, [exportPreview]);
    useEffect(() => { if (!canvas.current) return; preview.current ||= createPreviewer(blobs.current,proxies); const engine=preview.current;engine.draw(tl, Math.min(frame, Math.max(0, total - 1)), canvas.current).then(painted=>{if(painted && alive.current && engine===preview.current){const next=engine.status();setPreviewStatus(previous=>JSON.stringify(previous)===JSON.stringify(next)?previous:next);}}).catch(() => setNotice(t("app.editor.workspace.decodeFailed"))); }, [tl, frame, total, tick,proxies,t]);
    useEffect(() => { if (!playing) return; let raf; const advance = () => { const at = player.current.frame(); setFrame(Math.min(at, total - 1)); if (at >= total) pause(); else raf = requestAnimationFrame(advance); }; raf = requestAnimationFrame(advance); return () => cancelAnimationFrame(raf); }, [playing, pause, total]);
    const seek = at => { pause(); setFrame(Math.max(0, Math.min(at, Math.max(0, total - 1)))); };
    async function play() {
        if (playing || preparing) { pause(); return; }
        player.current ||= createAudioPlayer(); const ticket = ++request.current, at = frame >= total - 1 ? 0 : frame; setFrame(at); setPreparing(true);
        try { if (await player.current.start(tl, blobs.current, at) && alive.current && ticket === request.current) setPlaying(true); }
        catch (e) { if (ticket === request.current && e.name !== 'AbortError') setNotice(e.message); }
        finally { if (ticket === request.current) setPreparing(false); }
    }
    function travel(operation) { pause(); setResult(null); replace(operation(ref.current)); setSelected(null); setSelection([]); }
    const add = (mediaId, options = {}) => apply(sequence => addSequenceClip(sequence, sequence.media[mediaId].kind === 'audio' ? 'audio' : 'video', mediaId, options));
    async function ingest(file, name = file.name, id = localMediaId(), assetSource,details = {},clipOptions = {}) {
        const epoch=sourceGeneration.current,scoped=assetSource || id.startsWith('j-') || librarySourceFromId(id),account=scoped?(getStoredUserId() || 'guest'):null;
        const probe = await probeMedia(file);if(!alive.current || epoch!==sourceGeneration.current)throw new Error(t("app.editor.workspace.editChanged"));if(scoped && account!==(getStoredUserId() || 'guest'))throw new Error(t("app.editor.workspace.sourceAccountChanged")); const problem = checkProbe(probe); if (problem) throw new Error(problem);
        const media = {...mediaFromProbe(id, name, probe),...details,...(assetSource?{assetSource}:{})};
        const next = apply(sequence => { const withMedia = addSequenceMedia(sequence, media); if (withMedia.error) return withMedia; const inserted = addSequenceClip(withMedia, media.kind === 'audio' ? 'audio' : 'video', media.id,clipOptions); return inserted.error ? withMedia : inserted; });
        if (!next) throw new Error(t("app.editor.workspace.projectLimit"));
        if (next) {if(scoped)privateSession.current=true;blobs.current.set(media.id, file); setLoaded([...blobs.current.keys()]); setTick(n => n + 1); }
    }
    useEffect(()=>{
        if(draftCandidate!==null || jobHandoffStarted.current)return undefined;
        const handoff=editorJobHandoffFromUrl(window.location.href);if(!handoff)return undefined;
        jobHandoffStarted.current=true;let current=true;const actor=getStoredUserId() || 'guest';
        void Promise.resolve().then(()=>{
            if(!current)return undefined;setBusy(true);setNotice('');return loadLibraryBlob(gatewayFetch,handoff.jobId);
        }).then(result=>{
            if(!result)return undefined;const {blob}=result;
            if(!current || actor!==(getStoredUserId() || 'guest'))return;
            return ingest(blob,handoff.name || t(`app.library.kind.${result.kind}`),libraryMediaId(handoff.jobId)).then(()=>{
                if(!current)return;const url=new URL(window.location.href);url.searchParams.delete('job');url.searchParams.delete('name');
                window.history.replaceState(window.history.state,'',`${url.pathname}${url.search}${url.hash}`);
            });
        }).catch(error=>{if(current)setNotice(error.message || t('app.editor.media.importFailed'));})
          .finally(()=>{if(current)setBusy(false);});
        return()=>{current=false;};
        // A saved draft is resolved first; then the URL handoff is consumed once.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[draftCandidate]);
    async function files(event) {
        const chosen = [...event.target.files]; event.target.value = ''; setBusy(true);
        for (const file of chosen) { const bad = checkLocalFile(file).error; if (bad) { setNotice(bad); continue; } try { const actor=getStoredUserId() || 'guest',probe=await probeMedia(file);const problem=checkProbe(probe);if(problem)throw new Error(problem);let saved,storageError;try{saved=await saveDeviceLibrary(actor,file,probe,{isCurrent:()=>alive.current && actor===(getStoredUserId() || 'guest')});}catch(e){storageError=e.message;}if(actor!==(getStoredUserId() || 'guest'))throw new Error(t("app.editor.workspace.retryAccount"));await ingest(file,file.name,saved?.mediaId || localMediaId());setNotice(saved?t("app.editor.workspace.originalSaved"):t('app.editor.workspace.editOnly', { error: storageError })); } catch (e) { setNotice(e.message || t("app.editor.workspace.importFailed")); } }
        if (alive.current) setBusy(false);
    }
    useEffect(()=>{
        const id=new URLSearchParams(window.location.search).get('device');if(!id)return;
        let current=true;const actor=getStoredUserId() || 'guest';
        void loadDeviceLibrary(actor,id,{isCurrent:()=>current && actor===(getStoredUserId() || 'guest')}).then(({blob,label})=>current && ingest(blob,label,`d-${id}`)).catch(e=>current && setNotice(e.message));
        return()=>{current=false;};
        // The URL names a one-time device import; editing state must not restart it.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[]);
    async function relink(event) { const file = event.target.files[0]; event.target.value = ''; if (!file) return; setBusy(true); try { const bad = checkLocalFile(file).error; if (bad) throw new Error(bad); const probe = await probeMedia(file), problem = checkProbe(probe); if (problem) throw new Error(problem); const match = matchLocalFile(ref.current.now, file, probe, new Set(blobs.current.keys())); if (!match) throw new Error(t("app.editor.workspace.originalRequired")); blobs.current.set(match.id, file); setNotice(''); relinked(); } catch (e) { setNotice(e.message); } finally { if (alive.current) setBusy(false); } }
    function selectClip(value, extend = false) {
        const linked = linkedSelection(ref.current.now, value);
        const next = extend ? selection.some(s => s.id === value.id) ? selection.filter(s => !linked.some(l => l.id === s.id)) : [...selection, ...linked.filter(l => !selection.some(s => s.id === l.id))] : linked;
        setSelection(next); setSelected(next.some(s => s.id === value.id) ? value : next.at(-1) || null);
    }
    function insertCopies(source, at) {
        const before = new Set(['video', 'audio', 'text'].flatMap(kind => ref.current.now[kind].map(c => c.id)));
        const next = apply(sequence => pasteSelection(sequence, source, at, ripple === 'all'));
        if (next) { const added = ['video', 'audio', 'text'].flatMap(track => next[track].filter(c => !before.has(c.id)).map(c => ({ track, id: c.id }))); setSelection(added); setSelected(added[0] || null); }
    }
    const members = selectionMembers(tl, selection), selectionLocked = members.some(c => trackFor(tl, c)?.locked);
    const duplicate = () => { if (members.length) insertCopies(copySelection(tl, selection), sequenceEnd(tl)); };
    const remove = () => {
        const before = ref.current.now, next = apply(sequence => deleteSelection(sequence, selection, ripple==='none'?false:ripple==='all'?'all':true));
        if (!next) return;
        setSelected(null); setSelection([]);
        // Ripple on every track cuts the same stretch out of the other tracks: say so, since Undo is the way back.
        if (ripple==='all' && rippleReachedOtherTracks(before, next, selectionMembers(before, selection).map(c => c.id))) setNotice(t('app.editor.workspace.rippleReached'));
    };
    const paste = () => insertCopies(clipboard, pasteFrame(frame, total));
    const fitTimeline=()=>setPpf(fitTimelineZoom(total,timelineViewport));
    const openTransition = value => { selectClip(value); setPanel('Transitions'); setMobileStage('media'); };
    const clipCount=tl.video.length+tl.audio.length,[seenClips,setSeenClips]=useState(clipCount);
    if(clipCount!==seenClips){setSeenClips(clipCount);const fitted=autoFitZoom({prevClips:seenClips,nextClips:clipCount,total,ppf,viewport:timelineViewport});if(fitted!==null)setPpf(fitted);}
    async function createProxy(media) {
        if(busy || exporting)return;const controller=new AbortController(),epoch=proxyGeneration.current;abort.current=controller;pause();setBusy(true);setNotice('');setProxyJob({id:media.id,progress:0});
        try{const blob=await createPreviewProxy(media,blobs.current,{signal:controller.signal,onProgress:p=>alive.current&&setProxyJob({id:media.id,progress:p.done/p.total})});if(controller.signal.aborted || epoch!==proxyGeneration.current)return;const problem=proxyCacheProblem(proxies,media.id,blob);if(problem)throw new Error(problem);preview.current?.dispose();preview.current=null;setProxies(new Map([...proxies,[media.id,blob]]));setTick(n=>n+1);}
        catch(e){if(e.name!=='AbortError'&&alive.current)setNotice(e.message||t("app.editor.workspace.proxyFailed"));}
        finally{if(abort.current===controller)abort.current=null;if(alive.current){setBusy(false);setProxyJob(null);}}
    }
    function removeProxy(id){preview.current?.dispose();preview.current=null;setProxies(current=>new Map([...current].filter(([key])=>key!==id)));setTick(n=>n+1);}
    async function runExport(options = {}) {
        const fontProblem=missingCustomFont(ref.current.now,fontRegistry.current);if(fontProblem){setExportError(fontProblem);return;}
        const controller = new AbortController(); abort.current = controller; pause(); setResult(null); setExportPreview(null); setExportError(''); setExporting(true); setProgress(0); setNotice('');
        const execute = hardwareAcceleration => exportTimeline(ref.current.now, blobs.current, { ...options, signal: controller.signal, height, hardwareAcceleration,
            onProgress: p => alive.current && setProgress(p.done / p.total),
            onPreview: frame => { if (alive.current && !controller.signal.aborted) setExportPreview(URL.createObjectURL(frame)); } });
        try { const blob = await exportWithEncoderFallback(execute, () => { if (alive.current) { setProgress(0); setExportPreview(null); } }); if (alive.current) setResult({ blob, url: URL.createObjectURL(blob), name: exportFileName(exportName, options.format), size: blob.size }); }
        catch (e) { if (e.name !== 'AbortError' && alive.current) setExportError(e.message || t("app.editor.workspace.exportFailed")); }
        finally { abort.current = null; if (alive.current) setExporting(false); }
    }
    const openExport = () => { setExportError(''); setExportOpen(true); };
    function keys(event) {
        // Keys pressed inside a modal dialog (shortcuts, export, credits) belong to that dialog: Escape must reach its
        // native cancel, and Delete/Space/undo must not act on the timeline behind it.
        if (busy || exporting || event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
        const mod = event.metaKey || event.ctrlKey, key = event.key.toLowerCase();
        if (mod && key === 'z') { event.preventDefault(); travel(event.shiftKey ? redoHistory : undoHistory); }
        else if (mod && key === 'c' && members.length) { event.preventDefault(); setClipboard(copySelection(tl, selection)); }
        else if (mod && key === 'v' && clipboard) { event.preventDefault(); paste(); }
        else if (mod && key === 'a') { event.preventDefault(); setSelection(['video', 'audio', 'text'].flatMap(track => tl[track].map(c => ({ track, id: c.id })))); }
        else if (mod && key === 'd' && item) { event.preventDefault(); duplicate(); }
        else if ((key === 's' || (mod && key === 'b')) && item) { event.preventDefault(); apply(sequence => splitSequenceClip(sequence, selected.track, item.id, frame)); }
        else if (['delete', 'backspace'].includes(key) && item) { event.preventDefault(); remove(); }
        else if (key === ' ' && total && !event.target.closest('button, a')) { event.preventDefault(); void play(); }
        else if(key==='home'){event.preventDefault();seek(0);}
        else if(key==='end'){event.preventDefault();seek(Math.max(0,total-1));}
        else if(key==='escape'){event.preventDefault();setSelected(null);setSelection([]);}
        else if(key==='j'){event.preventDefault();seek(frame-30);}
        else if(key==='k'){event.preventDefault();pause();}
        else if(key==='l'&&total){event.preventDefault();void play();}
        else if(key==='m'){event.preventDefault();apply(sequence=>addSequenceMarker(sequence,frame));}
        else if(event.shiftKey&&key==='z'){event.preventDefault();fitTimeline();}
        else if(['+','='].includes(key)){event.preventDefault();setPpf(value=>stepTimelineZoom(value,1));}
        else if(key==='-'){event.preventDefault();setPpf(value=>stepTimelineZoom(value,-1));}
        else if(key==='?'){event.preventDefault();pause();setShortcuts(true);}
        else if (['arrowleft', 'arrowright'].includes(key)) { event.preventDefault(); seek(frame + (key === 'arrowleft' ? -1 : 1) * (event.shiftKey ? 30 : 1)); }
    }
    const patch = next => apply(sequence => {
        if(next.error)return next;
        const current = sequence[selected.track].find(c => c.id === selected.id);
        if (next.transform && current.keyframes?.length && frame >= current.start && frame < current.start + current.len) {
            const at = frame - current.start, key = { frame: at, x: next.transform.x, y: next.transform.y, scale: next.transform.scale, rotation: next.transform.rotation, opacity: next.transform.opacity, easing: 'linear' };
            next = { ...next, keyframes: [...current.keyframes.filter(k => k.frame !== at), key].sort((a, b) => a.frame - b.frame) };
        }
        if(current.parameterKeyframes?.length && (next.filter || next.colourAdjustment) && frame>=current.start && frame<current.start+current.len) {
            const at=frame-current.start,key=parameterKeyframe({...current,...next,parameterKeyframes:[]},at);
            next={...next,parameterKeyframes:[...current.parameterKeyframes.filter(k=>k.frame!==at),key].sort((a,b)=>a.frame-b.frame)};
        }
        return updateSequenceClip(sequence, selected.track, selected.id, next);
    });
    const locked = item && trackFor(tl, item)?.locked, disabled = exporting || busy;
    const customCanvas = customCanvasParts(tl.aspect);
    const applyCustomCanvas = () => {
        const aspect = formatCustomCanvasAspect(customCanvasWidth, customCanvasHeight);
        if (!aspect) { setNotice(t('app.editor.workspace.customCanvasError')); return; }
        apply(sequence => ({ ...sequence, aspect }));
    };
    const selectCanvas = value => {
        if (value !== 'custom') { apply(sequence => ({ ...sequence, aspect: value })); return; }
        const aspect = formatCustomCanvasAspect(customCanvasWidth, customCanvasHeight) || 'custom:4x5';
        apply(sequence => ({ ...sequence, aspect }));
    };
    const openMedia = () => { setPanel('Media'); setMobileStage('media'); };
    function openIntent(nextPanel, request) {
        setIntentRequest({ ...request, panel: nextPanel, id: crypto.randomUUID() });
        setPanel(nextPanel); setMobileStage('media');
        if (layout.mediaDock === 'hidden') setLayout(value => ({ ...value, mediaDock: 'left' }));
        if (nextPanel === 'Clips' && (selected?.track !== 'video' || tl.media[tl.video.find(clip => clip.id === selected.id)?.mediaId]?.kind !== 'video')) {
            const first = tl.video.find(clip => tl.media[clip.mediaId]?.kind === 'video');
            if (first) selectClip({ track: 'video', id: first.id });
        }
    }

    return <div role="region" data-testid="editor-workspace" aria-label={t("app.editor.workspace.workspace")} style={EDITOR_PALETTE} className={`${fitScreen?"fixed inset-0 z-[60] flex flex-col overflow-hidden outline-none":"space-y-3 rounded-2xl"} bg-vx-base text-vx-fg`} tabIndex={0} onKeyDown={keys}>
        <input ref={addMediaInput} type="file" multiple hidden disabled={disabled} accept="video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/mp4,image/png,image/jpeg,image/webp" onChange={files} />
        {shortcuts&&<ShortcutGuide onClose={()=>setShortcuts(false)} />}
        {exportOpen&&<Modal aria-label={t("app.editor.workspace.exportVideo")} onCancel={()=>{if(!exporting)setExportOpen(false);}} className="items-center justify-center p-4"><div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-5 shadow-2xl"><div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-lg font-black">{t("app.editor.workspace.export")}</h2><Button size="sm" variant="ghost" disabled={exporting} onClick={()=>setExportOpen(false)}>{t("app.editor.workspace.close")}</Button></div><ExportPanel tl={tl} name={exportName} onName={setExportName} height={height} onHeight={setHeight} disabled={disabled} exporting={exporting} progress={progress} preview={exportPreview} result={result} error={exportError} blocker={blocker} onExport={runExport} onCancel={() => abort.current?.abort()} onDone={() => setExportOpen(false)} onCover={async () => { await preview.current.draw(tl, frame, canvas.current); return new Promise((resolve, reject) => canvas.current.toBlob(blob => blob ? resolve(blob) : reject(new Error(t("app.editor.workspace.noFrame"))), 'image/png')); }} />{proInterchange && <ProInterchangeControls tl={tl} onLoadTimeline={loadProjectFile} disabled={disabled} openDisabled={!!projectContext?.id} />}{serverRender !== 'off' && <ServerRenderPanel blobs={blobs} uploadCache={serverUploadCache} mode={serverRender} project={projectContext} timeline={tl} height={height} label={exportName} balanceInfo={serverRenderBalance} state={serverRenderState} onState={setServerRenderState} onCredits={() => { setExportOpen(false); onCredits?.(); }} />}</div></Modal>}
        {draftCandidate&&<div role="status" className="m-3 flex flex-wrap items-center gap-3 rounded-xl border border-vx-accent bg-vx-panel px-4 py-3 text-sm">
            <div className="min-w-0 flex-1"><p className="font-bold">{t("app.editor.workspace.recoverQuestion")}</p><p className="text-xs text-vx-fg-muted">{t('app.editor.workspace.savedAt', { date: new Date(draftCandidate.updatedAt).toLocaleString(localeTag(locale)) })}</p></div>
            <Button size="sm" onClick={recoverDraft} data-testid="editor-recover">{t("app.editor.workspace.recover")}</Button><Button size="sm" variant="ghost" onClick={discardDraft} data-testid="editor-discard">{t("app.publish.drafts.discard")}</Button>
        </div>}
        <header data-testid="editor-header" aria-label={t("app.editor.workspace.header")} className="flex shrink-0 flex-wrap items-center gap-2 border-b border-vx-border bg-vx-panel px-2 py-2 sm:min-h-12 sm:flex-nowrap sm:gap-3 sm:px-3 sm:py-1.5">
            <div className="flex shrink-0 items-center gap-2 border-e border-vx-border pe-2 sm:gap-2.5 sm:pe-3" aria-label="Veyrnox.ai Cut">
                <Logo size={28} className="sm:hidden" />
                <Logo size={28} wordmark className="hidden sm:inline-flex" />
                <span aria-hidden="true" className="h-5 w-px bg-vx-border" />
                <span className="text-xs font-semibold text-vx-fg-body">Cut</span>
            </div>
            <ProjectBar compact serverRenderEligible={serverRender !== 'off'} onContext={setProjectContext} tl={tl} blobs={blobs} onLoadTimeline={load} onRelinked={relinked} filesRevision={tick} />
            <EditorHelperHost />
            {draftStatus&&draftStatus!=='recovery'&&<span role="status" className="hidden shrink-0 text-[10px] text-vx-fg-muted xl:inline">{tOr(t, `app.editor.workspace.draft.${draftStatus}`, draftStatus)}</span>}
            <div className="flex w-full shrink-0 items-center justify-end gap-1.5 border-t border-vx-border pt-2 sm:ms-auto sm:w-auto sm:gap-2 sm:border-t-0 sm:pt-0">
                <WorkspaceLayout compact layout={layout} onChange={setLayout} />
                <Button data-testid="editor-export" className="px-3" size="sm" onClick={openExport}>{t("app.editor.workspace.export")}</Button>
                <Button className="px-3" size="sm" variant="money" onClick={onCredits}>{t('label.Credits')}</Button>
                <Button className="px-3" size="sm" variant="ghost" aria-pressed={fitScreen} onClick={()=>setFitScreen(v=>!v)}><span className="sm:hidden">{fitScreen?t("app.editor.workspace.exit"):t("app.editor.workspace.full")}</span><span className="hidden sm:inline">{fitScreen?t("app.editor.workspace.exitFull"):t("app.editor.workspace.fullEditor")}</span></Button>
            </div>
        </header>
        <div aria-label={t("app.editor.workspace.commands")} data-testid="editor-core-commands" className={`flex min-h-11 shrink-0 flex-wrap items-center gap-1 border-b border-vx-border bg-vx-panel px-2 py-1.5 sm:px-3`}>
            <Button data-testid="editor-undo" aria-label={t("app.editor.workspace.undo")} title={t("app.editor.workspace.undo")} className="min-h-11 min-w-11 px-2" size="sm" disabled={!history.past.length || disabled} onClick={() => travel(undoHistory)}><CommandIcon name="Undo" /></Button><Button data-testid="editor-redo" aria-label={t("app.editor.workspace.redo")} title={t("app.editor.workspace.redo")} className="min-h-11 min-w-11 px-2" size="sm" disabled={!history.future.length || disabled} onClick={() => travel(redoHistory)}><CommandIcon name="Redo" /></Button>
            <Button aria-label={t("app.editor.workspace.duplicate")} title={t("app.editor.workspace.duplicate")} className="min-h-11 min-w-11 px-2" size="sm" disabled={!members.length || selectionLocked || disabled} onClick={duplicate}><CommandIcon name="Duplicate" /></Button><Button aria-label={t("app.editor.workspace.split")} title={t("app.editor.workspace.split")} className="min-h-11 min-w-11 px-2" size="sm" disabled={!item || locked || disabled} onClick={() => apply(sequence => splitSequenceClip(sequence, selected.track, item.id, frame))}><CommandIcon name="Split" /></Button><Button aria-label={t("app.publish.composer.delete")} title={t("app.publish.composer.delete")} className="min-h-11 min-w-11 px-2" size="sm" disabled={!members.length || selectionLocked || disabled} onClick={remove}><CommandIcon name="Delete" /></Button>
            <EditorIntentBox tl={tl} flags={{ localInference, clipper, agent }} disabled={disabled} onOpen={openIntent} />
        </div>
        <div data-testid="editor-secondary-commands" className={`${moreTools ? 'flex' : 'hidden'} min-h-10 shrink-0 flex-wrap items-center gap-1 border-b border-vx-border bg-vx-panel px-2 py-1.5 sm:px-3`}>
            <Button aria-label={t("app.editor.workspace.copy")} title={t("app.editor.workspace.copy")} className="hidden px-2 sm:inline-flex" size="sm" variant="ghost" disabled={!members.length || disabled} onClick={() => setClipboard(copySelection(tl, selection))}><CommandIcon name="Copy" /></Button><Button aria-label={t("app.editor.workspace.paste")} title={t("app.editor.workspace.paste")} className="hidden px-2 sm:inline-flex" size="sm" variant="ghost" disabled={!clipboard || disabled} onClick={paste}><CommandIcon name="Paste at playhead" /></Button>
            <Button aria-label={t("app.editor.workspace.group")} title={t("app.editor.workspace.group")} className="hidden px-2 sm:inline-flex" size="sm" variant="ghost" disabled={members.length < 2 || selectionLocked || disabled} onClick={() => apply(sequence => groupSelection(sequence, selection))}><CommandIcon name="Group" /></Button><Button aria-label={t("app.editor.workspace.ungroup")} title={t("app.editor.workspace.ungroup")} className="hidden px-2 sm:inline-flex" size="sm" variant="ghost" disabled={!members.some(c => c.groupId) || selectionLocked || disabled} onClick={() => apply(sequence => groupSelection(sequence, selection, false))}><CommandIcon name="Ungroup" /></Button>
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-vx-border" />
            {['video', 'audio', 'text'].map(kind => <Button key={kind} aria-label={t(`app.editor.workspace.addTrack.${kind}`)} title={t(`app.editor.workspace.addTrack.${kind}`)} className="px-2" size="sm" variant="ghost" disabled={disabled} onClick={() => apply(sequence => addSequenceTrack(sequence, kind))}><CommandIcon name={kind[0].toUpperCase()+kind.slice(1)} /></Button>)}
            <Button aria-label={t("app.editor.workspace.addMarker")} title={t("app.editor.workspace.addMarker")} className="px-2" size="sm" variant="ghost" disabled={disabled} onClick={()=>apply(sequence=>addSequenceMarker(sequence,frame))}><CommandIcon name="Marker" /></Button>
            <details className="relative ms-auto lg:hidden"><summary aria-label={t("app.editor.workspace.options")} title={t("app.editor.workspace.options")} className="grid size-8 cursor-pointer list-none place-items-center rounded-full border border-vx-border text-vx-fg [&::-webkit-details-marker]:hidden"><CommandIcon name="Options" /></summary><div className="absolute end-0 top-full z-40 mt-2 w-56 space-y-3 rounded-xl border border-vx-border bg-vx-panel p-3 shadow-2xl"><label className="flex items-center justify-between text-xs">{t("app.editor.workspace.snap")}<input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)} /></label><label className="block text-xs">{t("app.editor.workspace.ripple")}<select aria-label={t("app.editor.workspace.rippleMode")} className="mt-1 w-full rounded border border-vx-border bg-vx-base p-2" value={ripple} onChange={e=>setRipple(e.target.value)}><option value="none">{t("app.editor.workspace.off")}</option><option value="lane">{t("app.editor.workspace.selectedTracks")}</option><option value="all">{t("app.editor.workspace.allTracks")}</option></select></label></div></details>
            <label className="ms-auto hidden shrink-0 items-center gap-1 text-xs lg:flex"><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)} />{' '}{t("app.editor.workspace.snap")}</label><label className="hidden shrink-0 items-center text-xs lg:flex">{t("app.editor.workspace.ripple")}<select aria-label={t("app.editor.workspace.rippleMode")} className="ms-2 rounded border border-vx-border bg-vx-base p-1" value={ripple} onChange={e=>setRipple(e.target.value)}><option value="none">{t("app.editor.workspace.off")}</option><option value="lane">{t("app.editor.workspace.selectedTracks")}</option><option value="all">{t("app.editor.workspace.allTracks")}</option></select></label>
        </div>
        {(tl.markers || []).length>0&&<div aria-label={t("app.editor.workspace.timelineMarkers")} className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-vx-border bg-vx-panel px-3 py-2">
            <span className="shrink-0 text-xs font-semibold text-vx-fg-muted">{t("app.editor.workspace.markers")}</span>
            {tl.markers.map(marker=><div key={marker.id} className="flex shrink-0 items-center rounded-full border border-vx-border bg-vx-base ps-2">
                <button type="button" className="size-3 rounded-full" style={{backgroundColor:marker.color}} aria-label={t('app.editor.workspace.goTo', { label: marker.label })} onClick={()=>seek(marker.frame)} />
                <input aria-label={t('app.editor.workspace.rename', { label: marker.label })} className="w-28 bg-transparent px-2 py-1 text-xs" defaultValue={marker.label} maxLength={80} onBlur={e=>{const label=e.target.value.trim();if(label&&label!==marker.label)apply(sequence=>updateSequenceMarker(sequence,marker.id,{label}));else e.target.value=marker.label;}} />
                <button type="button" className="min-h-8 min-w-8 rounded-full text-vx-fg-muted hover:text-vx-fg" aria-label={t('app.editor.workspace.remove', { label: marker.label })} onClick={()=>apply(sequence=>removeSequenceMarker(sequence,marker.id))}>×</button>
            </div>)}
        </div>}
        {notice && <HelperNotice message={notice} className="mx-3 mt-2 rounded-lg border border-vx-border bg-vx-panel p-3 text-sm" />}
        <div className={`${mobileStage==='timeline'?'hidden lg:grid':'grid'} min-h-0 gap-px bg-vx-border lg:grid-cols-[var(--workspace-columns)] ${fitScreen?"flex-1 [container-type:size] [--panel-max-height:100%] lg:min-h-[max(12rem,28svh)]":""}`} style={{ '--workspace-columns':workspaceColumns(layout,binWidth) }}>
            <aside aria-label={t("app.editor.workspace.projectMedia")} hidden={layout.mediaDock==='hidden'} style={{order:layout.mediaDock==='right'?3:1,maxHeight:fitScreen?`var(--panel-max-height, ${layout.previewHeight+5}vh)`:`${layout.previewHeight+5}vh`}} className={`${mobileStage==='media'?'flex':'hidden'} flex-col gap-3 overflow-y-auto bg-vx-panel p-2 md:flex-row md:overflow-hidden lg:flex`}>
                <EditorToolRail panel={panel} onPanel={selectPanel} onExport={openExport} onMoreToggle={setMoreTools} disabled={disabled} sharedTools={sharedTools} scenes={scenes} clipper={clipper} agent={agent}/><div ref={toolScroll} className="min-w-0 shrink-0 space-y-3 py-1 pe-1 md:flex-1 md:shrink md:overflow-y-auto">
                {panel === 'Media' && <><AdvancedMediaBin tl={tl} blobs={blobs} loaded={loaded} disabled={disabled} selectedClip={item&&selected?.track!=='text'?{kind:selected.track,item}:null} apply={apply} onFiles={files} onIngest={ingest} onAdd={add} onReplace={mediaId=>apply(sequence=>replaceSequenceClipMedia(sequence,selected.track,item.id,mediaId))} onRemove={id => apply(sequence => removeSequenceMedia(sequence, id))} onRelink={relink} onDetails={(id,patch)=>apply(sequence=>updateMediaDetails(sequence,id,patch))} proxies={proxies} onProxy={createProxy} onRemoveProxy={removeProxy} onError={setNotice} />
                {proxyJob && <div role="status" className="space-y-2 text-xs">{t("app.editor.workspace.proxyPreparing")}<progress aria-label={t("app.editor.workspace.proxyProgress")} max={1} value={proxyJob.progress} className="w-full" /><Button size="sm" onClick={()=>abort.current?.abort()}>{t("app.editor.workspace.proxyCancel")}</Button></div>}
                <label className="block text-xs">{t("app.editor.workspace.panelWidth")}<input aria-label={t("app.editor.workspace.mediaPanelWidth")} type="range" min={180} max={360} value={binWidth} onChange={e => setBinWidth(Number(e.target.value))} className="w-full accent-vx-accent" /></label>
                <Button data-testid="editor-add-text" size="sm" disabled={disabled} onClick={() => { const next = apply(sequence => addTitle(sequence, { start: Math.min(frame, SEQUENCE_MAX - 90) })); if (next) selectClip({ track: 'text', id: `t${next.seq}` }); }}>{t("app.editor.workspace.addText")}</Button></>}
                {panel==='Audio' && <><VoiceoverRecorder disabled={disabled} onError={setNotice} onRecord={(file,name)=>ingest(file,name,undefined,undefined,{}, {start:Math.min(frame,SEQUENCE_MAX-1)})} /><OriginalAudioPanel disabled={disabled} onIngest={(file,name,id,source,details)=>ingest(file,name,id,source,details,{start:Math.min(frame,SEQUENCE_MAX-1)})} /></>}
                {panel==='Plugins' && <AssetPackPanel disabled={disabled} onIngest={ingest} />}
                <KeepMountedPanel active={panel === 'Generate'}><GenerationPanel intentRequest={intentRequest?.panel === 'Generate' ? intentRequest : null} disabled={disabled} onIngest={ingest} onBalance={serverRender !== 'off' ? setServerRenderBalance : undefined} /></KeepMountedPanel>
                <KeepMountedPanel active={panel === 'Audio'}><GenerationPanel intentRequest={intentRequest?.panel === 'Audio' ? intentRequest : null} voiceover disabled={disabled} onIngest={ingest} /></KeepMountedPanel>
                <KeepMountedPanel active={panel === 'Elements'}><GenerationPanel intentRequest={intentRequest?.panel === 'Elements' ? intentRequest : null} avatar disabled={disabled} onIngest={ingest} /></KeepMountedPanel>
                {panel === 'Text' && <><TextStyleCatalog disabled={disabled} frame={frame} apply={apply} onSelect={selectClip} />{organization&&<CustomFontPanel tl={tl} registry={fontRegistry} disabled={disabled} apply={apply} onError={setNotice} onLoaded={()=>setTick(n=>n+1)} onBusy={setBusy} />}</>}
                {panel === 'Filters' && <FilterPanel tl={tl} selected={selected} selection={selection} disabled={disabled} apply={apply} />}
                {panel === 'Animation' && <AnimationCatalogPanel tl={tl} selected={selected} disabled={disabled} apply={apply} />}
                {['Templates', 'Elements', 'Effects', 'Transitions'].includes(panel) && <CatalogPanel key={panel} panel={panel} tl={tl} selected={selected} frame={frame} disabled={disabled} apply={apply} onSelect={selectClip} selectedBlob={selectedBlob} localInference={localInference} onIngest={ingest} onBusy={setBusy} onError={setNotice} onOpenMedia={openMedia} />}
                {panel==='Brand kit' && sharedTools && <BrandKitPanel onIngest={ingest} project={projectContext} item={selected?.track==='text'?item:null} frame={frame} disabled={disabled} apply={apply} onSelect={selectClip} />}
                {panel==='Review' && sharedTools && <ReviewPanel key={projectContext?.id} project={projectContext} frame={frame} disabled={disabled} onSeek={seek} />}
                {panel === 'Captions' && <CaptionPanel tl={tl} blobs={blobs} disabled={disabled} frame={frame} apply={apply} onSelect={selectClip} onSeek={seek} onError={setNotice} onBusy={setBusy} />}
                {agent && panel === 'Assistant' && <AgentPanel key={intentRequest?.panel === 'Assistant' ? intentRequest.id : 'manual'} initialInstruction={intentRequest?.panel === 'Assistant' ? intentRequest.prompt : ''} tl={tl} disabled={disabled} apply={apply} onError={setNotice} />}
                {clipper && panel === 'Clips' && <ClipFinderPanel tl={tl} blobs={blobs} disabled={disabled} selected={selected} apply={apply} onSeek={seek} onError={setNotice} onBusy={setBusy} onPreview={setScenePreview} />}
                {scenes && panel === 'Scenes' && <ScenesPanel tl={tl} blobs={blobs} disabled={disabled} selected={selected} apply={apply} onSeek={seek} onError={setNotice} onBusy={setBusy} onPreview={setScenePreview} />}
                {['Scenes', 'Clips', 'Transcript'].includes(panel) && <p className="text-xs text-vx-fg-muted">{t(`app.editor.simple.explain.${panel}`)}</p>}
                {panel === 'Transcript' && <TranscriptPanel tl={tl} blobs={blobs} disabled={disabled} frame={frame} apply={apply} onSelect={selectClip} onSeek={seek} onError={setNotice} onBusy={setBusy} />}
                </div>
            </aside>
            <section aria-label={t("app.editor.workspace.preview")} style={{order:2}} className={`${mobileStage==='preview'?'flex':'hidden'} min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain bg-vx-panel p-3 lg:flex lg:overflow-hidden`}>
                <div className="relative mx-auto overflow-hidden rounded-lg" style={{ width: `min(100%, calc(${fitScreen?`min(${layout.previewHeight}vh, max(48px, calc(100cqh - 68px)))`:`${layout.previewHeight}vh`} * ${size.width / size.height}))` }}><canvas ref={canvas} width={size.width} height={size.height} role="img" aria-label={t("app.editor.workspace.videoPreview")} style={{maxHeight:fitScreen?`min(${layout.previewHeight}vh, max(48px, calc(100cqh - 68px)))`:`${layout.previewHeight}vh`}} className="w-full bg-black object-contain" /><SafeAreaOverlay id={safeAreaGuideId} width={size.width} height={size.height} label={t('app.editor.safeArea.keepInside')} /><CanvasHandles item={item && selected.track !== 'audio' && frame >= item.start && frame < item.start + item.len ? item : null} kind={selected?.track} frame={frame} disabled={disabled || locked} onChange={patch} /></div>
                {previewStatus.sources.some(s=>s.proxy) && <p role="status" aria-label={t("app.editor.workspace.sourceQuality")} className="text-xs text-vx-fg-muted">{t('app.editor.workspace.proxyDescription', { sizes: previewStatus.sources.filter(row=>row.proxy).map(row=>`${number(row.width)} × ${number(row.height)}`).join(', ') })}</p>}
                <EditorTransport frame={frame} total={total} playing={playing} preparing={preparing} disabled={disabled} onPlay={play} onPause={pause} onSeek={seek} onFit={fitTimeline} onShortcuts={()=>{pause();setShortcuts(true);}} />
            </section>
            <aside aria-label={t("app.editor.workspace.inspector")} hidden={!layout.inspector} style={{order:layout.mediaDock==='right'?1:3,maxHeight:fitScreen?`var(--panel-max-height, ${layout.previewHeight+5}vh)`:`${layout.previewHeight+5}vh`}} className={`${mobileStage==='inspector'?'block':'hidden'} space-y-3 overflow-y-auto bg-vx-panel p-3 lg:block`}>
                <fieldset disabled={disabled || locked} className="space-y-3">
                    <h2 className="text-sm font-bold">{item ? selected.track === 'text' ? t("app.editor.workspace.text") : tl.media[item.mediaId]?.name : t("app.editor.workspace.selectClip")}</h2>
                    {item && selected?.track === 'video' && tl.media[item.mediaId]?.kind === 'video' && selectedBlob && <Seedance25EditorActions key={item.mediaId} file={selectedBlob} />}
                    {item && <><label className="block text-xs">{t("app.editor.workspace.track")}<select aria-label={t("app.editor.workspace.clipTrack")} className={field} value={item.trackId} onChange={e => apply(sequence => moveSequence(sequence, selected.track, item.id, item.start, e.target.value, false))}>{tl.tracks.filter(sequence => sequence.kind === selected.track).map(sequence => <option key={sequence.id} value={sequence.id}>{sequence.name}</option>)}</select></label>
                    <NumberControl label={t("app.editor.workspace.clipStart")} value={item.start / 30} min={0} max={600} step={1 / 30} onChange={n => apply(sequence => moveSelection(sequence, selection, selected, n * 30, item.trackId, false, frame))} />
                    <NumberControl label={t("app.editor.workspace.clipDuration")} value={item.len / 30} min={1 / 30} max={600} step={1 / 30} onChange={n => apply(sequence => trimSequence(sequence, selected.track, item.id, 'out', Math.round(n * 30) - item.len))} />
                    {selected.track === 'text' ? <><label className="block text-xs">{t("app.editor.workspace.words")}<textarea data-testid="editor-words" aria-label={t("app.editor.workspace.words")} key={`${item.id}:${item.text}`} className={field} rows={3} maxLength={1000} defaultValue={item.text} onBlur={e => { if (e.target.value.trim() && e.target.value !== item.text) patch({ text: e.target.value }); }} /></label><TextControls item={item} frame={frame} onChange={patch} fonts={tl.fonts} /></> : <>
                        {selected.track === 'video' && <><VisualControls item={item} frame={frame} onChange={patch} /><SmartPictureControls item={item} onChange={patch} /><BackgroundControls item={item} media={tl.media} onChange={patch} onAll={background=>apply(sequence=>sequence.video.some(c=>trackFor(sequence,c)?.locked)?{error:t("app.editor.workspace.unlockVideo")}:{...sequence,video:sequence.video.map(c=>({...c,background}))})} /></>}
                        {!['image','graphic'].includes(tl.media[item.mediaId]?.kind) && <details><summary className="cursor-pointer text-xs font-bold">{t("app.editor.workspace.speed")}</summary><SpeedControls key={`${item.id}:${item.len}:${item.rate}:${JSON.stringify(item.speedCurve)}`} item={item} frame={frame} onCurve={points=>applySpeed(item.id,sequence=>setSequenceSpeedCurve(sequence,selected.track,item.id,points))} onReverse={()=>apply(sequence=>reverseSequenceClip(sequence,selected.track,item.id))} onFreeze={selected.track==='video'?()=>apply(sequence=>insertSequenceFreeze(sequence,item.id,frame)):null} onRate={n=>applySpeed(item.id,sequence=>setSequenceRate(sequence,selected.track,item.id,n))} /></details>}
                        <AudioProcessingControls item={item} media={tl.media[item.mediaId]} onChange={patch} onAll={settings=>apply(sequence=>{
                            const affected=c=>sequence.media[c.mediaId].hasAudio && c.freezeFrame===undefined;
                            if([...sequence.video,...sequence.audio].some(c=>affected(c)&&trackFor(sequence,c)?.locked))return {error:t("app.editor.workspace.unlockAudio")};
                            const voice=c=>affected(c)?{...c,audioProcessing:{...AUDIO_DEFAULTS,...c.audioProcessing,voice:settings.voice,pitch:settings.pitch,gateDb:settings.gateDb}}:c;
                            return {...sequence,video:sequence.video.map(voice),audio:sequence.audio.map(voice)};
                        })} /><AudioEffectsControls item={item} media={tl.media[item.mediaId]} onChange={patch} /><SoundControls item={item} onChange={patch} onRate={item.freezeFrame===undefined && !['image', 'graphic'].includes(tl.media[item.mediaId]?.kind) ? n => applySpeed(item.id, sequence => setSequenceRate(sequence, selected.track, item.id, n)) : null} onExtract={item.freezeFrame===undefined && selected.track === 'video' && tl.media[item.mediaId]?.hasAudio ? () => apply(sequence => extractSequenceAudio(sequence, item.id)) : null} />
                        {selected.track === 'video' && <NumberControl label={t("app.editor.workspace.dissolve")} value={item.transition / 30} min={0} max={2} onChange={n => patch({ transition: Math.round(n * 30) })} />}
                    </>}{(selected.track==='text'||selected.track==='video'&&['image','graphic'].includes(tl.media[item.mediaId]?.kind))&&(()=>{const subjects=behindSubjectCandidates(tl,item);return subjects.length||item.behindSubject?<label className="block text-xs">{t('app.editor.workspace.behindSubject')}<select aria-label={t('app.editor.workspace.behindSubject')} className={field} value={item.behindSubject||''} onChange={e=>patch({behindSubject:e.target.value||undefined})}><option value="">{t('app.editor.workspace.behindSubjectOff')}</option>{subjects.map(subject=><option key={subject.id} value={subject.id}>{tl.media[subject.mediaId]?.name||t('app.editor.workspace.maskedSubject')}</option>)}</select><span className="mt-1 block text-[11px] text-vx-fg-muted">{t('app.editor.workspace.behindSubjectHelp')}</span></label>:null;})()}</>}
                </fieldset>
                {selected?.track==='video' && tl.media[item?.mediaId]?.kind==='video' && <><MotionProcessingControls key={`motion:${item.id}`} media={tl.media[item.mediaId]} blob={selectedBlob} timeline={tl} disabled={disabled || locked} onIngest={ingest} onBusy={setBusy} onError={setNotice} />{localInference&&panel!=='Effects'&&<PersonProcessingControls key={`person:${item.id}`} media={tl.media[item.mediaId]} blob={selectedBlob} timeline={tl} disabled={disabled || locked} onIngest={ingest} onBusy={setBusy} onError={setNotice} />}</>}
                <label className="flex items-center justify-between text-xs">{t("app.editor.workspace.background")}<input aria-label={t("app.editor.workspace.background")} type="color" disabled={disabled} value={tl.background} onChange={e => apply(sequence => ({ ...sequence, background: e.target.value }))} /></label>
                <label className="block text-xs">{t("app.editor.workspace.shape")}<select aria-label={t("app.editor.workspace.shape")} className={field} disabled={disabled} value={customCanvas ? 'custom' : tl.aspect} onChange={e => selectCanvas(e.target.value)}>{ASPECTS.map(aspect => <option key={aspect} value={aspect}>{aspect === 'source' ? t('app.editor.workspace.source') : aspect}</option>)}<option value="custom">{t('app.editor.workspace.customCanvas')}</option></select></label>
                {customCanvas && <div className="grid grid-cols-2 gap-2"><label className="text-xs">{t('app.editor.workspace.width')}<input aria-label={t('app.editor.workspace.customCanvasWidth')} className={field} disabled={disabled} type="number" inputMode="numeric" min="1" max="100" step="1" value={customCanvasWidth} onChange={e => setCustomCanvasWidth(e.target.value)} /></label><label className="text-xs">{t('app.editor.workspace.height')}<input aria-label={t('app.editor.workspace.customCanvasHeight')} className={field} disabled={disabled} type="number" inputMode="numeric" min="1" max="100" step="1" value={customCanvasHeight} onChange={e => setCustomCanvasHeight(e.target.value)} /></label><Button disabled={disabled} className="col-span-2" onClick={applyCustomCanvas}>{t('app.editor.workspace.applyCustomRatio')}</Button></div>}
                {size.height > size.width && <label className="block text-xs">{t('app.editor.safeArea.label')}<select data-testid="editor-safe-area-select" aria-label={t('app.editor.safeArea.label')} className={field} disabled={disabled} value={safeAreaGuideId} onChange={e => setSafeAreaGuideId(e.target.value)}>{SAFE_AREA_GUIDES.map(guide => <option key={guide.id} value={guide.id}>{t(guide.labelKey)}</option>)}</select><span className="mt-1 block text-[11px] text-vx-fg-muted">{t('app.editor.safeArea.help')}</span></label>}
                {!item && idlePanel}
            </aside>
        </div>
        <nav data-testid="editor-sections" aria-label={t("app.editor.workspace.mobileSections")} className="order-3 z-30 mx-2 mb-2 flex shrink-0 justify-center gap-1 rounded-full border border-vx-border bg-vx-panel/95 p-1 shadow-xl backdrop-blur lg:hidden">{MOBILE_STAGES.map(({id:value,key})=><button key={value} type="button" aria-pressed={mobileStage===value} className={`min-h-10 min-w-0 flex-1 truncate rounded-full px-2 text-xs font-bold ${mobileStage===value?'bg-vx-accent text-vx-accent-ink':'text-vx-fg-muted'}`} data-testid={`editor-stage-${value}`} onClick={()=>setMobileStage(value)}>{t(key)}</button>)}</nav>
        <div className={`order-2 ${mobileStage==='timeline'?(fitScreen?'flex min-h-0 flex-1 flex-col overflow-hidden':'block'):'hidden'} lg:block ${fitScreen?'lg:shrink lg:max-h-[36%] lg:overflow-y-auto lg:overscroll-contain':'lg:flex-none'}`} data-testid="editor-timeline-band"><div className={`flex min-h-10 shrink-0 items-center ${fitScreen?'lg:sticky lg:top-0 lg:z-10':''} gap-2 border-y border-vx-border bg-vx-panel px-2 sm:gap-3 sm:px-3`}><h2 className="text-sm font-semibold text-vx-fg-muted">{t("app.editor.workspace.timeline")}</h2><label className="flex min-w-0 flex-1 items-center gap-2 text-xs"><span className="sr-only">{t("app.editor.workspace.zoom")}</span><button type="button" aria-label={t("app.editor.workspace.zoomOut")} disabled={ppf<=.25} onClick={()=>setPpf(value=>stepTimelineZoom(value,-1))} className="grid size-9 shrink-0 place-items-center rounded border border-vx-border hover:border-vx-accent disabled:opacity-35 lg:size-7">−</button><input aria-label={t("app.editor.workspace.zoom")} aria-valuetext={t(pluralKey(t, locale, 'app.editor.workspace.pixels', ppf), { count: number(ppf) })} type="range" min={0.25} max={8} step={0.25} value={ppf} onChange={e => setPpf(Number(e.target.value))} className="min-w-0 w-full max-w-48 accent-vx-accent" /><button type="button" aria-label={t("app.editor.workspace.zoomIn")} disabled={ppf>=8} onClick={()=>setPpf(value=>stepTimelineZoom(value,1))} className="grid size-9 shrink-0 place-items-center rounded border border-vx-border hover:border-vx-accent disabled:opacity-35 lg:size-7">+</button><button type="button" aria-label={`${t("app.editor.workspace.fitAll")}, ${t("app.editor.workspace.fitWhole")}`} title={t("app.editor.workspace.fitTitle")} disabled={!total} onClick={fitTimeline} className="shrink-0 rounded border border-vx-border px-3 py-1.5 text-xs font-bold hover:border-vx-accent disabled:opacity-35">{t("app.editor.workspace.fitAll")}</button></label><span className="hidden font-vx-mono text-[10px] text-vx-fg-muted sm:inline">{locale === 'en' ? ppf.toFixed(2) : new Intl.NumberFormat(localeTag(locale), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(ppf)} {t('app.editor.workspace.pixelUnit')}</span></div>
        <div className="mx-2 mb-2">{guidance?.id === 'empty' ? <EditorEmptyState disabled={disabled} onAdd={() => { openMedia(); addMediaInput.current?.click(); }} /> : <GuidanceCard hint={translatedGuidance} onAction={openMedia} />}</div>
        <TrackTimeline previewMarks={(scenes && panel === 'Scenes') || (clipper && panel === 'Clips') ? scenePreview : undefined} height={fitScreen&&mobileStage==='timeline'?'100%':fitScreen?`min(${layout.timelineHeight}px, 45svh)`:layout.timelineHeight} onMediaDrop={(kind,id,start,lane)=>apply(sequence=>addSequenceClip(sequence,kind,id,{start,trackId:lane}))} blobs={blobs} loaded={loaded} tl={tl} frame={frame} selected={selected} selection={selection} ppf={ppf} disabled={disabled} snap={snap} follow={playing} onViewport={setTimelineViewport} onZoom={direction=>setPpf(value=>stepTimelineZoom(value,direction))} onSelect={selectClip} onTransition={openTransition} onSeek={seek} onTrim={(kind, id, edge, delta) => apply(sequence => trimSequence(sequence, kind, id, edge, delta))} onMove={(kind, id, at, lane, snap) => apply(sequence => moveSelection(sequence, selection, { track: kind, id }, at, lane, snap, frame))} onReorder={(id, direction) => apply(sequence => reorderSequenceTrack(sequence, id, direction))} onRemove={id => apply(sequence => removeSequenceTrack(sequence, id))} onTrack={(id, patch) => apply(sequence => updateSequenceTrack(sequence, id, patch))} /></div>
        <p className={`text-xs text-vx-fg-muted ${fitScreen?"hidden":""}`}>{t("app.editor.workspace.limits")}</p>
    </div>;
}
