'use client';

import { useEffect, useRef, useState } from 'react';
import { MusicPrivateAudio } from '../../_lib/useMusicAudioSrc';

// The second version Crun made from the same request (ADR-0387). Listen only, owner only.
// The link is signed once the person asks, so a page view does not spend a second one.
export function MusicSecondTake({ song }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const player = useRef(null);
  // The pressed button leaves the page, so focus moves to the player it opened.
  useEffect(() => { if (open) player.current?.focus(); }, [open, attempt]);
  const url = song?.second_take?.audio_url;
  if (url !== `/api/v1/music/songs/${song.id}/takes/second`) return null;
  const retry = () => { setFailed(false); setAttempt((value) => value + 1); };

  return (
    <section aria-label="Second take" className="mt-5 rounded-2xl border border-vx-border bg-vx-base p-4">
      <h2 className="font-vx text-lg font-black text-vx-fg">Second take</h2>
      <p className="mt-1 text-sm text-vx-fg-muted">A second version made from the same request, at no extra cost. Listen only for now.</p>
      {open ? (
        <>
          <MusicPrivateAudio ref={player} key={attempt} className="mt-3 w-full" controls controlsList="nodownload" autoPlay preload="metadata" src={url} onSignError={() => setFailed(true)} onError={() => setFailed(true)} onCanPlay={() => setFailed(false)} aria-label={`Play the second take of ${song.title}`} />
          {failed ? <div role="alert" className="mt-2 text-sm text-vx-danger">The second take could not be loaded. <button type="button" onClick={retry} className="min-h-11 font-bold underline">Try again</button></div> : null}
        </>
      ) : <button type="button" onClick={() => setOpen(true)} className="mt-3 min-h-11 rounded-full border border-vx-border px-5 font-bold text-vx-fg">Listen to second take</button>}
    </section>
  );
}
