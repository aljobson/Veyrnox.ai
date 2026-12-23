'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useReducedMotion } from 'motion/react';
import { useI18n } from '../../../components/I18nProvider';
import { getSession, onSessionChange } from '../../lib/authClient';
import { GENERATION_SUCCEEDED_EVENT } from '../_lib/jobHistory';
import { createGenerationQueue } from '../_lib/generationQueue.mjs';
import { readGenerationReplay } from '../_lib/generationReplay.mjs';
import { gatewayFetch, gatewayFetchFresh, notifyBalanceChanged } from '../_lib/gateway';
import { cachedYourWins, claimWinsCelebration, consumeWinsMilestone, fetchYourWinsFresh } from '../_lib/yourWins';
import { playCelebrationSound } from '../_lib/celebrationSound';
import { WIN_EVENT } from '../_lib/celebrateWin';
import { ConfettiBurst } from './ConfettiBurst';
import { JobThumb } from './JobThumb';
import { Modal } from './Modal';
import VeyCharacter from './VeyCharacter';

export const READY_MOTION_MS = 2800;
export const READY_AGAIN_EVENT = 'veyrnox:ready-make-another';
const FIRST_BOUND_MS = 1500;
const wait = ms => new Promise(resolve => setTimeout(() => resolve(null), ms));

export function ReadyCelebration() {
  const pathname = usePathname();
  const { t, locale } = useI18n();
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(null);
  const [settled, setSettled] = useState(null);
  const [balances, setBalances] = useState({});
  const queueRef = useRef(null);
  const previousPath = useRef(pathname);
  const skipNextRouteDismiss = useRef(false);
  const readGeneration = useRef(0);
  useEffect(() => {
    const queue = createGenerationQueue({ show: setShown });
    queueRef.current = queue;
    let owner = getSession()?.user?.id;
    const success = event => {
      const detail = event.detail;
      const account = owner;
      const generation = ++readGeneration.current;
      notifyBalanceChanged();
      void gatewayFetchFresh('/balance').then(result => {
        if (generation === readGeneration.current && account === getSession()?.user?.id && Number.isFinite(result?.balance)) {
          setBalances(current => ({ ...current, [detail.job_id]: result.balance }));
        }
      }).catch(() => {});
      void arbitrateFirst(detail, account).then(item => {
        if (account === getSession()?.user?.id) queue.push(item);
      });
    };
    const off = onSessionChange(session => {
      const next = session?.user?.id;
      if (next !== owner) { owner = next; readGeneration.current++; setBalances({}); queue.clear(); }
    });
    const win = event => queue.push({ ...event.detail, non_job: true });
    window.addEventListener(GENERATION_SUCCEEDED_EVENT, success);
    window.addEventListener(WIN_EVENT, win);
    return () => { queue.clear(); off(); window.removeEventListener(GENERATION_SUCCEEDED_EVENT, success); window.removeEventListener(WIN_EVENT, win); };
  }, []);
  useEffect(() => {
    if (previousPath.current !== pathname) {
      if (skipNextRouteDismiss.current) skipNextRouteDismiss.current = false;
      else queueRef.current?.dismiss();
    }
    previousPath.current = pathname;
  }, [pathname]);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('veyrnox:ready-visibility', { detail: { open: Boolean(shown) } }));
    return () => window.dispatchEvent(new CustomEvent('veyrnox:ready-visibility', { detail: { open: false } }));
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    playCelebrationSound();
    shown.firstClaim?.onShown();
    if (reduced === true) return;
    const timer = setTimeout(() => setSettled(shown.job_id), READY_MOTION_MS);
    return () => clearTimeout(timer);
  }, [shown, reduced]);
  const motion = reduced !== true && settled !== shown?.job_id;
  const dismiss = () => queueRef.current?.dismiss();
  const act = () => {
    skipNextRouteDismiss.current = true;
    setTimeout(() => { skipNextRouteDismiss.current = false; }, 2000);
    dismiss();
  };
  if (!shown) return <div className="vx-generation-notice" data-ready-celebration aria-live="polite" />;
  const card = <ReadyCard item={shown} balance={balances[shown.job_id]} motion={motion} locale={locale} pathname={pathname} t={t} onDismiss={dismiss} onAction={act} />;
  if (shown.firstClaim) return <Modal onCancel={dismiss} instant={reduced === true} aria-labelledby="ready-celebration-title" className="items-center justify-center p-4">
    {motion ? <ConfettiBurst /> : null}
    {card}
  </Modal>;
  return <div className="vx-generation-notice" data-ready-celebration aria-live="polite" aria-atomic="true">
    {motion ? <ConfettiBurst /> : null}
    {card}
  </div>;
}

async function arbitrateFirst(detail, owner) {
  if (!owner || !detail?.job_id || detail.non_job || detail.job_id.startsWith('music:')) return detail;
  const before = cachedYourWins(owner);
  const candidate = Promise.all([
    fetchYourWinsFresh(owner),
    gatewayFetch(`/jobs/${encodeURIComponent(detail.job_id)}/asset`).catch(() => null),
  ]).then(async ([fresh, asset]) => {
    const key = asset?.mime_type?.startsWith('image/') ? 'first_image' : asset?.mime_type?.startsWith('video/') ? 'first_video' : null;
    if (!key || !fresh?.milestones) return { fresh, asset, key, newlyReached: false, claim: null, reserved: null };
    const wasReached = before?.milestones?.some(item => item.key === key && item.reached_at);
    const milestone = fresh.milestones.find(item => item.key === key && item.reached_at);
    if (!milestone || wasReached) return { fresh, asset, key, newlyReached: false, claim: null, reserved: null };
    const reserved = await claimWinsCelebration(owner, fresh.milestones, key);
    return { fresh, asset, key, newlyReached: true, claim: reserved?.milestone?.key === key ? reserved : null, reserved };
  });
  const timely = await Promise.race([candidate, wait(FIRST_BOUND_MS)]);
  if (timely?.claim) return { ...detail, mime_type: timely.asset?.mime_type, firstClaim: timely.claim };
  void candidate.then(result => {
    result?.reserved?.onCancel();
    return result?.newlyReached ? consumeWinsMilestone(owner, result.key) : undefined;
  });
  return detail;
}

function ReadyCard({ item, balance, motion, locale, pathname, t, onDismiss, onAction }) {
  const replay = readGenerationReplay(item.job_id);
  const title = item.title ? item.title : item.count > 1 ? t('public.jobs.resultsReady', { count: item.count }) : t('public.jobs.readyCard.title');
  const charged = Number.isFinite(item.credits)
    ? t(Number.isFinite(balance) ? 'public.jobs.readyCard.receiptBalance' : 'public.jobs.readyCard.receipt', {
        credits: Number(item.credits).toLocaleString(locale),
        balance: Number(balance).toLocaleString(locale),
      }) : null;
  const receipt = item.credits === 0 && charged
    ? charged.replace(t('public.jobs.readyCard.receipt', { credits: Number(0).toLocaleString(locale) }), t('public.jobs.readyCard.free'))
    : charged;
  const again = replay ? `/app/create?model=${encodeURIComponent(replay.model_id)}&again=${encodeURIComponent(item.job_id)}` : null;
  const hasPrimary = !item.non_job || Boolean(item.target);
  return <section className={`vx-celebrate-card${item.title ? ' vx-win-card' : ''}`} data-ready-card onKeyDown={event => { if (event.key === 'Escape' && event.currentTarget.contains(document.activeElement)) onDismiss(); }}>
    <button type="button" onClick={onDismiss} aria-label={t('public.jobs.readyCard.close')} className="vx-ready-close">×</button>
    {item.title ? null : <JobThumb jobId={item.job_id} label={item.label || ''} size={64} />}
    <span aria-hidden="true" className="vx-celebrate-mascot"><VeyCharacter pose={motion ? 'clap' : 'cheer'} mood="happy" reducedMotion={!motion} /></span>
    <div className="vx-ready-copy"><h2 id="ready-celebration-title">{title}</h2>{receipt ? <p className="font-vx-mono text-vx-money">{receipt}</p> : null}{item.more > 0 ? <p>{t('public.jobs.readyCard.more', { count: item.more })}</p> : null}</div>
    {hasPrimary || again ? <div className="vx-ready-actions">
      {hasPrimary ? <Link href={item.target || '/app/library'} onClick={onAction} className="vx-ready-primary">{t('public.jobs.readyCard.open')}</Link> : null}
      {again ? <Link href={again} onClick={() => {
        if (pathname === '/app/create') window.dispatchEvent(new CustomEvent(READY_AGAIN_EVENT, { detail: { search: again.slice(again.indexOf('?')) } }));
        onAction();
      }} className="vx-ready-secondary">{t('public.jobs.readyCard.another')}</Link> : null}
    </div> : null}
  </section>;
}

