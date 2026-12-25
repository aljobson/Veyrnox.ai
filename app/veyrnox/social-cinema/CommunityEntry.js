'use client';
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../components/I18nProvider.jsx';
import { tOr } from '../../../lib/i18n/translate.mjs';
import { communityCopy } from '../../../lib/i18n/messages/motion/community.mjs';
import { Button } from '../_components/Button';

// Index into SocialCinema's section list: series, vote, saved, following.
const ACTIONS = [
  { id: 'series', section: 0 },
  { id: 'vote', section: 1 },
  { id: 'saved', section: 2 },
  { id: 'following', section: 3 },
];

const actionClass = 'flex min-h-11 flex-col items-start rounded-xl border border-vx-border bg-vx-panel p-4 text-left transition-[border-color,scale] duration-150 ease-(--vx-ease-out) hover:border-vx-accent active:scale-[0.97] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-vx-accent';

// Rendered only for visitors who arrive at #community. Every action is an
// explicit click: it selects an existing section, or asks the existing sign-in.
// The creator action is passed only while the Cinema preview gate is open.
export function CommunityEntry({ signedIn, onChoose, onJoinCreator }) {
  const { t } = useI18n();
  const ref = useRef(null);
  const tr = (key) => tOr(t, 'app.explore.motion.community.' + key, communityCopy[key]);
  useEffect(() => { ref.current?.scrollIntoView(); }, []);
  return <section ref={ref} id="community" tabIndex={-1} data-testid="community-entry" aria-labelledby="community-title"
    className="mt-8 scroll-mt-6 rounded-2xl border border-vx-border bg-vx-panel/40 p-5 sm:p-6">
    <h2 id="community-title" className="text-xl font-extrabold">{tr('title')}</h2>
    <p className="mt-2 max-w-2xl text-sm text-vx-fg-body">{tr('intro')}</p>
    <ul aria-label={tr('actions')} className="mt-4 grid gap-3 sm:grid-cols-2">
      {ACTIONS.map(({ id, section }) => <li key={id}>
        <button type="button" data-testid={`community-${id}`} onClick={() => onChoose(section)} className={`${actionClass} w-full`}>
          <span className="font-bold">{tr(id)}</span>
          <span className="mt-1 text-sm text-vx-fg-muted">{tr(id + 'Hint')}</span>
        </button>
      </li>)}
    </ul>
    {!signedIn && <div className="mt-4 flex flex-wrap items-center gap-3">
      <p className="text-sm text-vx-fg-muted">{tr('account')}</p>
      <Button data-testid="community-sign-in" onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{tr('signIn')}</Button>
    </div>}
    {onJoinCreator && <div className="mt-4">
      <button type="button" data-testid="community-creator" onClick={onJoinCreator} className={`${actionClass} w-full sm:w-auto`}>
        <span className="font-bold text-vx-accent">{tr('creator')}</span>
        <span className="mt-1 text-sm text-vx-fg-muted">{tr('creatorHint')}</span>
      </button>
    </div>}
  </section>;
}
