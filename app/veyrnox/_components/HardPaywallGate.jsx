'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import LegalLink from '../../../components/LegalLink';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';
import { gatewayFetch } from '../_lib/gateway';
import { useLockWhileMounted } from '../_lib/hardPaywallLock';
import { hardPaywallState, isHardPaywallExempt } from '../_lib/hardPaywall.mjs';
import { Modal } from './Modal';
import { PaywallOffer } from './PaywallPrompt';
import { runPaidPress } from '../_lib/paywallPrompt.mjs';
import { CreditSubscriptions } from './CreditSubscriptions';

import { HardPaywallFlagProvider, PaidAction } from './HardPaywallFlag';
import { HardPaywallFirstRunNote } from './HardPaywallFirstRunNote';

// The stored identity outlives an expired access token and a cookie restore; gatewayFetch refreshes behind the check.
const account = () => getStoredUserId() || '';
const noAccount = () => '';

export function HardPaywallGate({ enabled, firstRun = false, children }) {
  const id = useSyncExternalStore(onSessionChange, account, noAccount);
  const pathname = usePathname();
  return <HardPaywallFlagProvider enabled={enabled}>
    {/* Exempt forms must retain clicks made before the stored account hydrates. */}
    {isHardPaywallExempt(pathname) ? children : (
      <Plans key={id} enabled={enabled && Boolean(id)} account={id} firstRun={firstRun}>{children}</Plans>
    )}
  </HardPaywallFlagProvider>;
}

const FRESH = { generation: undefined, publish: undefined, failed: false, balance: undefined };

function Plans({ account: id, enabled, firstRun, children }) {
  const [reads, setReads] = useState(FRESH);
  const [offer, setOffer] = useState(null);
  const live = useRef(true);
  const latest = useRef(0);
  const checking = useRef(0);
  // Refreshes only update access data. Only the paid press can display an offer.
  const checkBalance = useCallback(async () => {
    const seq = ++checking.current;
    let balance;
    try {
      const body = await gatewayFetch('/balance');
      balance = typeof body?.balance === 'number' && Number.isFinite(body.balance) ? body.balance : null;
    } catch { balance = null; }
    if (!live.current || seq !== checking.current) return;

    setReads((current) => ({ ...current, balance }));
  }, []);
  const checkPlans = useCallback(async () => {
    const seq = ++latest.current;
    const [generation, publish] = await Promise.allSettled([gatewayFetch('/subscriptions'), gatewayFetch('/social/plan')]);
    // Overlapping checks (focus, checkout, retry): only the newest answer counts.
    if (!live.current || seq !== latest.current) return;
    setReads((current) => ({
      ...current,
      generation: generation.status === 'fulfilled' ? generation.value.subscription ?? null : undefined,
      // Publish plans may be closed (503) or unreadable: that only means no Publish plan.
      publish: publish.status === 'fulfilled' ? publish.value.entitlement?.subscription ?? null : null,
      failed: generation.status === 'rejected',
    }));
  }, []);
  const check = useCallback(() => {
    if (!enabled) return;
    checkBalance();
    checkPlans();
  }, [enabled, checkBalance, checkPlans]);
  useEffect(() => {
    live.current = true;
    check();
    window.addEventListener('veyrnox:balance-changed', check);
    window.addEventListener('focus', check);
    return () => {
      live.current = false;
      window.removeEventListener('veyrnox:balance-changed', check);
      window.removeEventListener('focus', check);
    };
  }, [check]);

  function guard(options, send) {
    if (!id || account() !== id) {
      window.dispatchEvent(new CustomEvent('veyrnox:auth-required'));
      return;
    }
    const balance = options.balance ?? reads.balance;
    // An older quote must never override a failed or pending access check.
    const state = enabled && (reads.failed || reads.balance == null || reads.generation === undefined)
      ? 'unknown' : hardPaywallState({ enabled, signedIn: true, ...reads, balance });
    return runPaidPress({ ...options, enabled, state, balance }, reason => {
      let saved = false;
      if (reason !== 'unknown') {
        try { saved = options.keepIdea?.() === true; } catch { /* Never claim a failed save. */ }
        try {
          sessionStorage.setItem('vx:offer-return', JSON.stringify({ id, path: window.location.pathname, at: Date.now() }));
        } catch { /* The form stays mounted even if session storage is unavailable. */ }
      }
      setOffer({ reason, saved, attached: Boolean(options.attached), kind: options.kind, planRequired: options.planRequired });
    }, send);
  }
  const close = () => setOffer(null);
  return <PaidAction.Provider value={guard}>
    {children}
    {offer && (['credits','planRequired'].includes(offer.reason)
      ? <PaywallOffer reason={offer.reason} onClose={close} />
      : <PlanDialog saved={offer.saved} attached={offer.attached} planRequired={offer.planRequired} kind={offer.kind} unknown={offer.reason === 'unknown'} account={id} firstRun={firstRun}
          onClose={close} onRetry={() => { close(); setReads(FRESH); check(); }} />)}
  </PaidAction.Provider>;
}

function PlanDialog({ saved, attached, planRequired, unknown, kind, account: id, firstRun, onClose, onRetry }) {
  const { t } = useI18n();
  useLockWhileMounted();
  const heading = useRef(null);
  return <Modal initialFocusRef={heading} onCancel={onClose} aria-labelledby="plan-title" className="items-center justify-center sm:p-4">
    <div className="vx-dark-surface flex max-h-full w-full max-w-[1200px] flex-col overflow-hidden rounded-2xl bg-[#101113] text-[#FAFAFA]">
      <div className="flex shrink-0 justify-end bg-[#101113] px-4">
        <button type="button" onClick={onClose} className="min-h-12 focus-visible:outline-[#FFD184] px-3 font-bold text-[#FFD184]">{t('app.credits.paywall.later')}</button>
      </div>
      <div className="min-h-0 overflow-y-auto scroll-py-3">
      <div className="px-5">
        <h1 ref={heading} tabIndex={-1} id="plan-title" className="vx-display text-2xl">{t(saved ? 'app.b90.saved' : 'app.hardPaywall.title')}</h1>
        {attached && <p>{t('app.b90.reattach')}</p>}
        {unknown ? <p role="alert">{t('app.b90.unknown')} <button className="min-h-12 underline" onClick={onRetry}>{t('app.hardPaywall.retry')}</button></p>
          : <p className="text-[#C9CBD1]">{t(planRequired ? 'app.b90.pro' : 'app.paywall.generation.body')}</p>}
        {firstRun && !unknown && <HardPaywallFirstRunNote account={id} />}
      </div>
      {!unknown && <CreditSubscriptions exampleKind={kind} />}
      <nav className="flex flex-wrap gap-6 p-5">
        <LegalLink element="a" href="/legal/terms" className="min-h-11 underline">{t('label.Terms of Service')}</LegalLink>
        <LegalLink element="a" href="/legal/privacy" className="min-h-11 underline">{t('label.Privacy Policy')}</LegalLink>
      </nav>
      </div>
      <div data-review-slot="" className="shrink-0" />
    </div>
  </Modal>;
}
