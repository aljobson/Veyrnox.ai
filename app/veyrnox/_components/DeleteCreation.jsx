'use client';
import { useState } from 'react';
import { useI18n } from '../../../components/I18nProvider';
import { gatewayFetch } from '../_lib/gateway';
import { deleteCreation, deleteErrorKey } from '../_lib/deleteCreation.mjs';
import { ConfirmDialog } from './ConfirmDialog';

/** Delete for one finished creation (ADR-0116): asks first, and says why when the server refuses. */
export function DeleteCreation({ row, onDeleted, bare = false }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (row.state !== 'succeeded' || row.held || !(row.has_asset || row.asset_url)) return null;

  async function remove() {
    setAsking(false);
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteCreation(gatewayFetch, row.job_id);
      onDeleted(row.job_id);
    } catch (reason) {
      console.error('[library] delete failed:', reason?.code || reason?.status || 'unknown');
      setError(deleteErrorKey(reason));
      setBusy(false);
    }
  }

  return (
    <div className={bare ? '' : 'mx-4 mb-3'}>
      <button type="button" data-testid="library-delete" disabled={busy} aria-busy={busy} onClick={() => setAsking(true)}
        aria-label={`${t('app.library.delete.action')} ${row.name || row.prompt || row.job_id.slice(0, 8)}`}
        className={bare
          ? 'flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-start text-sm font-semibold text-vx-danger hover:bg-vx-danger/10 disabled:opacity-50'
          : 'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-vx-danger/40 px-4 text-xs font-extrabold text-vx-danger hover:border-vx-danger disabled:opacity-50'}>
        <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5" /></svg>
        {t('app.library.delete.action')}
      </button>
      {error ? <p role="alert" className="mt-2 text-xs text-vx-danger">{t(error)}</p> : null}
      {asking ? <ConfirmDialog tone="danger" title={t('app.library.delete.title')} body={`${t('app.library.delete.body')} ${t('app.library.delete.edits')}`}
        confirmLabel={t('app.library.delete.action')} onCancel={() => setAsking(false)} onConfirm={remove} /> : null}
    </div>
  );
}
