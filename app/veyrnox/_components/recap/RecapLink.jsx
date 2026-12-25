'use client';
import Link from 'next/link';
import { useI18n } from '../../../../components/I18nProvider';
import { Icon } from '../Icon';

/** The way in, on Your wins. The page draws it only when the server says this account may open the recap. */
export function RecapLink() {
    const { t } = useI18n();
    return <Link href="/app/account/recap" className="flex min-h-14 items-center gap-3 rounded-2xl border border-vx-border bg-gradient-to-r from-vx-hue-iris/25 to-vx-hue-rose/25 p-5 font-bold hover:border-vx-accent">
        <Icon name="sparkle" size={24} /><span>{t('recap.open')}</span><Icon name="arrowRight" size={16} className="ms-auto rtl:-scale-x-100" />
    </Link>;
}
