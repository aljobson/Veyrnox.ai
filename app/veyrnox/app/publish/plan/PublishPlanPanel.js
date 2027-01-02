'use client';
import BindingText from '../../../../../components/BindingText';
import { localeTag } from '../../../../../lib/i18n/locales.mjs';
import { tOr } from '../../../../../lib/i18n/translate.mjs';
import { useI18n } from '../../../../../components/I18nProvider';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { VeyCardPeek } from '../../../_components/VeyCardPeek';
import { OfferHeader, HEADING } from '../../../_components/OfferHeader';
import { defaultCadence } from '../../../_lib/subscriptionPlans';
import { getSessionRestoreState, getStoredSession, onSessionChange } from '../../../../lib/authClient';
import { watchNavSession } from '../../../_lib/navSession.mjs';
import { cancelPublishPlan, getPublishPlan, openPublishBilling, recoverPublishPlan, startPublishPlan } from '../../../../lib/publishPlanClient';

const legalMoney = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const date = (value, locale = 'en') => value ? new Date(value).toLocaleDateString(localeTag(locale, 'en-GB'), { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const button = 'rounded-full border border-vx-border px-5 py-2.5 text-sm font-bold disabled:cursor-not-allowed disabled:opacity-50';
const FEATURES = ['accountsFeature', 'multiFeature', 'fairFeature', 'calendarFeature', 'historyFeature', 'csvFeature', 'recommendFeature', 'inboxFeature', 'commentsFeature'].map((name) => `app.publish.plan.${name}`);
// The translated lines carry their own tick for the public Publish page; here the drawn one replaces it.
const TICK = /^✓\s*/;
const intervalName = (value) => ({ week: 'week', month: 'month', year: 'year' }[value] || 'month');

export default function PublishPlanPanel() {
  const { t } = useI18n();
  const [session, setSession] = useState(undefined);
  useEffect(() => watchNavSession({ read: getStoredSession, subscribe: onSessionChange, getRestoreState: getSessionRestoreState, onChange: setSession }), []);
  if (session === undefined) return <p className="text-sm text-vx-fg-muted">{t("cinema.titlePage.loading")}</p>;
  const account = session?.user?.id || '';
  if (!account) return <div className="rounded-2xl border border-vx-border p-6">
    <p className="mb-4 text-vx-fg-body">{t("app.publish.plan.signIn")}</p>
    <button type="button" className={button} onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{t("oauth.signIn")}</button>
  </div>;
  return <Plan key={account} />;
}

function Plan() {
  const { t, locale } = useI18n();
  const money = new Intl.NumberFormat(localeTag(locale, 'en-US'), { style: 'currency', currency: 'USD' });
  const interval = value => tOr(t, `app.publish.plan.interval.${value}`, intervalName(value));
  const cadence = value => tOr(t, `app.publish.plan.cadence.${value}`, `${intervalName(value)}ly`);
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState(new URLSearchParams(globalThis.window?.location.search).get('plan') || '');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    // A tick covers only the plan and price it was given for, so reading the plans again asks for a new one.
    setAgreed(false);
    try { setData(await getPublishPlan()); }
    catch (error) {
      setNotice(error?.code === 'publish_plans_not_open' || error?.status === 503
        ? t("app.publish.plan.notOpen") : t("app.publish.plan.loadFailed"));
    }
    finally { setLoading(false); }
  }, [t]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const subscriptionId = query.get('subscription');
    const sessionId = query.get('session_id');
    if (query.get('checkout') === 'done' && subscriptionId && sessionId) {
      window.history.replaceState(null, '', window.location.pathname);
      recoverPublishPlan(subscriptionId, sessionId)
        .then((result) => {
          const active = result.status === 'active';
          setNotice(t(active ? "app.publish.plan.activated" : "app.publish.plan.paymentReceived"));
          if (active) window.dispatchEvent(new Event('veyrnox:plan-live'));
        })
        .catch(() => setNotice(t("app.publish.plan.checkoutUnconfirmed")))
        .finally(load);
    } else if (query.get('checkout') === 'cancelled') {
      window.history.replaceState(null, '', window.location.pathname);
      queueMicrotask(() => setNotice(t("app.paywall.checkoutClosed")));
      void Promise.resolve().then(load);
    } else void Promise.resolve().then(load);
  }, [load, t]);

  async function start(planId) {
    setBusy(true); setNotice('');
    try {
      const result = await startPublishPlan(planId, data.consent_version);
      if (result.checkout_url) window.location.assign(result.checkout_url);
      else { setNotice(t("app.publish.plan.alreadyActive")); await load(); }
    } catch (error) {
      setNotice(error?.code === 'subscription_already_active'
        ? t("app.publish.plan.alreadyActive") : t("app.publish.plan.checkoutFailed"));
      setBusy(false);
    }
  }

  async function cancel() {
    if (!window.confirm(t("app.publish.plan.cancelConfirm"))) return;
    setBusy(true); setNotice('');
    try {
      const result = await cancelPublishPlan();
      setNotice(t('app.publish.plan.noRenewal', { date: date(result.current_period_end, locale) }));
      await load();
    } catch { setNotice(t("app.publish.plan.cancelFailed")); }
    finally { setBusy(false); }
  }

  async function portal() {
    setBusy(true); setNotice('');
    try { window.location.assign((await openPublishBilling()).url); }
    catch { setNotice(t("app.publish.plan.billingFailed")); setBusy(false); }
  }

  const entitlement = data?.entitlement;
  const subscription = entitlement?.subscription;
  const paid = entitlement?.tier === 'publish';
  // Annual is chosen until the person picks another plan. Choosing is not agreeing: the consent box stays unticked.
  const opening = defaultCadence(data?.plans);
  const selectedPlan = data?.plans?.find((plan) => plan.id === selectedPlanId) || data?.plans?.find((plan) => plan.billing_interval === opening);
  const currentPlan = data?.plans?.find((plan) => plan.id === subscription?.plan_id);
  const currentInterval = currentPlan?.billing_interval
    || ({ 'publish-weekly': 'week', 'publish-annual': 'year' }[subscription?.plan_id] || 'month');

  if (!data) return <div role="status" aria-live="polite" className="rounded-2xl border border-vx-border p-6">
    <p className="text-sm text-vx-fg-muted">{loading ? t("app.publish.plan.loading") : notice}</p>
    {!loading && <button type="button" className={`${button} mt-4`} onClick={load}>{t("recovery.retry")}</button>}
  </div>;

  return <div className="space-y-6">
    {notice && <p role="status" aria-live="polite" className="rounded-xl border border-vx-border p-4 text-sm text-vx-fg-body">{notice}</p>}

    <section aria-labelledby="current-plan" className="rounded-2xl border border-vx-border p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-vx-accent">{t("app.publish.plan.current")}</p>
          <h2 id="current-plan" className="mt-2 text-2xl font-black">{paid ? t("publish.plan.colPlan") : t("publish.plan.colFree")}</h2>
          <p className="mt-2 text-sm text-vx-fg-muted">{entitlement?.account_limit === null ? t('app.publish.plan.unlimited') : paid
            ? t('app.publish.plan.included', { count: locale === 'en' ? entitlement?.account_limit || 5 : (entitlement?.account_limit || 5).toLocaleString(localeTag(locale)) })
            : t("app.publish.plan.freeIncluded")}</p>
        </div>
        <span className="rounded-full border border-vx-border px-3 py-1 text-xs font-bold">{paid ? t("app.publish.plan.active") : t("publish.plan.colFree")}</span>
      </div>
      {paid && <div className="mt-5 border-t border-vx-border pt-5">
        <p className="text-sm text-vx-fg-body">{subscription.cancel_at_period_end
          ? t('app.publish.plan.ends', { date: date(subscription.current_period_end, locale) })
          : t('app.publish.plan.renews', { date: date(subscription.current_period_end, locale), price: money.format(subscription.price_usd_cents / 100), interval: interval(currentInterval) })}</p>
        {/* A plan bought in the App Store or Google Play can only be changed there (ADR-0109 amendment 2). */}
        {subscription.source === 'store' && <p className="mt-2 text-sm text-vx-fg-body">{t("app.publish.plan.storeBilled")}</p>}
        {!['complimentary', 'store'].includes(subscription.source) && <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" disabled={busy} className={button} onClick={portal}>{t("cinema.passPanel.manageBilling")}</button>
          {!subscription.cancel_at_period_end && <button type="button" disabled={busy} className={button} onClick={cancel}>{t("app.publish.plan.cancel")}</button>}
        </div>}
      </div>}
    </section>

    {!paid && data.plans?.length > 0 && <section aria-labelledby="choose-plan" className="rounded-2xl border border-vx-accent/50 bg-vx-accent/[0.06] p-6">
      <OfferHeader surface="publish">
        <h2 id="choose-plan" className={HEADING}>{t("publish.plan.colPlan")}</h2>
      </OfferHeader>
      <ul className="mt-[4.5rem] grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-4">
        {data.plans.map((plan) => {
          const on = selectedPlan?.id === plan.id;
          const best = plan.billing_interval === 'year';
          return <li key={plan.id} className={`relative flex flex-col rounded-2xl border p-6 transition-[border-color,box-shadow] duration-150 ${on || best ? 'border-vx-accent' : 'border-vx-border'} ${on ? 'shadow-[inset_0_0_0_1px_rgb(var(--vx-accent))]' : ''} bg-vx-base/60`}>
            {on && <VeyCardPeek />}
            <div className="flex flex-wrap items-center gap-2">
              <p className="me-auto text-xs font-semibold text-vx-accent">{cadence(plan.billing_interval)}</p>
              {best && data.plans.length > 1 && <span className="rounded-full border border-vx-accent px-2.5 py-1 text-xs font-semibold text-vx-accent">{t("pricing.subs.recommended")}</span>}
              {best && <span className="rounded-full bg-vx-accent px-2.5 py-1 text-xs font-semibold text-vx-accent-ink">{t("app.publish.plan.save")}</span>}
            </div>
            <p className="mt-2 text-sm font-bold">{t('app.paywall.publish.variant', { interval: interval(plan.billing_interval) })}</p>
            <p className="mt-1 text-xs text-vx-fg-muted">{t('app.paywall.publish.noCredits')}</p>
            <p className="mt-4 text-[44px] font-black leading-none">{money.format(plan.price_usd_cents / 100)}<span className="text-base font-normal text-vx-fg-muted"> / {interval(plan.billing_interval)}</span></p>
            {best && <p className="mt-2 text-xs text-vx-fg-muted">{t('app.publish.plan.equivalent', { price: money.format(plan.price_usd_cents / 1200) })}</p>}
            <button type="button" aria-pressed={on} className={`${button} mt-5 w-full py-3 ${on ? 'border-vx-accent bg-vx-accent text-vx-accent-ink' : 'hover:border-vx-accent'}`} onClick={() => { setSelectedPlanId(plan.id); setAgreed(false); }}>
              {on ? t("public.subscription.selected") : t('app.publish.plan.choose', { interval: cadence(plan.billing_interval) })}
            </button>
            <ul className="mt-6 space-y-2.5 border-t border-vx-border pt-5 text-[13px] text-vx-fg-body">
              {FEATURES.map((key) => <li key={key} className="flex items-start gap-2">
                <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-[3px] h-3.5 w-3.5 shrink-0 text-vx-accent" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 8.5 3.2 3.2L13 4.5" /></svg>
                <span>{t(key).replace(TICK, '')}</span>
              </li>)}
            </ul>
          </li>;
        })}
      </ul>
      <p className="mt-5 text-xs text-vx-fg-muted">{t("app.publish.plan.billing")}</p>
      {selectedPlan && <>
        <BindingText id="publish" values={{ price: legalMoney.format(selectedPlan.price_usd_cents / 100), interval: intervalName(selectedPlan.billing_interval) }} ><label className="mt-4 flex items-start gap-3 text-sm text-vx-fg-body">
          <input type="checkbox" className="mt-1" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />
          <span lang="en" dir="ltr">Start my Publish Plan at {legalMoney.format(selectedPlan.price_usd_cents / 100)} plus tax every {intervalName(selectedPlan.billing_interval)}. I understand it renews automatically until I cancel.</span>
        </label></BindingText>
        <button type="button" disabled={busy || !agreed} className={`${button} mt-5 border-vx-accent bg-vx-accent text-vx-accent-ink`} onClick={() => start(selectedPlan.id)}>
          {busy ? t("app.publish.plan.opening") : t("app.publish.plan.upgrade")}
        </button>
      </>}
    </section>}

    <p className="text-sm text-vx-fg-muted"><Link href="/app/publish" className="underline">{t("social.connect.back")}</Link></p>
  </div>;
}
