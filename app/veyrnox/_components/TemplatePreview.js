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

// Original title art stays beneath the real poster while it loads. A missing
// preview gets a label, never a clip borrowed from a different template.
function TitleArt({ name, notice }) {
  const { t } = useI18n();
  name = name?.trim() || t('app.templates.metaTitle');
  const hue = [14, 28, 340, 265, 195][(name.codePointAt(0) + name.length) % 5];
  return (
    <div aria-hidden={!notice} className="absolute inset-0 isolate flex flex-col items-center justify-center gap-1 overflow-hidden px-5 text-center text-white"
      style={{ background: `radial-gradient(ellipse at 85% 0%, hsl(${hue} 84% 48% / .75), transparent 60%), radial-gradient(ellipse at 8% 104%, hsl(${hue} 85% 33%), transparent 53%), #100f14` }}>
      <div aria-hidden="true" className="absolute -inset-x-8 top-1/2 -z-10 h-2/3 -translate-y-1/2 -rotate-12 border-y border-white/25 bg-black/40"
        style={{ backgroundImage: 'repeating-linear-gradient(to right, #ffffff1a 0 2px, transparent 2px 28%)' }}>
        <div className="absolute inset-x-0 top-1 h-1 opacity-50" style={{ background: 'repeating-linear-gradient(to right, #fff8 0 8px, transparent 8px 15px)' }} />
        <div className="absolute inset-x-0 bottom-1 h-1 opacity-50" style={{ background: 'repeating-linear-gradient(to right, #fff8 0 8px, transparent 8px 15px)' }} />
      </div>
      <strong className="line-clamp-2 max-w-full text-balance text-xl font-black leading-tight tracking-tight wrap-anywhere drop-shadow-lg">{name}</strong>
      {notice && <span className="line-clamp-2 rounded-lg bg-black/60 px-2 py-1 text-xs">{notice}</span>}
    </div>
  );
}

// Card-only stills have no Play control. A failed request can be retried without
// reloading the catalogue or resetting a visitor's current filter.
export function TemplateStill({ name, children, 'aria-label': label }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const notice = children ? undefined : label || t('app.templates.previewUnavailable', { name });
  return (
    <div className="absolute inset-0" role={notice ? 'img' : undefined} aria-label={notice} onErrorCapture={() => setFailed(true)}>
      <TitleArt name={name} notice={notice} />
      {failed ? <PreviewFailed name={name} onRetry={() => setFailed(false)} onMedia /> : children}
    </div>
  );
}

// A template card's muted loop over its still. Sits inside the card's relative, clipped media box.
export function TemplatePreview({ src, poster, name }) {
  const { t } = useI18n();
  const root = useRef(null);
  const video = useRef(null);
  const auto = useSyncExternalStore(subscribeMotion, autoAllowed, () => false);
  const [inView, setInView] = useState(false);
  const [choice, setChoice] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [brokenPoster, setBrokenPoster] = useState(null);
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
      // A press to play is for this viewing only; a press to pause is remembered.
      setChoice(current => current === 'play' ? null : current);
    }, { threshold: [0, VIEW_THRESHOLD] });
    observer.observe(root.current);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, []);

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
    if (failed) setBrokenPoster(null);
    setFailed(false);
    if (active) { setChoice('pause'); return; }
    setChoice('play');
    setInView(true);
  };

  return (
    <div ref={root} className="absolute inset-0">
      <TitleArt name={name} />
      {poster && brokenPoster !== poster && <img src={poster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBrokenPoster(poster)} className="absolute inset-0 h-full w-full object-cover" />}
      {shown && (
        <video ref={video} muted loop playsInline preload="auto" disablePictureInPicture disableRemotePlayback referrerPolicy="no-referrer"
          aria-label={t('app.templates.previewLabel', { name })} onPlaying={() => setPlaying(true)} onError={() => setFailed(true)}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-[120ms] ease-out motion-reduce:transition-none ${playing ? 'opacity-100' : 'opacity-0'}`}>
          {t('app.templates.videoFallback')}
        </video>
      )}
      {failed && <PreviewFailed name={name} onRetry={toggle} onMedia />}
      {!failed && <button type="button" onClick={toggle} aria-label={t(active ? 'public.film.pause' : 'public.film.play', { title: name })}
        className="vx-press absolute bottom-3 end-3 z-10 inline-flex min-h-12 min-w-12 items-center justify-center rounded-full border border-white/25 bg-black/70 px-3 text-sm font-extrabold text-white backdrop-blur-sm">
        <svg aria-hidden="true" viewBox="0 0 12 12" className="h-3 w-3 fill-current">
          {active ? <path d="M2 1h3v10H2zM7 1h3v10H7z" /> : <path d="M2.5 1 11 6l-8.5 5z" />}
        </svg>
      </button>}
    </div>
  );
}
