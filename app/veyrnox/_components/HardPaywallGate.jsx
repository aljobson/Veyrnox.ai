'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import LegalLink from '../../../components/LegalLink';
import { getStoredUserId, onSessionChange } from '../../lib/authClient';
import { gatewayFetch } from '../_lib/gateway';
import { useLockWhileMounted } from '../_lib/hardPaywallLock';
import { hardPaywallState, isHardPaywallExempt, isOnboardingExempt } from '../_lib/hardPaywall.mjs';
import { Modal } from './Modal';
import { PaywallOffer } from './PaywallPrompt';
import { runPaidPress } from '../_lib/paywallPrompt.mjs';
import { CreditSubscriptions } from './CreditSubscriptions';
import { PaywallPacksLine } from './PaywallPacksLine';

import { HardPaywallFlagProvider, PaidAction } from './HardPaywallFlag';
import { HardPaywallFirstRunNote } from './HardPaywallFirstRunNote';

// The stored identity outlives an expired access token and a cookie restore; gatewayFetch refreshes behind the check.
const account = () => getStoredUserId() || '';
const unreadAccount = () => null;
const ONBOARDING_SEEN_KEY = 'vx:onboarding-paywall-seen';
let onboardingDismissedFallback = false;

function hasSeenOnboarding() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(ONBOARDING_SEEN_KEY) === '1';
  } catch {
    return onboardingDismissedFallback;
  }
  return onboardingDismissedFallback;
}

function markOnboardingSeen() {
  onboardingDismissedFallback = true;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(ONBOARDING_SEEN_KEY, '1');
  } catch { /* Private mode or blocked storage: in-memory fallback keeps it closed for this tab. */ }
}

// React throws away a part of the page that is still arriving, and draws it again beside the server's copy, when a
// wrapper above it changes its key or the value it hands down. Every signed-in load goes from unread to the stored
// account, so Plans has no key on it (AccountBoundary resets the page when the person changes) and its guard never changes.
export function HardPaywallGate({ firstRun = false, onboarding = false, children }) {
  const id = useSyncExternalStore(onSessionChange, account, unreadAccount);
  const pathname = usePathname();
  return <HardPaywallFlagProvider enabled={false}>
    {/* Exempt forms must retain clicks made before the stored account hydrates. */}
    {isHardPaywallExempt(pathname) ? children : (
      <Plans account={id} firstRun={firstRun} onboarding={onboarding && !isOnboardingExempt(pathname)}>{children}</Plans>
    )}
  </HardPaywallFlagProvider>;
}

const FRESH = { generation: undefined, publish: undefined, failed: false, balance: undefined };

function Plans({ account: id, firstRun, onboarding = false, children }) {
  const [offer, setOffer] = useState(null);
  const onboardingEvaluated = useRef(false);
  // Only press handlers consume access. Replace the entire snapshot synchronously
  // so even a handler captured before focus cannot spend against stale reads.
  const access = useRef(FRESH);
  const owner = useRef(id);
  const maybeShowOnboarding = useCallback((snapshot) => {
    if (!onboarding || onboardingEvaluated.current || hasSeenOnboarding()) return;
    if (access.current !== snapshot) return;
    if (snapshot.balance === undefined || snapshot.generation === undefined) return;
    onboardingEvaluated.current = true;
    if (snapshot.failed || snapshot.balance === null) return;
    const state = hardPaywallState({ signedIn: true, ...snapshot });
    if (state === 'locked') {
      setOffer(current => current ?? { reason: 'onboarding', saved: false, attached: false, kind: undefined, planRequired: false });
    }
  }, [onboarding]);
  const check = useCallback(() => {
    if (!id) return;
    const next = { ...FRESH, publish: null };
    access.current = next;
    // Each refresh owns its snapshot. Late responses only modify the old one.
    gatewayFetch('/balance').then(body => {
      next.balance = Number.isFinite(body?.balance) ? body.balance : null;
      maybeShowOnboarding(next);
    }).catch(() => {
      next.balance = null;
      maybeShowOnboarding(next);
    });
    gatewayFetch('/subscriptions').then(body => {
      next.generation = body.subscription ?? null;
      maybeShowOnboarding(next);
    }).catch(() => {
      next.failed = true;
      maybeShowOnboarding(next);
    });
    // Publish is optional and cannot delay either required result.
    gatewayFetch('/social/plan').then(body => {
      next.publish = body.entitlement?.subscription ?? null;
      if (access.current === next && hardPaywallState({ signedIn: true, ...next }) === 'open') {
        setOffer(current => (current?.reason === 'onboarding' ? null : current));
      }
    }).catch(() => { next.publish = null; });
  }, [id, maybeShowOnboarding]);
  useEffect(() => {
    owner.current = id;
    if (id === null) return undefined;
    if (!id) {
      if (onboarding && !onboardingEvaluated.current && !hasSeenOnboarding()) {
        onboardingEvaluated.current = true;
        setOffer(current => current ?? { reason: 'onboarding', saved: false, attached: false, kind: undefined, planRequired: false });
      }
      return undefined;
    }
    check();
    window.addEventListener('veyrnox:balance-changed', check);
    window.addEventListener('focus', check);
    return () => {
      access.current = FRESH;
      window.removeEventListener('veyrnox:balance-changed', check);
      window.removeEventListener('focus', check);
    };
  }, [id, onboarding, check]);

  const guard = useCallback((options, send) => {
    const id = owner.current;
    if (!id || account() !== id) {
      window.dispatchEvent(new CustomEvent('veyrnox:auth-required'));
      return;
    }
    const reads = access.current;
    const balance = options.balance ?? reads.balance;
    // An older quote must never override a failed or pending access check.
    const state = (reads.failed || reads.balance == null || reads.generation === undefined)
      ? 'unknown' : hardPaywallState({ signedIn: true, ...reads, balance });
    return runPaidPress({ ...options, state, balance }, reason => {
      let saved = false;
      if (reason !== 'unknown') {
        try { saved = options.keepIdea?.() === true; } catch { /* Never claim a failed save. */ }
        try {
          sessionStorage.setItem('vx:offer-return', JSON.stringify({ id, path: window.location.pathname, at: Date.now() }));
        } catch { /* The form stays mounted even if session storage is unavailable. */ }
      }
      setOffer({ reason, saved, attached: Boolean(options.attached), kind: options.kind, planRequired: options.planRequired });
    }, send);
  }, []);
  const close = () => {
    if (offer?.reason === 'onboarding') markOnboardingSeen();
    setOffer(null);
  };
  return <PaidAction.Provider value={guard}>
    {children}
    {offer && (['credits','planRequired'].includes(offer.reason)
      ? <PaywallOffer reason={offer.reason} onClose={close} />
      : <PlanDialog saved={offer.saved} attached={offer.attached} planRequired={offer.planRequired} kind={offer.kind} unknown={offer.reason === 'unknown'} account={id} firstRun={firstRun}
          onClose={close} onRetry={() => { close(); check(); }} />)}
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
        {/* Not where a plan is required: a pack does not unlock that. */}
        {!unknown && !planRequired && <PaywallPacksLine onClose={onClose} />}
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
