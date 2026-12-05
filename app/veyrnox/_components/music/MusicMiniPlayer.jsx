'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AudioBar } from '../AudioBar';
import { useI18n } from '../../../../components/I18nProvider';
import { MusicPrivateAudio } from '../../_lib/useMusicAudioSrc';
import { idlePlayer, playerReducer } from '../../_lib/music/miniPlayer.mjs';
import { useMusicQueue } from './MusicQueue';

const PlayerContext = createContext(null);

/** The mini player controls, or null outside Music (a page rendered alone then shows no player button). */
export function useMusicPlayer() {
  return useContext(PlayerContext);
}

/**
 * Holds the one song that keeps playing across Music pages and draws its bar. It lives in the Music
 * layout, so moving between Music pages does not interrupt it. Pages that reload fully, such as Beats,
 * start fresh.
 */
export function MusicPlayerProvider({ children }) {
  const { t } = useI18n();
  const [state, dispatch] = useReducer(playerReducer, idlePlayer);
  const audio = useRef(null);
  const [audioNode, setAudioNode] = useState(null);
  const audioRef = useCallback((element) => { audio.current = element; setAudioNode(element); }, []);
  const api = useMemo(() => ({
    track: state.track,
    playing: state.playing,
    play: (track) => dispatch({ type: 'play', track }),
    close: () => dispatch({ type: 'close' }),
  }), [state.track, state.playing]);

  // A new track starts as soon as its signed address is ready; the browser may still refuse autoplay.
  const trackId = state.track?.id;
  useEffect(() => {
    if (!trackId) return undefined;
    const element = audio.current;
    const start = () => { element?.play?.().catch(() => dispatch({ type: 'playing', value: false })); };
    element?.addEventListener('canplay', start, { once: true });
    return () => element?.removeEventListener('canplay', start);
  }, [trackId]);

  return (
    <PlayerContext.Provider value={api}>
      {children}
      {state.track ? <div aria-hidden="true" className="h-32" /> : null}
      {state.track ? (
        <section role="region" aria-label={t('app.music.beat.shell.playerLabel')} data-testid="music-mini-player"
          className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-6xl pb-[env(safe-area-inset-bottom)]">
          <MusicPrivateAudio key={state.track.id} ref={audioRef} src={state.track.audioUrl} preload="auto"
            aria-label={state.track.title}
            onPlay={() => dispatch({ type: 'playing', value: true })} onPause={() => dispatch({ type: 'playing', value: false })}
            onEnded={() => dispatch({ type: 'playing', value: false })} />
          <AudioBar audio={audioNode} variant="bar" title={state.track.title} onClose={api.close}
            labels={{ play: t('app.music.beat.shell.playerPlay'), pause: t('app.music.beat.shell.playerPause'), close: t('app.music.beat.shell.playerClose') }} />
        </section>
      ) : null}
    </PlayerContext.Provider>
  );
}

/** A button that moves a song into the mini player so it keeps playing while the person browses. */
export function PlayInBarButton({ song, className = '' }) {
  const { t } = useI18n();
  const player = useMusicPlayer();
  const queue = useMusicQueue();
  if (!song?.audio_url) return null;
  if (queue?.ownedEnabled && song?.job_id) return <button type="button" onClick={() => queue.playOwned({ job_id: song.job_id, song_id: song.id, title: song.title, source: 'music' })}
    className={`vx-press min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold text-vx-fg-body hover:border-vx-accent ${className}`}>Play in listening queue</button>;
  if (!player) return null;
  const current = player.track?.id === song.id;
  return (
    <button type="button" aria-pressed={current && player.playing} onClick={() => player.play({ id: song.id, title: song.title, audioUrl: song.audio_url })}
      className={`vx-press min-h-10 rounded-full border border-vx-border px-4 text-sm font-bold text-vx-fg-body hover:border-vx-accent ${className}`}>
      {t('app.music.beat.shell.playerKeep')}
    </button>
  );
}
