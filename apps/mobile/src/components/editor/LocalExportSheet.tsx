import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Asset, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { createNativeEditorAudioExportDependencies, createNativeEditorLocalExportDependencies } from '../../lib/editorCompositorNative';
import { editorLocalExportSourceFrame, exportEditorMp4, type EditorLocalExportProgress, type EditorLocalExportResult } from '../../lib/editorLocalExport';
import { editorExportCode, editorExportFailureDetail, editorExportMessage, type EditorExportFailureDetail } from '../../lib/editorExportFailure';
import { exportEditorWav, releaseWavArtifact, type EditorAudioExportResult } from '../../lib/editorAudioExport';
import { editorMediaArtifacts } from '../../lib/editorMedia/artifacts';
import { fitExportSize } from '../../lib/editorMedia/exportLimits';
import { framesIn, type Canvas, type Timeline } from '../../lib/nativeEditorModel';
import { cloudSize, cloudSizeWithin, estimatedLocalAudioBytes, estimatedLocalExportBytes, localExportRates, phoneResolutions, secondsIn, selectedLocalExportDimensions,
    type LocalExportCodec, type LocalExportFrameRate, type LocalExportQuality, type LocalExportResolution } from '../../lib/editorLocalExportSize';
import { formatNumber, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { studioColors as colors } from '../../theme';
import { withEditorExportSources, type EditorExportSourceFailureCode, type EditorExportSourceResult } from '../../lib/editorExportSources';
import type { ApiClient } from '../../lib/api';
import { useSessionTask } from '../../auth/sessionTask';
import { editorFontStore } from '../../lib/editorFontFiles';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { ExportFootagePreview } from './ExportFootagePreview';
import { EditorSheetHeader } from './EditorSheetHeader';
import { confirmLibrarySave, LibrarySaveStatus, useLibrarySave } from './LocalExportLibrary';
import { LocalExportStage } from './LocalExportStage';
import { SoftClipsNote } from './SoftClipsNote';
import { useClipSizes } from './useClipSizes';
import { useExportLimits, useExportResolution } from './useExportResolution';
import { FinishedActions, FinishedVideo, usePublishTakesPhoneFiles } from './LocalExportFinished';
import { Button as UiButton, Chip, Icon, Text as UiText } from '../ui';
import type { MenuIcon } from '../../lib/menuIcons';
import { optionalEditorMediaModule } from '../../lib/editorMedia/native';
import { holdEditorWorker } from '../../lib/editorMedia/turns';
import type { EditorServerExportResolution } from '../../lib/editorExportPreferences';

type Props = { visible: boolean; api: Pick<ApiClient, 'request'>; account: string; projectId: string; name?: string; revision: number; timeline: Timeline; canvas: Canvas;
    localMediaUris: Readonly<Record<string, string>>; onClose(): void; onCloud(resolution?: EditorServerExportResolution): void; onPublish?(): void; onPrepare(): Promise<number | null | 'failed'>;
    onCommit(credits: number): Promise<number | null>; onBeginDelivery?(): Promise<number | null>; deliveryKey?(): string | undefined; onFinalize(key?: string): Promise<number | null>; onCancel(key?: string): Promise<boolean> };
type Phase = 'idle' | 'exporting' | 'verifying' | 'done' | 'error';
type Output = 'video' | 'audio';
// Where the fee of a paid export is. A file goes to Photos, the Library or the share sheet only when it is 'none' (nothing to pay) or 'settled'.
// Once authorization starts, only the server can confirm whether the fee is still refundable.
type Fee = 'none' | 'reserved' | 'asking' | 'begun' | 'settled';
type ExportArtifact = Extract<EditorLocalExportResult, { ok: true }>['artifact'] | Extract<EditorAudioExportResult, { ok: true }>['artifact'];
// Only the original account and project can reclaim a detached export. No UI,
// session tokens or editor callbacks are needed once the in-flight work ends.
type Hand = 'save' | 'share' | 'library';
type Delivery = { file: ExportArtifact; key?: string; credits: number; hand: Hand;
    state: 'reserved' | 'asking' | 'unknown' | 'reconciling' | 'refunded' | 'begun' | 'settled'; delivered: boolean; flight?: Promise<void> };
const detached = new Map<string, Promise<Delivery | null>>();
type ExportError = EditorExportSourceFailureCode | 'invalid-timeline' | 'unsupported-frame' | ReturnType<typeof editorExportMessage> | 'save-permission' | 'save-failed' | 'share-unavailable' | 'share-failed' | 'share-removed' | 'credit-check-failed' | 'credit-failed';
// Cloud rendering refuses picture and graphic clips (editor_render_unsupported media.image / media.graphic) and quotes no
// price for them, so a project with one exports on this device, where the compositor draws stills.
export const cloudExportRefusesStills = (timeline: Timeline): boolean =>
    timeline.video.some(clip => ['image', 'graphic'].includes(timeline.media[clip.mediaId ?? '']?.kind ?? ''));
export type LocalExportPhotoSaveResult = 'saved' | 'permission' | 'failed' | 'stale';
export async function saveLocalExportToPhotos(uri: string, isCurrent: () => boolean, dependencies = {
    requestPermission: () => requestPermissionsAsync(true), create: (value: string) => Asset.create(value),
}): Promise<LocalExportPhotoSaveResult> {
    try { const permission = await dependencies.requestPermission();
        if (!isCurrent()) return 'stale';
        if (!permission.granted) return 'permission';
        await dependencies.create(uri);
        return isCurrent() ? 'saved' : 'stale';
    } catch { return isCurrent() ? 'failed' : 'stale'; }
}
export type LocalExportShareResult = 'completed' | 'canceled' | 'unavailable' | 'failed';
export async function shareLocalExportWithCompletion(uri: string, mimeType: string,
    module = optionalEditorMediaModule()): Promise<LocalExportShareResult> {
    if (!module?.share) return 'unavailable';
    try {
        const result = await module.share(uri, mimeType);
        if (result?.ok !== true) return result?.code === 'share-unavailable' ? 'unavailable' : 'failed';
        return result.completed === true ? 'completed' : 'canceled';
    } catch { return 'failed'; }
}
/** A phone that cannot do this still exports, so a failure here is not shown. */
export function keepScreenAwake(on: boolean, module = optionalEditorMediaModule()): void {
    try { void module?.keepAwake?.(on)?.catch(() => undefined); } catch { /* The export goes on. */ }
}
export const localExportInterruptedState = (taskCurrent: boolean, aborted: boolean): { phase: Phase; error: ExportError | null } =>
    !taskCurrent ? { phase: 'error', error: 'stale' } : aborted ? { phase: 'idle', error: null } : { phase: 'error', error: 'picture-failed' };
export function LocalExportSheet(props: Props) {
    return <ExportSession key={JSON.stringify([props.account, props.projectId])} {...props} />;
}

function ExportSession({ visible, api, account, projectId, name = '', revision, timeline, canvas, localMediaUris, onClose, onCloud, onPublish, onPrepare, onCommit,
    onBeginDelivery = async () => revision, deliveryKey, onFinalize, onCancel }: Props) {
    const insets = useOptionalSafeAreaInsets();
    const beginSessionTask = useSessionTask();
    const [phase, setPhase] = useState<Phase>('idle'), [error, setError] = useState<ExportError | null>(null);
    const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
    useEffect(() => { if (error) scroll.current?.scrollTo?.({ y: 0, animated: false }); }, [error, phase]);
    const [failureCode, setFailureCode] = useState<string | null>(null);
    // The same line for the person, for support and for this phone's own log. It is not sent anywhere.
    const showFailure = (detail: EditorExportFailureDetail | undefined) => { if (!detail) return;
        const code = editorExportCode(detail); setFailureCode(code); console.warn(`[editor-export] ${code}`); };
    const [progress, setProgress] = useState<EditorLocalExportProgress | null>(null);
    const showInterrupted = (stage: EditorExportFailureDetail['stage']) => {
        setError('interrupted'); setProgress(null); setPhase('error'); showFailure(editorExportFailureDetail(stage, { code: 'interrupted' })); };
    const [artifact, setArtifact] = useState<ExportArtifact | null>(null), [output, setOutput] = useState<Output>('video');
    const [quality, setQuality] = useState<LocalExportQuality>('standard'), [codec, setCodec] = useState<LocalExportCodec>('h264');
    const stillsOnPhone = useMemo(() => cloudExportRefusesStills(timeline), [timeline]);
    const controller = useRef<AbortController | null>(null), starting = useRef(false), limits = useExportLimits(visible), measure = useClipSizes(api, localMediaUris);
    const { chosen: chosenResolution, isPicked, pick: pickResolution } = useExportResolution({ visible, account, timeline, canvas, limits, measure, isBusy: () => starting.current || controller.current !== null });
    const onPhone = phoneResolutions(limits), resolution: LocalExportResolution = stillsOnPhone && !onPhone.includes(chosenResolution) ? '720p' : chosenResolution;
    const chosenSize = selectedLocalExportDimensions(canvas, resolution), outputSize = onPhone.includes(resolution) ? fitExportSize(chosenSize, limits) : chosenSize;
    const [frameRate, setFrameRate] = useState<LocalExportFrameRate>([24, 25, 30, 60].includes(timeline.fps) ? timeline.fps as LocalExportFrameRate : 30);
    const [autoSave, setAutoSave] = useState(true), [saved, setSaved] = useState(false), [savingPhoto, setSaving] = useState(false), [confirming, setConfirming] = useState(false);
    const [pendingCredits, setPendingCredits] = useState<number | null>(null);
    const library = useLibrarySave(api, artifact?.kind === 'mp4' ? artifact : null, name, visible), saving = savingPhoto || library.saving;
    const exportIdentity = `${projectId}:${revision}`;
    const contentIdentity = useMemo(() => JSON.stringify([timeline, canvas]), [timeline, canvas]);
    const mounted = useRef(true), latestArtifact = useRef(artifact), lastIdentity = useRef(exportIdentity),
        lastContentIdentity = useRef(contentIdentity), saveToken = useRef(0), fee = useRef<Fee>('none'), wanted = useRef<Hand>('save'), content = useRef({ timeline, canvas }); latestArtifact.current = artifact; content.current = { timeline, canvas };
    const releaseArtifact = (value: ExportArtifact) => value.kind === 'wav' ? Promise.resolve(releaseWavArtifact(value))
        : editorMediaArtifacts.release(projectId, value.artifactId).then(() => undefined);
    const scope = JSON.stringify([account, projectId]);
    const delivery = useRef<Delivery | null>(null);
    const returnable = () => fee.current === 'reserved';
    const detach = (job: Delivery) => {
        delivery.current = null;
        const pending = (async () => {
            await job.flight;
            if (job.state === 'unknown') {
                const refunded = await onCancel(job.key).catch(() => null);
                if (refunded === null) { job.state = 'reconciling'; return job; }
                if (!refunded) { job.state = 'begun'; return job; }
            } else if (!job.delivered && job.state !== 'refunded') return job;
            await releaseArtifact(job.file).catch(() => undefined);
            return null;
        })();
        detached.set(scope, pending);
        void pending.then(result => { if (!result && detached.get(scope) === pending) detached.delete(scope); });
    };
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false; controller.current?.abort();
            const value = latestArtifact.current; latestArtifact.current = null;
            if (delivery.current && delivery.current.state !== 'reserved') detach(delivery.current);
            else {
                if (returnable()) void onCancel().catch(() => false);
                if (value) void releaseArtifact(value).catch(() => undefined);
            }
            fee.current = 'none';
        };
    }, [scope]);
    useEffect(() => {
        const pending = detached.get(scope);
        if (!visible || !pending) return;
        let active = true;
        setPhase('verifying'); setConfirming(true);
        void pending.then(job => {
            if (!active) return;
            setConfirming(false);
            if (!job || detached.get(scope) !== pending) { setPhase('idle'); return; }
            detached.delete(scope);
            delivery.current = job; latestArtifact.current = job.file; setArtifact(job.file);
            wanted.current = job.hand; setOutput(job.file.kind === 'wav' ? 'audio' : 'video');
            fee.current = job.state === 'settled' ? 'settled' : 'begun';
            const ready = job.state === 'settled';
            setError(ready ? null : 'credit-failed'); setPendingCredits(ready ? null : job.credits);
            setPhase(ready ? 'done' : 'error');
        });
        return () => { active = false; };
    }, [scope, visible]);
    const clearExport = () => {
        delivery.current = null;
        fee.current = 'none'; saveToken.current += 1;
        const value = latestArtifact.current; latestArtifact.current = null; if (value) void releaseArtifact(value).catch(() => undefined);
        setArtifact(null); setError(null); setFailureCode(null); setProgress(null); setSaved(false); setSaving(false); setPendingCredits(null); setPhase('idle');
    };
    useEffect(() => {
        const identityChanged = lastIdentity.current !== exportIdentity, contentChanged = lastContentIdentity.current !== contentIdentity;
        if (!identityChanged && !contentChanged) return;
        const sameProject = lastIdentity.current.startsWith(`${projectId}:`);
        // A file that is being settled, or is settled, stays until the person closes the sheet.
        if (sameProject && (visible || delivery.current?.flight) && latestArtifact.current && ['asking', 'begun', 'settled'].includes(fee.current)) return;
        lastIdentity.current = exportIdentity; lastContentIdentity.current = contentIdentity;
        if (sameProject && !contentChanged && latestArtifact.current && fee.current !== 'none') return;
        controller.current?.abort(); controller.current = null;
        if (delivery.current?.state === 'unknown' || delivery.current?.state === 'reconciling' || delivery.current?.state === 'begun') {
            detach(delivery.current); latestArtifact.current = null;
        } else if (returnable()) void onCancel().catch(() => false);
        clearExport();
    }, [contentIdentity, exportIdentity, pendingCredits, projectId, visible]);
    // A dark screen stops the export, so the screen stays on from the first frame until the file is saved or the export ends.
    const working = visible && (phase === 'exporting' || phase === 'verifying' || saving);
    useEffect(() => { if (!working) return; keepScreenAwake(true); return () => keepScreenAwake(false); }, [working]);
    const cancelReservation = async () => {
        if (!returnable()) return;
        fee.current = 'none'; setPendingCredits(null);
        await onCancel().catch(() => false);
    };
    // Leaving before the file was handed over returns the fee, so the file goes too.
    const dropUnsettled = () => {
        if (!returnable()) return;
        if (delivery.current?.state === 'unknown') {
            detach(delivery.current); latestArtifact.current = null; fee.current = 'none';
            setArtifact(null); setError(null); setPendingCredits(null); setPhase('idle'); return;
        }
        delivery.current = null;
        const value = latestArtifact.current; latestArtifact.current = null; if (value) void releaseArtifact(value).catch(() => undefined);
        setArtifact(null); setError(null); setPhase('idle'); void cancelReservation();
    };
    const closeDisabled = phase === 'exporting' || phase === 'verifying' || saving || confirming;
    // The buttons lock with the next drawing of the sheet. These say it in the same moment.
    const locked = () => starting.current || controller.current !== null || fee.current === 'asking';
    const close = () => { if (!closeDisabled && !locked()) { dropUnsettled(); onClose(); } };
    // Says yes when nothing is left to pay. It comes before every save and share, and on no other answer does the file leave the app.
    const settle = async (target: ExportArtifact, sessionCurrent: () => boolean): Promise<boolean> => {
        if (latestArtifact.current?.artifactId !== target.artifactId) return false;
        if (fee.current === 'none' || fee.current === 'settled') return true;
        if (fee.current === 'asking') return false;
        const job = delivery.current;
        if (!job) return false;
        setConfirming(true); setError(null); setPhase('verifying');
        const ask = async (step: () => Promise<number | null>) => await step().catch(() => null) !== null;
        const owns = () => mounted.current && delivery.current === job;
        if (job.state === 'reconciling') {
            // A lost PATCH followed by a lost cancellation. Only retry the original
            // cancellation. Never authorize a new payment to recover an old file.
            const refunded = await onCancel(job.key).catch(() => null);
            if (refunded === true) {
                job.state = 'refunded';
                if (owns()) {
                    delivery.current = null; latestArtifact.current = null; fee.current = 'none';
                    setArtifact(null); setPendingCredits(null); setConfirming(false); setPhase('idle');
                    await releaseArtifact(target).catch(() => undefined);
                }
                return false;
            }
            if (refunded === false) job.state = 'begun';
        } else if (job.state !== 'begun') {
            fee.current = 'asking'; job.state = 'asking';
            job.state = await ask(onBeginDelivery) ? 'begun' : 'unknown';
        }
        const yes = job.state === 'begun' && sessionCurrent() && await ask(() => onFinalize(job.key));
        if (yes) job.state = 'settled';
        if (!owns()) return false;
        setConfirming(false);
        fee.current = job.state === 'unknown' ? 'reserved' : 'begun';
        if (!sessionCurrent()) { setError('stale'); setPhase('error'); return false; }
        if (!yes) { setError('credit-failed'); setPhase('error'); return false; }
        fee.current = 'settled'; setPendingCredits(null); setPhase('done'); return true;
    };
    const saveFile = async (target: ExportArtifact, sessionCurrent: () => boolean) => {
        const token = ++saveToken.current; setSaving(true);
        const stillCurrent = () => mounted.current && sessionCurrent() && latestArtifact.current?.artifactId === target.artifactId;
        const job = delivery.current;
        const outcome = await saveLocalExportToPhotos(target.uri, stillCurrent);
        if (job && outcome === 'saved') job.delivered = true;
        if (!mounted.current || saveToken.current !== token) return;
        if (stillCurrent()) {
            if (outcome === 'saved') setSaved(true);
            else if (outcome === 'permission') setError('save-permission');
            else if (outcome === 'failed') setError('save-failed');
        }
        else if (!sessionCurrent()) { setError('stale'); setPhase('error'); }
        setSaving(false);
    };
    const shareFile = async (target: ExportArtifact) => {
        const mimeType = target.kind === 'wav' ? 'audio/wav' : 'video/mp4';
        if (fee.current === 'settled') {
            const token = ++saveToken.current; setSaving(true);
            const job = delivery.current;
            const outcome = await shareLocalExportWithCompletion(target.uri, mimeType);
            if (job && outcome === 'completed') job.delivered = true;
            if (!mounted.current || saveToken.current !== token) return;
            setSaving(false);
            if (outcome !== 'completed' && outcome !== 'canceled') setError(outcome === 'unavailable' ? 'share-unavailable' : 'share-failed');
            return;
        }
        try {
            if (!await Sharing.isAvailableAsync()) { setError('share-unavailable'); return; }
            await Sharing.shareAsync(target.uri, { mimeType });
        } catch { setError('share-failed'); }
    };
    const libraryFile = async (target: ExportArtifact) => { const job = delivery.current; if (await library.save(target) && job) job.delivered = true; };
    const deliver = async (target: ExportArtifact, hand: Hand, sessionCurrent = beginSessionTask().current) => {
        if (!mounted.current || latestArtifact.current !== target || delivery.current?.flight || !sessionCurrent()) return;
        wanted.current = hand;
        const job = delivery.current;
        const run = async () => {
            if (!await settle(target, sessionCurrent) || !mounted.current || latestArtifact.current !== target || !sessionCurrent()) return;
            await (hand === 'save' ? saveFile(target, sessionCurrent) : hand === 'library' ? libraryFile(target) : shareFile(target));
        };
        if (!job) return run();
        job.hand = hand; job.flight = run();
        try { await job.flight; } finally { job.flight = undefined; }
    };
    const reserve = async () => {
        setConfirming(true); setFailureCode(null);
        const expectedCredits = await onPrepare().catch(() => null);
        if (!mounted.current) return null;
        if (expectedCredits === 'failed' || expectedCredits === null) setConfirming(false);
        if (expectedCredits === 'failed') { setError('credit-check-failed'); setPhase('error'); return null; }
        if (expectedCredits === null) return null;
        // The export is made from the content that is reserved here, also when the project changes meanwhile.
        const frozen = JSON.parse(JSON.stringify(content.current)) as typeof content.current;
        // The sheet stays until the reservation answers: each request behind it has its own time limit, so this ends too.
        const reservedRevision = await onCommit(expectedCredits).catch(() => null);
        if (!mounted.current) return null;
        setConfirming(false);
        if (reservedRevision === null) { setError('credit-failed'); setPhase('error'); return null; }
        const requiresSettlement = expectedCredits > 0;
        delivery.current = null;
        fee.current = requiresSettlement ? 'reserved' : 'none'; setPendingCredits(requiresSettlement ? expectedCredits : null);
        const abort = new AbortController(), task = beginSessionTask(); controller.current = abort;
        setArtifact(null); setError(null); setProgress(null); setSaved(false); setSaving(false); setPhase('exporting');
        return { ...frozen, abort, task, expectedCredits, key: deliveryKey?.() };
    };
    const cloudIsPrimary = output === 'video' && !onPhone.includes(resolution);
    // Sizes are on show for video only, so a sound export leaves the cloud screen on its own last size.
    // A size that the person did not pick now is lowered to one that cloud export takes at this length.
    const cloudResolution: EditorServerExportResolution | undefined = output === 'audio' ? undefined : isPicked ? cloudSize(resolution) : cloudSizeWithin(resolution, secondsIn(timeline));
    const start = async () => {
        if (controller.current || starting.current || confirming || detached.has(scope)) return;
        // A size that this phone cannot make goes to the server encoder, instead of silently
        // writing a smaller file while the sheet still names the larger one.
        if (cloudIsPrimary) { onCloud(cloudResolution); return; }
        // One press at a time, from the fee question until the export has its controller.
        starting.current = true;
        // The fee saves the document, and that starts new sound reads. They wait until the export ends.
        const letGo = holdEditorWorker();
        try {
            const run = await reserve().finally(() => { starting.current = false; });
            if (run) await exportFile(run, letGo);
        } finally { letGo(); }
    };
    const exportFile = async (run: NonNullable<Awaited<ReturnType<typeof reserve>>>, ended: () => void) => {
        const { timeline: frozen, canvas: frozenCanvas, abort, task } = run, current = () => controller.current === abort;
        if (artifact) await releaseArtifact(artifact).catch(() => undefined);
        const size = fitExportSize(selectedLocalExportDimensions(frozenCanvas, resolution), limits), rates = localExportRates(quality, size, secondsIn(frozen), limits);
        let prepared: EditorExportSourceResult<EditorLocalExportResult | EditorAudioExportResult>;
        try { prepared = await withEditorExportSources<EditorLocalExportResult | EditorAudioExportResult>({ api, task, account, projectId, timeline: frozen, localMediaUris, signal: abort.signal }, materialized => {
            const sources = { ...materialized, ...editorFontStore.exportSources(projectId, frozen.fonts ?? []) };
            return output === 'audio'
                ? exportEditorWav({ timeline: frozen, limits, signal: abort.signal, onProgress: next => {
                    if (mounted.current && controller.current === abort && task.current()) setProgress({ stage: next < .8 ? 'preparing' : 'finishing', value: next,
                        frame: Math.round(framesIn(frozen) * next), frames: framesIn(frozen) });
                } }, createNativeEditorAudioExportDependencies(account, projectId, frozen, sources, limits))
                : exportEditorMp4({ timeline: frozen, fps: frameRate, ...size, ...rates, limits,
                    codec, signal: abort.signal, onProgress: value => { if (mounted.current && controller.current === abort && task.current()) setProgress(value); } },
                createNativeEditorLocalExportDependencies(account, projectId, frozen, sources, limits));
        });
        } catch {
            const owns = current();
            if (owns) controller.current = null;
            if (mounted.current && owns) { const next = localExportInterruptedState(task.current(), abort.signal.aborted);
                // The message speaks of a code, so there is always one.
                const detail = editorExportFailureDetail('start', undefined), unexplained = next.error === 'picture-failed';
                setError(unexplained ? editorExportMessage(detail, output === 'audio') : next.error); setPhase(next.phase); setProgress(null);
                if (unexplained) showFailure(detail); }
            // A run that is no longer the current one has no fee here: the one that replaced it did that.
            if (owns) await cancelReservation();
            return;
        }
        ended();
        if (!mounted.current || !current() || !task.current()) {
            const owns = current();
            if (owns) controller.current = null;
            if (mounted.current && owns) { const next = localExportInterruptedState(task.current(), abort.signal.aborted);
                setError(next.error); setPhase(next.phase); setProgress(null); }
            // First the fee, then the file: while the file goes, a new export can already have its own fee.
            const returned = owns ? cancelReservation() : null;
            if (prepared.ok && prepared.value.ok) await releaseArtifact(prepared.value.artifact).catch(() => undefined);
            await returned; return;
        }
        controller.current = null;
        if (!prepared.ok) {
            // Only the person's own Cancel ends without a word.
            if (abort.signal.aborted) { setError(null); setProgress(null); setPhase('idle'); }
            else if (prepared.code === 'cancelled') showInterrupted('sources');
            else { setError(prepared.code); setPhase('error'); if (prepared.code !== 'stale') showFailure(editorExportFailureDetail('sources', prepared)); }
            await cancelReservation();
            return;
        }
        const result = prepared.value;
        if (abort.signal.aborted) {
            // A Cancel just before the file was handed over: nothing is saved to Photos and no fee is kept.
            setError(null); setProgress(null); setPhase('idle');
            const returned = cancelReservation();
            if (result.ok) await releaseArtifact(result.artifact).catch(() => undefined);
            await returned; return;
        }
        if (result.ok) {
            // Paid credits are reserved before rendering. Only a paid export is
            // settled before it is handed over; covered and rollout-disabled
            // exports retain the ordinary Photos/share behavior.
            if (run.expectedCredits > 0) delivery.current = { file: result.artifact, credits: run.expectedCredits,
                key: run.key, state: 'reserved', hand: 'save', delivered: false };
            latestArtifact.current = result.artifact; setArtifact(result.artifact);
            setPhase('done'); setProgress(null);
            if (autoSave && result.artifact.kind === 'mp4') await deliver(result.artifact, 'save', task.current);
        }
        else if (result.code === 'cancelled') { showInterrupted('start'); await cancelReservation(); }
        else { const detail = result.detail ?? editorExportFailureDetail('start', result);
            setError(result.code === 'invalid-timeline' ? 'invalid-timeline' : result.code === 'unsupported-frame' ? 'unsupported-frame'
            : editorExportMessage(detail, output === 'audio')); setPhase('error'); if (result.code !== 'invalid-timeline') showFailure(detail); await cancelReservation(); }
    };
    const retry = async () => { const kept = latestArtifact.current; if (kept && !confirming) await deliver(kept, wanted.current); };
    const save = async () => { if (!artifact || artifact.kind !== 'mp4' || saving) return; setError(null); await deliver(artifact, 'save'); };
    const share = async () => { if (!artifact || saving) return; if (fee.current !== 'none') setError(null); await deliver(artifact, 'share'); };
    const keepInLibrary = () => { if (!artifact || saving || library.refuses(artifact)) return; confirmLibrarySave(() => { setError(null); void deliver(artifact, 'library'); }); };
    // A paid file that has not reached Photos, the Library or the share sheet yet is never thrown away for a new export.
    const canExportAgain = !saving && (delivery.current?.delivered ?? fee.current === 'none');
    const exportAgain = () => {
        if (!canExportAgain || locked()) return;
        // The edit may have changed while the finished file was showing; the next export starts from what is there now.
        lastIdentity.current = exportIdentity; lastContentIdentity.current = contentIdentity;
        clearExport();
    };
    const openCloud = () => { if (locked()) return; dropUnsettled(); onCloud(cloudResolution); };
    const onReadyScreen = phase === 'idle' || phase === 'error' && pendingCredits === null;
    // Publish starts from Photos, so it comes after the save. By then any fee is settled.
    const publishOpen = usePublishTakesPhoneFiles(api, phase === 'done' && artifact?.kind === 'mp4');
    const canPublish = Boolean(onPublish) && publishOpen && saved && artifact?.kind === 'mp4';
    const publish = () => { if (closeDisabled || locked()) return; close(); onPublish?.(); };
    const value = Math.round((progress?.value ?? 0) * 100), messageKey = error ? `editorLocalExport.${error}` as Parameters<typeof t>[0] : null;
    const empty = framesIn(timeline) === 0, format = (artifact?.kind ?? (output === 'audio' ? 'wav' : 'mp4')).toUpperCase();
    const stage = progress?.stage === 'finishing' ? t('editorLocalExport.finishing', { format }) : t(`editorLocalExport.${progress?.stage ?? 'preparing'}` as Parameters<typeof t>[0]);
    const announcedValue = Math.floor(value / 10) * 10;
    const announcement = messageKey ? t(messageKey) : phase === 'done' && artifact ? t('editorLocalExport.done', { format, size: formatNumber(artifact.size / 1_000_000, 1) })
        : phase === 'verifying' ? t('editorLocalExport.verifying')
        : phase === 'exporting' ? `${stage}. ${t('editorLocalExport.progress', {
            percent: announcedValue,
        })}` : null;
    useAnnouncement(visible ? announcement : null);
    return <Modal visible={visible} transparent animationType="none" onRequestClose={close}><View style={styles.backdrop} onAccessibilityEscape={close}>
        <View style={styles.sheet}><EditorSheetHeader title={t('editorLocalExport.title')} closeLabel={t('editorServerExport.close')} closeDisabled={closeDisabled} onClose={close} />
        <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={[styles.content, { paddingBottom: Math.max(24, insets.bottom + 12), paddingLeft: Math.max(24, insets.left + 16),
            paddingRight: Math.max(24, insets.right + 16) }]}>
        {onReadyScreen ? <Text style={styles.text}>{t('editorLocalExport.help', { format })}</Text> : null}
        {phase === 'exporting' ? <><UiText variant="display" style={styles.percent}>{t('editorLocalExport.progress', { percent: value })}</UiText>
            <UiText variant="body" style={styles.centered}>{t('editorLocalExport.keepOpen')}</UiText>
            {output === 'video' ? <LocalExportStage canvas={canvas} percent={value} label={stage}><ExportFootagePreview timeline={timeline}
                frame={editorLocalExportSourceFrame(timeline, progress?.frame ?? 0, frameRate)} api={api} localMediaUris={localMediaUris} style={StyleSheet.absoluteFill} /></LocalExportStage>
                : <View accessible accessibilityRole="progressbar" accessibilityLabel={stage} accessibilityValue={{ min: 0, max: 100, now: value }} style={styles.track}><View style={[styles.fill, { width: `${value}%` }]} /></View>}
            <UiText variant="body" style={styles.centered}>{stage}</UiText>
            <Button icon="close" label={t('editorScenes.cancel')} onPress={() => controller.current?.abort()} /></> : null}
        {phase === 'verifying' ? <Text style={styles.text}>{t('editorLocalExport.verifying')}</Text> : null}
        {messageKey ? <Text style={styles.error}>{t(messageKey)}</Text> : null}
        {phase === 'error' && failureCode ? <Text selectable style={styles.help}>{t('editorLocalExport.code', { code: failureCode })}</Text> : null}
        {phase === 'error' && artifact && pendingCredits !== null ? <Button icon="swap" label={t('musicExport.retry')} disabled={confirming} onPress={() => void retry()} /> : null}
        {phase === 'idle' || phase === 'error' && pendingCredits === null ? <>{phase === 'idle' && empty ? <View style={styles.readyCard}><Text style={styles.readyTitle}>{t('editor.previewEmpty')}</Text></View> : phase === 'idle' ? <View style={styles.readyCard}><View style={styles.readyIcon}><Icon name={output === 'audio' ? 'audio' : 'video'} size={24} tint={colors.accent} /></View><View style={{ flex: 1 }}><Text style={styles.readyTitle}>{t('editorParity.readyToExport')}</Text><Text style={styles.readyMeta}>{output === 'audio' ? t('editorParity.audioExportMeta', { size: formatNumber(estimatedLocalAudioBytes(timeline) / 1_000_000, 1) }) : t('editorParity.videoExportMeta', { ...outputSize, fps: frameRate, size: formatNumber(estimatedLocalExportBytes(timeline, quality, outputSize, limits) / 1_000_000, 1) })}</Text></View></View> : null}
            <Label icon="film" text={t('editorParity.output')} /><View accessibilityRole="radiogroup" accessibilityLabel={t('editorParity.output')} style={styles.outputSegment}>{(['video', 'audio'] as const).map(value => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={t(value === 'video' ? 'editorSimple.video' : 'editorParity.audioOnly')} accessibilityState={{ checked: output === value }} onPress={() => setOutput(value)} style={[styles.outputChoice, output === value && styles.outputSelected]}><Text style={output === value ? styles.outputSelectedText : styles.outputChoiceText}>{t(value === 'video' ? 'editorSimple.video' : 'editorParity.audioOnly')}</Text></Pressable>)}</View>
            {output === 'video' ? <><Label icon="monitorPlay" text={t('editorParity.resolution')} />
            <View accessibilityRole="radiogroup" accessibilityLabel={t('editorParity.resolution')} style={styles.row}>{(stillsOnPhone ? onPhone : ['720p', '1080p', '4k'] as const).map(value => <Chip key={value} accessibilityRole="radio" label={rawText(String(value === '4k' ? t('editorParity.fourK') : value.toUpperCase()))} accessibilityLabel={value === '4k' ? t('editorParity.fourK') : value.toUpperCase()} accessibilityState={{ checked: resolution === value }} selected={resolution === value} onPress={() => pickResolution(value)} />)}</View>
            {resolution === '4k' && cloudIsPrimary ? <Text style={styles.help}>{t('editorParity.fourKHelp')}</Text> : null}
            <SoftClipsNote timeline={timeline} measure={measure} width={outputSize.width} height={outputSize.height} sizeName={resolution === '4k' ? t('editorParity.fourK') : resolution.toUpperCase()} />
            {stillsOnPhone ? <Text style={styles.help}>{t('editorLocalExport.stillsPhoneOnly')}</Text> : null}
            <Label icon="gauge" text={t('editorParity.frameRate')} />
            <View accessibilityRole="radiogroup" accessibilityLabel={t('editorParity.frameRate')} style={styles.row}>{([24, 25, 30, 60] as const).map(value => <Chip key={value} accessibilityRole="radio" label={rawText(String(value))} accessibilityLabel={t('editorParity.fps', { n: value })} accessibilityState={{ checked: frameRate === value }} selected={frameRate === value} onPress={() => setFrameRate(value)} />)}</View>
            <Label icon="sliders" text={t('editorLocalExport.quality')} />
            <View accessibilityRole="radiogroup" accessibilityLabel={rawText(t('editorLocalExport.quality'))} style={styles.row}>{(['compact', 'standard', 'high'] as const).map(value => <Chip key={value} accessibilityRole="radio" label={rawText(String(t(`editorLocalExport.quality.${value}` as Parameters<typeof t>[0])))} accessibilityLabel={rawText(t(`editorLocalExport.quality.${value}` as Parameters<typeof t>[0]))} accessibilityState={{ checked: quality === value }} selected={quality === value} onPress={() => setQuality(value)} />)}</View>
            <Label icon="cpu" text={t('editorLocalExport.codec')} />
            <View accessibilityRole="radiogroup" accessibilityLabel={rawText(t('editorLocalExport.codec'))} style={styles.row}>{(['h264', 'hevc'] as const).map(value => <Chip key={value} accessibilityRole="radio" label={rawText(String(t(`editorLocalExport.codec.${value}` as Parameters<typeof t>[0])))} accessibilityLabel={rawText(t(`editorLocalExport.codec.${value}` as Parameters<typeof t>[0]))} accessibilityState={{ checked: codec === value }} selected={codec === value} onPress={() => setCodec(value)} />)}</View>
            <Text style={styles.text}>{t(codec === 'hevc' ? 'editorLocalExport.codec.hevcHelp' : 'editorLocalExport.codec.h264Help')}</Text>
            <Text style={styles.text}>{t('editorLocalExport.estimate', { size: formatNumber(estimatedLocalExportBytes(timeline, quality, outputSize, limits) / 1_000_000, 1) })}</Text>
            <View style={styles.switchRow}><Text style={styles.text}>{t('editorLocalExport.autoSave')}</Text><Switch accessibilityLabel={rawText(t('editorLocalExport.autoSave'))}
                value={autoSave} onValueChange={setAutoSave} /></View></> : <Text style={styles.help}>{t('editorParity.audioExportHelp')}</Text>}</> : null}
        {artifact && phase === 'done' ? <><UiText variant="title2" accessibilityRole="header" style={styles.centered}>{t('editorServerExport.done')}</UiText>
            {artifact.kind === 'mp4' ? <LocalExportStage canvas={canvas} percent={null}>{pendingCredits === null ? <FinishedVideo uri={artifact.uri} label={t('editorServerExport.done')} /> : <ExportFootagePreview timeline={timeline} frame={0} api={api} localMediaUris={localMediaUris} style={StyleSheet.absoluteFill} />}</LocalExportStage> : null}
            <UiText variant="body" style={styles.centered}>{t('editorLocalExport.done', { format, size: formatNumber(artifact.size / 1_000_000, 1) })}</UiText>
            {artifact.kind === 'wav' ? <Text style={styles.help}>{t('editorParity.shareWavHelp')}</Text>
                : savingPhoto || saved ? <UiText variant="body" style={styles.centered}>{t(savingPhoto ? 'editorLocalExport.saving' : 'editorLocalExport.saved')}</UiText> : null}
            <LibrarySaveStatus library={library} />
            {canPublish ? <UiText variant="body" style={styles.centered}>{t('editorLocalExport.publishHint')}</UiText> : null}
            <FinishedActions actions={[
                ...(canPublish ? [{ icon: 'broadcast' as const, text: t('tabs.publish'), label: t('tabs.publish'), main: true, disabled: saving, onPress: publish }] : []),
                ...(artifact.kind === 'mp4' && !saved && !saving ? [{ icon: 'arrowDown' as const, text: t('musicExport.save'), label: t('editorLocalExport.save'), main: true, onPress: () => void save() }] : []),
                ...(library.offered && library.step?.result !== 'saved' ? [{ icon: 'folder' as const, text: t('tabs.library'), label: t('editorLibrarySave.save'), disabled: saving, onPress: keepInLibrary }] : []),
                { icon: 'send', text: t('cinema.share.share'), label: t('editorServerExport.share'), disabled: saving, onPress: () => void share() },
                ...(canExportAgain ? [{ icon: 'swap' as const, text: t('editorLocalExport.again'), label: t('editorLocalExport.again'), onPress: exportAgain }] : []),
            ]} /></> : null}
        {phase !== 'exporting' && phase !== 'verifying' && !saving && !stillsOnPhone && !(onReadyScreen && (cloudIsPrimary || empty)) ? <Button icon="globe" label={t('editorLocalExport.cloud')} disabled={confirming} onPress={openCloud} /> : null}<Button variant="tertiary" icon="close" label={t('editorServerExport.close')} disabled={closeDisabled} onPress={close} />
        </ScrollView>
        {onReadyScreen ? <View style={[styles.footer, { paddingBottom: Math.max(16, insets.bottom), paddingLeft: Math.max(24, insets.left + 16), paddingRight: Math.max(24, insets.right + 16) }]}>
            <Button variant="primary" icon={cloudIsPrimary ? 'globe' : output === 'audio' ? 'waveform' : 'film'} label={cloudIsPrimary ? t('editorLocalExport.cloud') : output === 'audio' ? t('editorParity.exportAudio') : t('editorLocalExport.start')} disabled={confirming || empty} onPress={() => void start()} /></View> : null}
        </View></View></Modal>;
}
function Button({ label, disabled = false, onPress, variant = 'secondary', icon }: { label: string; disabled?: boolean; onPress(): void; variant?: 'primary' | 'secondary' | 'tertiary'; icon?: MenuIcon }) {
    return <UiButton label={label} icon={icon} variant={variant} size="md" disabled={disabled} onPress={onPress} />;
}
function Label({ icon, text }: { icon: MenuIcon; text: string }) { return <View style={styles.labelRow}><Icon name={icon} size={20} tint={colors.muted} /><Text style={styles.label}>{text}</Text></View>; }
const styles = StyleSheet.create({ backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#0009' }, sheet: { maxHeight: '90%', backgroundColor: colors.background }, scroll: { flexShrink: 1 }, content: { padding: 24, paddingTop: 16, gap: 12 }, footer: { paddingTop: 12, backgroundColor: colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    label: { color: colors.text, fontSize: 14, fontWeight: '700' }, text: { color: colors.text, fontSize: 16 }, error: { color: colors.danger, fontSize: 16 },
    percent: { color: colors.text, textAlign: 'center', fontVariant: ['tabular-nums'] }, centered: { color: colors.text, textAlign: 'center' },
    readyCard: { minHeight: 82, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.accentSoft }, readyIcon: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: `${colors.accent}28` }, readyTitle: { color: colors.text, fontSize: 17, fontWeight: '700' }, readyMeta: { marginTop: 3, color: colors.muted, fontSize: 13 },
    outputSegment: { height: 44, flexDirection: 'row', padding: 3, borderRadius: 22, backgroundColor: colors.surface }, outputChoice: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 19 }, outputSelected: { backgroundColor: colors.text }, outputSelectedText: { color: colors.background, fontWeight: '700' }, outputChoiceText: { color: colors.text, fontWeight: '700' }, help: { color: colors.muted, fontSize: 14, lineHeight: 20 }, settingRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, settingValue: { color: colors.accent, fontSize: 16, fontWeight: '700' },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }, switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    track: { height: 6, backgroundColor: colors.muted, borderRadius: 3, overflow: 'hidden' }, fill: { height: 6, backgroundColor: colors.accent } });
