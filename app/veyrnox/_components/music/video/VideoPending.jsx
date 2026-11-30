'use client';

import { saysNothingOfPress } from '../../../_lib/music/video/errors.mjs';
import { CARD, PRIMARY, SECONDARY, VideoError, useVideoText } from './VideoParts';

/** A press we could not confirm. It offers a look-up and the same press again, and nothing that could buy a second video. */
export function VideoPending({ press, className = '' }) {
  const { t, date } = useVideoText();
  if (!press.pending.length) {
    if (!press.sending.length || press.busy) return null;
    return <p role="status" data-testid="video-sending" className={`${CARD} p-4 text-sm text-vx-fg-body ${className}`}>{t('app.music.video.pending.sending')}</p>;
  }
  const saved = press.pending[0];
  // "Nothing was charged" and the like may be untrue of the lost press, so only neutral answers are shown as they are.
  const unclear = press.error && !saysNothingOfPress(press.error);
  return (
    <section aria-labelledby="video-pending-title" data-testid="video-pending" className={`${CARD} p-6 ${className}`}>
      <h2 id="video-pending-title" className="font-vx text-xl font-black">{t('app.music.video.pending.title')}</h2>
      <p className="mt-2 text-sm leading-6 text-vx-fg-body">{t('app.music.video.pending.help', { when: date(saved.at) })}</p>
      <p role="status" className="mt-2 text-sm text-vx-fg-body">{press.busy ? t('app.music.video.pending.checking') : press.missing ? t('app.music.video.pending.missing') : unclear ? t('app.music.video.pending.unclear') : ''}</p>
      <VideoError error={unclear ? null : press.error} className="mt-3" />
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" disabled={press.busy} onClick={() => press.check(saved)} className={press.missing ? SECONDARY : PRIMARY}>{t('app.music.video.pending.check')}</button>
        <button type="button" disabled={press.busy} onClick={() => press.retry(saved)} className={press.missing ? PRIMARY : SECONDARY}>{t('app.music.video.pending.retry')}</button>
      </div>
    </section>
  );
}
