'use client';
import { useI18n } from '../../../components/I18nProvider';

/**
 * The price, printed once as a receipt line (ADR-0380 phase 5). Presentation only: `price` is the text the caller
 * already shows for the press; null means it is not known yet.
 * @param {{ item: string, price: string | null, moved?: boolean, refund?: boolean, assistantTarget?: string }} props
 */
export function CreateReceipt({ item, price, moved = false, refund = true, assistantTarget }) {
  const { t } = useI18n();
  return (
    <div className="vx-paper-shadow">
      <div data-testid="create-receipt" data-assistant-target={assistantTarget} tabIndex={assistantTarget ? -1 : undefined} className="vx-paper scroll-mt-24 px-5 py-6 font-vx-mono text-sm">
        <dl>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <dt className="min-w-0 break-words text-vx-fg">{item}</dt>
            <dd key={price} className={`ms-auto text-2xl font-bold text-vx-money vx-num${moved ? ' vx-tick' : ''}`}>{price ?? '—'}</dd>
          </div>
        </dl>
        {refund && <>
          <div className="vx-perf my-3" aria-hidden="true" />
          <p className="font-vx text-vx-fg-muted">{t('app.create.receipt.refund')}</p>
        </>}
      </div>
    </div>
  );
}
