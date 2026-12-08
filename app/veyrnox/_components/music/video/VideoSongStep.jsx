'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { recentSongs } from '../../../_lib/music/recentSongs.mjs';
import { MIN_SECONDS, partBounds } from '../../../_lib/music/video/storyboard.mjs';
import { MusicPrivateAudio } from '../../../_lib/useMusicAudioSrc';
import { MusicCreateIcon } from '../MusicCreateIcon';
import { CARD, FIELD, PRIMARY, SECONDARY, VideoError, useVideoText } from './VideoParts';

const SEARCH_PAUSE_MS = 350;

function SongPicker({ onPick, picking, initialSongList }) {
  const { t } = useVideoText();
  const [query, setQuery] = useState('');
  const [state, setState] = useState({ status: 'loading', songs: [], query: '' });
  const asked = useRef(0);
  const initialListUsed = useRef(false);
  const load = useCallback(async (text) => {
    const mine = (asked.current += 1);
    setState((current) => ({ ...current, status: 'loading', error: null }));
    try {
      const body = await gatewayFetch(`/music/songs?limit=50${text ? `&q=${encodeURIComponent(text)}` : ''}`);
      if (asked.current === mine) setState({ status: 'ready', songs: recentSongs(body, []).filter((song) => song.version_id), query: text });
    } catch (error) { if (asked.current === mine) setState({ status: 'error', songs: [], query: text, error }); }
  }, []);
  useEffect(() => {
    if (!query && !initialListUsed.current && initialSongList !== undefined) {
      if (initialSongList) { initialListUsed.current = true; setState({ status: initialSongList.error ? 'error' : 'ready', songs: initialSongList.songs.filter(song => song.version_id), query: '', error: initialSongList.error }); }
      return;
    }
    initialListUsed.current = true;
    const timer = window.setTimeout(() => load(query.trim()), query ? SEARCH_PAUSE_MS : 0);
    return () => window.clearTimeout(timer);
  }, [load, query, initialSongList]);
  useEffect(() => () => { asked.current += 1; }, []);
  const empty = state.status === 'ready' && !state.songs.length;
  return (
    <div>
      <label htmlFor="video-song-search" className="text-sm font-bold text-vx-fg-body">{t('app.music.video.song.search')}</label>
      <input id="video-song-search" type="search" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} className={`${FIELD} mt-2 min-h-11`} />
      <p role="status" className="sr-only">{state.status === 'loading' ? t('app.music.video.song.loading') : ''}</p>
      <VideoError error={state.error} onRetry={() => load(query.trim())} className="mt-4" />
      {state.status === 'loading' && !state.songs.length ? <div aria-hidden="true" className="mt-4 space-y-3">{[0, 1, 2].map((n) => <div key={n} className="vx-shimmer h-16 rounded-xl bg-vx-base" />)}</div> : null}
      {empty && !state.query ? (
        <div className="mt-4 rounded-xl border border-dashed border-vx-border p-6">
          <p className="text-vx-fg-body">{t('app.music.video.song.none')}</p>
          <Link href="/app/music/create" className={`${PRIMARY} mt-4`}>{t('app.music.video.song.create')}</Link>
        </div>
      ) : null}
      {empty && state.query ? (
        <div className="mt-4 rounded-xl border border-dashed border-vx-border p-6">
          <p role="status" className="break-words text-vx-fg-body">{t('app.music.video.song.noMatch', { query: state.query })}</p>
          <p className="mt-2 text-sm text-vx-fg-muted">{t('app.music.video.song.noMatchHelp')}</p>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" onClick={() => { setQuery(''); document.getElementById('video-song-search')?.focus(); }} className={SECONDARY}>{t('app.music.video.song.clear')}</button>
            <Link href="/app/music/create" className={SECONDARY}>{t('app.music.video.song.create')}</Link>
          </div>
        </div>
      ) : null}
      {state.songs.length ? (
        <ul className="mt-4 max-h-96 space-y-2 overflow-y-auto p-1" aria-label={t('app.music.video.song.list')}>
          {state.songs.map((song) => (
            <li key={song.id}>
              <button type="button" disabled={Boolean(picking)} aria-busy={picking === song.version_id} onClick={() => onPick(song)}
                className="flex min-h-14 w-full items-center justify-between gap-4 rounded-xl border border-vx-border bg-vx-base px-4 py-3 text-start hover:border-vx-accent focus-visible:outline-2 focus-visible:outline-vx-accent disabled:opacity-60">
                <span className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-vx-accent/15 text-vx-accent"><MusicCreateIcon name="song" className="h-5 w-5" /></span><span className="min-w-0 break-words font-bold">{song.title}</span></span>
                <span className="shrink-0 text-sm text-vx-accent">{picking === song.version_id ? t('app.music.video.song.checking') : t('app.music.video.song.use')}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function PartPicker({ song, part, onPart, compact = false, initialSongList }) {
  const { t, time, number } = useVideoText();
  const bounds = partBounds(song.durationMs, part.startMs, part.lengthSeconds);
  const audio = useRef(null);
  const end = part.startMs + part.lengthSeconds * 1000;
  const play = () => {
    const player = audio.current;
    if (!player) return;
    player.currentTime = part.startMs / 1000;
    player.play().catch(() => {});
  };
  return (
    <div className={`${compact ? 'mt-4 rounded-2xl border border-vx-border bg-vx-base/45 p-4' : 'mt-6'} grid gap-6 sm:grid-cols-2`}>
      <label className="block text-sm font-bold text-vx-fg-body">
        <span className="flex justify-between gap-3"><span id="video-start-name">{t('app.music.video.part.start')}</span><span className="font-vx-mono text-vx-accent">{time(part.startMs)}</span></span>
        <input data-testid="video-start" aria-labelledby="video-start-name" type="range" min="0" max={Math.max(0, bounds.maxStartMs)} step="100" value={part.startMs} disabled={bounds.maxStartMs < 100} aria-valuetext={time(part.startMs)}
          onChange={(event) => onPart({ startMs: Number(event.target.value) })} className="mt-2 min-h-11 w-full accent-vx-accent" />
      </label>
      <label className="block text-sm font-bold text-vx-fg-body">
        <span className="flex justify-between gap-3"><span id="video-length-name">{t('app.music.video.part.length')}</span><span className="font-vx-mono text-vx-accent">{t('app.music.video.part.seconds', { count: number(part.lengthSeconds) })}</span></span>
        <input data-testid="video-length" aria-labelledby="video-length-name" type="range" min={MIN_SECONDS} max={bounds.maxLength} step="1" value={part.lengthSeconds} disabled={bounds.maxLength === MIN_SECONDS} aria-valuetext={t('app.music.video.part.seconds', { count: number(part.lengthSeconds) })}
          onChange={(event) => onPart({ lengthSeconds: Number(event.target.value) })} className="mt-2 min-h-11 w-full accent-vx-accent" />
      </label>
      <div className="sm:col-span-2">
        <p className="text-sm text-vx-fg-body">{t('app.music.video.part.range', { from: time(part.startMs), to: time(end) })}</p>
        <MusicPrivateAudio ref={audio} controls preload="metadata" src={song.audioUrl} aria-label={t('app.music.video.part.listen', { title: song.title })} className="mt-3 w-full"
          onTimeUpdate={(event) => { const at = event.currentTarget.currentTime * 1000; if (!event.currentTarget.paused && at >= end && at < end + 1000) event.currentTarget.pause(); }} />
        <button type="button" onClick={play} className={`${SECONDARY} mt-3`}>{t('app.music.video.part.play')}</button>
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="text-sm font-bold text-vx-fg-body">{t('app.music.video.part.shape')}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {['9:16', '16:9'].map((aspect) => (
            <label key={aspect} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-full border border-vx-border px-5 has-checked:border-vx-accent has-focus-visible:outline-2 has-focus-visible:outline-vx-accent">
              <input type="radio" name="video-aspect" value={aspect} checked={part.aspect === aspect} onChange={() => onPart({ aspect })} className="accent-vx-accent" />
              <span>{t(aspect === '9:16' ? 'app.music.video.part.portrait' : 'app.music.video.part.landscape')}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function VideoSongStep({ song, part, picking, error, onRetry, onPick, onChange, onPart, compact = false, initialSongList }) {
  const { t } = useVideoText();
  const changeRef = useRef(null);
  const chosen = song?.versionId;
  // The list that had the focus is gone once a song is chosen.
  useEffect(() => { if (chosen) changeRef.current?.focus({ preventScroll: true }); }, [chosen]);
  return (
    <>
      {error ? <VideoError error={error} onRetry={onRetry} className="mb-4" /> : null}
      {!song ? <SongPicker onPick={onPick} picking={picking} initialSongList={initialSongList} /> : (
        <>
          <div className={`${compact ? 'rounded-2xl border border-vx-border bg-vx-base/55 px-3 py-2.5' : `${CARD} bg-vx-base p-4`} flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-vx-accent/15 text-vx-accent"><MusicCreateIcon name="song" className="h-5 w-5" /></span>
              <p className="min-w-0 break-words font-bold">{song.title}</p>
            </div>
            <button ref={changeRef} type="button" onClick={onChange} className={SECONDARY}>{t('app.music.video.song.change')}</button>
          </div>
          {compact ? (
            <details className="group mt-3">
              <summary className="vx-press flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-vx-border px-3 text-sm font-bold text-vx-fg-body hover:border-vx-accent [&::-webkit-details-marker]:hidden">
                <MusicCreateIcon name="timer" className="h-4 w-4 text-vx-accent" />
                <span className="flex-1">{t('app.music.video.step.song')}</span>
                <span className="font-vx-mono text-xs text-vx-fg-muted">{part.lengthSeconds}s · {part.aspect}</span>
                <MusicCreateIcon name="chevron" className="h-4 w-4 transition-transform group-open:rotate-180" />
              </summary>
              <PartPicker song={song} part={part} onPart={onPart} compact />
            </details>
          ) : <PartPicker song={song} part={part} onPart={onPart} />}
        </>
      )}
    </>
  );
}
