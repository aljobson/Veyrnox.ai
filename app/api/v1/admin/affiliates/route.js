import { adminGate, UUID_RE } from '../../../../../lib/adminGate.js';
import { panelGateResponse, panelRead, panelReply, panelWindow, panelWrite, panelWriteInput } from '../../../../../lib/adminPanelApi.js';

export async function GET(req) {
  const g = await adminGate(req);
  if (g.response) return panelGateResponse(g);
  const url = new URL(req.url);
  const query = url.searchParams;
  const creator = query.get('creator');
  const history = query.get('history') ?? 'sales';
  const page = query.get('page') ?? '0';
  if ((creator !== null && !UUID_RE.test(creator)) || !['sales','payments'].includes(history)
    || !/^(0|[1-9]\d{0,5})$/.test(page) || (!creator && (query.has('page') || query.has('history')))
    || [...query.keys()].some(k => query.getAll(k).length > 1)) return panelReply({ error: 'filters_invalid' }, 400);
  for (const key of ['creator','history','page']) query.delete(key);
  const args = panelWindow({ url: url.href }, true);
  if (!args) return panelReply({ error: 'filters_invalid' }, 400);
  const dashboard = await panelRead(g, 'admin_affiliate_dashboard', {
    ...args, p_creator: creator, p_page: Number(page), p_history: history === 'payments' ? 'payouts' : 'sales',
  }, 'affiliates', { history });
  // The web release can precede approval of the database migration.
  if (!creator && dashboard.status === 503) {
    return panelRead(g, 'admin_referrals_summary', args, 'affiliates');
  }
  return dashboard;
}

const fields = {
  enroll: ['email','rate_bps'],
  rate: ['creator','rate_bps','expected_rate'],
  payment: ['creator','amount_cents','reference'],
};
const rate = n => Number.isInteger(n) && n >= 0 && n <= 10000;

export async function POST(req) {
  const g = await adminGate(req);
  if (g.response) return panelGateResponse(g);
  const input = await panelWriteInput(req);
  if (input.response) return input.response;
  const { body, trusted } = input;
  const { action, email, creator, rate_bps, expected_rate, amount_cents, reference } = body;
  if (typeof action !== 'string' || !Object.hasOwn(fields, action)
    || Object.keys(body).some(key => !['action','reason',...fields[action]].includes(key))
    || (action !== 'enroll' && (typeof creator !== 'string' || !UUID_RE.test(creator)))
    || (action === 'enroll' && (typeof email !== 'string' || email.length > 320 || !/^[^\s@]+@[^\s@]+$/.test(email) || !rate(rate_bps) || !rate_bps))
    || (action === 'rate' && (!rate(rate_bps) || !rate(expected_rate) || expected_rate === rate_bps))
    || (action === 'payment' && (!Number.isSafeInteger(amount_cents) || amount_cents < 1 || typeof reference !== 'string'
      || !/^[A-Za-z0-9][A-Za-z0-9._/-]{2,99}$/.test(reference)))) return panelReply({ error:'input_invalid' },400);
  return panelWrite(g,'admin_affiliate_change',{
    p_action: action === 'payment' ? 'payout' : action, p_email: email ?? null, p_creator: creator ?? null, p_rate_bps: rate_bps ?? null,
    p_expected_rate: expected_rate ?? null, p_amount_cents: amount_cents ?? null, p_reference: reference ?? null, ...trusted,
  }, 'affiliates.write');
}
