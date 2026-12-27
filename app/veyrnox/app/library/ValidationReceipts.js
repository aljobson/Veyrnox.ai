'use client';
import { useState } from 'react';
import { getAccessToken } from '../../../lib/authClient.js';
import { readOwnerProof } from '../../../../lib/ownerProofOverlay.mjs';

// Private opt-in review, never loaded automatically during ordinary Library visits.
export function ValidationReceipts({ t }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  async function refresh() {
    setBusy(true);
    setRows(null);
    try {
      const token = getAccessToken();
      if (!token) throw new Error();
      const result = await readOwnerProof('/api/v1/owner-proof?review=receipts', token);
      setRows(result.receipts);
    } catch { setRows(false); }
    finally { setBusy(false); }
  }
  return <section className="mx-auto max-w-[1500px] px-4 pt-4 sm:px-8">
    <div className="rounded-2xl border border-vx-border bg-vx-panel p-4 text-sm text-vx-fg-body">
      <button type="button" onClick={refresh} disabled={busy}
        className="min-h-11 rounded-full border border-vx-border px-4 text-vx-accent">
        {busy ? t('app.seedance25.receipt.checking') : t('app.seedance25.receipt.check')}
      </button>
      <div role="status">
        {rows === false && <p>{t('app.seedance25.receipt.error')}</p>}
        {rows?.length === 0 && <p>{t('app.seedance25.receipt.empty')}</p>}
        {Array.isArray(rows) && rows.map(row => <p key={row.job} className="mt-3">
          {row.job} · {t('app.seedance25.receipt.retail', { credits: row.credits })} · {row.charge
            ? <>{t('app.seedance25.receipt.cost', { paid: row.charge.billed, floor: row.charge.minimum })} · {row.charge.covered ? t('app.seedance25.receipt.pass') : t('app.seedance25.receipt.low')}</>
            : t('app.seedance25.receipt.unknown')}
        </p>)}
      </div>
    </div>
  </section>;
}
