'use client';

import { useEffect, useRef, useState } from 'react';
import { gatewayFetch, notifyBalanceChanged } from '../../../_lib/gateway';
import { PRIMARY, SECONDARY, VideoError, useVideoText } from './VideoParts';

/** Cancelling is safe to repeat: the server refunds each unsent part once. */
export function VideoCancel({ video, onDone }) {
  const { t, number } = useVideoText();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const keepRef = useRef(null);
  const openRef = useRef(null);
  useEffect(() => { if (asking) keepRef.current?.focus(); }, [asking]);
  const close = () => { setAsking(false); setError(null); window.setTimeout(() => openRef.current?.focus(), 0); };
  const cancel = async () => {
    setBusy(true); setError(null);
    try {
      const answer = await gatewayFetch(`/music/videos/${encodeURIComponent(video.id)}/cancel`, { method: 'POST' });
      setDone(answer); setAsking(false); notifyBalanceChanged();
    } catch (reason) { setError(reason); }
    finally { setBusy(false); await onDone(); }
  };
  if (done) return <p role="status" className="text-sm leading-6 text-vx-fg-body">{done.still_running > 0 ? t('app.music.video.cancel.doneRunning', { count: number(done.still_running) }) : t('app.music.video.cancel.done')}</p>;
  if (!video.can_cancel && !asking) return null;
  if (!asking) return <button ref={openRef} type="button" data-testid="video-cancel" onClick={() => setAsking(true)} className={SECONDARY}>{t('app.music.video.cancel.open')}</button>;
  return (
    <div role="group" aria-labelledby="video-cancel-title" className="rounded-xl border border-vx-border-boost p-4">
      <h3 id="video-cancel-title" className="font-bold">{t('app.music.video.cancel.title')}</h3>
      <p className="mt-2 text-sm leading-6 text-vx-fg-body">{t('app.music.video.cancel.help')}</p>
      <VideoError error={error} className="mt-3" />
      <div className="mt-4 flex flex-wrap gap-3">
        <button ref={keepRef} type="button" onClick={close} disabled={busy} className={PRIMARY}>{t('app.music.video.cancel.keep')}</button>
        <button type="button" onClick={cancel} disabled={busy} aria-busy={busy} className="vx-press inline-flex min-h-11 items-center rounded-full border border-vx-danger px-5 font-bold text-vx-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-danger disabled:opacity-40">{busy ? t('app.music.video.cancel.busy') : t('app.music.video.cancel.confirm')}</button>
      </div>
    </div>
  );
}
