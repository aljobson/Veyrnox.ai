'use client';
import LegalLink from '../../../components/LegalLink';
import BindingText from '../../../components/BindingText';
import { localeTag } from '../../../lib/i18n/locales.mjs';
import { pluralKey, tOr } from '../../../lib/i18n/translate.mjs';
import Link from 'next/link';
import { useI18n } from '../../../components/I18nProvider';
import { rich } from '../../../lib/i18n/rich';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { getSession, onSessionChange } from '../../lib/authClient';
import { gatewayFetch, notifyBalanceChanged } from '../_lib/gateway';
import { isAllowedTrialCatalog, defaultPlanId, planForCadence, resolveOffers, offerSnapshot, checkoutRequest } from '../_lib/paidOffer.mjs';
import {
  subscriptionCheckoutUrl, canCancelHere, canCheckCoolingOffRefund, checkoutRecheckDelay,
  subscriptionReturnFrom,
} from '../_lib/creditSubscriptionUi';
import { defaultCadence, isRecommendedPlan, isRecommendedTier, linkedPlanId, selectionAfterRead, subscriptionSavingPercent, yearlySaving, saleablePlans, ownedSubscriptionInterval } from '../_lib/subscriptionPlans';
import { VeyCardPeek } from './VeyCardPeek';
import { OfferCounts, OfferExample, useOfferCatalog } from './OfferExample';
import { offerValues } from '../_lib/paidOffer.mjs';
import { OfferHeader, SixToolGuide, FOCUS_RING } from './OfferHeader';
import { OfferSummary } from './OfferSummary';
import { celebrateWin } from '../_lib/celebrateWin';
import { Bones } from './Skeleton';

// The plan grid's own columns and top gap, so the plans land where these were.
// The words stay at the call sites: the help index reads them from there.
function PlanSkeleton() {
  return (
    <div aria-hidden="true">
      <Bones count={4} className="mt-[4.5rem] grid gap-4 sm:grid-cols-2 xl:grid-cols-4" itemClassName="h-72 rounded-xl" />
    </div>
  );
}
const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  trailingZeroDisplay: 'stripIfInteger',
});
// Legacy Ultra labels remain for subscribers who already own the plan.
const names = {
  'lite-monthly': 'Lite',
  'lite-yearly': 'Lite',
  'starter-monthly': 'Starter',
  'starter-weekly': 'Starter',
  'starter-yearly': 'Starter',
  'plus-monthly': 'Plus',
  'plus-weekly': 'Plus',
  'plus-yearly': 'Plus',
  'ultra-monthly': 'Ultra',
  'ultra-weekly': 'Ultra',
  'ultra-yearly': 'Ultra',
};
const intervalName = (value) => (value === 'week' ? 'week' : value === 'year' ? 'year' : 'month');
const identity = () => getSession()?.user?.id || '',
  noIdentity = () => '';
function message(code, t) { return tOr(t, `app.credits.subscription.error.${code}`, t('app.credits.subscription.errorFallback')); }
const formatUsd = (value, locale) => locale === 'en' ? usd.format(value) : new Intl.NumberFormat(localeTag(locale, 'en-US'), { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' }).format(value);
async function publicPlans() {
  const r = await fetch('/api/credit-subscription-plans', {
      cache: 'no-store',
    }),
    b = await r.json();
  if (!r.ok) throw Object.assign(Error('plans unavailable'), { code: b.error });
  // Supported terms: a catalog must report either 0 (no trial) or 3 (3-day intro trial) as an integer.
  if (!isAllowedTrialCatalog(b)) throw Object.assign(Error('plans unavailable'), { code: 'trial_terms' });
  // Only known, unique, positively priced rows with a positive grant are offered (resolveOffers).
  return { ...b, plans: [...resolveOffers('generation', b).offers] };
}
async function publicPacks() {
  const r = await fetch('/api/credit-packs', { cache: 'no-store' }),
    b = await r.json();
  if (!r.ok || !Array.isArray(b?.packs)) throw Error();
  return b.packs;
}
async function publicOfferState() {
  try {
    const [catalog, packs] = await Promise.all([
      publicPlans(),
      publicPacks().catch(() => null),
    ]);
    return catalog?.plans?.length
      ? { phase: 'open', catalog, packs }
      : { phase: 'unavailable', catalog: null };
  } catch (error) {
    return {
      phase:
        error.code === 'subscriptions_not_open' ? 'closed' : 'unavailable',
      catalog: null,
    };
  }
}
const CADENCES = ['month', 'year'];
export function Plans({ plans: catalogPlans, values, publish, packs, selected, onSelect, publicOnly = false, initialCadence = 'year', onCadence, intro }) {
  const { t, locale } = useI18n();
  const uid = useId();
  const plans = saleablePlans(catalogPlans);
  if (!publicOnly) plans.sort((a,b) => Number(isRecommendedTier(b)) - Number(isRecommendedTier(a)));
  const hasYearly = plans.some((p) => p.billing_interval === 'year') && plans.some((p) => p.billing_interval === 'month');
  const [cadence, setCadence] = useState(initialCadence);
  const shown = hasYearly ? plans.filter((p) => p.billing_interval === cadence) : plans;
  const money = (cents) => (publicOnly ? usd.format(cents / 100) : formatUsd(cents / 100, locale));
  // The sentence above the plans says how the plans on show are paid.
  const yearlyShown = shown.length > 0 && shown.every((p) => p.billing_interval === 'year');
  return (
    <>
      {intro?.(yearlyShown)}
      {hasYearly && (
        <div role="radiogroup" aria-label={t('public.subscription.cadence.label')} className="mt-6 flex flex-wrap gap-1 rounded-2xl border border-vx-border p-1">
          {CADENCES.map((value) => (
            <label key={value} onFocus={event => event.currentTarget.scrollIntoView({ block: 'center', inline: 'nearest' })} className={`flex min-h-11 flex-[1_0_9rem] cursor-pointer items-center justify-center gap-2 rounded-full px-4 py-1.5 text-sm font-bold focus-within:outline focus-within:outline-2 focus-within:outline-[#FFD184] ${cadence === value ? 'bg-[#FFD184] text-[#101113]' : ''}`}>
              <input type="radio" name={`cadence-${uid}`} checked={cadence === value}
                onChange={() => { setCadence(value); onCadence?.(value); if (onSelect) onSelect(planForCadence(selected, plans, value)); }} />
              {value === CADENCES[1] ? t('public.subscription.cadence.year') : t('public.subscription.cadence.month')}
              {value === CADENCES[1] && <span className="text-xs font-semibold">{t('pricing.subs.recommended')}</span>}
            </label>
          ))}
        </div>
      )}
      <ul {...(publicOnly ? {} : { role: 'radiogroup', 'aria-label': t('app.paywall.plans.label') })}
        className={publicOnly ? 'mt-[4.5rem] grid gap-3 sm:grid-cols-2 xl:grid-cols-4' : 'mt-16 grid gap-3'}>
        {shown.map((p, index) => {
          // A yearly plan holds a month of credits: its rate per credit is the yearly price over twelve months.
          const saving = subscriptionSavingPercent(p.billing_interval === 'year' ? { ...p, credits: p.credits * 12 } : p, packs);
          const yearly = p.billing_interval === 'year' ? yearlySaving(p, plans) : null;
          const planName = tOr(t, `app.credits.subscription.plan.${p.id}`, names[p.id] || t('app.paywall.planGeneric'));
          const on = !publicOnly && selected === p.id;
          // What a plan makes is said for the chosen plan only, so the cards stay short enough to compare.
          const counts = on && offerValues(values, p.credits);
          // The radio's name is the card itself: plan, cadence, price and grant, so "Selected" is never all it says.
          const part = (name) => [uid, 'plan', index, name].join('-');
          return <li key={p.id} data-plan-card="" {...(publicOnly ? {} : { role: 'none' })}
            className={`relative rounded-[18px] border-2 p-4 text-[#FAFAFA] ${on ? 'border-[#FFD184] bg-[#29241B]' : 'border-[#85898F] bg-[#1B1D20]'}`}>
            {!publicOnly && selected === p.id && <VeyCardPeek />}
            {publicOnly && saving && (
              <p className="mb-2 font-vx-mono text-[12px] font-bold text-[#FFD184]">
                {t('pricing.subs.saving', { pct: saving })}
              </p>
            )}
            {isRecommendedPlan(p) && (
              <p className="mb-2 inline-block rounded-full border border-[#FFD184]/50 bg-[#FFD184]/[0.08] px-3 py-1 text-xs font-semibold text-[#FFD184]">
                {t('pricing.subs.recommended')}
              </p>
            )}
            <h3 id={part('name')} className="text-xl font-bold">{planName}</h3>
            <p id={part('cadence')} className="mt-1 text-sm font-bold text-[#FFD184]">
              {tOr(t, `cinema.pass.${p.billing_interval}ly`, p.billing_interval)}
            </p>
            <p id={part('price')} className={`mt-3 font-bold tabular-nums ${on || publicOnly ? 'text-4xl' : 'text-2xl'}`}>
              {money(p.price_usd_cents)}<span className="text-base font-normal text-[#C9CBD1]"> / {tOr(t, `cinema.pass.${p.billing_interval}`, p.billing_interval)}</span>
            </p>
            {p.billing_interval === 'year' ? (
              <>
                <p className="mt-1 text-sm text-[#C9CBD1]">
                  {t('public.subscription.yearly.perMonth', { amount: money(Math.round(p.price_usd_cents / 12)) })}
                </p>
                {yearly && (
                  <p className="mt-1 text-sm font-bold text-[#FFD184]">
                    {publicOnly ? t('public.subscription.yearly.save', { amount: money(yearly.amountCents), pct: yearly.pct }) : t('app.b90.save', { amount: money(yearly.amountCents) })}
                  </p>
                )}
                <p id={part('grant')} className="mt-2">
                  {t('public.subscription.yearly.grant', { credits: p.credits.toLocaleString(localeTag(locale)) })}
                </p>
              </>
            ) : (
              <p id={part('grant')} className="mt-2">
                {t('public.subscription.cycle', { credits: p.credits.toLocaleString(localeTag(locale)), interval: tOr(t, `cinema.pass.${p.billing_interval}`, p.billing_interval) })}
              </p>
            )}
            <p className="mt-2 text-sm text-[#C9CBD1]">
              {t('public.subscription.expiry')}
            </p>
            {counts && <OfferCounts values={counts} yearly={p.billing_interval === 'year'} />}
            {publicOnly ? (
              <Link
                href={`/app/credits?plan=${p.id}#credit-subscriptions`}
                className="mt-4 inline-block underline"
              >
                {t('public.subscription.choose', { plan: planName })}
              </Link>
            ) : (
              // One radio group: choosing a card only selects it. Nothing is charged until checkout. The label's
              // layer covers the whole card, so a click anywhere on it selects it.
              <label className="mt-4 flex cursor-pointer items-center gap-3 font-bold after:absolute after:inset-0 after:rounded-[16px] after:content-['']">
                <input type="radio" name="credit-subscription-plan" checked={on}
                  aria-labelledby={['name', 'cadence', 'price', 'grant'].map(part).join(' ')}
                  className={`relative z-10 h-5 w-5 accent-[#FFD184] ${FOCUS_RING}`} onChange={() => onSelect(p.id)} />
                <span id={part('state')}>{on ? t('public.subscription.selected') : t('public.subscription.choose', { plan: planName })}</span>
              </label>
            )}
          </li>;
        })}
      </ul>
      {!publicOnly && <p className="mt-3 text-sm text-vx-fg-muted">
        {t('app.b90.separate')}: {t('app.paywall.publish.eyebrow')}{publish && ' · ' + money(publish.price_usd_cents) + ' / ' + t('cinema.pass.month')}
      </p>}
    </>
  );
}
export function CreditSubscriptionOffer() {
  const { t } = useI18n();
  const [offerState, setOfferState] = useState({
    phase: 'loading',
    catalog: null,
  });
  // The plans leave the page while prices are read again: the choice of Monthly or Yearly stays here.
  const [cadence, setCadence] = useState('year');
  const mounted = useRef(false);
  async function load() {
    setOfferState({ phase: 'loading', catalog: null });
    const nextState = await publicOfferState();
    if (mounted.current) setOfferState(nextState);
  }
  useEffect(() => {
    mounted.current = true;
    publicOfferState().then((nextState) => {
      if (mounted.current) setOfferState(nextState);
    });
    return () => {
      mounted.current = false;
    };
  }, []);
  const catalog = offerState.catalog;
  return (
    <section
      data-vey-perch
      data-assistant-target="pricing.subscriptions"
      className="mx-auto max-w-[1300px] px-4 pt-24 sm:px-6"
      aria-labelledby="credit-subscription-offer"
    >
      <h2
        id="credit-subscription-offer"
        className="vx-display text-[40px] sm:text-[56px]"
      >
        {t('pricing.subs.title')}
      </h2>
      <p className="mt-4 max-w-[58ch] leading-[1.6] text-vx-fg-body">
        {t('pricing.subs.valueLead')}
      </p>
      {offerState.phase === 'loading' && (
        <>
          <p role="status" aria-live="polite" className="sr-only">
            {t('pricing.subs.loading')}
          </p>
          <PlanSkeleton />
        </>
      )}
      {offerState.phase === 'closed' && (
        <p role="status" className="mt-4">
          {rich(t('pricing.subs.closed'), {
            pack: (
              <Link href="/app/credits#credit-packs" className="underline">
                {t('pricing.subs.buyPack')}
              </Link>
            ),
          })}
        </p>
      )}
      {offerState.phase === 'unavailable' && (
        <p role="alert" className="mt-4">
          {rich(t('pricing.subs.unavailable'), {
            refresh: (
              <button className="underline" onClick={load}>
                {t('pricing.subs.refresh')}
              </button>
            ),
          })}
        </p>
      )}
      {offerState.phase === 'open' && catalog?.plans?.length > 0 && (
        <>
          <Plans plans={catalog.plans} packs={offerState.packs} publicOnly initialCadence={cadence} onCadence={setCadence}
            intro={(yearly) => (yearly
              ? <p className="mt-4">{t('public.subscription.termsYearly')}</p>
              : <p className="mt-4">{t('public.subscription.terms')}</p>)} />
          <button className="mt-5 text-sm underline" onClick={load}>
            {t('public.subscription.refresh')}
          </button>
        </>
      )}
    </section>
  );
}
export function CreditSubscriptions({ exampleKind = 'video' } = {}) {
  const account = useSyncExternalStore(onSessionChange, identity, noIdentity);
  const [recovery, setRecovery] = useState(null);
  // Keep only this checkout handoff across sign-in; private billing state remounts per account.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('subscription')) return;
    const info = subscriptionReturnFrom(url);
    for (const key of ['subscription', 'session_id', 'checkout'])
      url.searchParams.delete(key);
    window.history.replaceState(
      window.history.state,
      '',
      url.pathname + url.search + url.hash,
    );
    setRecovery(info || { invalid: true });
  }, []);
  return (
    <Billing exampleKind={exampleKind}
      key={account}
      account={account}
      recovery={recovery}
      setRecovery={setRecovery}
    />
  );
}
function Billing({ account, recovery, setRecovery, exampleKind }) {
  const { t, locale } = useI18n();
  const translation = useRef(t);
  translation.current = t;
  const number = value => value.toLocaleString(localeTag(locale, 'en-US'));
  const [catalog, setCatalog] = useState(null),
    [sub, setSub] = useState(null),
    [closed, setClosed] = useState(false),
    [loaded, setLoaded] = useState(false),
    [selected, setSelected] = useState(linkedPlanId(globalThis.window?.location.search)),
    [agreedTo, setAgreedTo] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [cancellation, setCancellation] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [refundRetry, setRefundRetry] = useState(null),
    [plansAt, setPlansAt] = useState(null),
    [unread, setUnread] = useState(false),
    [offerChanged, setOfferChanged] = useState(false);
  const [publish, setPublish] = useState(null);
  useEffect(() => {
    if (!account) return;
    let active = true;
    gatewayFetch('/social/plan').then(data => {
      const monthly = data?.plans?.find(p => p.billing_interval === 'month');
      if (active && Number.isSafeInteger(monthly?.price_usd_cents) && monthly.price_usd_cents > 0) setPublish(monthly);
    }).catch(() => { if (active) setPublish(null); });
    return () => { active = false; };
  }, [account]);

  const generation = useRef(0),
    attempt = useRef(null),
    shownTerms = useRef(null),
    // A row the server refused before it opened any checkout page: it can never be paid, so it is not a checkout.
    refusedRow = useRef(null);
  // '' = nothing touched yet: yearly Starter (or the first plan) is preselected. null = a cadence change cleared the choice.
  const offered = catalog?.plans || [];
  const chosen = selected === '' ? defaultPlanId(offered, defaultCadence(offered)) : selected;
  const load = useCallback(async () => {
    const seq = ++generation.current;
    const results = await Promise.allSettled([
      publicPlans(),
      publicPacks(),
      account
        ? gatewayFetch('/subscriptions')
        : Promise.resolve({ subscription: null }),
      // Checkout quotes come only from the signed-in read: each names this account and sign-in session (CWE-841).
      account ? gatewayFetch('/subscriptions/plans') : Promise.resolve(null),
    ]);
    if (seq !== generation.current) return;
    const [plans, packCatalog, own, signed] = results;
    const quotes = signed.status === 'fulfilled' && signed.value?.quotes && typeof signed.value.quotes === 'object' ? signed.value.quotes : null;
    setClosed(
      plans.status === 'rejected' &&
        plans.reason.code === 'subscriptions_not_open',
    );
    setCatalog(plans.status === 'fulfilled'
      ? { ...plans.value, packs: packCatalog.status === 'fulfilled' ? packCatalog.value : null, quotes }
      : null);
    // Every catalog read clears the consent tick (PR-3275, CWE-841): a tick never outlives the terms it was given
    // for, so a new price, grant, default plan or terms text always needs a new one. A chosen plan that left the
    // catalog is unchosen. The retry identity is kept separately and survives unchanged terms.
    const terms = plans.status === 'fulfilled'
      ? JSON.stringify([plans.value.plans, plans.value.trial_days, plans.value.consent_version, plans.value.consent_version_yearly, plans.value.consent_version_trial])
      : null;
    const isFirstRead = shownTerms.current === null;
    setAgreedTo(false);
    if (shownTerms.current !== null && terms !== null && terms !== shownTerms.current) setOfferChanged(true);
    shownTerms.current = terms;
    const ids = plans.status === 'fulfilled' ? plans.value.plans.map((p) => p.id) : null;
    setSelected((was) => selectionAfterRead(was, ids, isFirstRead));
    setUnread(own.status === 'rejected');
    if (own.status === 'fulfilled') {
      const read = own.value.subscription,
        next = read?.status === 'pending' && read.id === refusedRow.current ? null : read,
        delay = checkoutRecheckDelay(next);
      setSub(next);
      // The server decides; the device clock only words the wait. Rounded up to a full minute.
      setPlansAt(delay === null ? null : Math.ceil((Date.now() + delay) / 60_000) * 60_000);
    } else {
      setSub(null);
      setError(message(own.reason.code, translation.current));
    }
    if (
      plans.status === 'rejected' &&
      plans.reason.code !== 'subscriptions_not_open'
    )
      setError(
        translation.current("app.credits.subscription.offersUnavailable"),
      );
    setLoaded(true);
  }, [account]);
  useEffect(() => {
    load();
    return () => {
      generation.current++;
    };
  }, [load]);
  useEffect(() => {
    const delay = checkoutRecheckDelay(sub);
    if (delay === null) return;
    const timer = setTimeout(load, delay);
    return () => clearTimeout(timer);
  }, [sub, load]);
  const recover = useCallback(
    async (info) => {
      setBusy(true);
      setError('');
      try {
        const r = await gatewayFetch('/subscriptions/return', {
          method: 'POST',
          body: JSON.stringify(info),
        });
        if (r.status === 'flagged')
          setNotice(translation.current("app.credits.subscription.paymentReview"));
        else if (r.status === 'ended')
          setNotice(translation.current("app.credits.subscription.endedNoCredits"));
        else if (r.credited) {
          setNotice(translation.current("app.credits.subscription.confirmed"));
          celebrateWin(translation.current("app.credits.subscription.confirmed"));
          notifyBalanceChanged();
          window.dispatchEvent(new Event('veyrnox:plan-live'));
        } else
          setNotice(
            translation.current("app.credits.subscription.unconfirmed"),
          );
        await load();
        // Only after the reload: until then the row still reads as an unpaid checkout.
        if (r.credited) setRecovery(null);
      } catch (e) {
        setError(message(e.code, translation.current));
      } finally {
        setBusy(false);
      }
    },
    [load, setRecovery],
  );
  useEffect(() => {
    if (!recovery) return;
    if (recovery.invalid) {
      setError(
        translation.current("app.credits.subscription.invalidReturn"),
      );
      return;
    }
    if (recovery.cancelled) {
      setNotice(
        translation.current("app.credits.subscription.cancelledCheckout"),
      );
      return;
    }
    if (account) recover(recovery);
  }, [account, recovery, recover]);
  async function checkout() {
    const plan = catalog?.plans.find((p) => p.id === chosen);
    if (!account || !plan || !agreedTo || busy) return;
    // Checked again on submit: an unsupported trial catalog never reaches a checkout.
    if (!isAllowedTrialCatalog(catalog)) {
      setError(t('app.credits.subscription.offersUnavailable'));
      return;
    }
    // The tick counts only for the exact terms on show; the server checks them once more against the live plan.
    const prepared = checkoutRequest({ account, plan, catalog, agreed: agreedTo, attempt: attempt.current, newKey: () => crypto.randomUUID() });
    if (!prepared) {
      setAgreedTo(false);
      if (agreedTo !== offerSnapshot(account, plan, catalog)) setOfferChanged(true);
      else setError(t('app.credits.subscription.offersUnavailable'));
      return;
    }
    // The consent was given by this account: if another one is signed in now, nothing is sent (CWE-841).
    if (identity() !== account) {
      setAgreedTo(false);
      return;
    }
    const { base } = prepared;
    attempt.current = prepared.attempt;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await gatewayFetch('/subscriptions/checkout', {
        method: 'POST',
        body: JSON.stringify({ ...base, idempotency_key: attempt.current.key }),
      });
      if (r.checkout_url) {
        const destination = subscriptionCheckoutUrl(r.checkout_url);
        if (!destination) throw Error(t('app.credits.subscription.errorFallback'));
        // Checked again before the hand-off: a page opened for one account is never shown to another.
        if (identity() !== account) {
          setAgreedTo(false);
          setBusy(false);
          return;
        }
        window.location.assign(destination);
      } else {
        setNotice(t("app.credits.subscription.found"));
        await load();
        setBusy(false);
      }
    } catch (e) {
      if (e.code === 'offer_changed') {
        // The server's terms moved: read them again and ask for a new tick. Unchanged terms keep the attempt.
        if (typeof e.body?.unpaid_subscription_id === 'string') refusedRow.current = e.body.unpaid_subscription_id;
        setAgreedTo(false);
        setOfferChanged(true);
        await load();
        setBusy(false);
        return;
      }
      if (e.code === 'checkout_expired_attempt') {
        attempt.current = null;
        await load();
      }
      setError(message(e.code, t));
      setBusy(false);
    }
  }
  async function cancel(id, mode) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await gatewayFetch('/subscriptions/cancel', {
        method: 'POST',
        body: JSON.stringify({ subscription_id: id, mode }),
      });
      if (mode === 'period_end')
        setNotice(
          t("app.credits.subscription.renewalStoppedNotice"),
        );
      else if (r.pending)
        setNotice(
          t("app.credits.subscription.refundPending"),
        );
      else if (r.refunded)
        setNotice(
          t('app.credits.subscription.refunded', { amount: formatUsd(r.refund_usd_cents / 100, locale) }),
        );
      else
        setNotice(
          t("app.credits.subscription.cancellationReceived"),
        );
      setRefundRetry(null);
      setCancellation('');
      setConfirmed(false);
      notifyBalanceChanged();
      await load();
    } catch (e) {
      setError(message(e.code, t));
      if (mode === 'cooling_off') setRefundRetry({ subscription_id: id, mode });
    } finally {
      setBusy(false);
    }
  }
  // A checkout that was opened but not paid stays pending and is not a plan. It hides the plans only while its page
  // can still be paid (the server says so; 0 means over) or while a payment is confirmed.
  const confirming = sub?.status === 'pending' && Boolean(recovery?.session_id),
    unfinished = sub?.status === 'pending' && !confirming,
    current = confirming || ['active', 'past_due', 'flagged'].includes(sub?.status),
    payable = unfinished && sub.checkout_wait_seconds !== 0,
    offering = !current && !payable && !unread && !closed && catalog?.plans?.length > 0,
    subName = sub && tOr(t, `app.credits.subscription.plan.${sub.plan_id}`, names[sub.plan_id] || t('app.paywall.planGeneric')),
    plan = catalog?.plans.find((p) => p.id === chosen),
    offerKey = offerSnapshot(account, plan, catalog),
    // The tick counts only for the exact terms on show; any other snapshot reads as unticked.
    agreed = Boolean(offerKey) && agreedTo === offerKey,
    setAgreed = (on) => {
      setAgreedTo(on ? offerKey : false);
      if (on) setOfferChanged(false);
    },
    activePlan = catalog?.plans?.find((candidate) => candidate.id === sub?.plan_id),
    activeInterval = ownedSubscriptionInterval(sub, activePlan);
  const [returnPath, setReturnPath] = useState(null);
  useEffect(() => {
    if (!account || !window.location.pathname.endsWith('/app/credits')) return;
    try {
      const idea = JSON.parse(sessionStorage.getItem('vx:offer-return'));
      if (idea?.id === account && Date.now() - idea.at < 3600000 &&
          ['/app/create', '/app/music/create', '/app/music/videos/new'].includes(idea.path)) setReturnPath(idea.path);
    } catch { /* A blocked tab store has no return link. */ }
  }, [account]);
  const values = useOfferCatalog(Boolean(loaded && offering && account));
  return (
    <section
      id="credit-subscriptions"
      data-assistant-target="credits.subscriptions"
      className="mx-auto max-w-[1120px] px-4 py-8 sm:px-8"
      aria-labelledby="credit-subscriptions-heading"
    >
      {returnPath && <Link className="inline-flex min-h-12 items-center underline" href={returnPath}>{t('app.b90.back')}</Link>}
      {loaded && offering ? (
        <OfferHeader example={<OfferExample kind={exampleKind} catalog={values} />} surface="generation" id="credit-subscriptions-heading">
          <SixToolGuide />
        </OfferHeader>
      ) : (
        // A subscriber, a loading page or an unavailable offer keeps the plain heading: the sales header only
        // stands above plans that can be bought.
        <>
          <h2 id="credit-subscriptions-heading" className="text-3xl font-black">
            {t("app.credits.subscription.title")}</h2>
          {current && (
            <p className="mt-3 max-w-2xl text-sm leading-[1.6] text-vx-fg-body">
              {t('pricing.subs.valueLead')}
            </p>
          )}
        </>
      )}
      {!loaded && (
        <>
          <p role="status" className="sr-only">
            {t("app.credits.subscription.loading")}</p>
          <PlanSkeleton />
        </>
      )}
      {loaded && closed && (!sub || unfinished) && !recovery && (
        <p role="status" className="mt-4">
          {t("app.credits.subscription.closed")}{' '}
          <Link href="#credit-packs" className="underline">
            {t("app.credits.subscription.choosePack")}</Link>
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4">
          {error}{' '}
          <button
            className="underline"
            disabled={busy}
            onClick={() => {
              setError('');
              load();
            }}
          >
            {t("app.credits.subscription.refresh")}</button>
        </p>
      )}
      {notice && (
        <p role="status" aria-live="polite" className="mt-4">
          {notice}
        </p>
      )}
      {offerChanged && offering && !agreed && (
        <p role="status" aria-live="polite" data-offer-changed="" className="mt-4 font-bold">
          {t('app.paywall.offerChanged')}
        </p>
      )}
      {recovery?.session_id && account && (
        <button
          className="mt-4 underline"
          disabled={busy}
          onClick={() => recover(recovery)}
        >
          {t("app.credits.subscription.retryCheckout")}</button>
      )}
      {refundRetry && (
        <button
          className="mt-4 underline"
          disabled={busy}
          onClick={() => cancel(refundRetry.subscription_id, refundRetry.mode)}
        >
          {t("app.credits.subscription.retryCoolingOff")}</button>
      )}
      {sub && (
        <article className="mt-6 rounded-xl border border-vx-border p-5">
          <h3 className="font-bold">{unfinished ? t('app.credits.subscription.unfinished.title') : subName}</h3>
          <p className="mt-2">{unfinished ? t('app.credits.subscription.unfinished.body', { plan: subName }) : t('app.credits.subscription.status', { status: tOr(t, `app.credits.subscription.status.${sub.status}`, sub.status) })}</p>
          <p className="mt-2">
            {formatUsd(sub.price_usd_cents / 100, locale)} / {tOr(t, `cinema.pass.${activeInterval}`, activeInterval)} · {activeInterval === 'year'
              ? t('app.credits.subscription.yearlyCredits', { count: number(sub.credits) })
              : t(pluralKey(t, locale, 'app.credits.subscription.cycle', sub.credits), { count: number(sub.credits) })}
          </p>
          {unfinished && (
            <>
              {offering && <p className="mt-2">{t('app.credits.subscription.unfinished.restart')}</p>}
              {payable && !closed && (
                <p className="mt-2">
                  {plansAt
                    ? t('app.credits.subscription.unfinished.wait', { time: new Date(plansAt).toLocaleTimeString(localeTag(locale), { timeStyle: 'short' }) })
                    : t('app.credits.subscription.unfinished.waitUnknown')}
                </p>
              )}
              <p className="mt-2">
                {t('app.credits.subscription.unfinished.paid')}{' '}
                <button className="underline" disabled={busy} onClick={load}>
                  {t('app.credits.subscription.refresh')}</button>
              </p>
            </>
          )}
          {sub.current_period_end && (
            <p className="mt-2">
              {t('app.credits.subscription.periodEnd', { date: new Date(sub.current_period_end).toLocaleString(localeTag(locale)) })}
            </p>
          )}
          {sub.cancel_at_period_end && (
            <p className="mt-2">{t("app.credits.subscription.stopped")}</p>
          )}
          {sub.billed_by === 'store' && (
            <p className="mt-2">{t('app.credits.subscription.storeBilled')}</p>
          )}
          {canCancelHere(sub) && (
            <div className="mt-4 flex flex-wrap gap-4">
              {!sub.cancel_at_period_end && (
                <button
                  className="underline"
                  disabled={busy}
                  onClick={() => {
                    setCancellation('period_end');
                    setConfirmed(false);
                  }}
                >
                  {t("app.credits.subscription.stopRenewal")}</button>
              )}
              <button
                className="underline"
                disabled={busy}
                onClick={() => {
                  setCancellation('cooling_off');
                  setConfirmed(false);
                }}
              >
                {t("app.credits.subscription.cancelUnused")}</button>
            </div>
          )}
          {canCheckCoolingOffRefund(sub) && (
            <button
              className="mt-4 underline"
              disabled={busy}
              onClick={() => cancel(sub.id, 'cooling_off')}
            >
              {t("app.credits.subscription.checkRefund")}</button>
          )}
          {cancellation && (
            <div className="mt-4 rounded-lg bg-vx-panel p-4">
              <p>
                {cancellation === 'period_end'
                  ? t("app.credits.subscription.stopHelp")
                  : t("app.credits.subscription.coolingHelp")}
              </p>
              <label className="mt-3 flex gap-2">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {t("app.credits.subscription.confirmRequest")}</label>
              <button
                className="mt-3 rounded-full border border-vx-border px-4 py-2 font-bold disabled:opacity-50"
                disabled={busy || !confirmed}
                onClick={() => cancel(sub.id, cancellation)}
              >
                {t("app.credits.subscription.confirmCancel")}</button>{' '}
              <button
                className="underline"
                onClick={() => setCancellation('')}
                disabled={busy}
              >
                {t("app.credits.subscription.keep")}</button>
            </div>
          )}
        </article>
      )}
      {offering && (
        <div className="mt-6 grid gap-10 min-[840px]:grid-cols-[minmax(0,1fr)_36%]">
          <div>
            <Plans values={values} publish={publish}
              intro={(yearly) => (yearly
                ? <p className="mt-4">{t('app.credits.subscription.introYearly')}</p>
                : <p className="mt-4">{t('app.credits.subscription.intro')}</p>)}
              plans={catalog.plans}
              packs={catalog.packs}
              selected={chosen}
              initialCadence={plan?.billing_interval}
              onSelect={(id) => {
                setSelected(id ?? null);
                setAgreedTo(false);
                setOfferChanged(false);
              }}
            />
          </div>
          {!account ? (
            <button
              className="mt-5 self-start underline"
              onClick={() =>
                window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))
              }
            >
              {t("app.credits.subscription.signIn")}</button>
          ) : (
            <div>
              <OfferSummary
                plan={plan || null}
                planName={plan && tOr(t, `app.credits.subscription.plan.${plan.id}`, names[plan.id] || t('app.paywall.planGeneric'))}
                price={plan && formatUsd(plan.price_usd_cents / 100, locale)}
                interval={plan && tOr(t, `cinema.pass.${plan.billing_interval}`, plan.billing_interval)}
                grant={plan && t('app.paywall.summary.grant', { count: number(plan.credits) })}
                trialDays={catalog?.trial_days ?? 0}
                ctaDisabled={busy || !agreed}
                onCheckout={checkout}
                footer={
                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[#C9CBD1]">
                    <LegalLink element="Link" href="/legal/terms" className={`inline-flex min-h-11 items-center underline ${FOCUS_RING}`}>
                      {t("label.Terms of Service")}
                    </LegalLink>
                    <span aria-hidden="true">·</span>
                    <LegalLink element="Link" href="/legal/privacy" className={`inline-flex min-h-11 items-center underline ${FOCUS_RING}`}>
                      {t("label.Privacy Policy")}
                    </LegalLink>
                  </div>
                }
              >
                {plan && (catalog?.trial_days > 0 ? (
                  <label data-trial-consent-version={catalog.consent_version_trial} className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => { setAgreed(e.target.checked); }}
                    />
                    <span>
                      {t('app.credits.subscription.trialTerms', {
                        days: catalog.trial_days,
                        price: usd.format(plan.price_usd_cents / 100),
                        interval: tOr(t, `app.credits.subscription.trialInterval.${intervalName(plan.billing_interval)}`, intervalName(plan.billing_interval)),
                        reminder: catalog.trial_days,
                      })}
                    </span>
                  </label>
                ) : plan.billing_interval === 'year' ? (
                  <BindingText id="subscriptionYearly" values={{ plan: names[plan.id] || plan.id, price: usd.format(plan.price_usd_cents / 100), interval: intervalName(plan.billing_interval), credits: plan.credits }} ><label lang="en" dir="ltr" className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={agreed}
                      onChange={(e) => { setAgreed(e.target.checked); }}
                    />
                    <span>
                      I agree to {names[plan.id] || plan.id} at{' '}
                      {usd.format(plan.price_usd_cents / 100)} plus applicable tax
                      every {intervalName(plan.billing_interval)} until I cancel. After the yearly payment is confirmed I receive {plan.credits} Credits at
                      the start of each month of that year; unused monthly Credits expire without rollover.
                    </span>
                  </label></BindingText>
                ) : (                <BindingText id="subscription" values={{ plan: names[plan.id] || plan.id, price: usd.format(plan.price_usd_cents / 100), interval: intervalName(plan.billing_interval), credits: plan.credits }} ><label lang="en" dir="ltr" className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={agreed}
                    onChange={(e) => { setAgreed(e.target.checked); }}
                  />
                  <span>
                    I agree to {names[plan.id] || plan.id} at{' '}
                    {usd.format(plan.price_usd_cents / 100)} plus applicable tax
                    every {intervalName(plan.billing_interval)} until I cancel. I receive {plan.credits} Credits
                    after each confirmed {intervalName(plan.billing_interval)}ly payment; unused cycle Credits
                    expire without rollover.
                  </span>
                </label></BindingText>))}
                <p className="mt-3 text-sm">
                  {t("app.credits.subscription.renewalHelp")}{' '}
                  <LegalLink element="Link" href="/legal/terms" className="underline">
                    {t("home.publish.terms")}</LegalLink>{' '}
                  ·{' '}
                  <LegalLink element="Link" href="/legal/privacy" className="underline">
                    {t("cinema.report.privacy")}</LegalLink>
                </p>
              </OfferSummary>
            </div>
          )}
        </div>
      )}
      {account && offering && <div data-credits-review className="sticky bottom-0 z-10" />}
    </section>
  );
}
