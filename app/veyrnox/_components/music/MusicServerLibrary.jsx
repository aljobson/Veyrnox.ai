'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { gatewayFetch } from '../../_lib/gateway';
import { MusicSongActions } from './MusicSongActions';
import { SavedMusicMixes } from './SavedMusicMixes';
import { MusicWorkspaceCollaboration } from './MusicWorkspaceCollaboration';
import { useMusicLibraryState } from './useMusicLibraryState';
import { MusicPrivateAudio } from '../../_lib/useMusicAudioSrc';
import { PlayInBarButton } from './MusicMiniPlayer';
import dynamic from 'next/dynamic';
import { recordMusicListen } from './musicListen';
import { SongCover } from '../MediaTape';
import { PreviewToggle } from '../PreviewToggle';
import { ShelfIcon } from '../ShelfIcon';
import { VxAudio } from '../AudioBar';
import { useI18n } from '../../../../components/I18nProvider';
import { trackAbout } from '../../_lib/music/trackAbout.mjs';

// The Library tabs load only when the switch is on and a tab or the waveform view opens.
const lazyTab = (name) => dynamic(() => import('./MusicLibraryTabs').then((module) => module[name]), { ssr: false });
const MusicHistoryCollection = lazyTab('MusicHistoryCollection');
const MusicHooksCollection = lazyTab('MusicHooksCollection');
const MusicCoverArtCollection = lazyTab('MusicCoverArtCollection');
const MusicWaveform = lazyTab('MusicWaveform');
const MusicPrivateImage = lazyTab('MusicPrivateImage');

function TrackAbout({ about, workspaceName }) {
  const { t } = useI18n();
  const { style, facts } = trackAbout(about, t);
  return (
    <div data-testid="music-track-about" className="mt-2 text-sm">
      {style ? <p className="line-clamp-2 break-words text-vx-fg-body">{style}</p> : null}
      <p className="text-vx-fg-muted">{[...facts, workspaceName].filter(Boolean).join(' · ')}</p>
    </div>
  );
}

function ServerSongRow({ song, checked, onToggle, onFeedback, onTrash, busy, waveform = false, tabsEnabled = false, beatEditor = false }) {
  return (
    <article className="rounded-2xl border border-vx-border bg-vx-panel p-4 shadow-lg">
      <div className="flex min-w-0 items-start gap-3">
        <input type="checkbox" checked={checked} onChange={() => onToggle(song.id)} aria-label={`Select ${song.title}`} className="mt-3 h-5 w-5 shrink-0 accent-vx-accent" />
        <SongCover className="h-20 w-20 rounded-xl sm:h-28 sm:w-28" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/app/music/songs/${song.id}`} className="break-words font-bold text-vx-fg underline-offset-4 hover:underline">{song.title}</Link>
            <span className="rounded-full bg-vx-accent/15 px-2 py-1 text-xs font-bold text-vx-accent">Ready</span>
            <span className="rounded-full border border-vx-border px-2 py-1 text-xs text-vx-fg-muted">Private</span>
            <MusicSongActions beatEditor={beatEditor} songId={song.id} jobId={song.job_id} title={song.title} actions={beatEditor ? ['view_lineage', 'open_studio', 'open_editor', 'organize'] : ['view_lineage', 'open_editor', 'organize']} />
          </div>
          <TrackAbout about={song.about} workspaceName={song.workspace_name} />
          {waveform && song.audio_url ? <MusicWaveform src={song.audio_url} label={song.title} /> : null}
          {song.audio_url ? <MusicPrivateAudio className="mt-3 w-full" controls preload="none" src={song.audio_url} aria-label={`Play ${song.title}`} onPlay={tabsEnabled ? () => recordMusicListen(song.id) : undefined} /> : null}
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`Feedback for ${song.title}`}>
            <PlayInBarButton song={song} />
            <button type="button" aria-pressed={song.feedback === 'like'} onClick={() => onFeedback(song.id, song.feedback === 'like' ? null : 'like')} className={`min-h-10 rounded-full border px-4 text-sm font-bold ${song.feedback === 'like' ? 'border-vx-accent bg-vx-accent/15 text-vx-accent' : 'border-vx-border text-vx-fg-body'}`}>Like</button>
            <button type="button" aria-pressed={song.feedback === 'dislike'} onClick={() => onFeedback(song.id, song.feedback === 'dislike' ? null : 'dislike')} className={`min-h-10 rounded-full border px-4 text-sm font-bold ${song.feedback === 'dislike' ? 'border-vx-danger bg-vx-danger/10 text-vx-danger' : 'border-vx-border text-vx-fg-body'}`}>Dislike</button>
            <button type="button" onClick={() => onTrash(song)} disabled={busy} className="min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold text-vx-fg-muted disabled:opacity-40">Move to Trash</button>
          </div>
        </div>
      </div>
    </article>
  );
}

function TrashedSongRow({ song, onRestore, busy }) {
  return (
    <article className="rounded-2xl border border-vx-border bg-vx-panel p-4 shadow-lg">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3"><SongCover className="h-14 w-14 rounded-xl opacity-60" /><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="break-words font-bold text-vx-fg">{song.title}</h3><span className="rounded-full border border-vx-border px-2 py-1 text-xs text-vx-fg-muted">Trash</span></div><p className="mt-2 text-sm text-vx-fg-muted">{song.workspace_name} · original audio retained privately</p></div></div>
        <button type="button" onClick={() => onRestore(song)} disabled={busy} className="min-h-11 shrink-0 rounded-full bg-vx-accent px-5 text-sm font-bold text-vx-accent-ink disabled:opacity-40">{busy ? 'Restoring…' : 'Restore'}</button>
      </div>
    </article>
  );
}

function sourceDuration(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function sourceSize(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  return value >= 1024 * 1024
    ? `${(value / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(value / 1024))} KB`;
}

function MusicUploadsCollection({ active }) {
  const [sources, setSources] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async ({ promptOnAuth = false } = {}) => {
    setLoading(true);
    setError('');
    try {
      const result = await gatewayFetch('/music/sources', { promptOnAuth });
      setSources(Array.isArray(result.sources) ? result.sources : []);
      setLoaded(true);
    } catch (reason) {
      setError(reason?.code === 'sources_not_open'
        ? 'Owned uploads are not enabled in this environment.'
        : 'Owned uploads could not be loaded. Your private files were not changed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active || loaded || loading) return undefined;
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [active, load, loaded, loading]);

  if (!active) return null;
  return (
    <section aria-labelledby="music-uploads-title" className="mt-6">
      <div className="mb-4 rounded-2xl border border-vx-border bg-vx-panel p-4">
        <div>
          <h2 id="music-uploads-title" className="font-vx text-xl font-black">Owned uploads</h2>
          <p className="mt-1 text-sm text-vx-fg-muted">Private source recordings already verified for your account.</p>
        </div>
      </div>
      <div className="mb-4 rounded-2xl border border-vx-border bg-vx-base p-4 text-sm text-vx-fg-muted">
        Stems are not available yet. These are original uploaded files, not separated vocal or instrumental tracks.
      </div>
      {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-danger/50 bg-vx-danger/10 p-4 text-sm text-vx-danger"><span>{error}</span><button type="button" onClick={() => load({ promptOnAuth: true })} className="min-h-10 rounded-full border border-current px-4 font-bold">Retry uploads</button></div> : null}
      {loading ? <div role="status" aria-busy="true" aria-label="Loading owned uploads" className="space-y-3"><div className="vx-shimmer h-32 rounded-2xl bg-vx-panel"/><div className="vx-shimmer h-32 rounded-2xl bg-vx-panel"/></div> : null}
      {!loading && !error && loaded && sources.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-vx-border p-10"><h3 className="font-vx text-2xl font-black">No verified uploads yet.</h3><p className="mt-3 text-vx-fg-muted">Verified owned recordings will appear here when upload support is available again.</p></div>
      ) : null}
      {!loading && !error && sources.length ? <div data-testid="music-upload-items" className="grid gap-3 md:grid-cols-2">{sources.map((source) => (
        <article key={source.id} className="min-w-0 rounded-2xl border border-vx-border bg-vx-panel p-4 shadow-lg">
          <div className="flex items-start justify-between gap-3"><SongCover className="h-14 w-14 rounded-xl" /><div className="min-w-0 flex-1"><h3 className="truncate font-bold text-vx-fg">{source.filename}</h3><p className="mt-1 text-xs text-vx-fg-muted">{sourceDuration(source.duration_seconds)} · {sourceSize(source.size_bytes)} · rights verified</p></div><span className="rounded-full bg-vx-accent/15 px-2 py-1 text-xs font-bold text-vx-accent">Private</span></div>
          {source.preview_url ? <VxAudio className="mt-4 w-full" preload="none" src={source.preview_url} aria-label={`Play owned upload ${source.filename}`} /> : <p className="mt-4 text-xs text-vx-fg-muted">Preview is temporarily unavailable.</p>}
          <p className="mt-3 text-xs text-vx-fg-muted">Original {source.mime_type === 'audio/wav' ? 'WAV' : 'MP3'} · immutable rights record</p>
        </article>
      ))}</div> : null}
    </section>
  );
}

// Collections that replace the song list with their own panel.
const PANEL_COLLECTIONS = ['uploads', 'trash', 'mixes', 'history', 'hooks', 'covers'];

export function MusicServerLibrary({ sourcesEnabled = false, collaborationEnabled = false, tabsEnabled = false, beatEditor = false, voicesEnabled = false }) {
  const library = useMusicLibraryState();
  const [query, setQuery] = useState('');
  const [workspaceId, setWorkspaceId] = useState('all');
  const [newName, setNewName] = useState('');
  const [destinationId, setDestinationId] = useState('');
  const [collection, setCollection] = useState('all');
  const [view, setView] = useState('list');

  const activeWorkspaceId = workspaceId;

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const candidates = collection === 'trash' ? library.trashedSongs : library.songs;
    return candidates.filter((song) => {
      const inWorkspace = activeWorkspaceId === 'all' || !activeWorkspaceId || song.workspace_id === activeWorkspaceId;
      const inCollection = collection !== 'liked' || song.feedback === 'like';
      return (collection === 'trash' || inWorkspace) && inCollection && (!needle || song.title.toLowerCase().includes(needle));
    });
  }, [activeWorkspaceId, collection, library.songs, library.trashedSongs, query]);
  const allVisibleSelected = visible.length > 0 && visible.every((song) => library.selectedIds.includes(song.id));
  const selectedWorkspace = library.workspaces.find((workspace) => workspace.id === activeWorkspaceId);

  const shelves = [
    { value: 'all', icon: 'songs', label: 'All' },
    { value: 'liked', icon: 'liked', label: 'Liked' },
    { value: 'mixes', icon: 'mixes', label: 'Saved mixes' },
    ...(sourcesEnabled ? [{ value: 'uploads', icon: 'uploads', label: 'Uploads' }] : []),
    ...(tabsEnabled ? [
      { value: 'history', icon: 'history', label: 'History' },
      { value: 'hooks', icon: 'hooks', label: 'Hooks' },
      { value: 'covers', icon: 'coverArt', label: 'Cover Art' },
    ] : []),
    { value: 'trash', icon: 'trash', label: 'Trash' },
  ];

  async function create(event) {
    event.preventDefault();
    const created = await library.createWorkspace(newName.trim());
    if (!created) return;
    setNewName('');
    setWorkspaceId(created.id);
  }

  async function move(event) {
    event.preventDefault();
    if (await library.moveSelected(destinationId)) setDestinationId('');
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-vx-accent">Private server Library</p>
          <h1 className="mt-2 font-vx text-4xl font-black tracking-tight sm:text-5xl">Music Library</h1>
          <p className="mt-3 max-w-2xl text-vx-fg-body">Find, play and organize every completed private version.</p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end"><p className="font-vx-mono text-sm text-vx-fg-muted">{library.songs.length} owned {library.songs.length === 1 ? 'version' : 'versions'}</p>{voicesEnabled ? <Link data-testid="music-voices-link" href="/app/music/voices" className="min-h-10 rounded-full border border-vx-accent px-4 py-2 text-sm font-bold text-vx-accent">Verify your voice</Link> : null}</div>
      </header>

      {library.error ? <div role="alert" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-vx-danger/50 bg-vx-danger/10 px-4 py-3 text-sm text-vx-danger"><span>{library.error}</span><button type="button" onClick={library.load} className="min-h-10 rounded-full border border-current px-4 font-bold">Reload Library</button></div> : null}

      <div role="group" aria-label="Library collection" className="mt-8 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {shelves.map((item) => (
          <button key={item.value} type="button" aria-pressed={collection === item.value} onClick={() => { setCollection(item.value); if (item.value === 'trash' && !library.trashLoaded) library.loadTrash(); }} className={`flex min-h-14 min-w-0 items-center gap-3 rounded-2xl border p-2 pe-4 text-start text-sm font-bold focus-visible:outline-2 focus-visible:outline-vx-accent ${collection === item.value ? 'border-vx-fg bg-vx-panel-raised text-vx-fg' : 'border-vx-border bg-vx-panel text-vx-fg-body hover:border-vx-fg-muted'}`}>
            <ShelfIcon name={item.icon} size={40} isSelected={collection === item.value} />{item.label}
          </button>
        ))}
      </div>

      {!PANEL_COLLECTIONS.includes(collection) ? <section aria-label="Private workspaces" className="mt-8 rounded-2xl border border-vx-border bg-vx-panel p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="font-vx text-xl font-black">Choose a workspace</h2>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by workspace">
              <button type="button" aria-pressed={activeWorkspaceId === 'all'} onClick={() => setWorkspaceId('all')} className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-bold ${activeWorkspaceId === 'all' ? 'bg-vx-fg text-vx-base' : 'border border-vx-border text-vx-fg-body'}`}>All versions</button>
              {library.workspaces.map((workspace) => <button key={workspace.id} type="button" aria-pressed={activeWorkspaceId === workspace.id} onClick={() => setWorkspaceId(workspace.id)} className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-bold ${activeWorkspaceId === workspace.id ? 'bg-vx-fg text-vx-base' : 'border border-vx-border text-vx-fg-body'}`}>{workspace.name} · {workspace.song_count}</button>)}
            </div>
          </div>
          <form onSubmit={create} className="flex w-full flex-col gap-2 sm:flex-row lg:max-w-md">
            <label className="sr-only" htmlFor="music-workspace-name">New workspace name</label>
            <input id="music-workspace-name" value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={80} placeholder="New private workspace" className="min-h-11 min-w-0 flex-1 rounded-xl border border-vx-border-boost bg-vx-base px-4 text-sm text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none" />
            <button type="submit" disabled={!newName.trim() || library.busy === 'creating'} className="min-h-11 rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink disabled:cursor-not-allowed disabled:opacity-40">{library.busy === 'creating' ? 'Creating…' : 'Create workspace'}</button>
          </form>
        </div>
      </section> : null}

      <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-vx-border bg-vx-panel p-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-bold text-vx-fg">{collection === 'uploads' ? 'Owned source recordings' : collection === 'trash' ? 'Recently removed versions' : collection === 'mixes' ? 'Saved sample mixes' : selectedWorkspace?.name || 'All private versions'}</p>
          <p className="text-xs text-vx-fg-muted">{collection === 'uploads' ? 'Original files only' : collection === 'mixes' ? 'Editable speed and layer recipes' : `${visible.length} shown`}</p>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:justify-end">
          {!['uploads', 'mixes', 'history', 'hooks', 'covers'].includes(collection) ? <><PreviewToggle className="self-start" /><div role="group" aria-label="Library view" className="flex rounded-full border border-vx-border bg-vx-base p-1 text-sm font-bold">
            <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')} className={`rounded-full px-3 py-2 ${view === 'list' ? 'bg-vx-fg text-vx-base' : 'text-vx-fg-muted'}`}>List</button>
            <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')} className={`rounded-full px-3 py-2 ${view === 'grid' ? 'bg-vx-fg text-vx-base' : 'text-vx-fg-muted'}`}>Grid</button>
            {tabsEnabled ? <button type="button" aria-pressed={view === 'waveform'} onClick={() => setView('waveform')} className={`rounded-full px-3 py-2 ${view === 'waveform' ? 'bg-vx-fg text-vx-base' : 'text-vx-fg-muted'}`}>Waveform</button> : null}
          </div></> : null}
          {!['uploads', 'history', 'hooks', 'covers'].includes(collection) ? <><label className="sr-only" htmlFor="server-music-library-search">Search Music Library</label><input id="server-music-library-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={collection === 'mixes' ? 'Search saved mixes' : 'Search owned titles'} className="min-h-11 w-full rounded-xl border border-vx-border-boost bg-vx-base px-4 text-sm text-vx-fg placeholder:text-vx-fg-faint focus:border-vx-accent focus:outline-none sm:max-w-xs" /></> : null}
        </div>
      </div>

      {!PANEL_COLLECTIONS.includes(collection) && library.selectedSongs.length ? (
        <form onSubmit={move} className="mt-4 flex flex-col gap-3 rounded-2xl border border-vx-accent/50 bg-vx-accent/10 p-4 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1 text-sm font-bold text-vx-fg-body">Move {library.selectedSongs.length} selected {library.selectedSongs.length === 1 ? 'version' : 'versions'} to
            <select value={destinationId} onChange={(event) => setDestinationId(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-vx-border-boost bg-vx-base px-4 text-vx-fg focus:border-vx-accent focus:outline-none">
              <option value="">Choose destination</option>
              {library.workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
            </select>
          </label>
          <button type="submit" disabled={!destinationId || library.busy === 'moving'} className="min-h-11 rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink disabled:cursor-not-allowed disabled:opacity-40">{library.busy === 'moving' ? 'Moving atomically…' : 'Move selected'}</button>
        </form>
      ) : null}

      {sourcesEnabled ? <MusicUploadsCollection active={collection === 'uploads'} /> : null}
      {tabsEnabled ? <>
        <MusicHistoryCollection active={collection === 'history'} />
        <MusicHooksCollection active={collection === 'hooks'} songs={library.songs} />
        <MusicCoverArtCollection active={collection === 'covers'} songs={library.songs} />
      </> : null}

      {collection === 'mixes' ? <section aria-label="Saved sample mixes" className="mt-6"><SavedMusicMixes query={query} /></section> : null}

      {collection === 'trash' ? <div className="mt-6 rounded-2xl border border-vx-border bg-vx-base p-4 text-sm text-vx-fg-muted">Restore is available immediately. Permanent deletion remains unavailable while private asset cleanup is being validated.</div> : null}

      {collaborationEnabled ? <MusicWorkspaceCollaboration /> : null}

      {!['uploads', 'mixes', 'history', 'hooks', 'covers'].includes(collection) ? <section aria-label={collection === 'trash' ? 'Trashed music versions' : 'Owned music versions'} className="mt-6">
        {collection === 'trash' && library.trashLoading ? (
          <div aria-busy="true" className="space-y-3"><div className="vx-shimmer h-24 rounded-2xl bg-vx-panel"/><div className="vx-shimmer h-24 rounded-2xl bg-vx-panel"/></div>
        ) : library.loading ? (
          <div aria-busy="true" className="space-y-3"><div className="vx-shimmer h-28 rounded-2xl bg-vx-panel"/><div className="vx-shimmer h-28 rounded-2xl bg-vx-panel"/></div>
        ) : collection === 'trash' && visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-vx-border p-10"><h2 className="font-vx text-2xl font-black">Trash is empty.</h2><p className="mt-3 text-vx-fg-muted">Versions moved here can be restored. Permanent deletion remains unavailable while private asset cleanup is being validated.</p></div>
        ) : collection !== 'trash' && library.songs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-vx-border p-10"><h2 className="font-vx text-2xl font-black">No completed private tracks yet.</h2><p className="mt-3 text-vx-fg-muted">Create a track and the completed result will appear here.</p><Link href="/app/music/create" className="mt-6 inline-flex min-h-12 items-center rounded-full bg-vx-accent px-5 font-bold text-vx-accent-ink">Create a song</Link></div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-vx-border p-10"><h2 className="font-vx text-2xl font-black">Nothing matches this private view.</h2><p className="mt-3 text-vx-fg-muted">Clear the search or choose another workspace.</p><button type="button" onClick={() => { setQuery(''); setWorkspaceId('all'); setCollection('all'); }} className="mt-6 inline-flex min-h-12 items-center rounded-full border border-vx-border-boost px-5 text-sm font-bold text-vx-fg hover:border-vx-accent hover:text-vx-accent">Clear filters</button></div>
        ) : (
          <>
            {collection === 'all' && !query && activeWorkspaceId === 'all' && library.songs.length > 0 ? (
              <section aria-labelledby="music-library-recent-covers" className="mb-6">
                <h2 id="music-library-recent-covers" className="mb-3 font-vx text-xl font-black text-vx-fg">Recent covers</h2>
                <div className="vx-music-discover-rail">
                  {library.songs.slice(0, 8).map((song) => (
                    <article key={`recent-${song.id}`} className="vx-music-discover-card">
                      <div className="vx-music-discover-cover flex flex-col justify-center bg-vx-panel">
                        {song.cover_url ? (
                          <MusicPrivateImage src={song.cover_url} alt={song.title} className="h-full w-full" />
                        ) : song.audio_url ? (
                          <div className="px-3"><MusicWaveform src={song.audio_url} label={song.title} /></div>
                        ) : null}
                      </div>
                      <Link href={`/app/music/songs/${song.id}`} className="vx-music-discover-title mt-2 block line-clamp-1 underline-offset-4 hover:text-vx-accent hover:underline">{song.title}</Link>
                      <div className="mt-2"><PlayInBarButton song={song} /></div>
                    </article>
                  ))}
                </div>
              </section>
            ) : null}
            {collection !== 'trash' ? <label className="mb-3 flex min-h-10 items-center gap-3 text-sm font-bold text-vx-fg-body"><input type="checkbox" checked={allVisibleSelected} onChange={() => library.selectVisible(visible.map((song) => song.id))} className="h-5 w-5 accent-vx-accent" />Select all shown</label> : null}
            <div data-testid="music-library-items" data-view={view} className={view === 'grid' ? 'grid gap-3 md:grid-cols-2' : 'space-y-3'}>{collection === 'trash' ? visible.map((song) => <TrashedSongRow key={song.id} song={song} onRestore={(item) => library.setSongLifecycle(item, 'restore')} busy={library.busy === `restore:${song.id}`} />) : visible.map((song) => <ServerSongRow key={song.id} beatEditor={beatEditor} song={song} checked={library.selectedIds.includes(song.id)} onToggle={library.toggle} onFeedback={library.setFeedback} onTrash={(item) => library.setSongLifecycle(item, 'trash')} busy={library.busy === `trash:${song.id}`} waveform={view === 'waveform'} tabsEnabled={tabsEnabled} />)}</div>
          </>
        )}
      </section> : null}
    </div>
  );
}
