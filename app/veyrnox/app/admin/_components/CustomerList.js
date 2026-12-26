'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch } from '../../../_lib/gateway';
import { number } from '../../../_lib/adminCharts.mjs';
import { Chip } from '../../../_components/Chip';
import { adminControl, adminError } from './AdminPanel';

const FILTERS = [['all', 'Everyone'], ['active', 'Active in 30 days'], ['paid', 'Paid'], ['frozen', 'Frozen']];
const EMPTY = { all: 'No accounts yet.', active: 'Nobody created anything in the last 30 days.', paid: 'Nobody has paid yet.', frozen: 'No account is frozen.' };
// Asking again cannot change these, so they are a note, not an error with a retry.
const REFUSED = { permission_denied: 'Only an owner can browse every account. Search for one above.', not_admin: 'The customer list is for administrators.' };
const day = iso => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'Never');

/** Customers, newest first. Choosing one opens the account below the search box. A role without users.list still has the search. */
export function CustomerList({ onOpen }) {
  const [filter, setFilter] = useState('all');
  const [rows, setRows] = useState(null), [next, setNext] = useState(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState(null);
  const sequence = useRef(0);
  const load = useCallback(async (cursor = null) => {
    const version = ++sequence.current;
    setLoading(true); setError(null);
    const params = new URLSearchParams({ filter, ...(cursor ? { before_at: cursor.created_at, before_id: cursor.id } : {}) });
    try {
      const page = await gatewayFetch(`/admin/customers?${params}`);
      if (version !== sequence.current) return;
      setRows(previous => (cursor ? [...(previous || []), ...page.customers] : page.customers));
      setNext(page.next);
    } catch (failure) {
      if (version !== sequence.current) return;
      setError({ failure, cursor });
      if ([401, 403].includes(failure?.status)) { setRows(null); setNext(null); }
    } finally { if (version === sequence.current) setLoading(false); }
  }, [filter]);
  useEffect(() => {
    let active = true;
    const requests = sequence;
    Promise.resolve().then(() => { if (active) load(); });
    return () => { active = false; requests.current++; };
  }, [load]);

  const show = id => {
    if (id === filter) return;
    setRows(null); setNext(null); setFilter(id);
  };

  const refused = REFUSED[error?.failure.code];
  if (refused) return <p className="mt-10 text-sm text-vx-fg-muted">{refused}</p>;
  return <section aria-labelledby="customers-title" className="mt-10">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="customers-title" className="font-vx text-xl font-bold">All customers</h2>
      <div role="group" aria-label="Show" className="flex flex-wrap gap-2">{FILTERS.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => show(id)}
        className={`min-h-11 rounded-xl border px-4 text-sm focus-visible:outline-2 focus-visible:outline-vx-accent ${filter === id ? 'border-vx-accent text-vx-accent' : 'border-vx-border text-vx-fg'}`}>{label}</button>)}</div>
    </div>
    <p role="status" className="sr-only">{loading ? 'Loading customers…' : rows && `${rows.length} customers shown.`}</p>
    {error && <p role="alert" className="mt-4 text-vx-danger">{error.failure.code === 'mfa_required' ? 'Verify your authenticator above, then retry.' : adminError(error.failure)} <button type="button" onClick={() => load(error.cursor)} className="underline">Retry</button></p>}
    {!rows && loading && <div aria-hidden="true" className="mt-4 h-72 rounded-2xl border border-vx-border bg-vx-panel" />}
    {rows && rows.length === 0 && <p className="mt-4 rounded-2xl border border-vx-border bg-vx-panel p-5 text-sm text-vx-fg-muted">{EMPTY[filter]}</p>}
    {rows && rows.length > 0 && <div className={`mt-4 overflow-x-auto rounded-2xl border border-vx-border bg-vx-panel ${loading ? 'opacity-60' : ''}`} tabIndex={0} role="region" aria-label="Customers">
      <table className="w-full min-w-180 text-left text-sm">
        <thead><tr className="text-vx-fg-muted">{['Customer', 'Joined', 'Last created', 'Creations', 'Credits'].map((label, i) => <th key={label} scope="col" className={`px-5 py-3 font-semibold ${i > 2 ? 'text-right' : ''}`}>{label}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.id} className="border-t border-vx-border">
          <td className="px-5 py-1"><div className="flex flex-wrap items-center gap-x-3 pb-1"><button type="button" onClick={() => onOpen(row.id)} className="inline-flex min-h-11 items-center text-left font-semibold text-vx-fg underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-vx-accent">{row.email || row.id}</button>
            <span className="flex gap-2">{row.frozen_at && <Chip tone="danger">Frozen</Chip>}{row.paid && <Chip tone="accent">Paid</Chip>}{!row.confirmed && <Chip>Email not confirmed</Chip>}</span></div></td>
          <td className="whitespace-nowrap px-5 py-1 text-vx-fg-body">{day(row.created_at)}</td>
          <td className="whitespace-nowrap px-5 py-1 text-vx-fg-body">{day(row.last_active_at)}</td>
          <td className="px-5 py-1 text-right tabular-nums text-vx-fg-body">{number(row.generations)}</td>
          <td className="px-5 py-1 text-right font-semibold tabular-nums text-vx-money">{number(row.balance)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    {next && <button type="button" onClick={() => load(next)} disabled={loading} className={`${adminControl} mt-4`}>{loading ? 'Loading…' : 'Show more customers'}</button>}
  </section>;
}
