'use client';
import { VxAudio } from './AudioBar';
import { SongCover } from './MediaTape';

/**
 * An audio result: the song's cover (or the neutral waveform tile) above the shared audio bar, whose
 * thin progress line is the only thing that shows it playing. The bar is the one way to play and seek.
 * @param {{ src: string, onError?: () => void, onLoadedData?: () => void, autoPlay?: boolean, label?: string, title?: string, coverUrl?: string }} props
 */
export function SongPlayer({ src, onError, onLoadedData, autoPlay = false, label, title, coverUrl }) {
  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-4">
      <SongCover src={coverUrl} className="h-40 w-40 rounded-2xl" />
      <VxAudio src={src} autoPlay={autoPlay} aria-label={label} title={title} onError={onError} onLoadedData={onLoadedData} className="w-full" />
    </div>
  );
}
