'use client';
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

  if (!report && waiting) return <p role="status">Loading your earnings…</p>;
  if (!report) return <div role="alert">
    <p className="mb-4">{result?.limited ? 'Too many requests. Wait a minute and try again.' : 'Your earnings could not be loaded.'}</p>
    <button type="button" className={control} onClick={retry}>Try again</button>
  </div>;
  if (!report.enrolled) return <div className="max-w-lg space-y-3">
    <h2 className="text-lg font-bold">No active partnership on this account</h2>
    <p className="text-vx-fg-body">Sign in with the email you used to join the affiliate program. Your referral credits are separate from affiliate commissions.</p>
    <Link className="inline-block py-2 font-bold text-vx-accent underline" href="/app/account#refer">View referral credits</Link>
  </div>;
  return <AffiliateReport report={report} view={view} page={page} waiting={waiting} navigate={setRequest} refresh={retry} />;
}

export default function AffiliatePage() {
  const account = useSyncExternalStore(onSessionChange, currentAccount, serverAccount);
  return <><AppNav /><Main className="mx-auto max-w-[1120px] px-4 pb-16 pt-6 sm:px-8 sm:pt-10">
    <Link href="/app/account" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm text-vx-fg-muted hover:text-vx-fg">
      <Icon name="arrowLeft" className="rtl:rotate-180" />Account &amp; security
    </Link>
    <h1 className="mb-6 font-vx text-3xl font-extrabold tracking-tight sm:text-4xl">Affiliate dashboard</h1>
    {account === null ? <p role="status">Loading account…</p> : account ? <Dashboard key={account} /> :
      <div>
        <p className="mb-4">Sign in to view your sales, commissions and payments.</p>
        <button type="button" className={control} onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required'))}>Sign in</button>
      </div>}
  </Main></>;
}
