'use client';

import { useEffect, useRef, useState } from 'react';
import { VideoCover } from './MediaTape';
import { hasPoster, videoPreload } from '../_lib/videoPreload.mjs';

// A video thumbnail in a list or picker. With a real poster image it moves no bytes until someone points
// at it or focuses it (UAT 22 Dec I-9: every `preload="metadata"` tile opened a range read on load); then
// the first frame loads over the poster. Without a poster it loads the first frame at once (review L-7),
// so it never sits as a bare clapperboard, on touch screens included; the cover shows while it loads.
// The tile is the nearest button or link around the video, else its parent element.
export function VideoPeek({ src, poster, frame = '0.1', className = '', label, onError }) {
  const posterUrl = hasPoster(poster) ? poster : undefined;
  const ref = useRef(null);
  const [peek, setPeek] = useState(false);
  useEffect(() => {
    const video = ref.current;
    const host = video?.closest('button, a') || video?.parentElement;
    if (!host || !posterUrl) return undefined;
    const wake = () => setPeek(true);
    host.addEventListener('pointerenter', wake);
    host.addEventListener('focusin', wake);
    return () => {
      host.removeEventListener('pointerenter', wake);
      host.removeEventListener('focusin', wake);
    };
  }, [posterUrl]);
  useEffect(() => {
    // A preload change alone does not start a load in every browser; load() does, once.
    if (peek && posterUrl && ref.current) ref.current.load();
  }, [peek, posterUrl]);
  return (
    <>
      <VideoCover className="absolute inset-0 h-full w-full" />
      <video
        ref={ref}
        src={src ? `${src}#t=${frame}` : undefined}
        poster={posterUrl}
        aria-label={label}
        aria-hidden={label ? undefined : 'true'}
        muted
        playsInline
        preload={videoPreload({ poster: posterUrl, woken: peek })}
        tabIndex={-1}
        onError={onError}
        className={`relative ${className}`}
      />
    </>
  );
}
