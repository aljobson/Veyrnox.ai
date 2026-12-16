'use client';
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
  return (
    <aside data-offer-summary aria-label={t('app.paywall.summary.title')}
      className="rounded-[18px] border-2 border-[#85898F] bg-[#1B1D20] p-4 text-[#FAFAFA] lg:sticky lg:top-6">
      <h3 className="font-vx-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#FFD184]">{t('app.paywall.summary.title')}</h3>
      {plan ? (
        <>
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
