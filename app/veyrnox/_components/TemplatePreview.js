'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { playbackMode } from '../_lib/playbackPolicy.js';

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
  const { mounted, play } = previewState({ inView, auto, choice, failed });

  useEffect(() => {
    if (!root.current || typeof IntersectionObserver === 'undefined') return undefined;
    let timer = null;
    const observer = new IntersectionObserver(entries => {
      const entry = entries.at(-1);
      const visible = entry.isIntersecting && entry.intersectionRatio >= VIEW_THRESHOLD;
      clearTimeout(timer);
      if (visible) { timer = setTimeout(() => setInView(true), SETTLE_MS); return; }
      setInView(false);
      // A press to play is for this viewing only; a press to pause is remembered.
      setChoice(current => current === 'play' ? null : current);
    }, { threshold: [0, VIEW_THRESHOLD] });
    observer.observe(root.current);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, []);

  // The source is set and cleared here, so leaving the view stops the download rather than only the picture.
  useEffect(() => {
    const node = video.current;
    if (!mounted || !node) return undefined;
    node.muted = true;
    node.src = src;
    return () => { node.pause(); node.removeAttribute('src'); node.load(); setPlaying(false); };
  }, [mounted, src]);

  useEffect(() => {
    const node = video.current;
    if (!mounted || !node) return;
    if (play) node.play()?.catch(() => setChoice('pause'));
    else node.pause();
  }, [mounted, play, src]);

  // A press always acts on what is on screen. Without an observer, or before the card has settled, it counts as seen.
  const toggle = () => {
    if (failed) { setFailed(false); setChoice('play'); setInView(true); return; }
    if (play) { setChoice('pause'); return; }
    setChoice('play');
    setInView(true);
  };

  return (
    <div ref={root} className="absolute inset-0">
      {poster && <img src={poster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-cover" />}
      {mounted && (
        <video ref={video} muted loop playsInline preload="auto" disablePictureInPicture disableRemotePlayback referrerPolicy="no-referrer"
          aria-label={t('app.templates.previewLabel', { name })} onPlaying={() => setPlaying(true)} onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover ${playing ? 'opacity-100' : 'opacity-0'}`}>
          {t('app.templates.videoFallback')}
        </video>
      )}
      {showControl && <button type="button" onClick={toggle} aria-label={failed ? undefined : t(play ? 'public.film.pause' : 'public.film.play', { title: name })}
        className="vx-press absolute bottom-3 end-3 z-10 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-white/25 bg-black/70 px-3 text-sm font-extrabold text-white backdrop-blur-sm">
        {failed ? t('app.templates.retryPreview') : (
          <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 fill-current">
            {play ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2.5 1 11 6l-8.5 5z" />}
          </svg>
        )}
      </button>}
    </div>
  );
}
