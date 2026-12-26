'use client';

import Image from 'next/image';
import { useState } from 'react';
import { Icon } from './Icon';
import styles from './StudioMedia.module.css';

// The illustrated cover is present before the network responds. Never replace
// a real cover until the browser has decoded a frame of that same preview.
export function StudioMedia({ poster, src, playing = false, eager = false }) {
  const [failedPoster, setFailedPoster] = useState('');
  const [failedVideo, setFailedVideo] = useState('');
  const [ready, setReady] = useState('');
  const missing = failedPoster === poster;
  const preview = playing && failedVideo !== src;
  const still = missing && failedVideo !== src;
  const source = preview ? src : src + '#t=0.1';
  return <span className={styles.media} aria-hidden="true">
    <Icon name="filmSlate" size={36} />
    {!missing && <Image fill unoptimized loading={eager ? 'eager' : 'lazy'} src={poster} alt=""
      onError={() => setFailedPoster(poster)} />}
    {(preview || still) && <video key={source} muted playsInline autoPlay={preview} loop={preview}
      preload={preview ? 'auto' : 'metadata'} src={source}
      style={{ opacity: ready === source ? 1 : 0 }}
      onLoadedData={() => setReady(source)}
      onError={() => { setReady(''); setFailedVideo(src); }} />}
  </span>;
}
