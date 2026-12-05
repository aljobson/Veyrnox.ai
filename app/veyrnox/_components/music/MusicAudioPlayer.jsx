'use client';

import { useState } from 'react';
import { musicPreviewAudioUrl } from '../../_lib/music/previewAudio';
import { MusicPrivateAudio } from '../../_lib/useMusicAudioSrc';

const HEIGHTS = ['h-2', 'h-4', 'h-6', 'h-3', 'h-5', 'h-8', 'h-4', 'h-7', 'h-3', 'h-6', 'h-5', 'h-2', 'h-7', 'h-4', 'h-8', 'h-3', 'h-5', 'h-6', 'h-2', 'h-4', 'h-7', 'h-3', 'h-5', 'h-2'];

export function MusicAudioPlayer({ songId, title, compact = false }) {
  const [source] = useState(() => musicPreviewAudioUrl(songId));

  return (
    <div className={compact ? 'mt-3' : 'rounded-2xl border border-vx-border bg-vx-panel p-4'}>
      <div aria-hidden="true" className="mb-3 flex h-8 items-center gap-1 overflow-hidden text-vx-accent">
        {HEIGHTS.map((height, index) => <span key={index} className={`w-1 shrink-0 rounded-full bg-current opacity-70 ${height}`} />)}
      </div>
      {source ? (
        <MusicPrivateAudio aria-label={`Preview ${title}`} src={source} controls preload="metadata" className="w-full" />
      ) : <div className="vx-shimmer h-10 rounded-full bg-vx-panel-raised" />}
      {!compact && <p className="mt-2 text-xs text-vx-fg-muted">Deterministic browser tone for interaction testing—not generated music.</p>}
    </div>
  );
}
