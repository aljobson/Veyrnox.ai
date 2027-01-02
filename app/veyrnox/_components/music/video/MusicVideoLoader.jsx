'use client';

import dynamic from 'next/dynamic';
import { notFound } from 'next/navigation';
import { useSyncExternalStore } from 'react';

const loading = () => <div className="vx-shimmer mx-auto mt-10 h-96 max-w-3xl rounded-2xl bg-vx-panel" aria-busy="true" />;
const VideosHome = dynamic(() => import('./VideosHome').then((module) => module.VideosHome), { ssr: false, loading });
const VideoNew = dynamic(() => import('./VideoNew').then((module) => module.VideoNew), { ssr: false, loading });
const VideoDetail = dynamic(() => import('./VideoDetail').then((module) => module.VideoDetail), { ssr: false, loading });

const never = () => () => {};

// Answered by the server, a 404 reaches the browser as an error (React #419) whenever the Music layout's own script is
// still on its way. Answered here it shows the same page without one.
export function MusicPageMissing() {
  if (useSyncExternalStore(never, () => true, () => false)) notFound();
  return null;
}

export function MusicVideoLoader({ view, id, enabled, initialSong, beats = false, speech = false, models = false, ownAudio = false }) {
  if (view === 'home') return <VideosHome />;
  if (view === 'new') return <VideoNew initialSong={initialSong} beats={beats} speech={speech} models={models} ownAudio={ownAudio} />;
  return <VideoDetail id={id} enabled={enabled} />;
}
