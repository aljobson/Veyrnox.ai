'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useI18n } from '../../../../components/I18nProvider';
import { getStoredUserId, onSessionChange } from '../../../lib/authClient';
import { gatewayFetch } from '../../_lib/gateway';
import { recentSongs } from '../../_lib/music/recentSongs.mjs';
import { MusicPrivateAudio } from '../../_lib/useMusicAudioSrc';
import { SongTape } from '../MediaTape';

const signedOutOnServer = () => null;

// The person's latest saved songs, under the current creation. Signed out or with none saved, it shows nothing.
// Keyed by account: sign-out or an account switch drops the titles and players already on screen. Nothing is
// requested while signed out, because the gateway answers that by opening the sign-in dialog.
export function MusicRecentSongs({ shownJobIds }) {
  const account = useSyncExternalStore(onSessionChange, getStoredUserId, signedOutOnServer);
  return account ? <AccountSongs key={account} shownJobIds={shownJobIds} /> : null;
}

function AccountSongs({ shownJobIds }) {
  const { t } = useI18n();
  const [state, setState] = useState({ status: 'loading', body: null });

  const load = useCallback(async () => {
    try {
      setState({ status: 'ready', body: await gatewayFetch('/music/songs?limit=5') });
    } catch (error) {
      setState({ status: error?.status === 401 ? 'ready' : 'error', body: null });
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const songs = recentSongs(state.body, shownJobIds);
  if (state.status === 'ready' && !songs.length) return null;

  return (
    <section aria-labelledby="music-recent-title" aria-busy={state.status === 'loading'} className="mt-8">
      <h2 id="music-recent-title" className="font-vx text-2xl font-black">
        <Link href="/app/music/library" className="inline-flex min-h-11 items-center hover:text-vx-accent">{t('app.music.beat.shell.library')}</Link>
      </h2>
      {state.status === 'loading' ? <div className="vx-shimmer mt-3 h-24 rounded-2xl bg-vx-panel" /> : null}
      {state.status === 'error' ? (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-vx-border bg-vx-panel p-4 text-sm text-vx-fg-body">
          <span>{t('app.music.beat.ui.could.not.load.your.songs')}</span>
          <button type="button" onClick={() => { setState({ status: 'loading', body: null }); void load(); }} className="min-h-11 rounded-full border border-vx-border px-4 font-bold hover:border-vx-accent">{t('app.music.beat.ui.try.again')}</button>
        </div>
      ) : null}
      <ul className="mt-3 space-y-3">
        {songs.map((song) => (
          <li key={song.id} className="flex items-center gap-3 rounded-2xl border border-vx-border bg-vx-panel p-4">
            <SongTape id={song.job_id || song.id} className="h-20 w-20 rounded-xl" />
            <div className="min-w-0 flex-1">
            <Link href={`/app/music/songs/${encodeURIComponent(song.id)}`} className="inline-flex min-h-11 items-center break-words font-bold underline-offset-4 hover:underline">{song.title}</Link>
            <MusicPrivateAudio className="mt-2 w-full" controls preload="none" src={song.audio_url} aria-label={song.title} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
