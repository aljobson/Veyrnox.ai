'use client';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { FOCUS_RING } from './OfferHeader';

// The consent box is pinned legal markup, so its amber keyboard focus comes from here.
const CONSENT_FOCUS = ['[&_input:focus-visible]:outline', '[&_input:focus-visible]:outline-2', '[&_input:focus-visible]:outline-offset-2', '[&_input:focus-visible]:outline-[#FFD184]'].join(' ');
const FOCUS_CLEARANCE = 12;

/**
 * Scroll delta needed to lift a focused element clear of the standalone sticky review bar.
 * @param {{ top: number, bottom: number }} targetRect
 * @param {{ top: number, height: number }} barRect
 * @param {number} [clearance]
 */
export function scrollAboveBar(targetRect, barRect, clearance = FOCUS_CLEARANCE) {
  if (!targetRect || !barRect || barRect.height <= 0) return 0;
  const limit = barRect.top - clearance;
  if (targetRect.bottom <= limit) return 0;
  return Math.min(targetRect.bottom - limit, Math.max(0, targetRect.top - clearance));
}

// The renewal summary beside the plan cards (PAYWALL-6PILLAR-WEB-01). It only repeats the chosen row: name, live
// price and period, the server's monthly grant and how unused credits end. Selecting a card never charges; the
// one button here is disabled until the bound consent below it is ticked.

/**
 * @param {{ plan: null | { billing_interval: string }, planName?: string, price?: string, interval?: string, grant?: string,
 *           trialDays?: number, ctaDisabled: boolean, onCheckout: () => void, footer?: any, children?: any }} props
 */
export function OfferSummary({ plan, planName, price, interval, grant, trialDays = 0, ctaDisabled, onCheckout, footer, children }) {
  const { t } = useI18n();
  const summary = useRef(null);
  const [slot, setSlot] = useState(undefined);
  const [below, setBelow] = useState(false);
  useEffect(() => {
    if (!summary.current || typeof IntersectionObserver === 'undefined') return;
    const panel = summary.current.closest('dialog');
    const target = panel ? panel.querySelector('[data-review-slot]')
      : summary.current.closest('#credit-subscriptions')?.querySelector('[data-credits-review]');
    if (!target) {
      setSlot(null);
      return;
    }
    // Reserve real layout space. At large text the review action stays in flow.
    const measure = () => setSlot(parseFloat(getComputedStyle(panel ?? summary.current).fontSize) >= 22 ? null : target);
    const resize = new ResizeObserver(measure);
    resize.observe(summary.current);
    measure();
    const observer = new IntersectionObserver(([entry]) => {
      setBelow(!entry.isIntersecting && entry.boundingClientRect.top > 0);
    });
    observer.observe(summary.current);
    return () => { resize.disconnect(); observer.disconnect(); };
  }, []);
  const hasPlan = Boolean(plan);
  const hasTrial = Number.isSafeInteger(trialDays) && trialDays > 0;
  useEffect(() => {
    if (!slot || !below || !hasPlan || slot.closest?.('dialog')) return;
    const root = document.documentElement;
    const previous = root.style.scrollPaddingBottom;
    const syncPadding = () => {
      const height = Math.ceil(slot.getBoundingClientRect().height);
      root.style.scrollPaddingBottom = height > 0 ? `${height + FOCUS_CLEARANCE}px` : previous;
    };
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(syncPadding) : null;
    resize?.observe(slot);
    syncPadding();
    const reveal = (event) => {
      const el = event.target;
      if (typeof el?.getBoundingClientRect !== 'function' || slot.contains(el)) return;
      const barRect = slot.getBoundingClientRect();
      if (barRect.height <= 0 || barRect.top >= window.innerHeight) return;
      const shift = scrollAboveBar(el.getBoundingClientRect(), barRect);
      if (shift > 0) window.scrollBy({ top: shift, behavior: 'instant' });
    };
    document.addEventListener('focusin', reveal);
    return () => {
      resize?.disconnect();
      document.removeEventListener('focusin', reveal);
      root.style.scrollPaddingBottom = previous;
    };
  }, [slot, below, hasPlan]);
  function review() {
    summary.current.scrollIntoView({ block: 'center' });
    summary.current.querySelector('input[type="checkbox"]')?.focus({ preventScroll: true });
  }
  const bar = <div className="flex flex-wrap items-center justify-between gap-2 bg-[#101113] p-3 pb-[calc(12px+env(safe-area-inset-bottom))] lg:hidden">
            <span>{planName} · {price} / {interval}</span>
            <button type="button" onClick={review} className={`min-h-12 rounded-full bg-[#FFD184] px-4 font-bold text-[#101113] ${FOCUS_RING}`}>
              {t('app.b90.review')}
            </button>
          </div>;
  return (
    <aside ref={summary} data-offer-summary aria-label={t('app.paywall.summary.title')}
      className="rounded-[18px] border-2 border-[#85898F] bg-[#1B1D20] p-4 text-[#FAFAFA] lg:sticky lg:top-6">
      <h3 className="text-sm font-semibold text-[#FFD184]">{t('app.paywall.summary.title')}</h3>
      {plan ? (
        <>
          {slot === null ? bar : slot && below && createPortal(bar, slot)}
          <p className="mt-2 text-xl font-black">{planName}</p>
          <p className="mt-1 font-vx-mono text-2xl">{price} / {interval}</p>
          {hasTrial && (
            <p data-paywall-trial-line className="mt-1 text-sm font-semibold text-[#FFD184]">
              {t('app.paywall.trust.trialLine', { days: trialDays })}
            </p>
          )}
          {grant && <p className="mt-2 text-[#C9CBD1]">{grant}</p>}
          <p className="mt-3 text-sm text-[#C9CBD1]">
            {plan.billing_interval === 'year' ? t('app.paywall.summary.annual') : t('app.paywall.summary.monthly')}{' '}
            {t('app.paywall.summary.noRollover')}
          </p>
          <div className={`mt-4 ${CONSENT_FOCUS}`}>{children}</div>
          <p data-paywall-trust-lock className="mt-4 flex items-center justify-center gap-1.5 text-xs text-[#C9CBD1]">
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-3.5 w-3.5 shrink-0 text-[#FFD184]">
              <rect x="3" y="7" width="10" height="7" rx="1.5" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
            </svg>
            <span>{t('app.paywall.trust.secure')}</span>
          </p>
          {hasTrial ? (
            <button type="button"
              className={`vx-press mt-2 min-h-[52px] w-full rounded-full bg-[#FFD184] px-5 py-3 font-bold text-[#101113] disabled:opacity-50 ${FOCUS_RING}`}
              disabled={ctaDisabled} onClick={onCheckout}>
              {t('app.credits.subscription.checkoutTrial', { days: trialDays })}
            </button>
          ) : (
            <button type="button"
              className={`vx-press mt-2 min-h-[52px] w-full rounded-full bg-[#FFD184] px-5 py-3 font-bold text-[#101113] disabled:opacity-50 ${FOCUS_RING}`}
              disabled={ctaDisabled} onClick={onCheckout}>
              {t('app.credits.subscription.checkout')}
            </button>
          )}
          {hasTrial ? (
            <p data-paywall-trust-renews className="mt-2 text-center text-xs text-[#C9CBD1]">
              {t('app.paywall.trust.renewsTrial', { days: trialDays, price, interval })}
            </p>
          ) : (
            <p data-paywall-trust-renews className="mt-2 text-center text-xs text-[#C9CBD1]">
              {t('app.paywall.trust.renews')}
            </p>
          )}
          {footer && <div data-paywall-trust-links className="mt-2">{footer}</div>}
        </>
      ) : (
        <p role="status" className="mt-2 text-[#C9CBD1]">{t('app.paywall.summary.choose')}</p>
      )}
    </aside>
  );
}
