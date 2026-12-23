'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { gatewayFetch } from '../../_lib/gateway';
import { allowedStaticSrc } from '../../_lib/canvasV2Graph.mjs';
import { CANVAS_V2_EXAMPLE_ASSETS } from '../../_lib/canvasV2Examples.mjs';
import { VxAudio } from '../AudioBar';
import { Icon } from '../Icon';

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

const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const VIDEO_BUTTON = 'inline-flex h-11 w-11 items-center justify-center rounded-lg text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-vx-accent';

/**
 * A clip on the board. Selecting its card plays it muted, unless the person asked for reduced motion; leaving the card
 * pauses it, so only one clip ever plays. Its controls sit on the picture and show on the selected card.
 */
function CardVideo({ source, title, active }) {
  const { t } = useI18n();
  const video = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [time, setTime] = useState({ now: 0, length: null });
  useEffect(() => {
    if (!active) { video.current?.pause(); setMuted(true); return; }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    video.current?.play()?.catch(() => { /* the browser refused; the Play button is there */ });
  }, [active]);
  const toggle = () => { if (video.current.paused) video.current.play().catch(() => {}); else video.current.pause(); };
  const known = Number.isFinite(time.length) && time.length > 0;
  return <>
    <video ref={video} src={source.url} poster={source.poster || undefined} muted={muted} loop playsInline preload="metadata" aria-label={title} draggable={false}
      onLoadedMetadata={event => { const { duration } = event.currentTarget; setTime(current => ({ ...current, length: duration })); }}
      onTimeUpdate={event => { const { currentTime } = event.currentTarget; setTime(current => ({ ...current, now: currentTime })); }}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={source.invalidate}
      className="h-full w-full bg-black object-cover" />
    {!active && known && <span className="pointer-events-none absolute bottom-2 start-2 rounded-md bg-black/70 px-1.5 py-0.5 text-xs font-medium tabular-nums text-white">{clock(time.length)}</span>}
    {active && <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-1 pt-4">
      <div aria-hidden="true" className="mx-2 h-0.5 rounded-full bg-white/30"><div className="h-full rounded-full bg-white" style={{ width: known ? `${Math.min(100, (time.now / time.length) * 100)}%` : 0 }} /></div>
      <div className="flex items-center">
        <button type="button" onClick={toggle} aria-label={t(playing ? 'app.canvasV2.pause' : 'app.canvasV2.play')} className={VIDEO_BUTTON}><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
        {known && <span dir="ltr" className="flex-1 text-xs tabular-nums text-white">{clock(time.now)} / {clock(time.length)}</span>}
        <button type="button" onClick={() => setMuted(!muted)} aria-label={t(muted ? 'app.canvasV2.unmute' : 'app.canvasV2.mute')} className={`${VIDEO_BUTTON} ms-auto`}><Icon name={muted ? 'speakerOff' : 'speaker'} size={18} /></button>
      </div>
    </div>}
  </>;
}

/** A real preview of a card's file. On the board it fills the card's frame; `large` is the full-view dialog. */
export function CanvasV2Media({ media, title, active = false, large = false }) {
  const { t } = useI18n();
  const source = useCanvasV2MediaSource(media);
  if (!source.ready) {
    return <div className={`${large ? 'aspect-video' : 'h-full'} flex w-full flex-col items-center justify-center gap-2 bg-[#111216] p-3 text-center text-xs text-[#B6BBC5]`} role="status">
      <span>{t(source.failed ? 'app.canvasV2.mediaUnavailable' : 'app.canvasV2.mediaLoading')}</span>
      {source.failed && <button type="button" onClick={source.retry} className="min-h-11 rounded-full border border-[#34373F] px-4 font-bold text-[#F7F8FA]">{t('app.canvasV2.retry')}</button>}
    </div>;
  }
  if (source.kind === 'video' && !large) return <CardVideo source={source} title={title} active={active} />;
  if (source.kind === 'video') {
    return <video src={source.url} poster={source.poster || undefined} controls playsInline preload="metadata" aria-label={title} onError={source.invalidate}
      className="max-h-[80vh] w-full rounded-xl bg-black object-contain" />;
  }
  if (source.kind === 'audio') {
    return <div className={`flex w-full items-center bg-[#191B20] p-3 ${large ? 'rounded-xl' : 'h-full'}`}>
      <div data-no-drag="" className="w-full"><VxAudio src={source.url} preload="metadata" title={title} onError={source.invalidate} className="w-full" /></div>
    </div>;
  }
  return <img src={source.url} alt={title} loading="lazy" draggable={false} onError={source.invalidate} className={large ? 'max-h-[80vh] w-full rounded-xl bg-black object-contain' : 'h-full w-full bg-black object-cover'} />;
}

/** A small square preview for lists and input chips: the picture, the clip's first frame, or the opening words. */
export function CanvasV2Thumb({ node, className = 'h-14 w-14' }) {
  const source = useCanvasV2MediaSource(node.media);
  const picture = source.poster || (source.kind === 'image' ? source.url : null);
  const box = `${className} shrink-0 rounded-xl bg-vx-panel object-cover`;
  if (picture) return <img src={picture} alt="" draggable={false} className={box} />;
  if (source.kind === 'video' && source.url) return <video src={source.url} muted playsInline preload="metadata" aria-hidden="true" className={box} />;
  return <span aria-hidden="true" className={`${box} flex items-center justify-center overflow-hidden p-1 text-[9px] leading-[11px] text-[#B6BBC5]`}>
    {node.body?.trim() ? node.body.slice(0, 80) : <Icon name={node.type === 'audio' ? 'waveform' : node.type === 'video' ? 'video' : node.type === 'image' ? 'image' : 'textLines'} size={20} />}
  </span>;
}
