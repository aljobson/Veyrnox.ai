import { adminGate, UUID_RE } from '../../../../../lib/adminGate.js';
import { panelGateResponse, panelRead, panelReply } from '../../../../../lib/adminPanelApi.js';

const KEYS = ['filter', 'before_at', 'before_id'];
const FILTERS = ['all', 'active', 'paid', 'frozen'];
const AT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|\+00:00)$/;
const PAGE = 25;

function readQuery(req) {
  const params = new URL(req.url).searchParams;
  for (const key of params.keys()) if (!KEYS.includes(key) || params.getAll(key).length !== 1) return null;
  const filter = params.get('filter') ?? 'all', at = params.get('before_at'), id = params.get('before_id');
  if (!FILTERS.includes(filter) || (at === null) !== (id === null)) return null;
  if (at !== null && (!AT_RE.test(at) || Number.isNaN(Date.parse(at)) || !UUID_RE.test(id))) return null;
  return { p_filter: filter, p_before: at === null ? null : { created_at: at, id }, p_limit: PAGE };
}

/** GET /api/v1/admin/customers: accounts, newest first, one page at a time, for an owner (ADR-0414). */
export async function GET(req) {
  const g = await adminGate(req);
  if (g.response) return panelGateResponse(g);
  const args = readQuery(req);
  return args ? panelRead(g, 'admin_customers_list', args, 'users.list') : panelReply({ error: 'filters_invalid' }, 400);
}
