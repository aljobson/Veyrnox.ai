'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../_lib/gateway';
import { encodeAudioBufferAsWav } from '../../_lib/performanceStudio';
import { MUSIC_SOURCE_MAX_BYTES } from '../../../../lib/musicSources';
import { Icon } from '../Icon';
import { LibraryPicker } from '../LibraryPicker';
import { useI18n } from '../../../../components/I18nProvider';

const RECORDING_LIMIT_SECONDS = 60;
const LIBRARY_AUDIO_TYPES = ['audio/mpeg', 'audio/wav'];
const LIBRARY_TIMEOUT_MS = 120_000;
const putSourceFile = (...args) => fetch(...args);

function sourceKey(file) {
  return file ? `${file.name}:${file.type}:${file.size}:${file.lastModified}` : '';
}

function sourceContentType(file) {
  if (file?.type === 'audio/mpeg' || file?.type === 'audio/wav') return file.type;
  if (/\.mp3$/i.test(file?.name || '')) return 'audio/mpeg';
  if (/\.wav$/i.test(file?.name || '')) return 'audio/wav';
  return file?.type || '';
}

function formatDuration(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function sourceFileIssue(file, t) {
  if (!file) return '';
  if (!['audio/mpeg', 'audio/wav'].includes(sourceContentType(file))) return t('app.music.suno.upload.fileType');
  if (!Number.isSafeInteger(file.size) || file.size < 1) return t('app.music.suno.upload.fileEmpty');
  if (file.size > MUSIC_SOURCE_MAX_BYTES) return t('app.music.suno.upload.fileSize');
  return '';
}

const TRANSFER_STEPS = [
  { id: 'reserving', label: 'app.music.suno.upload.stepReserve' },
  { id: 'uploading', label: 'app.music.suno.upload.stepUpload' },
  { id: 'inspecting', label: 'app.music.suno.upload.stepVerify' },
];

function transferStatus(transfer, t) {
  if (transfer.failed) {
    if (transfer.phase === 'inspecting') return t('app.music.suno.upload.status.verifyFailed');
    if (transfer.phase === 'uploading') return t('app.music.suno.upload.status.incomplete');
    return t('app.music.suno.upload.status.reserveFailed');
  }
  if (transfer.phase === 'reserving') return t('app.music.suno.upload.status.reserving');
  if (transfer.phase === 'uploading') return t('app.music.suno.upload.status.uploading');
  if (transfer.phase === 'inspecting') return t('app.music.suno.upload.status.verifying');
  return t('app.music.suno.upload.status.local');
}

function uploadButtonLabel(busy, transfer, t) {
  if (busy !== 'uploading') return transfer.failed ? t('app.music.suno.upload.retry') : t('app.music.suno.upload.start');
  if (transfer.phase === 'reserving') return t('app.music.suno.upload.reserving');
  if (transfer.phase === 'uploading') return t('app.music.suno.upload.uploading');
  return t('app.music.suno.upload.inspecting');
}

// Counts what arrives, because Content-Length may be missing.
async function readWithinLimit(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return chunks;
    size += value.byteLength;
    if (size > MUSIC_SOURCE_MAX_BYTES) {
      await reader.cancel();
      throw new Error('source_size_invalid');
    }
    chunks.push(value);
  }
}

/** The bytes of one of the person's own Library sounds, as the file they would have picked from this device. */
export async function librarySourceFile({ label, mimeType, url }, signal) {
  const response = await fetch(url, { credentials: 'omit', signal });
  if (!response.ok) throw new Error('library_audio_unavailable');
  if (Number(response.headers.get('content-length')) > MUSIC_SOURCE_MAX_BYTES) {
    await response.body?.cancel();
    throw new Error('source_size_invalid');
  }
  const extension = mimeType === 'audio/wav' ? 'wav' : 'mp3';
  const name = String(label || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 160) || 'library-audio';
  return new File(await readWithinLimit(response), `${name}.${extension}`, { type: mimeType, lastModified: 0 });
}

export function MusicSourceUploadPanel({ enabled, selectedId, onSelectionChange, request = gatewayFetch, put = putSourceFile }) {
  const { t } = useI18n();
  const [sources, setSources] = useState([]);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [transfer, setTransfer] = useState({ phase: 'idle', failed: false });
  const [pickingLibrary, setPickingLibrary] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [restoreUploadFocus, setRestoreUploadFocus] = useState(false);
  const [focusReadyId, setFocusReadyId] = useState('');
  const attemptRef = useRef(null);
  const controllerRef = useRef(null);
  const uploadActionRef = useRef(null);
  const libraryActionRef = useRef(null);
  const [restoreLibraryFocus, setRestoreLibraryFocus] = useState(false);
  const readySourceRef = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const stopRef = useRef(null);

  useEffect(() => {
    if (!restoreUploadFocus || busy) return;
    const frame = window.requestAnimationFrame(() => uploadActionRef.current?.focus());
    setRestoreUploadFocus(false);
    return () => window.cancelAnimationFrame(frame);
  }, [restoreUploadFocus, busy]);

  useEffect(() => {
    if (!restoreLibraryFocus || busy) return;
    const frame = window.requestAnimationFrame(() => {
      libraryActionRef.current?.focus();
      setRestoreLibraryFocus(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [restoreLibraryFocus, busy]);

  useEffect(() => {
    if (!focusReadyId) return;
    const frame = window.requestAnimationFrame(() => {
      readySourceRef.current?.focus();
      setFocusReadyId('');
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusReadyId]);

  useEffect(() => () => {
    controllerRef.current?.abort();
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (stopRef.current) window.clearTimeout(stopRef.current);
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.ondataavailable = null;
      recorderRef.current.onstop = null;
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const load = useCallback(async ({ promptOnAuth = false } = {}) => {
    if (!enabled) return;
    try {
      const result = await request('/music/sources', { promptOnAuth });
      setSources(Array.isArray(result.sources) ? result.sources : []);
    } catch (reason) {
      setError(reason?.code === 'sources_not_open'
        ? t('app.music.suno.upload.notEnabled')
        : t('app.music.suno.upload.loadFailed'));
    }
  }, [enabled, request, t]);

  function chooseFile(event) {
    const next = event.target.files?.[0] || null;
    event.target.value = '';
    acceptFile(next);
  }

  async function chooseLibrary(item) {
    const active = new AbortController();
    let timedOut = false;
    const timer = window.setTimeout(() => { timedOut = true; active.abort(); }, LIBRARY_TIMEOUT_MS);
    controllerRef.current = active;
    setPickingLibrary(false);
    setBusy('library');
    setError('');
    setNotice('');
    try {
      const next = await librarySourceFile(item, active.signal);
      active.signal.throwIfAborted();
      // Two Library sounds can share a name and size, so a pick never resumes an earlier upload.
      attemptRef.current = null;
      acceptFile(next);
    } catch (reason) {
      if (active.signal.aborted && !timedOut) return;
      if (timedOut) setError(t('app.music.suno.upload.libraryTimeout'));
      else setError(reason?.message === 'source_size_invalid' ? t('app.music.suno.upload.fileSize') : t('app.music.suno.upload.libraryFailed'));
    } finally {
      window.clearTimeout(timer);
      if (controllerRef.current === active) controllerRef.current = null;
      setBusy('');
      setRestoreLibraryFocus(true);
    }
  }

  function acceptFile(next) {
    const issue = sourceFileIssue(next, t);
    if (issue) {
      setError(issue);
      setNotice('');
      return;
    }
    setFile(next);
    setRightsConfirmed(false);
    setError('');
    setNotice('');
    setTransfer({ phase: 'idle', failed: false });
    if (attemptRef.current?.fingerprint !== sourceKey(next)) attemptRef.current = null;
  }

  function stopRecording() {
    if (timerRef.current) window.clearInterval(timerRef.current);
    if (stopRef.current) window.clearTimeout(stopRef.current);
    timerRef.current = null;
    stopRef.current = null;
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    setRecording(false);
  }

  async function startRecording() {
    setError(''); setNotice(''); setFile(null); setRightsConfirmed(false); setTransfer({ phase: 'idle', failed: false }); attemptRef.current = null;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError(t('app.music.suno.upload.noRecorder'));
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const choices = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
      const mimeType = choices.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (event) => { if (event.data?.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        try {
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });
          const AudioContext = window.AudioContext || window.webkitAudioContext;
          if (!AudioContext) throw new Error('audio_context_unavailable');
          const context = new AudioContext();
          const decoded = await context.decodeAudioData(await blob.arrayBuffer());
          const wav = encodeAudioBufferAsWav(decoded);
          await context.close();
          const next = new File([wav], 'veyrnox-recording.wav', { type: 'audio/wav' });
          setFile(next);
          setTransfer({ phase: 'idle', failed: false });
          setNotice(t('app.music.suno.upload.recordingReady'));
        } catch {
          setError(t('app.music.suno.upload.recordingFailed'));
        }
      };
      setRecordSeconds(0);
      setRecording(true);
      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => setRecordSeconds(Math.min(RECORDING_LIMIT_SECONDS, Math.ceil((Date.now() - startedAt) / 1000))), 250);
      stopRef.current = window.setTimeout(stopRecording, RECORDING_LIMIT_SECONDS * 1000);
      recorder.start(250);
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      setRecording(false);
      setError(t('app.music.suno.upload.micDenied'));
    }
  }

  async function upload() {
    if (!file || !rightsConfirmed || busy) return;
    const active = new AbortController();
    controllerRef.current = active;
    setBusy('uploading');
    setError('');
    setNotice('');
    setTransfer({ phase: 'reserving', failed: false });
    const fingerprint = sourceKey(file);
    const contentType = sourceContentType(file);
    const attempt = attemptRef.current?.fingerprint === fingerprint
      ? attemptRef.current
      : { fingerprint, idempotencyKey: `source.${crypto.randomUUID()}` };
    attemptRef.current = attempt;
    let failedPhase = 'reserving';
    try {
      const reserved = await request('/music/sources', {
        method: 'POST',
        signal: active.signal,
        body: JSON.stringify({
          action: 'reserve',
          content_type: contentType,
          filename: file.name,
          idempotency_key: attempt.idempotencyKey,
          rights_confirmed: true,
          size_bytes: file.size,
        }),
      });
      let source = reserved.source;
      if (!source) {
        failedPhase = 'uploading';
        setTransfer({ phase: 'uploading', failed: false });
        const response = await put(reserved.upload_url, {
          method: 'PUT',
          headers: { ...(reserved.headers || {}), 'Content-Type': reserved.content_type || contentType },
          body: file,
          signal: active.signal,
        });
        // A replayed reservation signs the same immutable key. If the first
        // completion acknowledgement was lost, If-None-Match correctly
        // returns 412 because the exact bytes are already present. Continue
        // to server inspection instead of trapping the owner in a retry loop.
        if (!response.ok && !(reserved.idempotent === true && response.status === 412)) {
          throw new Error('storage_upload_failed');
        }
        failedPhase = 'inspecting';
        setTransfer({ phase: 'inspecting', failed: false });
        const completed = await request('/music/sources', {
          method: 'POST',
          signal: active.signal,
          body: JSON.stringify({ action: 'complete', id: reserved.id }),
        });
        source = completed.source;
      }
      attemptRef.current = null;
      setSources((current) => [source, ...current.filter((item) => item.id !== source.id)]);
      onSelectionChange(source.id);
      setFocusReadyId(source.id);
      setFile(null);
      setRightsConfirmed(false);
      setTransfer({ phase: 'idle', failed: false });
      setNotice(t('app.music.suno.upload.verified'));
    } catch (reason) {
      if (active.signal.aborted) {
        setTransfer({ phase: 'idle', failed: false });
        setRestoreUploadFocus(true);
        setNotice(t('app.music.suno.upload.canceled'));
        return;
      }
      const code = reason?.code || reason?.message;
      const known = ['source_duration_invalid', 'source_duration_unavailable', 'source_type_not_supported', 'source_size_invalid', 'rights_confirmation_required', 'storage_upload_failed'];
      setTransfer({ phase: failedPhase, failed: true });
      setError(t(`app.music.suno.upload.err.${known.includes(code) ? code : 'unknown'}`));
    } finally {
      if (controllerRef.current === active) controllerRef.current = null;
      setBusy('');
    }
  }

  async function remove(id) {
    setBusy(`removing:${id}`);
    setError('');
    try {
      await request('/music/sources', { method: 'DELETE', body: JSON.stringify({ id }) });
      setSources((current) => current.filter((item) => item.id !== id));
      if (selectedId === id) onSelectionChange(null);
      setNotice(t('app.music.suno.upload.removed'));
    } catch {
      setError(t('app.music.suno.upload.removeFailed'));
    } finally {
      setBusy('');
    }
  }

  if (!enabled) return null;

  if (!open) return (
    <section data-testid="music-prompt-attachments" className="rounded-2xl border border-dashed border-vx-border-boost bg-vx-base p-3">
      <div className="flex flex-wrap items-center gap-3"><button type="button" onClick={() => { setOpen(true); load({ promptOnAuth: true }); }} className="min-h-11 rounded-xl border border-vx-border bg-vx-panel px-4 text-sm font-bold hover:border-vx-accent">{selectedId ? t('app.music.suno.create.changeAudio') : t('app.music.suno.create.attachAudio')}</button><p className="min-w-56 flex-1 text-xs leading-5 text-vx-fg-muted">{selectedId ? t('app.music.suno.create.attachedHint') : t('app.music.suno.create.attachHint')}</p></div>
    </section>
  );

  return (
    <section aria-labelledby="owned-source-title" aria-busy={busy === 'uploading' || busy === 'library'} className="rounded-2xl border border-vx-border bg-vx-base p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="owned-source-title" className="font-vx text-lg font-black">{t('app.music.suno.upload.title')}</h2><p className="mt-1 text-xs leading-5 text-vx-fg-muted">{t('app.music.suno.upload.limits')}</p></div>
        <button type="button" onClick={() => setOpen(false)} disabled={Boolean(busy)} className="min-h-10 rounded-full border border-vx-border px-3 text-xs font-bold text-vx-fg-muted disabled:opacity-40">{t('app.music.suno.upload.close')}</button>
      </div>

      <div className="mt-4">
        <span id="music-source-file-label" className="block text-sm font-bold text-vx-fg-body">{t('app.music.suno.upload.chooseLabel')}</span>
        <input id="music-source-file" type="file" accept="audio/mpeg,audio/wav,.mp3,.wav" aria-labelledby="music-source-file-label" aria-describedby="music-source-file-help" onChange={chooseFile} disabled={recording || Boolean(busy)} className="peer sr-only" />
        <label htmlFor="music-source-file" className={`mt-2 flex min-h-12 cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-vx-border bg-vx-panel px-3 py-2 text-sm peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-vx-accent ${recording || busy ? 'cursor-not-allowed opacity-50' : 'hover:border-vx-border-boost'}`}>
          <strong className="rounded-full bg-vx-accent px-3 py-2 text-vx-accent-ink">{file ? t('app.music.suno.upload.replaceFile') : t('app.music.suno.upload.chooseFile')}</strong>
          <span id="music-source-file-help" className="text-xs text-vx-fg-muted">{file ? t('app.music.suno.upload.replaceHelp') : t('app.music.suno.upload.fileHelp')}</span>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={recording ? stopRecording : startRecording} disabled={Boolean(busy)} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold disabled:opacity-40">{recording ? t('app.music.suno.upload.stopRecording') : t('app.music.suno.upload.record')}</button>
        <button ref={libraryActionRef} type="button" data-testid="music-source-library" onClick={() => setPickingLibrary(true)} disabled={recording || Boolean(busy)} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold disabled:opacity-40">{t('app.create.sources.library')}</button>
        <span className="text-xs text-vx-fg-muted">{recording ? t('app.music.suno.upload.recordingTime', { time: formatDuration(recordSeconds) }) : t('app.music.suno.upload.micHint')}</span>
      </div>
      {busy === 'library' ? <p role="status" className="mt-3 text-xs text-vx-fg-body">{t('app.music.video.loading')}</p> : null}
      {file ? (
        <section data-testid="music-source-transfer" aria-label={t('app.music.suno.upload.selected')} className={`mt-3 rounded-2xl border p-3 ${transfer.failed ? 'border-vx-danger/45 bg-vx-danger/[0.04]' : 'border-vx-border bg-vx-panel'}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><strong className="block break-all text-sm text-vx-fg">{file.name}</strong><span className="mt-0.5 block text-xs text-vx-fg-muted">{t('app.music.suno.upload.fileSizePrivate', { size: (file.size / 1024 / 1024).toFixed(1) })}</span></div>
            <span role="status" aria-atomic="true" className={`basis-full break-words font-vx-mono text-[10px] font-bold tracking-[0.06em] sm:basis-auto sm:text-right ${transfer.failed ? 'text-vx-danger' : 'text-vx-fg-body'}`}><Icon name="dot" size={10} className={`inline-block ${transfer.failed ? 'text-vx-danger' : 'text-vx-accent'}`} /> {transferStatus(transfer, t)}</span>
          </div>
          <ol aria-label={t('app.music.suno.upload.steps')} className="mt-3 grid grid-cols-3 gap-2 border-t border-vx-border pt-3">
            {TRANSFER_STEPS.map((step, index) => {
              const currentIndex = TRANSFER_STEPS.findIndex((item) => item.id === transfer.phase);
              const complete = currentIndex > index;
              const current = currentIndex === index && transfer.phase !== 'idle';
              return <li key={step.id} className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.06em] ${current ? transfer.failed ? 'text-vx-danger' : 'text-vx-fg' : complete ? 'text-vx-fg-body' : 'text-vx-fg-muted'}`}><span aria-hidden="true" className={`font-vx-mono ${complete ? 'text-vx-accent' : ''}`}>{complete ? <Icon name="check" size={12} /> : current ? <Icon name="dot" size={10} /> : index + 1}</span>{t(step.label)}</li>;
            })}
          </ol>
        </section>
      ) : null}
      <label className="mt-3 flex items-start gap-3 text-xs leading-5 text-vx-fg-body">
        <input type="checkbox" checked={rightsConfirmed} disabled={Boolean(busy)} onChange={(event) => setRightsConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-vx-accent disabled:opacity-40" />
        <span>{t('app.music.suno.upload.rights')}</span>
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button ref={uploadActionRef} type="button" onClick={upload} disabled={!file || !rightsConfirmed} aria-disabled={Boolean(busy)} className={`min-h-11 rounded-full bg-vx-accent px-4 text-sm font-bold text-vx-accent-ink disabled:cursor-not-allowed disabled:opacity-40 ${busy ? 'cursor-wait opacity-70' : ''}`}>{uploadButtonLabel(busy, transfer, t)}</button>
        {busy ? <button type="button" onClick={() => controllerRef.current?.abort()} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold text-vx-fg-body hover:border-vx-accent">{t('app.music.suno.upload.cancel')}</button> : null}
      </div>

      {sources.length ? (
        <fieldset className="mt-5"><legend className="text-sm font-bold">{t('app.music.suno.upload.ready')}</legend><div className="mt-2 space-y-2">
          {sources.map((source) => <div key={source.id} className={`flex flex-wrap items-center gap-3 rounded-xl border bg-vx-panel p-3 ${selectedId === source.id ? 'border-vx-accent/50' : 'border-vx-border'}`}>
            <label className="flex min-w-0 basis-full items-center gap-3 text-sm sm:basis-auto sm:flex-1"><input ref={focusReadyId === source.id ? readySourceRef : null} type="radio" name="music-owned-source" checked={selectedId === source.id} onChange={() => onSelectionChange(source.id)} className="h-4 w-4 shrink-0 accent-vx-accent" /><span className="min-w-0"><strong className="block break-all sm:truncate">{source.filename}</strong><span className="text-xs text-vx-fg-muted">{t('app.music.suno.upload.rightsVersion', { duration: formatDuration(source.duration_seconds) })}</span></span></label>
            <span className="basis-full font-vx-mono text-[10px] font-bold tracking-[0.06em] text-vx-fg-body sm:basis-auto"><Icon name="dot" size={10} className="inline-block text-vx-accent" /> {t('app.music.suno.upload.status.verified')}</span>
            <button type="button" onClick={() => remove(source.id)} disabled={Boolean(busy)} className="min-h-10 rounded-full border border-vx-border px-3 text-xs font-bold text-vx-fg-muted disabled:opacity-40">{t('app.music.suno.upload.remove')}</button>
          </div>)}
        </div></fieldset>
      ) : <p className="mt-4 text-xs text-vx-fg-muted">{t('app.music.suno.upload.none')}</p>}
      {selectedId ? <button type="button" onClick={() => onSelectionChange(null)} className="mt-3 text-xs font-bold text-vx-fg-muted underline">{t('app.music.suno.upload.detach')}</button> : null}
      {error ? <p role="alert" className="mt-3 text-xs text-vx-danger">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 text-xs text-vx-fg-body">{notice}</p> : null}
      {pickingLibrary ? <LibraryPicker kind="audio" mimeTypes={LIBRARY_AUDIO_TYPES} onPick={chooseLibrary} onClose={() => setPickingLibrary(false)} /> : null}
    </section>
  );
}
