'use client';
import { useEffect, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { gatewayFetch } from '../../_lib/gateway';
import { allowedStaticSrc } from '../../_lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS } from '../../_lib/canvasV2Examples.mjs';
import { VxAudio } from '../AudioBar';

// A job's file is read through /jobs/:id/asset each visit; the signed link is never written to the saved canvas.
function useJobAsset(jobId) {
  const [state, setState] = useState({ jobId, url: null, mime: null, failed: false, tries: 0 });
  useEffect(() => {
    if (!jobId) return undefined;
    let live = true;
    gatewayFetch(`/jobs/${encodeURIComponent(jobId)}/asset`)
      .then(asset => { if (live && asset?.url) setState(previous => ({ ...previous, jobId, url: asset.url, mime: asset.mime_type || null, failed: false })); else if (live) throw new Error('asset_unavailable'); })
      .catch(() => { if (live) setState(previous => ({ ...previous, jobId, failed: true })); });
    return () => { live = false; };
  }, [jobId, state.tries]);
  const current = state.jobId === jobId ? state : { url: null, mime: null, failed: false };
  return {
    ...current,
    invalidate: () => setState(previous => ({ ...previous, url: null, mime: null, failed: true })),
    retry: () => setState(previous => ({ ...previous, url: null, mime: null, failed: false, tries: previous.tries + 1 })),
  };
}

/** The media a node shows: an allow-listed example file, or the node's own finished job. */
export function useCanvasV2MediaSource(media) {
  const staticSrc = allowedStaticSrc(media?.staticSrc, CANVAS_V2_EXAMPLE_ASSETS) ? media.staticSrc : null;
  const poster = allowedStaticSrc(media?.poster, CANVAS_V2_EXAMPLE_ASSETS) ? media.poster : null;
  const job = useJobAsset(staticSrc ? null : media?.jobId);
  if (staticSrc) return { url: staticSrc, poster, kind: media.kind, ready: true };
  const kind = job.mime?.startsWith('video/') ? 'video' : job.mime?.startsWith('audio/') ? 'audio' : media?.kind;
  return { url: job.url, poster: null, kind, ready: Boolean(job.url), failed: job.failed, invalidate: job.invalidate, retry: job.retry };
}

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

/**
 * A real, playable preview. Videos never autoplay here (reduced motion and data), and only one plays at a time:
 * starting one pauses the others on the board.
 */
export function CanvasV2Media({ media, title, large = false }) {
  const { t } = useI18n();
  const source = useCanvasV2MediaSource(media);
  const [seconds, setSeconds] = useState(null);
  const frame = (large ? ['max-h-[80vh]', 'w-full'] : ['aspect-video', 'w-full']).join(' ');
  if (!source.ready) {
    return <div className={`${frame} flex flex-col items-center justify-center gap-2 rounded-xl bg-[#111216] p-3 text-center text-xs text-[#B6BBC5]`} role="status">
      <span>{t(source.failed ? 'app.canvasV2.mediaUnavailable' : 'app.canvasV2.mediaLoading')}</span>
      {source.failed && <button type="button" onClick={source.retry} className="min-h-11 rounded-full border border-[#34373F] px-4 font-bold text-[#F7F8FA]">{t('app.canvasV2.retry')}</button>}
    </div>;
  }
  if (source.kind === 'video') {
    return <div className="relative">
      <video src={source.url} poster={source.poster || undefined} controls playsInline preload="metadata" aria-label={title}
        onLoadedMetadata={event => setSeconds(event.currentTarget.duration)}
        onError={source.invalidate}
        onPlay={event => document.querySelectorAll('[data-canvas-v2-board] video').forEach(other => { if (other !== event.currentTarget) other.pause(); })}
        className={`${frame} rounded-xl bg-black object-contain`} />
      {Number.isFinite(seconds) && <span className="pointer-events-none absolute end-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white">{clock(seconds)}</span>}
    </div>;
  }
  if (source.kind === 'audio') {
    return <div className="w-full rounded-xl bg-[#111216] p-3">
      <VxAudio src={source.url} preload="metadata" title={title} onError={source.invalidate} className="w-full" />
    </div>;
  }
  return <img src={source.url} alt={title} loading="lazy" draggable={false} onError={source.invalidate} className={`${frame} rounded-xl bg-black object-cover`} />;
}
