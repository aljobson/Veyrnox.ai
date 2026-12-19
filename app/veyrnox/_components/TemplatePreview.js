'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { playbackMode } from '../_lib/playbackPolicy.js';
import { joinPreviewSlots } from '../_lib/previewSlots.js';
import { PreviewFailed } from './PreviewFailed.jsx';

const VIEW_THRESHOLD = 0.5;
// A card has to stay in view this long before its file is asked for, so scrolling past a long list downloads nothing.
const SETTLE_MS = 300;

// What a card does with its video. Only a card in view holds a source; `choice` is what the person last pressed.
export function previewState({ inView, auto, choice, failed }) {
  const mounted = inView && !failed && (auto || choice !== null);
  return { mounted, play: mounted && (choice ? choice === 'play' : auto) };
}

const reducedQuery = () => window.matchMedia('(prefers-reduced-motion: reduce)');
function subscribeMotion(notify) {
  const query = reducedQuery();
  query.addEventListener('change', notify);
  navigator.connection?.addEventListener?.('change', notify);
  return () => {
    query.removeEventListener('change', notify);
    navigator.connection?.removeEventListener?.('change', notify);
  };
}
// Reduced motion, data saver and slow connections wait for a press (`canHover: false` applies the speed check to all).
const autoAllowed = () => playbackMode({
  reducedMotion: reducedQuery().matches,
  saveData: Boolean(navigator.connection?.saveData),
  effectiveType: navigator.connection?.effectiveType,
  canHover: false,
}) !== 'off';

// A template card's muted loop over its still. Sits inside the card's relative, clipped media box.
export function TemplatePreview({ src, poster, name, showControl = true }) {
  const { t } = useI18n();
  const root = useRef(null);
  const video = useRef(null);
  const auto = useSyncExternalStore(subscribeMotion, autoAllowed, () => false);
  const [inView, setInView] = useState(false);
  const [choice, setChoice] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [granted, setGranted] = useState(false);
  const slot = useRef(null);
  const { mounted, play } = previewState({ inView, auto, choice, failed });
  // Only so many previews play at once. A card still waiting for its turn shows its still and offers Play.
  const active = play && granted;
  const shown = mounted && (active || choice !== null);

  useEffect(() => {
    const place = joinPreviewSlots(next => {
      setGranted(next);
      if (!next) setChoice(current => current === 'play' ? 'pause' : current); // another press took this one's turn
    });
    slot.current = place;
    return () => { slot.current = null; place.leave(); setGranted(false); };
  }, []);
  useEffect(() => { slot.current?.ask(play, choice === 'play'); }, [play, choice]);

  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return undefined;
    let timer = null;
    const observer = new IntersectionObserver(entries => {
      const entry = entries.at(-1);
      const visible = entry.isIntersecting && entry.intersectionRatio >= VIEW_THRESHOLD;
      clearTimeout(timer);
      if (visible) { timer = setTimeout(() => setInView(true), SETTLE_MS); return; }
      setInView(false);
      if (!showControl) setFailed(false); // no Retry button here, so the next viewing tries again
      // A press to play is for this viewing only; a press to pause is remembered.
      setChoice(current => current === 'play' ? null : current);
    }, { threshold: [0, VIEW_THRESHOLD] });
    observer.observe(root.current);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [showControl]);

  // The source is set and cleared here, so leaving the view stops the download rather than only the picture.
  useEffect(() => {
    const node = video.current;
    if (!shown || !node) return undefined;
    node.muted = true;
    node.src = src;
    return () => { node.pause(); node.removeAttribute('src'); node.load(); setPlaying(false); };
  }, [shown, src]);

  useEffect(() => {
    const node = video.current;
    if (!shown || !node) return;
    if (active) node.play()?.catch(error => { if (error?.name !== 'AbortError') setChoice('pause'); });
    else node.pause();
  }, [shown, active, src]);

  // A press always acts on what is on screen. Without an observer, or before the card has settled, it counts as seen.
  const toggle = () => {
    setFailed(false);
    if (active) { setChoice('pause'); return; }
    setChoice('play');
    setInView(true);
  };

  return (
    <div ref={root} className="absolute inset-0">
      {poster && <img src={poster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />}
      {shown && (
        <video ref={video} muted loop playsInline preload="auto" disablePictureInPicture disableRemotePlayback referrerPolicy="no-referrer"
          aria-label={t('app.templates.previewLabel', { name })} onPlaying={() => setPlaying(true)} onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[120ms] ease-out motion-reduce:transition-none ${playing ? 'opacity-100' : 'opacity-0'}`}>
          {t('app.templates.videoFallback')}
        </video>
      )}
      {failed && (showControl ? <PreviewFailed name={name} onRetry={toggle} onMedia />
        : <p role="status" className="absolute bottom-3 start-3 z-10 rounded-xl bg-black/85 px-3 py-2 text-sm font-semibold text-white">{t('app.preview.failed')}</p>)}
      {showControl && !failed && <button type="button" onClick={toggle} aria-label={t(active ? 'public.film.pause' : 'public.film.play', { title: name })}
        className="vx-press absolute bottom-3 end-3 z-10 inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border border-white/25 bg-black/70 px-3 text-sm font-extrabold text-white backdrop-blur-sm">
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 fill-current">
          {active ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2.5 1 11 6l-8.5 5z" />}
        </svg>
      </button>}
    </div>
  );
}
