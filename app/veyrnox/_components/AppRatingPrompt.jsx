'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useReducedMotion } from 'motion/react';
import { useI18n } from '../../../components/I18nProvider';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';
import { accountRated, markAccountRated } from '../_lib/appRated';
import { BUSY, createRatingAsk } from '../_lib/appRatingAsk.mjs';
import { GENERATION_SUCCEEDED_EVENT } from '../_lib/jobHistory';
import { gatewayFetch } from '../_lib/gateway';
import { Modal } from './Modal';
import VeyCharacter from './VeyCharacter';

// Its own dialog, after a Win. It is never part of the result card, the wins card or the celebration: it waits until they
// are gone. The server draws it only when the rating switch is on and the store page is live (lib/appRating.js).
const BUYING = /^\/app\/credits(\/|$)/;

// Read directly, past the saved copy: that one can predate this creation, and reading through it would use up a celebration.
async function countsAsWin() {
  try { const data = await gatewayFetch('/wins', { promptOnAuth: false }); return data?.ok === true && data.all?.creations?.total > 0; } catch { return false; }
}

export function AppRatingPrompt({ url }) {
  const { t } = useI18n();
  const reduced = useReducedMotion();
  const pathname = usePathname();
  const path = useRef(pathname);
  const first = useRef(null);
  const [asked, setAsked] = useState(null);
  useEffect(() => { path.current = pathname; }, [pathname]);
  useEffect(() => {
    const ask = createRatingAsk({
      owner: () => getStoredUserId() || '',
      quiet: () => document.visibilityState === 'visible' && !BUYING.test(path.current || '') && !document.querySelector(BUSY),
      won: countsAsWin,
      rated: owner => accountRated(owner),
      show: setAsked,
    });
    const off = onSessionChange(() => { if (!getStoredUserId()) { ask.stop(); setAsked(null); } });
    window.addEventListener(GENERATION_SUCCEEDED_EVENT, ask.win);
    return () => { ask.stop(); off(); window.removeEventListener(GENERATION_SUCCEEDED_EVENT, ask.win); };
  }, []);
  if (!url || !asked || asked !== getStoredUserId()) return null;
  const close = () => setAsked(null);
  return <Modal onCancel={close} initialFocusRef={first} instant={Boolean(reduced)} aria-labelledby="app-rating-title" className="items-center justify-center p-4">
    <div data-testid="app-rating-prompt" className="w-full max-w-sm rounded-2xl border border-vx-border bg-vx-panel p-6 text-center">
      <div aria-hidden="true" className="mx-auto w-28"><VeyCharacter pose="cheer" mood="happy" reducedMotion={reduced !== false} /></div>
      <h2 id="app-rating-title" className="text-2xl font-bold">{t('rate.title')}</h2>
      <p className="mt-3 text-sm text-vx-fg-body">{t('rate.body')}</p>
      <a ref={first} href={url} target="_blank" rel="noopener noreferrer" onClick={() => { void markAccountRated(asked); close(); }} className="mt-6 flex min-h-12 items-center justify-center rounded-xl bg-vx-accent px-4 font-bold text-vx-accent-ink">{t('rate.store')}</a>
      <button type="button" onClick={close} className="mt-2 min-h-12 w-full rounded-xl border border-vx-border px-4">{t('rate.later')}</button>
    </div>
  </Modal>;
}
