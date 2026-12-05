'use client';

import { progressPercent } from '../../../_lib/music/video/view.mjs';
import { Money, useVideoText } from './VideoParts';

/** Every fact of a finished or failed press, each on its own line. Nothing here says that everything was refunded. */
export function outcomeLines({ t, shots, d }) {
  const lines = [];
  if (d.phase === 'cancelled') lines.push(t('app.music.video.out.cancelled'));
  if (d.refundedShots.length) lines.push(t('app.music.video.out.shotsRefunded', { shots: shots(d.refundedShots) }));
  if (d.pendingRefundShots.length) lines.push(t('app.music.video.out.shotsPending', { shots: shots(d.pendingRefundShots) }));
  if (d.joinRefunded) lines.push(d.joinOnly && d.phase === 'failed' ? t('app.music.video.out.joinFailed') : t('app.music.video.out.joinRefunded'));
  else if (d.joinRefundPending) lines.push(t('app.music.video.out.joinPending'));
  if (d.phase !== 'stored' && d.keptShots.length && ['failed', 'cancelled'].includes(d.phase)) lines.push(t('app.music.video.out.kept', { shots: shots(d.keptShots) }));
  if (d.runningShots.length && ['failed', 'cancelled'].includes(d.phase)) lines.push(t('app.music.video.out.running', { shots: shots(d.runningShots) }));
  return lines;
}

export function VideoProgress({ d }) {
  const { t, number, tag } = useVideoText();
  const text = d.phase === 'shots' ? t('app.music.video.progress.shots', { done: number(d.done), total: number(d.total) }) : t(d.phase === 'waiting' ? 'app.music.video.progress.waiting' : 'app.music.video.progress.joining');
  const percent = progressPercent(d);
  const shown = new Intl.NumberFormat(tag, { style: 'percent' }).format(percent / 100);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <p role="status" className="font-bold">{text}</p>
        <p data-testid="video-progress-percent" className="font-vx-mono text-lg font-black text-vx-accent"><span dir="ltr">{shown}</span></p>
      </div>
      <div role="progressbar" aria-label={t('app.music.video.progress.label')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${shown}. ${text}`} className="mt-3 h-3 overflow-hidden rounded-full bg-vx-border-boost">
        <div className="h-full rounded-full bg-vx-accent transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-3 text-sm leading-6 text-vx-fg-body">{t('app.music.video.progress.leave')}</p>
    </div>
  );
}

export function VideoLedger({ video }) {
  const { t, credits, number, date } = useVideoText();
  return (
    <div>
      <ul className="divide-y divide-vx-border text-sm">
        {video.receipt.map((line, i) => (
          <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
            <span>{t(line.type === 'refund' ? 'app.music.video.ledger.refund' : 'app.music.video.ledger.charge', { what: line.kind === 'join' ? t('app.music.video.join') : t('app.music.video.shot', { n: number(line.ordinal) }) })}
              <span className="block text-xs text-vx-fg-muted">{date(line.created_at)}</span></span>
            <Money><span dir="ltr">{line.type === 'refund' ? '+' : '−'}</span>{credits(line.credits)}</Money>
          </li>
        ))}
        <li className="flex items-baseline justify-between gap-4 py-3 font-bold"><span>{t('app.music.video.ledger.charged')}</span><Money>{credits(video.charged_credits)}</Money></li>
        {video.refunded_credits > 0 ? <li className="flex items-baseline justify-between gap-4 py-3 font-bold"><span>{t('app.music.video.ledger.refunded')}</span><Money>{credits(video.refunded_credits)}</Money></li> : null}
      </ul>
      {video.refunded_credits > 0 ? <p className="mt-2 text-xs leading-5 text-vx-fg-muted">{t('app.music.video.ledger.expiry')}</p> : null}
    </div>
  );
}
