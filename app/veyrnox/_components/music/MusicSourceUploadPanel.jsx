'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../_lib/gateway';
import { encodeAudioBufferAsWav } from '../../_lib/performanceStudio';
import { MUSIC_SOURCE_MAX_BYTES } from '../../../../lib/musicSources';
import { Icon } from '../Icon';
import { useI18n } from '../../../../components/I18nProvider';

const RECORDING_LIMIT_SECONDS = 60;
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

function sourceFileIssue(file) {
  if (!file) return '';
  if (!['audio/mpeg', 'audio/wav'].includes(sourceContentType(file))) return 'Choose an MP3 or WAV file. Your current selection is unchanged.';
  if (!Number.isSafeInteger(file.size) || file.size < 1) return 'Choose a non-empty audio file. Your current selection is unchanged.';
  if (file.size > MUSIC_SOURCE_MAX_BYTES) return 'Choose a source no larger than 20 MB. Your current selection is unchanged.';
  return '';
}

const TRANSFER_STEPS = [
  { id: 'reserving', label: 'Reserve' },
  { id: 'uploading', label: 'Upload' },
  { id: 'inspecting', label: 'Verify' },
];

function transferStatus(transfer) {
  if (transfer.failed) {
    if (transfer.phase === 'inspecting') return 'UPLOADED · VERIFICATION FAILED';
    if (transfer.phase === 'uploading') return 'UPLOAD INCOMPLETE';
    return 'RESERVATION FAILED · NOTHING UPLOADED';
  }
  if (transfer.phase === 'reserving') return 'RESERVING · NOTHING UPLOADED';
  if (transfer.phase === 'uploading') return 'PRIVATE UPLOAD IN PROGRESS';
  if (transfer.phase === 'inspecting') return 'UPLOADED · VERIFYING';
  return 'LOCAL · NOT UPLOADED';
}

function uploadButtonLabel(busy, transfer) {
  if (busy !== 'uploading') return transfer.failed ? 'Retry upload and verification' : 'Upload and verify';
  if (transfer.phase === 'reserving') return 'Reserving private upload…';
  if (transfer.phase === 'uploading') return 'Uploading privately…';
  return 'Inspecting uploaded audio…';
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
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [restoreUploadFocus, setRestoreUploadFocus] = useState(false);
  const [focusReadyId, setFocusReadyId] = useState('');
  const attemptRef = useRef(null);
  const controllerRef = useRef(null);
  const uploadActionRef = useRef(null);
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
        ? 'Owned sources are not enabled in this environment.'
        : 'Owned sources could not be loaded.');
    }
  }, [enabled, request]);

  function chooseFile(event) {
    const next = event.target.files?.[0] || null;
    event.target.value = '';
    const issue = sourceFileIssue(next);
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
      setError('This browser cannot record audio here. Upload an MP3 or WAV instead.');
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
          setNotice('Recording prepared as WAV. Confirm your rights before uploading it privately.');
        } catch {
          setError('This recording could not be prepared. Try again or upload an MP3 or WAV.');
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
      setError('Microphone access was not available. Allow it in your browser, or upload an MP3 or WAV.');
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
      setNotice('Private source verified and attached. No generation request was made. It remains unusable until a compatible model is admitted.');
    } catch (reason) {
      if (active.signal.aborted) {
        setTransfer({ phase: 'idle', failed: false });
        setRestoreUploadFocus(true);
        setNotice('Upload canceled. Nothing was verified or generated; the local file is ready to retry.');
        return;
      }
      const code = reason?.code || reason?.message;
      const messages = {
        source_duration_invalid: 'This recording is longer than your current plan allows.',
        source_duration_unavailable: 'The recording duration could not be verified.',
        source_type_not_supported: 'Choose an MP3 or WAV file.',
        source_size_invalid: 'Choose a source no larger than 20 MB.',
        rights_confirmation_required: 'Confirm that you have permission to use both the recording and composition.',
        storage_upload_failed: 'The private upload did not finish. Retry uses the same reservation.',
      };
      setTransfer({ phase: failedPhase, failed: true });
      setError(messages[code] || 'The source could not be verified. No generation request was made.');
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
      setNotice('Source removed from the active private library.');
    } catch {
      setError('The source could not be removed.');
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
    <section aria-labelledby="owned-source-title" aria-busy={busy === 'uploading'} className="rounded-2xl border border-vx-border bg-vx-base p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="owned-source-title" className="font-vx text-lg font-black">Attach your own audio</h2><p className="mt-1 text-xs leading-5 text-vx-fg-muted">MP3 or WAV · up to 20 MB · 8 minutes free or 30 minutes with an active plan.</p></div>
        <button type="button" onClick={() => setOpen(false)} disabled={Boolean(busy)} className="min-h-10 rounded-full border border-vx-border px-3 text-xs font-bold text-vx-fg-muted disabled:opacity-40">Close sources</button>
      </div>

      <div className="mt-4">
        <span id="music-source-file-label" className="block text-sm font-bold text-vx-fg-body">Choose owned audio</span>
        <input id="music-source-file" type="file" accept="audio/mpeg,audio/wav,.mp3,.wav" aria-labelledby="music-source-file-label" aria-describedby="music-source-file-help" onChange={chooseFile} disabled={recording || Boolean(busy)} className="peer sr-only" />
        <label htmlFor="music-source-file" className={`mt-2 flex min-h-12 cursor-pointer flex-wrap items-center gap-3 rounded-xl border border-vx-border bg-vx-panel px-3 py-2 text-sm peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-vx-accent ${recording || busy ? 'cursor-not-allowed opacity-50' : 'hover:border-vx-border-boost'}`}>
          <strong className="rounded-full bg-vx-accent px-3 py-2 text-vx-accent-ink">{file ? 'Replace file' : 'Choose file'}</strong>
          <span id="music-source-file-help" className="text-xs text-vx-fg-muted">{file ? 'Current file stays until its replacement passes checks.' : 'MP3 or WAV · 20 MB maximum'}</span>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={recording ? stopRecording : startRecording} disabled={Boolean(busy)} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold disabled:opacity-40">{recording ? 'Stop recording' : 'Record with microphone'}</button>
        <span className="text-xs text-vx-fg-muted">{recording ? `Recording ${formatDuration(recordSeconds)} / 1:00` : 'Microphone permission is requested only after you press Record.'}</span>
      </div>
      {file ? (
        <section data-testid="music-source-transfer" aria-label="Selected private source" className={`mt-3 rounded-2xl border p-3 ${transfer.failed ? 'border-vx-danger/45 bg-vx-danger/[0.04]' : 'border-vx-border bg-vx-panel'}`}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><strong className="block break-all text-sm text-vx-fg">{file.name}</strong><span className="mt-0.5 block text-xs text-vx-fg-muted">{(file.size / 1024 / 1024).toFixed(1)} MB · private source</span></div>
            <span role="status" aria-atomic="true" className={`basis-full break-words font-vx-mono text-[10px] font-bold tracking-[0.06em] sm:basis-auto sm:text-right ${transfer.failed ? 'text-vx-danger' : 'text-vx-fg-body'}`}><Icon name="dot" size={10} className={`inline-block ${transfer.failed ? 'text-vx-danger' : 'text-vx-accent'}`} /> {transferStatus(transfer)}</span>
          </div>
          <ol aria-label="Private source transfer status" className="mt-3 grid grid-cols-3 gap-2 border-t border-vx-border pt-3">
            {TRANSFER_STEPS.map((step, index) => {
              const currentIndex = TRANSFER_STEPS.findIndex((item) => item.id === transfer.phase);
              const complete = currentIndex > index;
              const current = currentIndex === index && transfer.phase !== 'idle';
              return <li key={step.id} className={`flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.06em] ${current ? transfer.failed ? 'text-vx-danger' : 'text-vx-fg' : complete ? 'text-vx-fg-body' : 'text-vx-fg-muted'}`}><span aria-hidden="true" className={`font-vx-mono ${complete ? 'text-vx-accent' : ''}`}>{complete ? <Icon name="check" size={12} /> : current ? <Icon name="dot" size={10} /> : index + 1}</span>{step.label}</li>;
            })}
          </ol>
        </section>
      ) : null}
      <label className="mt-3 flex items-start gap-3 text-xs leading-5 text-vx-fg-body">
        <input type="checkbox" checked={rightsConfirmed} disabled={Boolean(busy)} onChange={(event) => setRightsConfirmed(event.target.checked)} className="mt-1 h-4 w-4 accent-vx-accent disabled:opacity-40" />
        <span>I own or have permission to use both this recording and its underlying composition for private generation.</span>
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button ref={uploadActionRef} type="button" onClick={upload} disabled={!file || !rightsConfirmed} aria-disabled={Boolean(busy)} className={`min-h-11 rounded-full bg-vx-accent px-4 text-sm font-bold text-vx-accent-ink disabled:cursor-not-allowed disabled:opacity-40 ${busy ? 'cursor-wait opacity-70' : ''}`}>{uploadButtonLabel(busy, transfer)}</button>
        {busy ? <button type="button" onClick={() => controllerRef.current?.abort()} className="min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold text-vx-fg-body hover:border-vx-accent">Cancel private upload</button> : null}
      </div>

      {sources.length ? (
        <fieldset className="mt-5"><legend className="text-sm font-bold">Ready sources</legend><div className="mt-2 space-y-2">
          {sources.map((source) => <div key={source.id} className={`flex flex-wrap items-center gap-3 rounded-xl border bg-vx-panel p-3 ${selectedId === source.id ? 'border-vx-accent/50' : 'border-vx-border'}`}>
            <label className="flex min-w-0 basis-full items-center gap-3 text-sm sm:basis-auto sm:flex-1"><input ref={focusReadyId === source.id ? readySourceRef : null} type="radio" name="music-owned-source" checked={selectedId === source.id} onChange={() => onSelectionChange(source.id)} className="h-4 w-4 shrink-0 accent-vx-accent" /><span className="min-w-0"><strong className="block break-all sm:truncate">{source.filename}</strong><span className="text-xs text-vx-fg-muted">{formatDuration(source.duration_seconds)} · rights v1</span></span></label>
            <span className="basis-full font-vx-mono text-[10px] font-bold tracking-[0.06em] text-vx-fg-body sm:basis-auto"><Icon name="dot" size={10} className="inline-block text-vx-accent" /> VERIFIED · PRIVATE</span>
            <button type="button" onClick={() => remove(source.id)} disabled={Boolean(busy)} className="min-h-10 rounded-full border border-vx-border px-3 text-xs font-bold text-vx-fg-muted disabled:opacity-40">Remove</button>
          </div>)}
        </div></fieldset>
      ) : <p className="mt-4 text-xs text-vx-fg-muted">No verified owned audio yet.</p>}
      {selectedId ? <button type="button" onClick={() => onSelectionChange(null)} className="mt-3 text-xs font-bold text-vx-fg-muted underline">Detach source</button> : null}
      {error ? <p role="alert" className="mt-3 text-xs text-vx-danger">{error}</p> : null}
      {notice ? <p role="status" className="mt-3 text-xs text-vx-fg-body">{notice}</p> : null}
    </section>
  );
}
