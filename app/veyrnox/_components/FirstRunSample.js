'use client';
import { useEffect, useRef, useState } from 'react';
import { usePreviewsPaused } from '../_lib/previewMotion';
import { FIRST_RUN_SAMPLES, FIRST_RUN_SAMPLE_ORDER } from '../_lib/firstRunSamples';

// The film beside a first-run question: `sample` on repeat when there is one, otherwise every film in turn.
export function FirstRunSample({ sample = null }) {
  const [turn, setTurn] = useState(0);
  const [motionAllowed, setMotionAllowed] = useState(false);
  const paused = usePreviewsPaused();
  const player = useRef(null);
  const { src, poster } = FIRST_RUN_SAMPLES[sample ?? FIRST_RUN_SAMPLE_ORDER[turn % FIRST_RUN_SAMPLE_ORDER.length]];
  const playing = motionAllowed && !paused;
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setMotionAllowed(!preference.matches);
    sync();
    preference.addEventListener('change', sync);
    return () => preference.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (playing) void player.current?.play().catch(() => { /* the browser refused autoplay: the still stays */ });
    else player.current?.pause();
  }, [playing, src]);
  return (
    <div data-testid="first-run-film" className="lg:order-last lg:p-6">
      <video key={src} ref={player} src={src} poster={poster} muted playsInline loop={sample !== null} preload="metadata" aria-hidden="true"
        onEnded={() => setTurn((count) => count + 1)} className="aspect-[1080/604] w-full bg-vx-base object-cover lg:rounded-2xl" />
    </div>
  );
}
