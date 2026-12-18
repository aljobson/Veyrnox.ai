'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { LICENSED_MUSIC_TRACKS } from '../../../../lib/licensedMusicCatalog.js';
import { MUSIC_DISCOVER_LISTED_BEATS } from '../../../../lib/musicDiscover.js';
import { getStoredUserId, onSessionChange } from '../../../lib/authClient.js';
import { claimAudioFocus, releaseAudioFocus } from '../../_lib/audioFocus.js';
import { gatewayFetch } from '../../_lib/gateway.js';
import { startMusicSamplePreview } from '../../_lib/music/samplePreview.js';
import {
  buildMoodBrowseRows,
  buildMoodCollections,
  buildMusicShortcuts,
  buildPersonalRows,
  moodSlug,
  readDiscoverBrowseState,
  saveDiscoverBrowseState,
} from '../../_lib/music/discoverModel.mjs';
import { Icon } from '../Icon';
import { MusicCreateIcon } from './MusicCreateIcon';
import { MusicPrivateImage, MusicWaveform } from './MusicLibraryTabs';
import { recordMusicListen } from './musicListen';

const signedOutOnServer = () => null;
const DEFAULT_SAMPLE_MIX = Object.freeze({ tempo: 1, drums: 100, bass: 100, melody: 100 });
const AUDIO_FOCUS_ID = 'music-discover-home';

function prefersReducedMotion() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function moodLabel(t, mood) {
  return tOr(t, `musicDiscover.cat.${moodSlug(mood)}`, mood);
}

function CoverRow({
  rowId,
  title,
  count,
  seeAllLabel,
  prevLabel,
  nextLabel,
  onSeeAll,
  onScrollCapture,
  registerRail,
  children,
}) {
  const railRef = useRef(null);
  const [edges, setEdges] = useState({ prev: false, next: false });

  const updateEdges = useCallback(() => {
    const node = railRef.current;
    if (!node) return;
    const prev = node.scrollLeft > 4;
    const next = node.scrollLeft + node.clientWidth < node.scrollWidth - 4;
    setEdges((current) => (current.prev === prev && current.next === next ? current : { prev, next }));
  }, []);

  useEffect(() => {
    const node = railRef.current;
    if (!node) return undefined;
    registerRail?.(rowId, node);
    updateEdges();
    const onScroll = () => {
      updateEdges();
      onScrollCapture?.(rowId, node.scrollLeft);
    };
    node.addEventListener('scroll', onScroll, { passive: true });
    let observer = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(updateEdges);
      observer.observe(node);
    }
    window.addEventListener('resize', updateEdges);
    return () => {
      node.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      window.removeEventListener('resize', updateEdges);
      registerRail?.(rowId, null);
    };
  }, [onScrollCapture, registerRail, rowId, updateEdges]);

  function scrollByDir(direction) {
    const node = railRef.current;
    if (!node) return;
    const step = Math.max(200, Math.round(node.clientWidth * 0.8));
    node.scrollBy({
      left: direction * step,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  const headingId = `discover-row-${rowId.replace(/[^a-z0-9-]/gi, '-')}`;

  return (
    <section aria-labelledby={headingId} className="relative min-w-0">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={headingId} className="vx-music-discover-heading font-vx">{title}</h2>
        </div>
        {onSeeAll && count > 0 ? (
          <button
            type="button"
            onClick={onSeeAll}
            className="inline-flex min-h-12 shrink-0 items-center rounded-full border border-vx-border px-4 text-sm font-bold text-vx-fg-body hover:border-vx-accent hover:text-vx-accent"
          >
            {seeAllLabel}
          </button>
        ) : null}
      </div>

      <div className="relative">
        {edges.prev ? (
          <button
            type="button"
            onClick={() => scrollByDir(-1)}
            aria-label={prevLabel}
            className="vx-press absolute left-1 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-vx-border-boost bg-vx-panel/95 text-vx-fg shadow-xl backdrop-blur hover:border-vx-accent hover:text-vx-accent sm:inline-flex"
          >
            <Icon name="chevronLeft" size={20} />
          </button>
        ) : null}

        <div ref={railRef} className="vx-music-discover-rail" data-discover-rail={rowId}>
          {children}
        </div>

        {edges.next ? (
          <button
            type="button"
            onClick={() => scrollByDir(1)}
            aria-label={nextLabel}
            className="vx-press absolute right-1 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-vx-border-boost bg-vx-panel/95 text-vx-fg shadow-xl backdrop-blur hover:border-vx-accent hover:text-vx-accent sm:inline-flex"
          >
            <Icon name="chevronRight" size={20} />
          </button>
        ) : null}
      </div>
    </section>
  );
}

function PlayableCoverTile({
  item,
  rowId,
  playing,
  progress,
  onToggle,
  onFocusTile,
  onOpenMixer,
  t,
  inGrid = false,
}) {
  const playLabel = t(playing ? 'musicDiscover.pause' : 'musicDiscover.play', { title: item.title });
  const coverAlt = t('musicDiscover.cover', { title: item.title });
  const createLabel = item.kind === 'sample' ? t('musicDiscover.sample') : t('musicDiscover.lic.useTemplate');

  return (
    <article
      className={inGrid ? 'min-w-0' : 'vx-music-discover-card'}
      data-discover-item={item.key}
    >
      <div className="vx-music-discover-cover group">
        <Image
          src={item.artwork}
          alt={coverAlt}
          fill
          sizes="(max-width: 767px) 152px, (max-width: 1199px) 184px, 200px"
          className="object-cover transition duration-300 motion-safe:group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
        <button
          type="button"
          data-discover-tile={`${rowId}::${item.key}`}
          aria-label={playLabel}
          aria-pressed={playing}
          onFocus={() => onFocusTile(rowId, item.key)}
          onClick={() => onToggle(item, rowId)}
          className={`vx-press absolute bottom-2.5 right-2.5 inline-flex h-12 w-12 items-center justify-center rounded-full shadow-xl transition ${
            playing
              ? 'bg-vx-accent text-vx-accent-ink'
              : 'bg-vx-fg text-vx-base hover:bg-vx-accent hover:text-vx-accent-ink'
          }`}
        >
          <Icon name={playing ? 'pause' : 'play'} size={18} />
        </button>
        {playing ? (
          <div
            role="progressbar"
            aria-label={`${item.title} ${tOr(t, 'musicDiscover.home.progress', 'playback progress')}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="absolute inset-x-0 bottom-0 h-1 bg-black/50"
          >
            <span className="block h-full bg-vx-accent transition-[width] duration-150" style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }} />
          </div>
        ) : null}
      </div>

      <div className="mt-2.5 min-w-0">
        <p className="vx-music-discover-title line-clamp-2">{item.title}</p>
        <p className="vx-music-discover-meta mt-0.5 line-clamp-1">
          {[item.subtitle, item.duration].filter(Boolean).join(' · ')}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Link
            href={item.createHref}
            onClick={() => onFocusTile(rowId, item.key)}
            className="inline-flex min-h-12 items-center rounded-full border border-vx-border px-3 text-xs font-bold text-vx-fg-body hover:border-vx-accent hover:text-vx-accent"
          >
            {createLabel}
          </Link>
          {item.kind === 'sample' && onOpenMixer ? (
            <button
              type="button"
              onClick={() => onOpenMixer(item.beat)}
              className="inline-flex min-h-12 items-center rounded-full border border-vx-border px-3 text-xs font-bold text-vx-fg-muted hover:border-vx-accent hover:text-vx-accent"
            >
              {tOr(t, 'musicDiscover.home.mix', 'Mix')}
            </button>
          ) : null}
        </div>
      </div>
    </article>
  );
}

function PersonalSongTile({ item, rowId, playing, progress, onToggle, onFocusTile, onRetryLoad, t, inGrid = false }) {
  const playLabel = t(playing ? 'musicDiscover.pause' : 'musicDiscover.play', { title: item.title });
  return (
    <article className={inGrid ? 'min-w-0' : 'vx-music-discover-card'} data-discover-item={item.key}>
      <div className="vx-music-discover-cover flex flex-col justify-center bg-vx-panel">
        {item.artwork ? (
          <MusicPrivateImage src={item.artwork} alt={t('musicDiscover.cover', { title: item.title })} className="h-full w-full" />
        ) : item.audioSrc ? (
          <div className="flex h-full w-full flex-col justify-center px-3">
            <MusicWaveform src={item.audioSrc} label={item.title} />
          </div>
        ) : null}
        {!item.failed && item.audioSrc ? (
          <button
            type="button"
            data-discover-tile={`${rowId}::${item.key}`}
            aria-label={playLabel}
            aria-pressed={playing}
            onFocus={() => onFocusTile(rowId, item.key)}
            onClick={() => onToggle(item, rowId)}
            className={`vx-press absolute bottom-2.5 right-2.5 inline-flex h-12 w-12 items-center justify-center rounded-full shadow-xl transition ${
              playing
                ? 'bg-vx-accent text-vx-accent-ink'
                : 'bg-vx-fg text-vx-base hover:bg-vx-accent hover:text-vx-accent-ink'
            }`}
          >
            <Icon name={playing ? 'pause' : 'play'} size={18} />
          </button>
        ) : null}
        {playing ? (
          <div
            role="progressbar"
            aria-label={`${item.title} ${tOr(t, 'musicDiscover.home.progress', 'playback progress')}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="absolute inset-x-0 bottom-0 h-1 bg-black/50"
          >
            <span className="block h-full bg-vx-accent transition-[width] duration-150" style={{ width: `${Math.min(100, Math.round(progress * 100))}%` }} />
          </div>
        ) : null}
      </div>
      <div className="mt-2.5 min-w-0">
        <Link
          href={item.detailHref}
          onClick={() => onFocusTile(rowId, item.key)}
          className="vx-music-discover-title inline-block line-clamp-2 underline-offset-4 hover:text-vx-accent hover:underline"
        >
          {item.title}
        </Link>
        <p className="vx-music-discover-meta mt-0.5 line-clamp-1">
          {[item.subtitle, item.duration].filter(Boolean).join(' · ') || tOr(t, 'musicDiscover.home.privateTrack', 'Private')}
        </p>
        {item.failed ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onRetryLoad}
              className="inline-flex min-h-12 items-center rounded-full border border-vx-danger px-3 text-xs font-bold text-vx-danger hover:bg-vx-danger/10"
            >
              {tOr(t, 'musicDiscover.home.retry', 'Retry')}
            </button>
            <Link
              href={item.detailHref}
              className="inline-flex min-h-12 items-center rounded-full border border-vx-border px-3 text-xs font-bold text-vx-fg-body hover:border-vx-accent"
            >
              {tOr(t, 'musicDiscover.home.openDetails', 'Details')}
            </Link>
          </div>
        ) : null}
      </div>
    </article>
  );
}

function ShortcutsPanel({ shortcuts, t, className = '' }) {
  if (!shortcuts.length) return null;
  return (
    <aside aria-label={tOr(t, 'musicDiscover.home.shortcutsLabel', 'Music shortcuts')} className={className}>
      <div className="rounded-2xl border border-vx-border bg-vx-panel p-4">
        <h2 className="font-vx text-base font-black text-vx-fg">{tOr(t, 'musicDiscover.home.shortcutsTitle', 'Library & tools')}</h2>
        <nav className="vx-music-discover-shortcut-grid mt-3">
          {shortcuts.map((shortcut) => (
            <Link
              key={shortcut.id}
              href={shortcut.href}
              className="vx-press flex min-h-12 items-center gap-3 rounded-xl border border-vx-border bg-vx-base px-3.5 py-2.5 text-sm font-bold text-vx-fg hover:border-vx-accent hover:text-vx-accent"
            >
              <MusicCreateIcon name={shortcut.icon} className="h-5 w-5 shrink-0 text-vx-accent" />
              <span className="truncate">{tOr(t, shortcut.labelKey, shortcut.fallback)}</span>
            </Link>
          ))}
        </nav>
      </div>
    </aside>
  );
}

export function MusicDiscoverHome({
  flags = {},
  onOpenMixer,
}) {
  const { t } = useI18n();
  const account = useSyncExternalStore(onSessionChange, getStoredUserId, signedOutOnServer);

  const [query, setQuery] = useState(() => (typeof window !== 'undefined' ? readDiscoverBrowseState(window.sessionStorage)?.query || '' : ''));
  const [mood, setMood] = useState(() => (typeof window !== 'undefined' ? readDiscoverBrowseState(window.sessionStorage)?.mood || 'All' : 'All'));
  const [seeAllRowId, setSeeAllRowId] = useState(() => (typeof window !== 'undefined' ? readDiscoverBrowseState(window.sessionStorage)?.seeAllRow || '' : ''));

  const [personalState, setPersonalState] = useState({ accountId: null, recentlyPlayed: [], yourSongs: [], error: false });
  const [publicAlbums, setPublicAlbums] = useState([]);

  const [playingKey, setPlayingKey] = useState(null);
  const [progress, setProgress] = useState(0);
  const [audioError, setAudioError] = useState('');
  const [lastPlayItem, setLastPlayItem] = useState(null);

  const audioRef = useRef(null);
  const stopSampleRef = useRef(null);
  const personalRequestIdRef = useRef(0);
  const playTokenRef = useRef(0);
  const railsRef = useRef(new Map());
  const restoreRef = useRef(
    typeof window !== 'undefined'
      ? readDiscoverBrowseState(window.sessionStorage) || { scrollRowId: '', scrollLeft: 0, tileId: '', playbackId: '', playbackTime: 0 }
      : { scrollRowId: '', scrollLeft: 0, tileId: '', playbackId: '', playbackTime: 0 },
  );

  const registerRail = useCallback((rowId, node) => {
    if (node) railsRef.current.set(rowId, node);
    else railsRef.current.delete(rowId);
  }, []);

  const persistState = useCallback((overrides = {}) => {
    if (typeof window === 'undefined') return;
    const current = restoreRef.current || {};
    const next = {
      query,
      mood,
      seeAllRow: seeAllRowId,
      scrollRowId: current.scrollRowId || '',
      scrollLeft: current.scrollLeft || 0,
      tileId: current.tileId || '',
      playbackId: current.playbackId || '',
      playbackTime: audioRef.current?.currentTime || current.playbackTime || 0,
      ...overrides,
    };
    restoreRef.current = next;
    saveDiscoverBrowseState(window.sessionStorage, next);
  }, [mood, query, seeAllRowId]);

  const stopPlayback = useCallback(() => {
    playTokenRef.current += 1;
    if (audioRef.current) {
      const currentTime = audioRef.current.currentTime || 0;
      restoreRef.current = { ...restoreRef.current, playbackTime: currentTime };
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
      audioRef.current = null;
    }
    if (stopSampleRef.current) {
      stopSampleRef.current();
      stopSampleRef.current = null;
    }
    setPlayingKey(null);
    setProgress(0);
    releaseAudioFocus(AUDIO_FOCUS_ID);
  }, []);

  // Stop active playback and invalidate in-flight audio fetches on unmount or account switch/sign-out.
  useEffect(() => () => stopPlayback(), [account, stopPlayback]);

  // Load private personal rows only when signed in; keep strictly out of public collections.
  const loadPersonal = useCallback(async () => {
    const requestId = ++personalRequestIdRef.current;
    const requestedAccount = account;
    if (!requestedAccount) {
      setPersonalState({ accountId: null, recentlyPlayed: [], yourSongs: [], error: false });
      return;
    }
    try {
      const [historyRes, songsRes] = await Promise.all([
        flags.tabsEnabled ? gatewayFetch('/music/library-tabs?tab=history').catch(() => null) : Promise.resolve(null),
        flags.libraryEnabled ? gatewayFetch('/music/songs?limit=12').catch((err) => (err?.status === 401 ? null : Promise.reject(err))) : Promise.resolve(null),
      ]);
      if (personalRequestIdRef.current !== requestId) return;
      const built = buildPersonalRows(historyRes?.songs || [], songsRes?.songs || []);
      setPersonalState({ accountId: requestedAccount, ...built, error: false });
    } catch {
      if (personalRequestIdRef.current !== requestId) return;
      setPersonalState((prev) => (
        prev.accountId === requestedAccount
          ? { ...prev, error: true }
          : { accountId: requestedAccount, recentlyPlayed: [], yourSongs: [], error: true }
      ));
    }
  }, [account, flags.libraryEnabled, flags.tabsEnabled]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadPersonal(); }, 0);
    return () => {
      window.clearTimeout(timer);
      personalRequestIdRef.current += 1;
    };
  }, [loadPersonal]);

  const visiblePersonalState = useMemo(() => (
    account && personalState.accountId === account
      ? personalState
      : { accountId: null, recentlyPlayed: [], yourSongs: [], error: false }
  ), [account, personalState]);

  // Load public albums when available (albums + blocks enabled and signed in).
  const canLoadAlbums = Boolean(account && flags.albumsEnabled && flags.blocksEnabled);
  useEffect(() => {
    if (!canLoadAlbums) return undefined;
    let live = true;
    gatewayFetch('/music/explore/albums')
      .then((res) => {
        if (live && Array.isArray(res?.albums)) setPublicAlbums(res.albums.filter((album) => album?.slug && album?.title));
      })
      .catch(() => { if (live) setPublicAlbums([]); });
    return () => { live = false; };
  }, [canLoadAlbums]);
  const visiblePublicAlbums = canLoadAlbums ? publicAlbums : [];

  // Restore scroll and tile position when returning from See all or navigation.
  useEffect(() => {
    if (seeAllRowId) return;
    const saved = restoreRef.current;
    if (!saved?.scrollRowId) return;
    const frame = window.requestAnimationFrame(() => {
      const rail = railsRef.current.get(saved.scrollRowId);
      if (rail && saved.scrollLeft > 0) rail.scrollLeft = saved.scrollLeft;
      if (saved.tileId) {
        const targetTile = `${saved.scrollRowId}::${saved.tileId}`;
        const scope = rail || document;
        const tiles = scope.querySelectorAll('[data-discover-tile]');
        for (const tile of tiles) {
          if (tile.dataset?.discoverTile === targetTile) {
            tile.focus?.({ preventScroll: true });
            break;
          }
        }
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [seeAllRowId]);

  const moodCollections = useMemo(
    () => buildMoodCollections(LICENSED_MUSIC_TRACKS, MUSIC_DISCOVER_LISTED_BEATS),
    [],
  );

  const browseRows = useMemo(
    () => buildMoodBrowseRows(LICENSED_MUSIC_TRACKS, MUSIC_DISCOVER_LISTED_BEATS, { mood, query }),
    [mood, query],
  );

  const shortcuts = useMemo(
    () => buildMusicShortcuts({
      library: Boolean(flags.libraryEnabled),
      albums: Boolean(flags.albumsEnabled),
      playlists: Boolean(flags.playlistsEnabled),
      beats: Boolean(flags.beatEditorEnabled),
    }),
    [flags.albumsEnabled, flags.beatEditorEnabled, flags.libraryEnabled, flags.playlistsEnabled],
  );

  const togglePlay = useCallback(async (item, rowId) => {
    if (playingKey === item.key) {
      stopPlayback();
      return;
    }
    stopPlayback();
    const playToken = ++playTokenRef.current;
    setAudioError('');
    setLastPlayItem({ item, rowId });
    claimAudioFocus(AUDIO_FOCUS_ID, stopPlayback);

    try {
      if (item.kind === 'sample' && item.beat) {
        if (playTokenRef.current !== playToken) return;
        setPlayingKey(item.key);
        setProgress(0);
        persistState({ scrollRowId: rowId, tileId: item.key, playbackId: item.key, playbackTime: 0 });
        stopSampleRef.current = startMusicSamplePreview(
          item.beat,
          DEFAULT_SAMPLE_MIX,
          (nextProgress) => {
            if (playTokenRef.current === playToken) setProgress(nextProgress);
          },
          () => {
            if (playTokenRef.current !== playToken) return;
            stopSampleRef.current = null;
            setPlayingKey(null);
            setProgress(0);
            releaseAudioFocus(AUDIO_FOCUS_ID);
          },
        );
        return;
      }

      let src = item.audioSrc;
      if (item.kind === 'personal' && src) {
        const signed = await gatewayFetch(src.replace(/^\/api\/v1/, ''));
        if (playTokenRef.current !== playToken) return;
        src = signed?.url || src;
        if (flags.tabsEnabled) recordMusicListen(item.id);
      }
      if (playTokenRef.current !== playToken) return;
      if (!src || typeof window.Audio !== 'function') throw new Error('audio_unavailable');

      const audio = new window.Audio(src);
      audio.preload = 'metadata';
      audioRef.current = audio;

      const resumeAt = restoreRef.current?.playbackId === item.key ? restoreRef.current.playbackTime || 0 : 0;
      audio.addEventListener('loadedmetadata', () => {
        if (playTokenRef.current !== playToken) return;
        if (resumeAt > 0 && Number.isFinite(audio.duration) && resumeAt < audio.duration - 0.5) {
          audio.currentTime = resumeAt;
        }
      }, { once: true });
      audio.addEventListener('timeupdate', () => {
        if (playTokenRef.current !== playToken) return;
        const pct = audio.duration ? Math.min(1, audio.currentTime / audio.duration) : 0;
        setProgress(pct);
        restoreRef.current = { ...restoreRef.current, playbackId: item.key, playbackTime: audio.currentTime };
      });
      audio.addEventListener('ended', () => {
        if (playTokenRef.current !== playToken) return;
        setPlayingKey(null);
        setProgress(0);
        restoreRef.current = { ...restoreRef.current, playbackTime: 0 };
        releaseAudioFocus(AUDIO_FOCUS_ID);
      });
      audio.addEventListener('error', () => {
        if (playTokenRef.current !== playToken) return;
        setPlayingKey(null);
        setProgress(0);
        setAudioError(tOr(t, 'musicDiscover.home.audioOffline', 'Preview could not play. Check your connection and retry.'));
        releaseAudioFocus(AUDIO_FOCUS_ID);
      });

      setPlayingKey(item.key);
      setProgress(0);
      persistState({ scrollRowId: rowId, tileId: item.key, playbackId: item.key });
      await audio.play();
      if (playTokenRef.current !== playToken) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
    } catch {
      if (playTokenRef.current !== playToken) return;
      stopPlayback();
      setAudioError(tOr(t, 'musicDiscover.home.audioOffline', 'Preview could not play. Check your connection and retry.'));
    }
  }, [flags.tabsEnabled, persistState, playingKey, stopPlayback, t]);

  const handleFocusTile = useCallback((rowId, tileKey) => {
    const rail = railsRef.current.get(rowId);
    persistState({
      scrollRowId: rowId,
      scrollLeft: rail?.scrollLeft || 0,
      tileId: tileKey,
    });
  }, [persistState]);

  const handleScrollCapture = useCallback((rowId, scrollLeft) => {
    if (restoreRef.current?.scrollRowId === rowId) {
      restoreRef.current = { ...restoreRef.current, scrollLeft };
    }
  }, []);

  const openSeeAll = useCallback((rowId) => {
    const rail = railsRef.current.get(rowId);
    persistState({
      seeAllRow: rowId,
      scrollRowId: rowId,
      scrollLeft: rail?.scrollLeft || 0,
    });
    setSeeAllRowId(rowId);
  }, [persistState]);

  const closeSeeAll = useCallback(() => {
    persistState({ seeAllRow: '' });
    setSeeAllRowId('');
  }, [persistState]);

  const activeSeeAllRow = useMemo(() => {
    if (!seeAllRowId) return null;
    if (seeAllRowId === 'row:recently-played') {
      if (!account) return null;
      return {
        id: 'row:recently-played',
        kind: 'personal',
        title: tOr(t, 'musicDiscover.home.recentlyPlayed', 'Recently played'),
        items: visiblePersonalState.recentlyPlayed,
      };
    }
    if (seeAllRowId === 'row:your-songs') {
      if (!account) return null;
      return {
        id: 'row:your-songs',
        kind: 'personal',
        title: tOr(t, 'musicDiscover.home.yourSongs', 'Your songs'),
        items: visiblePersonalState.yourSongs,
      };
    }
    const found = browseRows.find((row) => row.id === seeAllRowId);
    if (!found) return null;
    return {
      id: found.id,
      kind: found.kind,
      title: tOr(t, found.titleKey, found.fallbackTitle),
      items: found.items,
    };
  }, [account, browseRows, seeAllRowId, t, visiblePersonalState.recentlyPlayed, visiblePersonalState.yourSongs]);

  const allRowsEmpty = browseRows.length === 0
    && visiblePersonalState.recentlyPlayed.length === 0
    && visiblePersonalState.yourSongs.length === 0
    && visiblePublicAlbums.length === 0;

  return (
    <section
      aria-label={tOr(t, 'musicDiscover.home.landmark', 'Music Discover')}
      data-testid="music-discover-home"
      className="bg-vx-base text-vx-fg"
    >
      {/* Slim Music header: title, centred search, one mint Create button */}
      <header className="mb-8 flex flex-col gap-3 border-b border-vx-border pb-5 md:grid md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center md:gap-4">
        <div className="min-w-0">
          <h1 className="vx-music-discover-heading font-vx">{tOr(t, 'musicDiscover.home.heading', 'Music')}</h1>
        </div>

        <div className="mx-auto w-full max-w-xl">
          <label htmlFor="music-discover-global-search" className="sr-only">
            {tOr(t, 'musicDiscover.home.searchLabel', 'Search music')}
          </label>
          <div className="relative flex items-center">
            <input
              id="music-discover-global-search"
              type="search"
              value={query}
              onChange={(event) => {
                const next = event.target.value;
                setQuery(next);
                persistState({ query: next });
              }}
              placeholder={tOr(t, 'musicDiscover.home.searchPlaceholder', 'Search tracks, moods or templates')}
              className="min-h-12 w-full rounded-full border border-vx-border-boost bg-vx-panel px-4 text-base text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Link
            href="/app/music/create"
            data-testid="music-discover-create-cta"
            className="vx-press inline-flex min-h-12 shrink-0 items-center justify-center rounded-full bg-vx-accent px-6 text-sm font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover"
          >
            {tOr(t, 'musicDiscover.home.createCta', 'Create')}
          </Link>
        </div>
      </header>

      {audioError ? (
        <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-danger/50 bg-vx-danger/10 px-4 py-3 text-sm text-vx-danger">
          <span>{audioError}</span>
          {lastPlayItem ? (
            <button
              type="button"
              onClick={() => togglePlay(lastPlayItem.item, lastPlayItem.rowId)}
              className="min-h-12 rounded-full border border-current px-4 font-bold"
            >
              {tOr(t, 'musicDiscover.home.retry', 'Retry')}
            </button>
          ) : null}
        </div>
      ) : null}

      {visiblePersonalState.error ? (
        <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-border bg-vx-panel px-4 py-3 text-sm text-vx-fg-body">
          <span>{tOr(t, 'musicDiscover.home.personalError', 'Your private songs could not be loaded right now.')}</span>
          <button
            type="button"
            onClick={() => void loadPersonal()}
            className="min-h-12 rounded-full border border-vx-border-boost px-4 font-bold text-vx-fg hover:border-vx-accent"
          >
            {tOr(t, 'musicDiscover.home.retry', 'Retry')}
          </button>
        </div>
      ) : null}

      {/* Main layout: cover-led rows + 264px side rail on >= 1200px */}
      <div className="vx-music-discover-layout">
        <div className="vx-music-discover-rows">
          {activeSeeAllRow ? (
            <section aria-labelledby="discover-see-all-heading" data-testid="music-discover-see-all" className="min-w-0">
              <div className="mb-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={closeSeeAll}
                  className="inline-flex min-h-12 items-center gap-2 rounded-full border border-vx-border-boost px-4 text-sm font-bold text-vx-fg hover:border-vx-accent hover:text-vx-accent"
                >
                  <Icon name="chevronLeft" size={16} />
                  <span>{tOr(t, 'musicDiscover.home.back', 'Back')}</span>
                </button>
                <h2 id="discover-see-all-heading" className="vx-music-discover-heading font-vx">{activeSeeAllRow.title}</h2>
              </div>

              <div className="vx-music-discover-grid-all">
                {activeSeeAllRow.items.map((item) => (
                  activeSeeAllRow.kind === 'personal' ? (
                    <PersonalSongTile
                      key={item.key}
                      item={item}
                      rowId={activeSeeAllRow.id}
                      playing={playingKey === item.key}
                      progress={playingKey === item.key ? progress : 0}
                      onToggle={togglePlay}
                      onFocusTile={handleFocusTile}
                      onRetryLoad={() => void loadPersonal()}
                      t={t}
                      inGrid
                    />
                  ) : (
                    <PlayableCoverTile
                      key={item.key}
                      item={item}
                      rowId={activeSeeAllRow.id}
                      playing={playingKey === item.key}
                      progress={playingKey === item.key ? progress : 0}
                      onToggle={togglePlay}
                      onFocusTile={handleFocusTile}
                      onOpenMixer={onOpenMixer}
                      t={t}
                      inGrid
                    />
                  )
                ))}
              </div>
            </section>
          ) : (
            <>
              {/* 1. Recently played (private, only when signed in and history exists) */}
              {visiblePersonalState.recentlyPlayed.length > 0 ? (
                <CoverRow
                  rowId="row:recently-played"
                  title={tOr(t, 'musicDiscover.home.recentlyPlayed', 'Recently played')}
                  count={visiblePersonalState.recentlyPlayed.length}
                  seeAllLabel={tOr(t, 'musicDiscover.home.seeAll', 'See all')}
                  prevLabel={tOr(t, 'musicDiscover.home.prevRow', 'Scroll previous')}
                  nextLabel={tOr(t, 'musicDiscover.home.nextRow', 'Scroll next')}
                  onSeeAll={() => openSeeAll('row:recently-played')}
                  onScrollCapture={handleScrollCapture}
                  registerRail={registerRail}
                >
                  {visiblePersonalState.recentlyPlayed.map((item) => (
                    <PersonalSongTile
                      key={item.key}
                      item={item}
                      rowId="row:recently-played"
                      playing={playingKey === item.key}
                      progress={playingKey === item.key ? progress : 0}
                      onToggle={togglePlay}
                      onFocusTile={handleFocusTile}
                      onRetryLoad={() => void loadPersonal()}
                      t={t}
                    />
                  ))}
                </CoverRow>
              ) : null}

              {/* 2. Your songs (private, only when signed in and songs exist) */}
              {visiblePersonalState.yourSongs.length > 0 ? (
                <CoverRow
                  rowId="row:your-songs"
                  title={tOr(t, 'musicDiscover.home.yourSongs', 'Your songs')}
                  count={visiblePersonalState.yourSongs.length}
                  seeAllLabel={tOr(t, 'musicDiscover.home.seeAll', 'See all')}
                  prevLabel={tOr(t, 'musicDiscover.home.prevRow', 'Scroll previous')}
                  nextLabel={tOr(t, 'musicDiscover.home.nextRow', 'Scroll next')}
                  onSeeAll={() => openSeeAll('row:your-songs')}
                  onScrollCapture={handleScrollCapture}
                  registerRail={registerRail}
                >
                  {visiblePersonalState.yourSongs.map((item) => (
                    <PersonalSongTile
                      key={item.key}
                      item={item}
                      rowId="row:your-songs"
                      playing={playingKey === item.key}
                      progress={playingKey === item.key ? progress : 0}
                      onToggle={togglePlay}
                      onFocusTile={handleFocusTile}
                      onRetryLoad={() => void loadPersonal()}
                      t={t}
                    />
                  ))}
                </CoverRow>
              ) : null}

              {/* 3. Browse by mood (leads new/signed-out listeners) */}
              {moodCollections.length > 0 ? (
                <CoverRow
                  rowId="row:browse-by-mood"
                  title={tOr(t, 'musicDiscover.home.browseByMood', 'Browse by mood')}
                  count={moodCollections.length}
                  prevLabel={tOr(t, 'musicDiscover.home.prevRow', 'Scroll previous')}
                  nextLabel={tOr(t, 'musicDiscover.home.nextRow', 'Scroll next')}
                  onScrollCapture={handleScrollCapture}
                  registerRail={registerRail}
                >
                  {moodCollections.map((collection) => {
                    const selected = mood === collection.mood;
                    const label = moodLabel(t, collection.mood);
                    return (
                      <div key={collection.id} className="vx-music-discover-card">
                        <button
                          type="button"
                          aria-pressed={selected}
                          onClick={() => {
                            const nextMood = selected ? 'All' : collection.mood;
                            setMood(nextMood);
                            persistState({ mood: nextMood });
                          }}
                          className={`vx-music-discover-cover group block text-left ${selected ? 'ring-2 ring-vx-accent ring-offset-2 ring-offset-vx-base' : ''}`}
                        >
                          <Image
                            src={collection.artwork}
                            alt=""
                            fill
                            sizes="(max-width: 767px) 152px, (max-width: 1199px) 184px, 200px"
                            className="object-cover transition duration-300 motion-safe:group-hover:scale-[1.04]"
                          />
                          <div className="vx-music-discover-mood-scrim absolute inset-0 flex flex-col justify-end p-3">
                            <span className="text-base font-extrabold leading-snug text-white drop-shadow-sm">
                              {label}
                            </span>
                            <span className="mt-0.5 text-xs font-semibold text-white/90">
                              {tOr(t, 'musicDiscover.home.trackCount', '{count} tracks').replace('{count}', String(collection.count))}
                            </span>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </CoverRow>
              ) : null}

              {/* Stacked shortcuts below first row on < 1200px */}
              <ShortcutsPanel shortcuts={shortcuts} t={t} className="vx-music-discover-stacked" />

              {/* Mood filter pills */}
              <div className="flex max-w-full gap-2 overflow-x-auto pb-1" role="group" aria-label={t('musicDiscover.filterMood')}>
                <button
                  type="button"
                  aria-pressed={mood === 'All'}
                  onClick={() => { setMood('All'); persistState({ mood: 'All' }); }}
                  className={`min-h-12 shrink-0 rounded-full px-4 text-sm font-bold ${mood === 'All' ? 'bg-vx-fg text-vx-base' : 'border border-vx-border text-vx-fg-body hover:border-vx-border-boost'}`}
                >
                  {t('musicDiscover.mood.All')}
                </button>
                {moodCollections.map((collection) => (
                  <button
                    key={collection.id}
                    type="button"
                    aria-pressed={mood === collection.mood}
                    onClick={() => { setMood(collection.mood); persistState({ mood: collection.mood }); }}
                    className={`min-h-12 shrink-0 rounded-full px-4 text-sm font-bold ${mood === collection.mood ? 'bg-vx-fg text-vx-base' : 'border border-vx-border text-vx-fg-body hover:border-vx-border-boost'}`}
                  >
                    {moodLabel(t, collection.mood)}
                  </button>
                ))}
              </div>

              {/* 4. Public albums (only when available) */}
              {visiblePublicAlbums.length > 0 ? (
                <CoverRow
                  rowId="row:public-albums"
                  title={tOr(t, 'musicDiscover.home.publicAlbums', 'Public albums')}
                  count={visiblePublicAlbums.length}
                  prevLabel={tOr(t, 'musicDiscover.home.prevRow', 'Scroll previous')}
                  nextLabel={tOr(t, 'musicDiscover.home.nextRow', 'Scroll next')}
                  onScrollCapture={handleScrollCapture}
                  registerRail={registerRail}
                >
                  {visiblePublicAlbums.map((album) => (
                    <article key={album.slug} className="vx-music-discover-card">
                      <Link href={`/music/albums/${encodeURIComponent(album.slug)}`} className="group block">
                        <div className="vx-music-discover-cover">
                          <Image
                            src={album.artwork_url || `/api/music/albums/${encodeURIComponent(album.slug)}/artwork`}
                            alt={t('musicDiscover.cover', { title: album.title })}
                            fill
                            sizes="(max-width: 767px) 152px, (max-width: 1199px) 184px, 200px"
                            className="object-cover transition duration-300 motion-safe:group-hover:scale-[1.03]"
                          />
                        </div>
                        <p className="vx-music-discover-title mt-2.5 line-clamp-2 group-hover:text-vx-accent">{album.title}</p>
                        <p className="vx-music-discover-meta mt-0.5 line-clamp-1">{album.display_name || album.handle || ''}</p>
                      </Link>
                    </article>
                  ))}
                </CoverRow>
              ) : null}

              {/* 5. Mood-grouped playable rows (song templates + licensed tracks by mood) */}
              {browseRows.map((row) => (
                <CoverRow
                  key={row.id}
                  rowId={row.id}
                  title={tOr(t, row.titleKey, row.fallbackTitle)}
                  count={row.items.length}
                  seeAllLabel={tOr(t, 'musicDiscover.home.seeAll', 'See all')}
                  prevLabel={tOr(t, 'musicDiscover.home.prevRow', 'Scroll previous')}
                  nextLabel={tOr(t, 'musicDiscover.home.nextRow', 'Scroll next')}
                  onSeeAll={() => openSeeAll(row.id)}
                  onScrollCapture={handleScrollCapture}
                  registerRail={registerRail}
                >
                  {row.items.map((item) => (
                    <PlayableCoverTile
                      key={item.key}
                      item={item}
                      rowId={row.id}
                      playing={playingKey === item.key}
                      progress={playingKey === item.key ? progress : 0}
                      onToggle={togglePlay}
                      onFocusTile={handleFocusTile}
                      onOpenMixer={onOpenMixer}
                      t={t}
                    />
                  ))}
                </CoverRow>
              ))}

              {allRowsEmpty ? (
                <div className="rounded-2xl border border-dashed border-vx-border p-10 text-center">
                  <h2 className="font-vx text-xl font-black text-vx-fg">{tOr(t, 'musicDiscover.home.noMatches', 'No tracks match your filters.')}</h2>
                  <button
                    type="button"
                    onClick={() => { setMood('All'); setQuery(''); persistState({ mood: 'All', query: '' }); }}
                    className="mt-4 inline-flex min-h-12 items-center rounded-full border border-vx-border-boost px-5 text-sm font-bold text-vx-fg hover:border-vx-accent hover:text-vx-accent"
                  >
                    {tOr(t, 'musicDiscover.home.clearFilters', 'Clear filters')}
                  </button>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* 264px side column on >= 1200px */}
        <ShortcutsPanel shortcuts={shortcuts} t={t} className="vx-music-discover-side" />
      </div>
    </section>
  );
}
