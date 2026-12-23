'use client';

import dynamic from 'next/dynamic';

const loading = () => <div className="vx-shimmer mx-auto mt-10 h-96 max-w-3xl rounded-2xl bg-vx-panel" aria-busy="true" />;
const VideosHome = dynamic(() => import('./VideosHome').then((module) => module.VideosHome), { ssr: false, loading });
const VideoNew = dynamic(() => import('./VideoNew').then((module) => module.VideoNew), { ssr: false, loading });
const VideoDetail = dynamic(() => import('./VideoDetail').then((module) => module.VideoDetail), { ssr: false, loading });

export function MusicVideoLoader({ view, id, enabled, initialSong, beats = false, speech = false, models = false, ownAudio = false }) {
  if (view === 'home') return <VideosHome />;
  if (view === 'new') return <VideoNew initialSong={initialSong} beats={beats} speech={speech} models={models} ownAudio={ownAudio} />;
  return <VideoDetail id={id} enabled={enabled} />;
}
