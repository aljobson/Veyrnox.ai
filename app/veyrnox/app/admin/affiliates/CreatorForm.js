'use client';
import { useState } from 'react';
import { adminControl } from '../_components/AdminPanel';
import { useAdminMutation } from '../_components/useAdminMutation';
import { usd } from '../../../_lib/adminCharts.mjs';

const labels = { enroll: 'Add creator', rate: 'Save rate', payment: 'Record payment' };
const field = adminControl + ' w-full min-w-0';
const hundredths = value => Math.round(Number(value) * 100);

export function CreatorForm({ action, creator, offline, cancel, saved }) {
  const mutation = useAdminMutation('/admin/affiliates', saved);
  // An MFA verification or manual refresh can update the creator while this draft is open.
  const [originalRate] = useState(creator?.rate_bps);
  const [rate,setRate] = useState(creator ? originalRate / 100 : '');
  const rateChanged = action === 'rate' && creator.rate_bps !== originalRate;
  const payment = action === 'payment';
  function submit(event) {
    event.preventDefault();
    if (rateChanged) return;
    const form = new FormData(event.currentTarget);
    const body = { action, reason: form.get('reason').trim() };
    if (action === 'enroll') body.email = form.get('email').trim();
    else body.creator = creator.user_id;
    if (payment) {
      body.amount_cents = hundredths(form.get('amount'));
      body.reference = form.get('reference').trim();
    } else {
      body.rate_bps = hundredths(rate);
      if (creator) body.expected_rate = originalRate;
    }
    mutation.save(body);
  }
  return <form onSubmit={submit} className="mt-5 rounded-2xl border border-vx-border bg-vx-panel p-5">
    <h3 className="break-words font-vx text-lg font-bold">{labels[action]}{creator && ' · ' + creator.email}</h3>
    <p className="mt-2 text-sm text-vx-fg-body">{payment
      ? 'Only record a completed transfer. This entry is permanent and does not send money.'
      : 'Rates apply to future purchases by referred customers, including renewals. Existing earnings stay at their original rate.'}
      {action === 'rate' && ' Set the rate to 0% to pause new commissions.'}</p>
    <fieldset disabled={mutation.pending} className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2">
      {action === 'enroll' && <label>Veyrnox.ai account email
        <input className={field} type="email" name="email" required maxLength={320} autoComplete="off" />
      </label>}
      {payment ? <>
        <label>Amount sent in USD · up to {usd(creator.balance_cents)}
          <input className={field} name="amount" type="number" min="0.01" max={creator.balance_cents / 100} step="0.01" required />
        </label>
        <label>Unique transfer reference
          <input className={field} name="reference" required maxLength={100} pattern="[A-Za-z0-9][A-Za-z0-9._\/\-]{2,99}" />
          <span className="text-xs text-vx-fg-muted">3–100 characters. Use letters, digits, dots, dashes, underscores or slashes.</span>
        </label>
      </> : <label>Commission rate (%)
        <input className={field} type="number" min={creator ? 0 : 0.01} max="100" step="0.01" required
          value={rate} onChange={e => setRate(e.target.value)} />
      </label>}
      <label className="sm:col-span-2">Reason for the change
        <input name="reason" className={field} required maxLength={500} placeholder="Leave out bank details and secrets" />
      </label>
      {payment && <label className="flex items-center gap-3 sm:col-span-2">
        <input type="checkbox" required className="size-5" />I already sent this payment to the creator.
      </label>}
      {rateChanged
        ? <p role="alert" className="text-sm text-vx-danger sm:col-span-2">The commission rate changed to {creator.rate_bps / 100}%. Cancel and reopen the form to review it before saving.</p>
        : <p className="text-sm text-vx-fg-muted sm:col-span-2">Verify your authenticator below within five minutes of saving.</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button className={adminControl + ' border-vx-accent text-vx-accent'} disabled={offline || rateChanged || (action === 'rate' && hundredths(rate) === originalRate)}>
          {mutation.pending ? 'Saving…' : labels[action]}
        </button>
        <button type="button" className={adminControl} onClick={cancel}>Cancel</button>
      </div>
    </fieldset>
    {mutation.error && <p className="mt-3 text-vx-danger" role="alert">{mutation.error}</p>}
    {mutation.signIn && <button type="button" className={adminControl} onClick={() => window.dispatchEvent(new CustomEvent('veyrnox:auth-required',{detail:{mode:'sign_in'}}))}>Sign in again</button>}
  </form>;
}
