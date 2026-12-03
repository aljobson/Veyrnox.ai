'use client';

import Link from 'next/link';
import { saysNothingOfPress } from '../../../_lib/music/video/errors.mjs';
import { CARD, PRIMARY, SECONDARY, VideoError, useVideoText } from './VideoParts';

function Notice({ notice, className }) {
  const { t } = useVideoText();
  return (
    <div role="status" data-testid="video-notice" className={`${CARD} flex flex-wrap items-center gap-3 p-4 text-sm text-vx-fg-body ${className}`}>
      <p className="min-w-0 flex-1">{t(`app.music.video.pending.${notice.kind}`)}</p>
      {notice.requestId ? <Link href={`/app/music/videos/${notice.requestId}`} className={SECONDARY}>{t('app.music.video.pending.open')}</Link> : null}
    </div>
  );
}

/** A press we could not confirm. It offers a look-up and the same press again, and nothing that could buy a second video. */
export function VideoPending({ press, className = '' }) {
  const { t, date } = useVideoText();
  // The one being repeated stays in view while it is sent.
  const saved = press.acting?.press ?? press.pending[0];
  if (!saved) {
    if (press.notice) return <Notice notice={press.notice} className={className} />;
    if (!press.sending.length || press.busy) return null;
    return <p role="status" data-testid="video-sending" className={`${CARD} p-4 text-sm text-vx-fg-body ${className}`}>{t('app.music.video.pending.sending')}</p>;
  }
  // "Nothing was charged" and the like may be untrue of the lost press, so only neutral answers are shown as they are.
  const unclear = press.error && !saysNothingOfPress(press.error);
  return (
    <section aria-labelledby="video-pending-title" data-testid="video-pending" className={`${CARD} p-6 ${className}`}>
      <h2 id="video-pending-title" className="font-vx text-xl font-black">{t('app.music.video.pending.title')}</h2>
      <p className="mt-2 text-sm leading-6 text-vx-fg-body">{t('app.music.video.pending.help', { when: date(saved.at) })}</p>
      <p role="status" className="mt-2 text-sm text-vx-fg-body">{press.busy ? t('app.music.video.pending.checking') : press.missing ? t('app.music.video.pending.missing') : unclear ? t('app.music.video.pending.unclear') : press.notice ? t(`app.music.video.pending.${press.notice.kind}`) : ''}</p>
      <VideoError error={unclear ? null : press.error} className="mt-3" />
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" disabled={press.busy} onClick={() => press.check(saved)} className={press.missing ? SECONDARY : PRIMARY}>{t('app.music.video.pending.check')}</button>
        <button type="button" disabled={press.busy} onClick={() => press.retry(saved)} className={press.missing ? PRIMARY : SECONDARY}>{t('app.music.video.pending.retry')}</button>
      </div>
    </section>
  );
}
