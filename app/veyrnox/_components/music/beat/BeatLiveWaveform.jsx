'use client';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../../../components/I18nProvider';
import { createLivePeaks } from '../../../_lib/music/beat/beatLivePeaks.mjs';
// Scrolling picture of what the microphone hears, newest on the right. It is a display only:
// the recorded take is built from the same samples elsewhere and never reads this canvas.
export default function BeatLiveWaveform({ capture, recording }) {
  const { t } = useI18n();
  const canvas = useRef(null), [reduced, setReduced] = useState(false);
  // The scrolling trace is continuous motion, so it is hidden for reduced motion; the input meter stays.
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const preference = () => setReduced(motion.matches); preference(); motion.addEventListener('change', preference);
    return () => motion.removeEventListener('change', preference);
  }, []);
  useEffect(() => {
    if (!capture || reduced) return;
    const peaks = createLivePeaks({ sampleRate: capture.context.sampleRate });
    const off = capture.subscribe(chunk => peaks.push(chunk.samples));
    let frame = 0;
    const draw = () => {
      const node = canvas.current; if (!node) return;
      const width = Math.max(1, Math.round(node.getBoundingClientRect().width)), height = 56;
      if (node.width !== width) node.width = width; node.height = height;
      const context = node.getContext('2d'), data = peaks.snapshot();
      context.clearRect(0, 0, width, height); context.strokeStyle = getComputedStyle(node).color; context.lineWidth = 1; context.beginPath();
      for (let x = 0; x < width; x++) {
        const peak = data[Math.min(data.length - 1, Math.floor(x / width * data.length))];
        context.moveTo(x + 0.5, height / 2 - peak * (height / 2 - 2)); context.lineTo(x + 0.5, height / 2 + peak * (height / 2 - 2));
      }
      context.stroke(); frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => { off(); cancelAnimationFrame(frame); };
  }, [capture, reduced]);
  if (reduced) return null;
  return <canvas ref={canvas} role="img" aria-label={t('app.music.beat.rec.live')} className={`h-14 w-full rounded-lg border border-vx-border bg-vx-panel ${recording ? 'text-vx-hue-rose' : 'text-vx-hue-sky'}`} />;
}
