'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { exampleCredits } from '../_lib/paidOffer.mjs';
import { pluralKey } from '../../../lib/i18n/translate.mjs';

export function useOfferCatalog(active) {
  const [catalog, setCatalog] = useState(null);
  useEffect(() => {
    if (!active) return;
    let timer, current;
    async function refresh() {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      clearTimeout(timer);
      setCatalog(null);
      timer = setTimeout(refresh, 300000);
      try {
        const response = await fetch('/api/catalog', { cache: 'no-store', signal: controller.signal });
        if (response.status !== 200) return;
        const data = await response.json();
        if (!controller.signal.aborted && !data?.stale && Array.isArray(data?.models)) setCatalog(data);
      } catch { /* Without a live list only the grant and binding terms remain. */ }
    }
    refresh();
    window.addEventListener('pageshow', refresh);
    return () => {
      window.removeEventListener('pageshow', refresh);
      clearTimeout(timer);
      current?.abort();
    };
  }, [active]);
  return active ? catalog : null;
}

// What a plan's credits make: the clip's model, length and price sit beside the count, so it never reads as finished videos.
export function OfferCounts({ values, yearly }) {
  const { t, locale } = useI18n();
  const n = (value) => value.toLocaleString(locale);
  const { images, clips, songs, clip, finished } = values;
  const totals = (months) => ({ i: n(images * months), v: n(clips * months), d: n(clip.seconds), s: n(songs * months) });
  return <>
    <p className="mt-3 font-semibold">{t('app.b90.counts', totals(1))}</p>
    {yearly && <p className="mt-2 font-semibold">{t('app.b90.annualCounts', totals(12))}</p>}
    <p className="mt-2 text-sm text-[#C9CBD1]">
      {t('app.b90.clip', { d: n(clip.seconds), m: clip.model, c: n(clip.credits) })}{' '}
      {t('app.b90.finished', { d: n(finished.seconds), c: n(finished.credits), k: n(finished.clips) })}
    </p>
  </>;
}

export function OfferExample({ kind, catalog }) {
  const { t, locale } = useI18n();
  const video = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const image = kind === 'image';
  // Manual start works with reduced motion and screen readers without detection.
  const scene = t(image ? 'app.b90.cabin' : 'app.b90.dance');
  if (!['video','agent','image'].includes(kind)) return null;
  const total = exampleCredits(catalog, kind);
  const poster = '/examples/ellis-dance-trio.jpg';
  return <figure className="mb-4 w-full sm:float-end sm:ms-6 sm:w-[300px]">
    {image || failed
      ? <img className="w-full rounded-xl" alt={scene} src={image ? '/examples/first-run-image.webp' : poster} />
      : <><video aria-label={scene} ref={video} className="w-full rounded-xl object-contain" src="/examples/ellis-dance-trio.mp4" poster={poster}
          muted playsInline loop onError={() => setFailed(true)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
        <button className="min-h-11 min-w-11 underline" type="button" onClick={() => playing ? video.current.pause() : video.current.play().catch(() => setFailed(true))}>
          {t(playing ? 'app.b90.pause' : 'app.b90.play')}
        </button></>}
    <figcaption className="text-sm">{t('app.b90.example')}{image && ' · Nano Banana Pro'}
      {Number.isFinite(total) && ' · ' + t(pluralKey(t, locale, 'app.create.credits', total), { count: total.toLocaleString(locale) })}
    </figcaption>
  </figure>;
}
