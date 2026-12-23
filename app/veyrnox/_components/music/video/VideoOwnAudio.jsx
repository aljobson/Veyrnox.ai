'use client';

import { useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { encodeAudioBufferAsWav } from '../../../_lib/performanceStudio';
import { MAX_SECONDS, partBounds } from '../../../_lib/music/video/storyboard.mjs';
import {
  OWN_AUDIO_ACCEPT, OWN_AUDIO_RATE, cutAudio, ownAudioDurationProblem, ownAudioErrorKey, ownAudioFileProblem, ownAudioPath, ownAudioTitle, ownAudioWavName,
} from '../../../_lib/music/video/ownAudio.mjs';
import { PartPicker } from './VideoSongStep';
import { PRIMARY, SECONDARY, VideoError, useVideoText } from './VideoParts';
import { Icon } from '../../Icon';

const METADATA_WAIT_MS = 5000;
const problemKey = (problem) => (problem === 'tooShort' ? 'app.music.video.err.song_too_short' : `app.music.video.own.err.${problem}`);

/** The length the browser reads from the file's header, or null when it cannot say. */
function headerSeconds(url) {
  return new Promise((resolve) => {
    const probe = new Audio();
    const done = (value) => { window.clearTimeout(timer); probe.removeAttribute('src'); resolve(Number.isFinite(value) ? value : null); };
    const timer = window.setTimeout(() => done(null), METADATA_WAIT_MS);
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => done(probe.duration);
    probe.onerror = () => done(null);
    probe.src = url;
  });
}

async function decode(file) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  return new Offline(2, 1, OWN_AUDIO_RATE).decodeAudioData(await file.arrayBuffer());
}

/** Reserve, upload and verify one private source. The key makes a retry the same upload. */
async function uploadPart(wav, filename, key, signal) {
  const post = (body) => gatewayFetch('/music/sources', { method: 'POST', signal, body: JSON.stringify(body) });
  const reserved = await post({ action: 'reserve', content_type: 'audio/wav', filename, idempotency_key: key, rights_confirmed: true, size_bytes: wav.byteLength });
  if (reserved.source) return reserved.source;
  const sent = await fetch(reserved.upload_url, { method: 'PUT', signal, headers: { ...(reserved.headers || {}), 'Content-Type': reserved.content_type || 'audio/wav' }, body: wav });
  // 412 on a replayed reservation: the same bytes are already there.
  if (!sent.ok && !(reserved.idempotent === true && sent.status === 412)) throw new Error('storage_upload_failed');
  return (await post({ action: 'complete', id: reserved.id })).source;
}

const pickedFrom = (source) => ({ version_id: source.id, own: true, title: ownAudioTitle(source.filename), audio_url: ownAudioPath(source.id), about: null });

/** The person's own audio: choose a file, choose the part, confirm the rights, use it (musicVideoOwnAudio, ADR-0397). */
export function VideoOwnAudio({ chosen, picking, songError, onRetry, disabled, onUse, onRemoved }) {
  const { t, time } = useVideoText();
  const [draft, setDraft] = useState(null);
  const [part, setPart] = useState({ startMs: 0, lengthSeconds: MAX_SECONDS });
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [sources, setSources] = useState([]);
  const input = useRef(null);
  const attach = useRef(null);
  const focusAttach = useRef(false);
  const url = useRef(null);
  const attempt = useRef(null);
  const asked = useRef(0);
  const upload = useRef(null);

  const drop = () => { if (url.current) URL.revokeObjectURL(url.current); url.current = null; };
  useEffect(() => {
    let live = true;
    gatewayFetch('/music/sources').then((body) => { if (live) setSources((body.sources || []).filter((source) => source.status === 'ready')); }, () => {});
    return () => { live = false; asked.current += 1; upload.current?.abort(); drop(); };
  }, []);

  // The part and its Use button are gone once the audio is chosen: the focus goes to the button that stays.
  useEffect(() => {
    if (busy || !focusAttach.current) return;
    focusAttach.current = false;
    attach.current?.focus({ preventScroll: true });
  }, [busy]);

  const choose = async (event) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    const mine = (asked.current += 1);
    drop(); setDraft(null); setRights(false); setError(null); attempt.current = null;
    const refused = ownAudioFileProblem(file);
    if (refused) { setError(problemKey(refused)); return; }
    setBusy('reading');
    const next = URL.createObjectURL(file);
    url.current = next;
    try {
      const seconds = await headerSeconds(next);
      const early = seconds === null ? null : ownAudioDurationProblem(seconds);
      const buffer = early || asked.current !== mine ? null : await decode(file);
      if (asked.current !== mine) return;
      const problem = early || ownAudioDurationProblem(buffer.duration);
      if (problem) { drop(); setError(problemKey(problem)); return; }
      const durationMs = Math.floor(buffer.duration * 1000);
      setPart(partBounds(durationMs, 0, MAX_SECONDS));
      setDraft({ buffer, durationMs, name: file.name, title: ownAudioTitle(file.name), audioUrl: next });
    } catch { if (asked.current === mine) { drop(); setError(problemKey('unreadable')); } }
    finally { if (asked.current === mine) setBusy(null); }
  };
  const movePart = (patch) => setPart((was) => partBounds(draft.durationMs, patch.startMs ?? was.startMs, patch.lengthSeconds ?? was.lengthSeconds));

  const use = async () => {
    if (!draft || !rights || busy) return;
    const mine = asked.current;
    const form = `${part.startMs}:${part.lengthSeconds}`;
    if (attempt.current?.form !== form) attempt.current = { form, key: `mvaudio.${crypto.randomUUID()}` };
    const controller = new AbortController();
    upload.current = controller;
    setBusy('uploading'); setError(null);
    try {
      const wav = encodeAudioBufferAsWav(cutAudio(draft.buffer, part.startMs, part.lengthSeconds));
      const source = await uploadPart(wav, ownAudioWavName(draft.name), attempt.current.key, controller.signal);
      if (asked.current !== mine) return;
      setSources((current) => [source, ...current.filter((item) => item.id !== source.id)]);
      drop(); setDraft(null); setRights(false); attempt.current = null; focusAttach.current = true;
      await onUse(pickedFrom(source));
    } catch (reason) { if (asked.current === mine) setError(ownAudioErrorKey(reason?.code)); }
    finally { if (asked.current === mine) setBusy(null); }
  };
  const remove = async (source) => {
    if (busy) return;
    setBusy('removing'); setError(null);
    try {
      await gatewayFetch('/music/sources', { method: 'DELETE', body: JSON.stringify({ id: source.id }) });
      setSources((current) => current.filter((item) => item.id !== source.id));
      if (chosen?.versionId === source.id) onRemoved();
    } catch (reason) { setError(ownAudioErrorKey(reason?.code)); }
    finally { setBusy(null); }
  };

  const locked = disabled || Boolean(busy);
  const checking = Boolean(picking) && sources.some((source) => source.id === picking);
  const status = busy === 'reading' ? t('app.music.video.own.reading')
    : checking ? t('app.music.video.song.checking')
      : busy === 'uploading' ? t('app.music.video.own.uploading')
        : chosen ? `${t('app.music.video.song.reference')}: ${chosen.title}` : '';
  return (
    <section data-testid="music-video-own-audio" aria-label={t('app.music.video.own.attach')} aria-busy={Boolean(busy)} className="mt-3 rounded-2xl border border-dashed border-vx-border-boost bg-vx-base p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button ref={attach} type="button" disabled={locked} onClick={() => input.current?.click()} className={`${SECONDARY} gap-2 text-sm`}><Icon name="musicNote" size={16} />{t('app.music.video.own.attach')}</button>
        <input ref={input} data-testid="music-video-own-audio-file" type="file" accept={OWN_AUDIO_ACCEPT} onChange={choose} disabled={locked} hidden />
        <p className="min-w-56 flex-1 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.own.hint')}</p>
      </div>
      <p role="status" className={status ? 'mt-3 text-sm text-vx-fg-body' : 'sr-only'}>{status}</p>
      {error ? <p role="alert" className="mt-3 text-sm text-vx-danger">{t(error)}</p> : null}
      {songError ? <VideoError error={songError} onRetry={onRetry} className="mt-3" /> : null}
      {draft ? <>
        <p className="mt-3 break-words text-sm font-bold">{draft.title}</p>
        <fieldset disabled={locked} className="min-w-0"><PartPicker song={draft} part={part} onPart={movePart} compact />
          <label className="mt-4 flex items-start gap-3 text-sm leading-6 text-vx-fg-body">
            <input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-vx-accent" />
            <span>{t('app.music.suno.upload.rights')}</span>
          </label>
          <button type="button" disabled={!rights || locked} onClick={use} className={`${PRIMARY} mt-3`}>{t('app.music.video.own.use')}</button>
        </fieldset>
      </> : null}
      {sources.length ? (
        <details className="mt-3">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-bold text-vx-fg-body">{t('app.music.video.own.list')}</summary>
          <ul className="mt-2 space-y-2">
            {sources.map((source) => (
              <li key={source.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-vx-border bg-vx-panel p-3">
                <span className="min-w-0 flex-1 break-words text-sm">{ownAudioTitle(source.filename)} <span className="text-vx-fg-muted">{time(source.duration_seconds * 1000)}</span></span>
                <button type="button" disabled={locked} aria-pressed={chosen?.versionId === source.id} aria-busy={picking === source.id} onClick={() => onUse(pickedFrom(source))} className={`${SECONDARY} text-sm aria-pressed:border-vx-accent`}>{t('app.music.video.song.use')}</button>
                <button type="button" disabled={locked} onClick={() => remove(source)} aria-label={t('app.music.promptAssets.remove', { name: ownAudioTitle(source.filename) })} className={SECONDARY}><Icon name="close" size={16} /></button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
