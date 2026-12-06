'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { describeVideo, redoOneShot } from '../../../_lib/music/video/view.mjs';
import { VideoCancel } from './VideoCancel';
import { VideoClip } from './VideoClip';
import { CARD, Money, SECONDARY, VideoError, VideoSignIn, useVideoText } from './VideoParts';
import { VideoPending } from './VideoPending';
import { VideoRedo } from './VideoRedo';
import { VideoLedger, VideoProgress, outcomeLines } from './VideoStatus';
import { useMusicVideo } from './useMusicVideo';
import { useMusicVideoAccount } from './useMusicVideoAccount';
import { useVideoPress } from './useVideoPress';

function Balance({ changed }) {
  const { t, credits } = useVideoText();
  const [balance, setBalance] = useState(null);
  useEffect(() => {
    let live = true;
    gatewayFetch('/balance').then((b) => { if (live) setBalance(b.balance); }, () => {});
    return () => { live = false; };
  }, [changed]);
  return Number.isFinite(balance) ? <p className="mt-3 text-sm text-vx-fg-body">{t('app.music.video.ledger.left')} <Money>{credits(balance)}</Money></p> : null;
}

function Shot({ shot, aspect, canDelete, onDeleted, onRedo }) {
  const { t, number } = useVideoText();
  const name = t('app.music.video.shot', { n: number(shot.ordinal) });
  const nameId = `shot-${shot.ordinal}-name`;
  const state = shot.state === 'failed' ? (shot.refunded ? (shot.error_code === 'user_cancelled' ? 'shotState.cancelled' : 'shotState.refunded') : shot.reused ? 'shotState.failed' : 'shotState.refundPending')
    : shot.reused ? 'shotState.reused' : `shotState.${shot.state}`;
  return (
    <li className={`${CARD} flex flex-col overflow-hidden`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 p-4">
        <h3 id={nameId} className="font-bold">{name}</h3>
        <span className={`text-sm ${shot.state === 'failed' ? 'text-vx-danger' : 'text-vx-fg-body'}`}>{t(`app.music.video.${state}`)}</span>
      </div>
      {shot.state === 'failed' && shot.error_code === 'provider_moderation' ? <p className="px-4 pb-4 text-sm text-vx-fg-body">{t('app.music.video.shotState.moderation')}</p> : null}
      {shot.state === 'succeeded' ? <VideoClip jobId={shot.job_id} label={name} aspect={aspect} canDelete={canDelete && !shot.reused} onDeleted={onDeleted} /> : null}
      {onRedo ? (
        <div className="mt-auto p-4">
          <button type="button" onClick={() => onRedo(shot.ordinal)} aria-describedby={nameId} className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-vx-border px-4 text-sm font-bold text-vx-fg hover:border-vx-accent hover:text-vx-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent">
            {t('app.music.video.canvas.redo')}
          </button>
        </div>
      ) : null}
    </li>
  );
}

export function VideoBody({ account, id, enabled }) {
  const text = useVideoText();
  const { t, date, number } = text;
  const router = useRouter();
  const { video, error, reload } = useMusicVideo(id);
  const [pick, setPick] = useState(null);
  const press = useVideoPress({ account, onAccepted: (next) => {
    if (next === id) { void reload(); return true; }
    router.push(`/app/music/videos/${next}`);
    return false;
  } });
  if (!video) {
    return error ? <div className="mt-8"><VideoError error={error} onRetry={reload} /></div>
      : <div className="mt-8" aria-busy="true"><p role="status" className="sr-only">{t('app.music.video.loading')}</p><div className="vx-shimmer h-96 rounded-2xl bg-vx-panel" /></div>;
  }
  const d = describeVideo(video);
  const lines = outcomeLines({ ...text, d });
  const open = ['shots', 'waiting', 'joining'].includes(d.phase);
  const redoable = enabled && video.can_redo === true;
  return (
    <div className="mt-6 space-y-6">
      {video.song_title ? <p dir="auto" className="break-words font-vx text-2xl font-black">{video.song_title}</p> : null}
      <p className="text-sm text-vx-fg-muted">{t('app.music.video.detail.facts', { seconds: number(video.length_seconds), shape: t(video.aspect === '9:16' ? 'app.music.video.part.portrait' : 'app.music.video.part.landscape'), when: date(video.created_at) })}</p>
      {video.redo_of ? <Link href={`/app/music/videos/${video.redo_of}`} className="inline-flex min-h-11 items-center text-sm font-bold text-vx-accent underline-offset-4 hover:underline">{t('app.music.video.detail.redoOf')}</Link> : null}
      <VideoError error={error} onRetry={reload} />
      <VideoPending press={press} />
      <section aria-labelledby="video-state" className={`${CARD} overflow-hidden`}>
        <div className="p-4 sm:p-8">
          <h2 id="video-state" className="font-vx text-2xl font-black">{t(`app.music.video.phase.${d.phase}`)}</h2>
          {/* Stays mounted, so the end is said: the progress line that spoke until now is gone by then. */}
          <p role="status" className="sr-only">{open ? '' : t(`app.music.video.phase.${d.phase}`)}</p>
          <div className="mt-4">
            {open ? <VideoProgress d={d} /> : null}
            {lines.length ? <div role="status"><ul className={`space-y-2 text-vx-fg-body ${open ? 'mt-4' : ''}`}>{lines.map((line) => <li key={line}>{line}</li>)}</ul></div> : null}
          </div>
          <div className="mt-4 empty:hidden"><VideoCancel video={video} onDone={reload} /></div>
        </div>
        {d.phase === 'stored' ? <VideoClip jobId={video.join.job_id} modelId="editor-server-render" preload="auto" label={t('app.music.video.detail.player')} aspect={video.aspect} canDelete onDeleted={reload} /> : null}
      </section>
      <section aria-labelledby="video-receipt" className={`${CARD} p-4 sm:p-8`}>
        <h2 id="video-receipt" className="font-vx text-2xl font-black">{t('app.music.video.detail.receipt')}</h2>
        <div className="mt-2"><VideoLedger video={video} /></div>
        <Balance changed={`${video.charged_credits}|${video.refunded_credits}`} />
      </section>
      <section aria-labelledby="video-shots">
        <h2 id="video-shots" className="font-vx text-2xl font-black">{t('app.music.video.detail.shots')}</h2>
        {redoable ? <p className="mt-2 text-sm text-vx-fg-body">{t('app.music.video.canvas.help')}</p> : null}
        <ol className={`mt-4 grid gap-4 ${video.aspect === '9:16' ? 'grid-cols-2 sm:grid-cols-4' : 'sm:grid-cols-2'}`}>{video.shots.map((shot) => (
          <Shot key={shot.ordinal} shot={shot} aspect={video.aspect} canDelete={!d.live} onDeleted={reload}
            onRedo={redoable ? (n) => { const chosen = redoOneShot(video, n); if (chosen) setPick({ chosen, at: Date.now() }); } : null} />
        ))}</ol>
      </section>
      {redoable ? (
        <section aria-labelledby="video-redo" className={`${CARD} p-4 sm:p-8`}>
          <h2 id="video-redo" className="font-vx text-2xl font-black">{t(d.phase === 'stored' ? 'app.music.video.redo.titleStored' : 'app.music.video.redo.title')}</h2>
          <div className="mt-4"><VideoRedo key={video.id} account={account} video={video} press={press} pick={pick} /></div>
        </section>
      ) : null}
      <Link href="/app/library" className={SECONDARY}>{t('app.music.video.detail.library')}</Link>
    </div>
  );
}

export function VideoDetail({ id, enabled = false }) {
  const { t } = useVideoText();
  const account = useMusicVideoAccount();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
      <Link href={enabled ? '/app/music/videos' : '/app/library'} className="inline-flex min-h-11 items-center text-sm font-bold text-vx-fg-muted underline-offset-4 hover:text-vx-fg hover:underline">{t(enabled ? 'app.music.video.back' : 'app.music.video.detail.backLibrary')}</Link>
      <h1 className="mt-2 font-vx text-3xl font-black tracking-tight sm:text-5xl">{t('app.music.video.title')}</h1>
      {account ? <VideoBody key={`${account}:${id}`} account={account} id={id} enabled={enabled} />
        : account === null ? <div className="mt-8"><VideoSignIn /></div>
          : <div aria-hidden="true" className="vx-shimmer mt-8 h-96 rounded-2xl bg-vx-panel" />}
    </div>
  );
}
