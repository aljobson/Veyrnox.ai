'use client';
import { useState } from 'react';
import { getAccessToken } from '../../../lib/authClient.js';
import { readOwnerProof } from '../../../../lib/ownerProofOverlay.mjs';

// Private opt-in review, never loaded automatically during ordinary Library visits.
export function ValidationReceipts() {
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
  return <section lang="en" className="mx-auto max-w-[1500px] px-4 pt-4 sm:px-8">
    <div className="rounded-2xl border border-vx-border bg-vx-panel p-4 text-sm text-vx-fg-body">
      <button type="button" onClick={refresh} disabled={busy}
        className="min-h-11 rounded-full border border-vx-border px-4 text-vx-accent">
        {busy ? 'Checking costs…' : 'Check private test costs'}
      </button>
      <div role="status">
        {rows === false && <p>Test costs unavailable. Check your admin session.</p>}
        {rows?.length === 0 && <p>No stored private tests.</p>}
        {Array.isArray(rows) && rows.map(row => <p key={row.job} className="mt-3">
          {row.job} · {row.credits} Veyrnox.ai credits · {row.charge
            ? <>{row.charge.billed} supplier credits · {row.charge.minimum} minimum · {row.charge.covered ? 'Meets margin' : 'Below margin'}</>
            : 'Supplier charge unconfirmed'}
        </p>)}
      </div>
    </div>
  </section>;
}
