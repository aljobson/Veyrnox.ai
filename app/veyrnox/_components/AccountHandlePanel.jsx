'use client';
import { useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { HANDLE_SURFACES } from '../../../lib/accountHandle.js';
import { useAccountHandle } from '../_lib/useAccountHandle';
import { IconTile } from './Icon';

const button = 'min-h-11 rounded-full border border-vx-border px-4 text-sm font-bold disabled:opacity-50';
// Keeps "@name" in one piece inside a right-to-left sentence.
const isolated = handle => `\u2068@${handle}\u2069`;

// The account's handle and where it is allowed to appear. Shows nothing until handles open.
export function AccountHandlePanel() {
  const { t } = useI18n();
  const { snapshot, error, reload, claim, revoke } = useAccountHandle();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const readFailed = !snapshot && ['handle_unavailable', 'rate_limited'].includes(error);
  if (!readFailed && (!snapshot || snapshot.state === 'not_open')) return null;

  async function run(action, done, failed) {
    setBusy(true); setNotice(null);
    try { await action(); if (done) setNotice({ key: done }); }
    catch (reason) { setNotice({ key: reason?.code === 'rate_limited' ? 'handle.error.rate' : failed, failed: true }); }
    finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-vx-border p-5" aria-labelledby="handle-heading">
    <h2 id="handle-heading" className="mb-2 flex items-center gap-3 font-bold"><IconTile name="at" />{t('handle.title')}</h2>
    {readFailed ? <div role="alert" className="text-sm">
      <p className="mb-3">{t('app.account.handle.loadFailed')}</p>
      <button type="button" disabled={busy} onClick={() => run(reload)} className={button}>{t('app.account.handle.retry')}</button>
    </div> : <>
      <p className="text-sm text-vx-fg-muted mb-4">{t(snapshot.state === 'paused' ? 'app.account.handle.paused' : 'app.account.handle.intro')}</p>
      {snapshot.handle ? <p className="break-all text-lg font-bold"><bdi dir="ltr">@{snapshot.handle}</bdi></p> : <>
        <p className="text-sm">{t('app.account.handle.none')}</p>
        {snapshot.state === 'active' ? <button type="button" disabled={busy} onClick={() => run(claim, null, 'handle.error.create')} className={`${button} mt-3`}>{t(busy ? 'handle.creating' : 'handle.create')}</button> : null}
      </>}
      <ul className="mt-4 divide-y divide-vx-border text-sm">{HANDLE_SURFACES.map(surface => {
        const { consented, profile_handle: current } = snapshot.surfaces[surface];
        return <li key={surface} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="font-bold">{t(`handle.place.${surface}`)}</p>
            <p className="text-vx-fg-muted">{t(consented ? 'app.account.handle.allowed' : 'app.account.handle.notAllowed')}</p>
            {current ? <p className="break-words text-vx-fg-muted">{t('app.account.handle.current', { handle: isolated(current) })}</p> : null}
          </div>
          {consented ? <button type="button" disabled={busy} aria-label={`${t('handle.withdraw')}: ${t(`handle.place.${surface}`)}`}
            onClick={() => run(() => revoke(surface), 'handle.withdrawn', 'handle.withdrawFailed')} className={button}>{t('handle.withdraw')}</button> : null}
        </li>;
      })}</ul>
    </>}
    {notice ? <p role={notice.failed ? 'alert' : 'status'} className={`mt-3 text-sm ${notice.failed ? 'text-vx-danger' : ''}`}>{t(notice.key)}</p> : null}
  </section>;
}
