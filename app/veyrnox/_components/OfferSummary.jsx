'use client';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { FOCUS_RING } from './OfferHeader';

// The consent box is pinned legal markup, so its amber keyboard focus comes from here.
const CONSENT_FOCUS = ['[&_input:focus-visible]:outline', '[&_input:focus-visible]:outline-2', '[&_input:focus-visible]:outline-offset-2', '[&_input:focus-visible]:outline-[#FFD184]'].join(' ');

// The renewal summary beside the plan cards (PAYWALL-6PILLAR-WEB-01). It only repeats the chosen row: name, live
// price and period, the server's monthly grant and how unused credits end. Selecting a card never charges; the
// one button here is disabled until the bound consent below it is ticked.

/**
 * @param {{ plan: null | { billing_interval: string }, planName?: string, price?: string, interval?: string, grant?: string,
 *           ctaDisabled: boolean, onCheckout: () => void, children?: any }} props
 */
export function OfferSummary({ plan, planName, price, interval, grant, ctaDisabled, onCheckout, children }) {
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
          {grant && <p className="mt-2 text-[#C9CBD1]">{grant}</p>}
          <p className="mt-3 text-sm text-[#C9CBD1]">
            {plan.billing_interval === 'year' ? t('app.paywall.summary.annual') : t('app.paywall.summary.monthly')}{' '}
            {t('app.paywall.summary.noRollover')}
          </p>
          <div className={`mt-4 ${CONSENT_FOCUS}`}>{children}</div>
          <button type="button"
            className={`vx-press mt-4 min-h-[52px] w-full rounded-full bg-[#FFD184] px-5 py-3 font-bold text-[#101113] disabled:opacity-50 ${FOCUS_RING}`}
            disabled={ctaDisabled} onClick={onCheckout}>
            {t('app.credits.subscription.checkout')}
          </button>
        </>
      ) : (
        <p role="status" className="mt-2 text-[#C9CBD1]">{t('app.paywall.summary.choose')}</p>
      )}
    </aside>
  );
}
