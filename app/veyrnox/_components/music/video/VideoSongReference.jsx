'use client';

import { useVideoText } from './VideoParts';

/** What the song in the prompt box does: the part that is used, and what the video model does with it. */
export function VideoSongReference({ song, part }) {
  const { t, time } = useVideoText();
  return (
    <p data-testid="music-video-song-reference" className="mt-2 text-xs leading-5 text-vx-fg-muted">
      {song ? <span className="block text-vx-fg-body">{t('app.music.video.part.range', { from: time(part.startMs), to: time(part.startMs + part.lengthSeconds * 1000) })}</span> : null}
      {t('app.music.video.song.referenceHelp')}
    </p>
  );
}
