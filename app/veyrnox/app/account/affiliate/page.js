'use client';
import { useI18n } from '../../../../../components/I18nProvider';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { getStoredUserId, onSessionChange } from '../../../../lib/authClient';
import { gatewayFetch } from '../../../_lib/gateway';
import { AppNav } from '../../../_components/NavBar';
import { Main } from '../../../_components/Main';
import { Icon } from '../../../_components/Icon';
import { AffiliateReport, control } from './AffiliateReport';

const currentAccount = () => getStoredUserId() || '';
const serverAccount = () => null;

function Dashboard() {
  const { t } = useI18n();
  const [request, setRequest] = useState({ view: 'sales', page: 0 });
  const [result, setResult] = useState(null);
  const { view, page } = request;
  const waiting = result?.request !== request;
  const report = result?.report;
  const retry = () => setRequest({ ...request });
  useEffect(() => {
    const controller = new AbortController();
    gatewayFetch('/affiliate?view=' + view + '&page=' + page, { signal: controller.signal, cache: 'no-store' })
      .then(data => {
        if (!controller.signal.aborted) setResult({ request, report: data });
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ request, limited: error.status === 429 });
      });
    return () => controller.abort();
  }, [request, view, page]);

  if (!report && waiting) return <p role="status">{t('app.affiliate.loading')}</p>;
  if (!report) return <div role="alert">
    <p className="mb-4">{result?.limited ? t('app.affiliate.limit') : t('app.affiliate.error')}</p>
    <button type="button" className={control} onClick={retry}>{t('app.account.handle.retry')}</button>
  </div>;
  if (!report.enrolled) return <div className="max-w-lg space-y-3">
    <h2 className="text-lg font-bold">{t('app.affiliate.none')}</h2>
    <p className="text-vx-fg-body">{t('app.affiliate.join')}</p>
    <Link className="inline-block py-2 font-bold text-vx-accent underline" href="/app/account#refer">{t('app.affiliate.credits')}</Link>
  </div>;
  return <AffiliateReport report={report} view={view} page={page} waiting={waiting} navigate={setRequest} refresh={retry} />;
}

export default function AffiliatePage() {
  const { t } = useI18n();
  const account = useSyncExternalStore(onSessionChange, currentAccount, serverAccount);
  return <><AppNav /><Main className="mx-auto max-w-[1120px] px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
    <Link href="/app/account" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-vx-fg-muted hover:text-vx-fg">
      <Icon name="arrowLeft" className="rtl:rotate-180" />{t('label.Account & security')}
    </Link>
    <h1 className="mb-6 wrap-anywhere font-vx text-3xl font-extrabold tracking-tight sm:text-4xl">{t('app.affiliate.title')}</h1>
    {account === null ? <p role="status">{t('app.affiliate.loadingAccount')}</p> : account ? <Dashboard key={account} /> :
      <div>
        <p className="mb-4">{t('app.affiliate.signin')}</p>
        <button type="button" className={control} onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>{t('oauth.signIn')}</button>
      </div>}
  </Main></>;
}
