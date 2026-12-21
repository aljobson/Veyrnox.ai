'use client';

import { useState } from 'react';
import { playerUrl } from './musicSoundcloudForm';

const STATE = { queued: 'sending', submitting: 'sending', published: 'sent', unknown_outcome: 'state.unknown', failed: 'state.failed', cancelled: 'state.failed' };

/** What was sent before, newest first. SoundCloud's player loads only when it is asked for, so nothing is shared by just opening this. */
export function MusicSoundcloudPublishes({ publishes, title, say }) {
  const [playing, setPlaying] = useState(null);
  if (!publishes.length) return null;
  return <section aria-labelledby="soundcloud-history" className="mt-6 border-t border-vx-border pt-5">
    <h3 id="soundcloud-history" className="font-vx text-lg font-black">{say('history')}</h3>
    <ul className="mt-3 space-y-3">{publishes.map(row => {
      const player = playerUrl(row);
      return <li key={row.id} className="rounded-xl border border-vx-border bg-vx-base p-3 text-sm">
        <p>{new Date(row.created_at).toLocaleDateString()} · {say(row.sharing)}</p>
        <p className="mt-1 text-vx-fg-body">{say(STATE[row.state] || 'state.unknown')}</p>
        {row.url ? <div className="mt-2 flex flex-wrap gap-4"><a href={row.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-bold underline">{say('open')}</a>{player && playing !== row.id ? <button type="button" onClick={() => setPlaying(row.id)} className="min-h-11 font-bold underline">{say('listen')}</button> : null}</div> : null}
        {player && playing === row.id ? <iframe title={say('player', { title })} src={player} height="166" loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups" className="mt-2 w-full rounded-lg border-0" /> : null}
      </li>;
    })}</ul>
  </section>;
}
