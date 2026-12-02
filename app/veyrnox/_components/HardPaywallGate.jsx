'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '../../../components/I18nProvider';
import LegalLink from '../../../components/LegalLink';
import { getStoredUserId, onSessionChange, signOut } from '../../lib/authClient';
import { gatewayFetch } from '../_lib/gateway';
import { useLockWhileMounted } from '../_lib/hardPaywallLock';
import { HARD_PAYWALL_STARTER_CREDITS, hardPaywallState, hasIntroSteps, isHardPaywallExempt, hasSpendableBalance } from '../_lib/hardPaywall.mjs';
import { PaywallStepHeader, initialStep, useTrialDays } from './HardPaywallSteps';
import { Main } from './Main';
import { CreditSubscriptions } from './CreditSubscriptions';
import { DeleteAccountPanel } from './DeleteAccountPanel';
import { HardPaywallFlagProvider } from './HardPaywallFlag';
import { HardPaywallFirstRunNote } from './HardPaywallFirstRunNote';

// The stored identity outlives an expired access token and a cookie restore; gatewayFetch refreshes behind the check.
const account = () => getStoredUserId() || '';
const noAccount = () => '';
const subscribeReady = () => () => {};
const ready = () => true;
const notReady = () => false;
const link = 'underline';

// ADR-0314: with the flag on, a signed-in account with no paid plan sees the paywall and nothing else in the app.
// UI-level only; the server enforces nothing on this flag.
export function HardPaywallGate({ enabled, firstRun = false, children }) {
  return <HardPaywallFlagProvider enabled={enabled}>
    {enabled ? <Gate firstRun={firstRun}>{children}</Gate> : children}
  </HardPaywallFlagProvider>;
}

function Gate({ firstRun, children }) {
  const hydrated = useSyncExternalStore(subscribeReady, ready, notReady);
  const id = useSyncExternalStore(onSessionChange, account, noAccount);
  const pathname = usePathname();
  if (!hydrated) return <Checking />;
  if (!id || isHardPaywallExempt(pathname)) return children;
  // Keyed by account so a different sign-in never inherits the last account's plan.
  return <Plans key={id} account={id} firstRun={firstRun}>{children}</Plans>;
}

const FRESH = { generation: undefined, publish: undefined, failed: false, balance: undefined };

// The app template remounts this gate on every page change, so a page change is a mount. What a mount needs to know
// (did a spend just happen, and what was the balance before it) outlives the mount here, for one account.
const carry = { id: '', balance: undefined, spent: false };
// Read during render, without changing anything: the first mount after a spend is the result flow and is not judged.
const startingReads = (id) => (carry.id === id && carry.spent && hasSpendableBalance(carry.balance) ? { ...FRESH, balance: carry.balance } : FRESH);

function Plans({ account: id, firstRun, children }) {
  const [reads, setReads] = useState(() => startingReads(id));
  const stateRef = useRef(hardPaywallState({ enabled: true, signedIn: true, ...reads }));
  const live = useRef(true);
  const latest = useRef(0);
  const checking = useRef(0);
  // ADR-0314 amendment 1: the balance comes from the account's own read and is judged on arrival (a page load or a page
  // change, both a mount) and on Retry. A spend never re-judges it, so the paywall cannot open over a result.
  const checkBalance = useCallback(async () => {
    const seq = ++checking.current;
    let balance;
    try {
      const body = await gatewayFetch('/balance');
      balance = typeof body?.balance === 'number' && Number.isFinite(body.balance) ? body.balance : null;
    } catch { balance = null; }
    if (!live.current || seq !== checking.current) return;
    Object.assign(carry, { id, balance, spent: false });
    setReads((current) => ({ ...current, balance }));
  }, [id]);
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
  // Coming back to a tab or finishing a checkout re-reads the balance only while the paywall is up (it may have been topped up elsewhere).
  const check = useCallback(() => {
    if (stateRef.current !== 'open') checkBalance();
    return checkPlans();
  }, [checkBalance, checkPlans]);
  useEffect(() => {
    live.current = true;
    // A mount right after a spend is the result flow: keep the balance from before it and skip the read once.
    const skipped = carry.id === id && carry.spent;
    carry.spent = false;
    if (skipped) checkPlans(); else check();
    // A finished checkout, a cancellation and a return to the tab all re-read the plan.
    const onBalance = () => { if (stateRef.current === 'open' && carry.id === id) carry.spent = true; check(); };
    window.addEventListener('veyrnox:balance-changed', onBalance);
    window.addEventListener('focus', check);
    return () => {
      live.current = false;
      window.removeEventListener('veyrnox:balance-changed', onBalance);
      window.removeEventListener('focus', check);
    };
  }, [check, checkPlans, id]);
  const state = hardPaywallState({ enabled: true, signedIn: Boolean(id), ...reads });
  stateRef.current = state;
  if (state === 'open') return children;
  if (state === 'checking') return <Checking />;
  return <Locked unknown={state === 'unknown'} account={id} firstRun={firstRun} onRetry={() => { setReads(FRESH); check(); }} />;
}

function Checking() {
  useLockWhileMounted();
  return <CheckingText />;
}

// The loading content alone: Locked already owns the lock, and a second owner would release it on unmount.
function CheckingText() {
  const { t } = useI18n();
  return <Main className="grid min-h-dvh place-items-center px-4">
    <p role="status" aria-live="polite" className="text-vx-fg-muted">{t('app.hardPaywall.checking')}</p>
  </Main>;
}

function Locked({ unknown, account: id, firstRun, onRetry }) {
  const { t } = useI18n();
  useLockWhileMounted();
  const [leaving, setLeaving] = useState(false);
  const trialDays = useTrialDays();
  const [step, setStep] = useState(initialStep);
  async function leave() {
    setLeaving(true);
    try { await signOut(); } finally { window.location.assign('/'); }
  }
  // The server says whether a trial exists; until it answers, nothing about plans or a trial is shown.
  if (!unknown && trialDays === undefined) return <CheckingText />;
  const trial = !unknown && trialDays > 0;
  return <Main className="min-h-dvh py-10">
    {trial
      ? <PaywallStepHeader step={step} days={trialDays} onNext={() => setStep((n) => n + 1)} onBack={() => setStep((n) => Math.max(1, n - 1))} />
      : <div className="mx-auto max-w-[1200px] px-4 sm:px-8">
        <h1 className="vx-display text-[32px] sm:text-[44px]">{t('app.hardPaywall.title')}</h1>
        <p className="mt-3 max-w-2xl text-vx-fg-body">{t('app.hardPaywall.body', { count: HARD_PAYWALL_STARTER_CREDITS })}</p>
        {unknown && <p role="alert" className="mt-4">
          {t('app.hardPaywall.unavailable')}{' '}
          <button type="button" className={link} onClick={onRetry}>{t('app.hardPaywall.retry')}</button>
        </p>}
      </div>}
    {firstRun && !unknown && <div className="mx-auto max-w-[1200px] px-4 sm:px-8" hidden={hasIntroSteps(trialDays, step)}><HardPaywallFirstRunNote account={id} /></div>}
    {/* Kept mounted behind the introduction so checkout recovery and its retry survive Back and Continue. */}
    {!unknown && <div hidden={hasIntroSteps(trialDays, step)}><CreditSubscriptions /></div>}
    <div className="mx-auto max-w-[1200px] px-4 sm:px-8">
      <nav aria-label={t('app.hardPaywall.links')} className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <LegalLink element="a" href="/legal/terms" className={link}>{t('label.Terms of Service')}</LegalLink>
        <LegalLink element="a" href="/legal/privacy" className={link}>{t('label.Privacy Policy')}</LegalLink>
        <button type="button" className={link} disabled={leaving} onClick={leave}>{t('public.account.signOut')}</button>
      </nav>
      <div className="mt-10 max-w-2xl"><DeleteAccountPanel /></div>
    </div>
  </Main>;
}
