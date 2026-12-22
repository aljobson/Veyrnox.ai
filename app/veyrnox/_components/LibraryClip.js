'use client';

import { useRef } from 'react';
import { useClipPlayback } from '../_lib/useClipPlayback';

// A finished clip on a Library card: it plays silently while it is on screen
// (owner decision, 2026-11-30). PreviewToggle stops every preview, which is
// what WCAG 2.2.2 asks of motion that does not stop by itself. Reduced motion,
// data-saver and a slow connection leave the card's cover.
// `cardRef` is the whole card. preload="none" (UAT 22 Dec I-9): no bytes move until the clip plays, so a
// card that never plays costs no storage read; the card's VideoCover stands in for a poster until then.
export function LibraryClip({ cardRef, src, onError, onLoadedData }) {
  const videoRef = useRef(null);
  useClipPlayback(cardRef, videoRef, true, true);
  return (
    <video
      ref={videoRef}
      // #t asks for the first frame: without it iOS Safari paints nothing
      // until a clip has played, and most cards here never start.
      src={src ? `${src}#t=0.001` : undefined}
      onError={onError}
      onLoadedData={onLoadedData}
      muted
      loop
      playsInline
      preload="none"
      disablePictureInPicture
      disableRemotePlayback
      className="absolute inset-0 w-full h-full object-cover"
    />
  );
}
