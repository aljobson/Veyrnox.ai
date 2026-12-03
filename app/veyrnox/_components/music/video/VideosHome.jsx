'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { describeVideo, refreshOlder } from '../../../_lib/music/video/view.mjs';
import { CARD, PRIMARY, SECONDARY, VideoError, VideoSignIn, useVideoText } from './VideoParts';
import { VideoPending } from './VideoPending';
import { useMusicVideoAccount } from './useMusicVideoAccount';
import { useVideoPress } from './useVideoPress';

const PAGE = 10;
const REFRESH_MS = 10000;

function VideoRow({ video }) {
  const { t, date, number } = useVideoText();
  const d = describeVideo(video);
  const state = d.phase === 'shots' ? t('app.music.video.progress.shots', { done: number(d.done), total: number(d.total) }) : t(`app.music.video.phase.${d.phase}`);
  return (
    <li>
      <Link href={`/app/music/videos/${video.id}`} className={`${CARD} flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-1 p-4 hover:border-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent`}>
        <span dir="auto" className="min-w-0 break-words font-bold">{video.song_title || date(video.created_at)}</span>
        <span className={`text-sm ${d.phase === 'failed' ? 'text-vx-danger' : 'text-vx-fg-body'}`}>{state}</span>
        <span className="w-full text-sm text-vx-fg-muted">{video.song_title ? `${date(video.created_at)} · ` : ''}{t('app.music.video.home.facts', { seconds: number(video.length_seconds), shape: t(video.aspect === '9:16' ? 'app.music.video.part.portrait' : 'app.music.video.part.landscape') })}</span>
      </Link>
    </li>
  );
}

function VideoList({ account }) {
  const { t } = useVideoText();
  const router = useRouter();
  const [state, setState] = useState({ status: 'loading', videos: [], next: null, error: null });
  const alive = useRef(true);
  const shown = useRef([]);
  useEffect(() => { shown.current = state.videos; }, [state.videos]);
  const press = useVideoPress({ account, onAccepted: (id) => router.push(`/app/music/videos/${id}`) });
  const load = useCallback(async (before = null) => {
    setState((s) => ({ ...s, status: before ? 'more' : s.videos.length ? 'refresh' : 'loading', error: null }));
    try {
      const page = await gatewayFetch(`/music/videos?limit=${PAGE}${before ? `&before=${encodeURIComponent(before)}` : ''}`);
      const fresh = before || shown.current.length <= PAGE ? []
        : await refreshOlder(shown.current, page.videos, (id) => gatewayFetch(`/music/videos/${encodeURIComponent(id)}`));
      if (!alive.current) return;
      const newer = new Map(fresh.map((v) => [v.id, v]));
      setState((s) => {
        const known = new Map(page.videos.map((v) => [v.id, v]));
        if (before) return { status: 'ready', error: null, videos: [...s.videos, ...page.videos.filter((v) => !s.videos.some((x) => x.id === v.id))], next: page.next_before };
        // A refresh replaces the first page and keeps the older ones already shown.
        const older = s.videos.filter((v) => !known.has(v.id)).filter(() => s.videos.length > PAGE).map((v) => newer.get(v.id) ?? v);
        return { status: 'ready', error: null, videos: [...page.videos, ...older], next: older.length ? s.next : page.next_before };
      });
    } catch (error) { if (alive.current) setState((s) => ({ ...s, status: 'error', error, failedBefore: before })); }
  }, []);
  useEffect(() => {
    alive.current = true;
    const timer = window.setTimeout(() => load(), 0);
    return () => { alive.current = false; window.clearTimeout(timer); };
  }, [load]);
  const live = state.status === 'ready' && state.videos.some((v) => describeVideo(v).live);
  useEffect(() => {
    if (!live) return undefined;
    const tick = () => { if (!document.hidden) void load(); };
    const timer = window.setTimeout(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', tick); };
  }, [live, load, state]);
  const empty = state.status === 'ready' && !state.videos.length;
  return (
    <div className="mt-8">
      <VideoPending press={press} className="mb-6" />
      {!empty ? <Link href="/app/music/videos/new" data-testid="video-new" className={PRIMARY}>{t('app.music.video.home.make')}</Link> : null}
      <VideoError error={state.error} onRetry={() => load(state.failedBefore)} className="mt-6" />
      <p role="status" className="sr-only">{state.status === 'loading' || state.status === 'more' ? t('app.music.video.loading') : ''}</p>
      {state.status === 'loading' ? <div aria-hidden="true" className="mt-6 space-y-3">{[0, 1, 2].map((n) => <div key={n} className="vx-shimmer h-20 rounded-2xl bg-vx-panel" />)}</div> : null}
      {empty ? (
        <section className={`${CARD} p-8`}>
          <h2 className="font-vx text-2xl font-black">{t('app.music.video.home.emptyTitle')}</h2>
          <p className="mt-3 text-vx-fg-body">{t('app.music.video.home.emptyHelp')}</p>
          <Link href="/app/music/videos/new" data-testid="video-new" className={`${PRIMARY} mt-6`}>{t('app.music.video.home.make')}</Link>
        </section>
      ) : null}
      {state.videos.length ? <ul className="mt-6 space-y-3">{state.videos.map((video) => <VideoRow key={video.id} video={video} />)}</ul> : null}
      {state.next ? <button type="button" disabled={state.status === 'more'} onClick={() => load(state.next)} className={`${SECONDARY} mt-6`}>{t('app.music.video.home.older')}</button> : null}
    </div>
  );
}

export function VideosHome() {
  const { t } = useVideoText();
  const account = useMusicVideoAccount();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="font-vx text-3xl font-black tracking-tight sm:text-5xl">{t('app.music.video.home.title')}</h1>
      <p className="mt-3 text-vx-fg-body">{t('app.music.video.home.intro')}</p>
      {account ? <VideoList key={account} account={account} />
        : account === null ? <div className="mt-8"><VideoSignIn /></div>
          : <div aria-hidden="true" className="vx-shimmer mt-8 h-48 rounded-2xl bg-vx-panel" />}
    </div>
  );
}
