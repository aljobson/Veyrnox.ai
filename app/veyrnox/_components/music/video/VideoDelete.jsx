'use client';

import { useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { saysNothingOfPress } from '../../../_lib/music/video/errors.mjs';
import { SECONDARY, VideoError, useVideoText } from './VideoParts';

const IN_USE = ['used_by_post', 'used_by_cinema', 'used_by_library', 'used_by_music', 'used_by_music_video', 'job_in_progress', 'job_on_hold'];

/** Deletes one stored file for good (ADR-0116). It frees the space a joined video takes and refunds nothing. */
export function VideoDelete({ jobId, label, onDeleted }) {
  const { t } = useVideoText();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const keepRef = useRef(null);
  const openRef = useRef(null);
  useEffect(() => { if (asking) keepRef.current?.focus(); }, [asking]);
  const close = () => { setAsking(false); setError(null); window.setTimeout(() => openRef.current?.focus(), 0); };
  const remove = async () => {
    setBusy(true); setError(null);
    try { await gatewayFetch(`/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' }); onDeleted(); }
    catch (reason) { setError(reason); setBusy(false); }
  };
  if (!asking) return <button ref={openRef} type="button" onClick={() => setAsking(true)} aria-label={t('app.music.video.clip.deleteLabel', { name: label })} className="mx-4 mb-3 inline-flex min-h-11 items-center text-xs font-semibold text-vx-danger hover:underline">{t('app.music.video.clip.delete')}</button>;
  return (
    <div role="group" aria-label={t('app.music.video.clip.deleteLabel', { name: label })} className="m-4 rounded-xl border border-vx-border-boost p-4">
      <p className="text-sm leading-6 text-vx-fg-body">{t('app.music.video.clip.deleteHelp')}</p>
      {error && IN_USE.includes(error.code) ? <p role="alert" className="mt-3 text-sm text-vx-danger">{t('app.music.video.clip.deleteInUse')}</p> : saysNothingOfPress(error) ? <VideoError error={error} className="mt-3" /> : error ? <p role="alert" className="mt-3 text-sm text-vx-danger">{t('app.music.video.clip.deleteFailed')}</p> : null}
      <div className="mt-3 flex flex-wrap gap-3">
        <button ref={keepRef} type="button" onClick={close} disabled={busy} className={SECONDARY}>{t('app.music.video.clip.keep')}</button>
        <button type="button" onClick={remove} disabled={busy} aria-busy={busy} className="vx-press inline-flex min-h-11 items-center rounded-full border border-vx-danger px-5 font-bold text-vx-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-danger disabled:opacity-40">{t('app.music.video.clip.deleteConfirm')}</button>
      </div>
    </div>
  );
}
