'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ClipBadge } from './ClipBadge';

// A landing tile whose backdrop is a gradient until a showcase clip exists.
// With a clip, it plays a muted loop, as decided by _lib/playbackPolicy
// (the Library's cards share the same hook, _lib/useClipPlayback):
//   - mouse: on hover or keyboard focus, and only while on screen
//   - touch: while on screen, one clip at a time, for at most 5 s (the
//     WCAG 2.2.2 line, so no pause control is needed)
//   - reduced motion, data-saver, or a slow connection on touch: never; the
//     poster (or gradient) stays put. Reduced motion is watched, so switching
//     it on mid-visit pauses playback instead of waiting for a reload.
// preload="none" means no bytes move until the first play, so 15 tiles cost
// nothing on load. A clip that fails to load keeps its still poster.
// The tile is the link, so the whole card is one target and the video is
// decoration only (aria-hidden, no controls, not focusable).
// `autoplay`: keep playing while on screen, as the Library does. The page must then show a PreviewToggle (WCAG 2.2.2).
// `badge` replaces the clip's source disclosure in its corner (ClipBadge).

import { useClipPlayback } from '../_lib/useClipPlayback';

// Under a hero, a fifth of a card is all a laptop screen has room for.
const AUTOPLAY_VIEW = 0.2;

export function MediaTile({ playLabel, href, clip, mediaClassName = '', mediaStyle, className = '', style, ariaLabel, onClick, footer, badge = null, children, uncroppedOnMobile = false, ambient = false, autoplay = false, imageSizes = '(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 25vw' }) {
  const rootRef = useRef(null);
  const videoRef = useRef(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [nearViewport, setNearViewport] = useState(false);
  const [player, setPlayer] = useState(false);
  const clipVideo = clip?.video;

  // Posters are cheap and useful immediately. Video elements and their
  // playback observers are only mounted shortly before a tile can be seen,
  // keeping the long landing page from creating dozens of media players.
  // The `ambient` copy waits too: a CSS background is not lazy by itself.
  const waits = Boolean(clipVideo || ambient);
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !waits) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => setNearViewport(entry.isIntersecting),
      { rootMargin: '600px 0px' },
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, [waits]);

  useClipPlayback(rootRef, videoRef, nearViewport && !player, autoplay, autoplay ? AUTOPLAY_VIEW : undefined);

  const showVideo = clip && nearViewport && !failed;
  const mediaFit = uncroppedOnMobile ? 'object-contain lg:object-cover' : 'object-cover';

  return (
    <Link ref={rootRef} href={href} onClick={onClick} className={`group vx-tile ${className}`} style={style}>
      <div className={`relative overflow-hidden ${mediaClassName}`} style={mediaStyle}>
        {/* The tile's name comes from its content, not aria-label, so it always contains the visible text (WCAG 2.5.3).
            Inside the clipped media box so the hidden text never takes part in the tile's layout. */}
        {ariaLabel && <span className="sr-only">{ariaLabel}</span>}
        {/* `ambient`: the clip keeps its own shape inside a frame shared with
            its neighbours, and a blurred copy of its poster fills the bars,
            so a row of mixed shapes lines up without cropping anything.
            `ambient="phone"` does so below 640 px only. */}
        {ambient && nearViewport && clip?.poster && (
          <>
            <span aria-hidden className={`${ambient === 'phone' ? 'sm:hidden ' : ''}absolute inset-0 scale-125 bg-cover bg-center opacity-80 blur-2xl saturate-150`} style={{ backgroundImage: `url("${clip.poster}")`, backgroundPosition: clip.objectPosition }} />
            <span aria-hidden className={`${ambient === 'phone' ? 'sm:hidden ' : ''}absolute inset-0 bg-black/30`} />
          </>
        )}
        {clip?.poster && (
          <Image src={clip.poster} alt="" sizes={imageSizes} fill className={mediaFit} style={{ objectPosition: clip.objectPosition, objectFit: clip.objectFit }} />
        )}
        {showVideo && (
          <video
            ref={videoRef}
            src={clip.video}
            poster={clip.poster}
            muted
            loop
            playsInline
            preload="none"
            aria-hidden="true"
            disablePictureInPicture
            disableRemotePlayback
            onPlaying={() => setPlaying(true)}
            onError={() => setFailed(true)}
            style={{ objectPosition: clip.objectPosition, objectFit: clip.objectFit }}
            className={`absolute inset-0 h-full w-full ${mediaFit} pointer-events-none vx-tile-video ${
              playing || clip.poster ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
        {/* A full player on request: sound and controls, over the tile. The tile stays a link everywhere else. */}
        {playLabel && clipVideo && !failed && !player && (
          <button type="button" aria-label={playLabel} onClick={(event) => { event.preventDefault(); event.stopPropagation(); setPlayer(true); }}
            className="absolute start-3 bottom-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/80 text-white hover:bg-black/90">
            <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M8 5v14l11-7z" /></svg>
          </button>
        )}
        {player && (
          <div className="absolute inset-0 z-20 bg-black" onClick={(event) => { event.preventDefault(); event.stopPropagation(); }}>
            <video src={clipVideo} poster={clip.poster} controls autoPlay playsInline aria-label={playLabel} onError={() => { setFailed(true); setPlayer(false); }} className="h-full w-full object-contain" />
          </div>
        )}
        {children}
        {clip && <ClipBadge clip={clip} label={badge} />}
      </div>
      {footer && <Fragment key="footer">{footer}</Fragment>}
    </Link>
  );
}
