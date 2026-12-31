'use client';
import { useI18n } from '../../../../../components/I18nProvider';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { IconRow } from '../../../_components/Icon';
import { gatewayFetch } from '../../../_lib/gateway';

// The account controls remount on a change of user. Discovery needs no financial data.
export function AffiliateEntry() {
  const { t } = useI18n();
  const [enrolled, setEnrolled] = useState(false);
  useEffect(() => {
    let current = true;
    gatewayFetch('/affiliate?view=membership', { promptOnAuth: false })
      .then(data => { if (current) setEnrolled(data?.enrolled === true); })
      .catch(() => {});
    return () => { current = false; };
  }, []);
  return enrolled ? <IconRow as={Link} href="/app/account/affiliate" icon="treeStructure">{t('app.affiliate.title')}</IconRow> : null;
}
