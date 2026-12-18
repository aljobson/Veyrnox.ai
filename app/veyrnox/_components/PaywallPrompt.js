'use client';
import { useI18n } from '../../../components/I18nProvider';

import Link from 'next/link';
import { Modal } from './Modal';
import { Button } from './Button';
import { TopUpPacks } from './TopUpPacks';
export function PaywallOffer({ reason, subscriptionsOpen = true, onClose }) {
  const { t } = useI18n();
  const planOnly = reason === 'planRequired';
  const title = planOnly ? t('app.b90.pro') : t('app.b90.short');
  const body = planOnly ? t('app.paywall.generation.body') : t('app.credits.paywall.emptyBody');
  return (
    <Modal onCancel={onClose} aria-labelledby="paywall-title" className="items-center justify-center p-4">
      <div className="max-h-full w-full max-w-[1040px] overflow-y-auto rounded-2xl border border-vx-border bg-vx-panel p-6 sm:p-8">
        <h2 id="paywall-title" className="vx-display text-[28px]">{title}</h2>
        <p className="mt-2 text-vx-fg-body">{body}</p>

        {subscriptionsOpen && (
          <Link href="/app/credits#credit-subscriptions" onClick={onClose} className="mt-4 inline-flex min-h-12 items-center rounded-full border border-vx-accent px-4 py-2 text-sm font-bold text-vx-accent hover:bg-vx-accent/[0.08]">
            {t("app.credits.paywall.subscriptions")}
          </Link>
        )}
        {!planOnly && <TopUpPacks signedIn />}
        <div className="mt-5">
          <Button variant="ghost" onClick={onClose}>{t("app.credits.paywall.later")}</Button>
        </div>
      </div>
    </Modal>
  );
}
