import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../../auth/AuthProvider';
import { isOffline, subscribe } from '../networkState';
import { t } from '../i18n';
import { useAnnouncement } from '../useAnnouncement';
import type { BeatDoc } from './doc';
import { loadNativeOfflineContext, OfflineUnavailable, withWindowOfflineContext } from './nativeContext';
import { ExportFailure, renderNativeExport, type ExportFile } from './exportRender';
import { shareBeatExport, sweepBeatExports } from './exportFiles';
import { checkMixdownOwner, checkMixdownTask, createMixdownSaver, mixdownCode, mixdownErrorKey, ownedByOther, preflightMixdownSave, probeMixdownSave, recordOwner, type MixdownProbe, type MixdownTask, type SavedMixdown } from './mixdownSave';
import type { ExportOptions } from './exportShared';
import { createNativeExportAssetSession, type NativeExportAssetSession } from './nativeExportAssets';
import type { NativeHeldAssets } from './nativeHeldAssets';
import { replacementUnderway } from './recordingFinalizers';
import { beatStore } from './store';

export type ExportState = 'opening' | 'ready' | 'unavailable' | 'rendering' | 'sharing' | 'paused' | 'shared' | 'saving' | 'saved' | 'error';
/** A file of a run that can be made again, as long as the song and the choices are the same. */
type ResumePoint = { doc: BeatDoc; choices: string; index: number; done: ExportFile | null };
const savePhaseKeys = { reserve: 'beatExport.reserve', upload: 'beatExport.upload', commit: 'beatExport.commit' } as const;
export function exportError(error: unknown): string {
    if (error instanceof Error && error.message === 'recording_not_preserved') return t('beatExport.takeNotPreserved');
    if (error instanceof OfflineUnavailable) return t('beatExport.unavailable');
    if (error instanceof ExportFailure) return t(error.key, error.params);
    const code = (error as { displayCode?: string })?.displayCode;
    return t(({ 'recovery-r51': 'beatExport.phone', 'too-much-audio': 'beatExport.audioLimit', 'song-too-large-browser': 'beatExport.audioLimit',
        'cycle-off': 'beatExport.cycleHint', 'export-limit': 'beatExport.durationLimit' } as Record<string, string>)[code ?? ''] ?? 'beatExport.renderError');
}
export function useBeatExport(doc: BeatDoc, prepare: () => Promise<void>, recording: boolean, replacing: boolean, heldAssets: NativeHeldAssets) {
    const { api, generation, beginSessionTask } = useAuth();
    const offline = useSyncExternalStore(subscribe, isOffline, isOffline);
    const [state, setState] = useState<ExportState>('opening');
    const [probe, setProbe] = useState<MixdownProbe>('opening');
    const [message, setMessage] = useState('');
    const [saved, setSaved] = useState<SavedMixdown | null>(null);
    const [failedAction, setFailedAction] = useState<'share' | 'save' | null>(null);
    const [percent, setPercent] = useState(0);
    const [stopping, setStopping] = useState<boolean | null>(null); // null: this run cannot be stopped.
    const alive = useRef(false), running = useRef(false), stopped = useRef(false), resume = useRef<((again: boolean) => void) | null>(null);
    const [point, setPoint] = useState<ResumePoint | null>(null);
    const savedSelection = useRef<string | null>(null);
    const seenGeneration = useRef(generation);
    const request = useRef<AbortController | null>(null), probing = useRef<AbortController | null>(null);
    const saver = useMemo(() => createMixdownSaver(api), [api]);
    useAnnouncement(message, { everywhere: true });
    const busy = ['rendering', 'sharing', 'paused', 'saving'].includes(state);
    const beatOwner = () => recordOwner(beatStore.getRecord(doc.id));
    const viewer = beginSessionTask().user;
    const foreign = !!viewer && ownedByOther(beatOwner(), viewer); // Signed out shows the sign-in message instead.
    useEffect(() => {
        alive.current = true;
        sweepBeatExports();
        const controller = new AbortController();
        void withWindowOfflineContext(loadNativeOfflineContext(), { gaps: [], latencyHint: 'offline' }, async make => { make(1, 1, 48000); })
            .then(() => { if (!controller.signal.aborted) setState('ready'); })
            .catch(() => { if (!controller.signal.aborted) setState('unavailable'); });
        return () => { alive.current = false; controller.abort(); request.current?.abort(); probing.current?.abort(); saver.drop(); };
    }, [saver]);
    async function retryProbe() {
        probing.current?.abort();
        const controller = new AbortController(); probing.current = controller;
        const session = beginSessionTask();
        const task: MixdownTask = { ...session, signal: controller.signal, current: () => alive.current && session.current() };
        setProbe('opening');
        const result = await probeMixdownSave(api, task);
        if (alive.current && !controller.signal.aborted) setProbe(result);
    }
    useEffect(() => {
        request.current?.abort(); saver.drop();
        if (seenGeneration.current !== generation) {
            seenGeneration.current = generation;
            savedSelection.current = null; setPoint(null);
            setMessage(t('beatExport.signIn')); setSaved(null);
            if (!running.current) setState(value => value === 'unavailable' ? value : 'error');
        }
        void retryProbe();
        return () => { request.current?.abort(); probing.current?.abort(); saver.drop(); };
        // The AuthProvider generation invalidates even a same-owner replacement session.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [generation, api]);
    function resetSaved() {
        if (running.current) return;
        savedSelection.current = null;
        setSaved(null); setMessage(''); setFailedAction(null);
        setState(value => value === 'opening' || value === 'unavailable' ? value : 'ready');
    }
    /** Ends a share run after the part that is rendering; files already shared stay shared. */
    function stop() {
        if (!running.current || stopping !== false) return;
        stopped.current = true; setStopping(true); setMessage(t('beatExport.stopping')); request.current?.abort();
    }
    const next = () => resume.current?.(false);
    const pointFor = (options: ExportOptions) => point && point.doc === doc && point.choices === JSON.stringify(options) ? point : null;
    /** The file that was shared last: while waiting it is still there, after the last one it is made again. */
    const canShareAgain = (options: ExportOptions) => state === 'paused' || (state === 'shared' && !!pointFor(options));
    const shareAgain = (options: ExportOptions) => { if (resume.current) resume.current(true); else if (canShareAgain(options)) void run(options, undefined, true); };
    async function run(options: ExportOptions, save?: { title: string; rights: boolean }, again = false) {
        const selection = save ? JSON.stringify([options.range, save.title.normalize('NFKC').trim()]) : null;
        if (running.current || recording || replacing || state === 'opening' || state === 'unavailable' || (save && (offline || probe !== 'on' || savedSelection.current === selection))) return;
        const action = save ? 'save' : 'share';
        const retry = state === 'error' && failedAction === action, from = !save && (retry || again) ? pointFor(options) : null;
        if (retry) heldAssets.retry();
        running.current = true;
        const controller = new AbortController(); request.current = controller;
        const session = beginSessionTask();
        const current = () => alive.current && !controller.signal.aborted && session.current();
        const task = { ...session, signal: controller.signal, current };
        let assetSession: NativeExportAssetSession | null = null;
        saver.releaseStale(doc, options.range);
        setMessage(''); setPercent(0); setFailedAction(null); setState('rendering');
        stopped.current = false; setStopping(save ? null : false);
        let done: ExportFile | null = from?.done ?? null, making: ExportFile | undefined;
        setPoint(null);
        const progress = (seconds: number, total: number, file?: ExportFile) => {
            if (!current()) return;
            making = file; setState('rendering'); setPercent(total ? Math.round(seconds / total * 100) : 0);
            const time = { seconds: seconds.toFixed(1), total: total.toFixed(1) };
            setMessage(file ? t('beatExport.progressFile', { ...time, index: file.index, count: file.count }) : t('beatExport.progress', time));
        };
        const render = async (consume: Parameters<typeof renderNativeExport>[2], settings = options) => {
            await renderNativeExport(doc, settings, consume,
                { current, progress, from: from?.index, retainedBytes: saver.retainedBytes, assets: assetSession ?? undefined });
        };
        try {
            if (save) checkMixdownTask(task);
            if (save) checkMixdownOwner(beatOwner(), task.user);
            if (save) preflightMixdownSave(doc, options.range);
            if (replacementUnderway(doc.id)) throw new ExportFailure('beatTakes.replacing');
            await prepare();
            if (replacementUnderway(doc.id)) throw new ExportFailure('beatTakes.replacing');
            if (!current()) throw new ExportFailure('beatExport.signIn');
            assetSession = createNativeExportAssetSession({ doc, api, task: session, signal: controller.signal, heldAssets });
            await assetSession.preflight({ range: options.range, pattern: options.kind === 'pattern' });
            if (save) {
                const result = await saver.save({ doc, range: options.range, ...save, task, owner: beatOwner,
                    render: async () => {
                        let bytes: ArrayBuffer | undefined;
                        await render(async result => { bytes = result.bytes; }, { ...options, kind: 'song', output: 'mix', bitDepth: 16 });
                        if (!bytes) throw new ExportFailure('beatExport.empty');
                        return bytes;
                    },
                    beforeReserve: () => assetSession!.confirm({ range: options.range }),
                    progress: (phase, value) => { if (current()) { setState('saving'); setPercent(value ?? 0); setMessage(t(savePhaseKeys[phase], { percent: value ?? 0 })); } },
                });
                checkMixdownTask(task);
                const title = save.title.normalize('NFKC').trim();
                savedSelection.current = selection;
                setSaved(result); setState('saved'); setMessage(t('beatExport.saved', { title }));
            } else {
                await render(async result => {
                    for (let sharing = true; sharing && current();) {
                        await assetSession!.confirm(result.selection);
                        setState('sharing'); setMessage(t('beatExport.sharing'));
                        await shareBeatExport(result.bytes, result.filename, current);
                        if (!result.file) return;
                        done = result.file;
                        if (!done.next || !current()) return;
                        // The share sheet does not report a cancel, so the person decides here whether to go on.
                        const { index, count, next: name } = done;
                        setState('paused'); setMessage(t('beatExport.fileDone', { index, count, name }));
                        sharing = await new Promise<boolean>(resolve => { resume.current = resolve; controller.signal.addEventListener('abort', () => resolve(false)); });
                        resume.current = null;
                    }
                });
                if (!current()) throw new ExportFailure('beatExport.signIn');
                if (done) setPoint({ doc, choices: JSON.stringify(options), index: (done as ExportFile).index, done });
                setState('shared'); setMessage(t('beatExport.shared'));
            }
        } catch (error) {
            if (alive.current && stopped.current && session.current()) {
                setState('ready');
                setMessage(done ? t('beatExport.stoppedFiles', { index: (done as ExportFile).index, count: (done as ExportFile).count }) : t('beatExport.stopped'));
            } else if (alive.current) {
                if (!save && making && current()) setPoint({ doc, choices: JSON.stringify(options), index: making.index, done });
                if (save && mixdownCode(error) === 'beat_library_save_unavailable') setProbe('off');
                setFailedAction(save ? 'save' : 'share');
                setState(error instanceof OfflineUnavailable ? 'unavailable' : 'error');
                setMessage(!current() ? t('beatExport.signIn') : error instanceof ExportFailure || error instanceof OfflineUnavailable || (error instanceof Error && error.message === 'recording_not_preserved') || (error as { displayCode?: string })?.displayCode
                    ? exportError(error) : save ? t(mixdownErrorKey(error)) : exportError(error));
            }
        } finally {
            await assetSession?.close().catch(() => undefined);
            running.current = false; resume.current = null;
            if (alive.current) setStopping(null);
            if (request.current === controller) request.current = null;
        }
    }
    return { state, probe, foreign, message, saved, failedAction, busy, percent, offline, stopping, stop, next, canShareAgain, shareAgain, retryProbe, resetSaved, run };
}
