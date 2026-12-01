'use client';

import Link from 'next/link';
import { describeVideo } from '../../../_lib/music/video/view.mjs';
import { Money, SECONDARY, useVideoText } from './VideoParts';
import { useMusicVideo } from './useMusicVideo';

/** What a Library card adds for a music video: how far it is, what it cost, and the way to its shots and receipt. */
export function VideoLibraryFacts({ id, part, state }) {
  const { t, credits, number } = useVideoText();
  // A finished video needs no second read: its page has the receipt. A finished shot says nothing of the video.
  const done = part === 'join' && state === 'succeeded';
  const { video } = useMusicVideo(done ? null : id, { refreshKey: state });
  const shown = done ? null : video;
  const d = shown ? describeVideo(shown) : null;
  return (
    <div className="mx-4 mb-3 space-y-2 text-xs text-vx-fg-body">
      {d ? <p>{d.phase === 'shots' ? t('app.music.video.progress.shots', { done: number(d.done), total: number(d.total) }) : t(`app.music.video.phase.${d.phase}`)}</p> : null}
      {shown ? <p>{t('app.music.video.ledger.charged')} <Money>{credits(shown.charged_credits)}</Money>{shown.refunded_credits > 0 ? <> · {t('app.music.video.ledger.refunded')} <Money>{credits(shown.refunded_credits)}</Money></> : null}</p> : null}
      <Link href={`/app/music/videos/${id}`} data-testid="library-music-video" className={`${SECONDARY} w-full text-xs`}>{t('app.music.video.library.open')}</Link>
    </div>
  );
}
