import { dedup, markProcessed } from '../providerCompletion.js';
import { select } from '../../packages/db/supabase-client.js';
import { resendConfig, sendEmail } from '../../packages/adapters/resend.js';

/** Unsent operator emails wait here, in webhook_events: processed_at stays empty until the email is accepted. */
export const ALERT_SOURCE = 'alert:subscription';
const BATCH = 10;

const sha256 = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
  (b) => b.toString(16).padStart(2, '0')).join('');

/** One email per event and reason: the mail service drops a repeat and refuses a changed text under the same key. */
export async function subscriptionAlert({ eventId, subscriptionId, invoiceId, code }, env = process.env) {
  console.error(JSON.stringify({ event: 'subscription.operator_action_required', event_id: eventId,
    subscription_id: subscriptionId, invoice_id: invoiceId, code }));
  const mail = { ...resendConfig(env), from: env.SUBSCRIPTION_ALERT_FROM || env.VIOLATION_EMAIL_FROM };
  const sent = await sendEmail(mail, { to: env.SUBSCRIPTION_ALERT_EMAIL || env.VIOLATION_EMAIL_REPLY_TO,
    subject: 'Veyrnox.ai subscription needs operator action', idempotencyKey: `subscription-${await sha256(`${eventId}:${code}`)}`,
    text: `Subscription: ${subscriptionId}\nInvoice: ${invoiceId || 'none'}\nEvent: ${eventId}\nReason: ${code}\n\nReview the Stripe payment and subscription event log. Do not grant credits manually.`,
  });
  return sent.ok;
}

/**
 * For callers nobody redelivers to: an email that fails now is kept and sent by the sweep below.
 * True once the operator has it or it is safely stored.
 */
export async function raiseSubscriptionAlert(cfg, alert, { send = subscriptionAlert, store = dedup } = {}) {
  if (await send(alert)) return true;
  const { eventId, subscriptionId, invoiceId = null, code } = alert;
  try {
    await store(cfg, ALERT_SOURCE, await sha256(`${eventId}:${code}`), { eventId, subscriptionId, invoiceId, code });
    return true;
  } catch {
    console.error('[subscription-alert] email failed and could not be stored:', eventId);
    return false;
  }
}

/** Worker cron: send what could not be sent before, oldest first. A row stays open until its email is accepted. */
export async function retrySubscriptionAlerts({ env, cfg }, { send = subscriptionAlert, read = select, done = markProcessed } = {}) {
  if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { checked: 0, sent: 0 };
  const rows = await read('webhook_events', { columns: 'external_id,payload',
    filter: `source=eq.${encodeURIComponent(ALERT_SOURCE)}&processed_at=is.null&order=created_at.asc`, limit: BATCH }, cfg);
  let sent = 0;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!(await send(row.payload, env))) continue;
    await done(cfg, ALERT_SOURCE, row.external_id);
    sent += 1;
  }
  return { checked: Array.isArray(rows) ? rows.length : 0, sent };
}
