'use client';

import { useRef } from 'react';
import { useClipPlayback } from '../_lib/useClipPlayback';
import { hasPoster, videoPreload } from '../_lib/videoPreload.mjs';

// A finished clip on a Library card: it plays silently while it is on screen
// (owner decision, 2026-11-30). PreviewToggle stops every preview, which is
// what WCAG 2.2.2 asks of motion that does not stop by itself. Reduced motion,
// data-saver and a slow connection leave the card's cover.
// `cardRef` is the whole card. With a real poster image no bytes move until the clip plays (UAT 22 Dec
// I-9); without one it loads its first frame at once (review L-7), so reduced motion, data-saver and touch
// still show the clip's picture rather than only the card's VideoCover.
export function LibraryClip({ cardRef, src, poster, onError, onLoadedData }) {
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
      poster={hasPoster(poster) ? poster : undefined}
      preload={videoPreload({ poster })}
      disablePictureInPicture
      disableRemotePlayback
      className="absolute inset-0 w-full h-full object-cover"
    />
  );
}
