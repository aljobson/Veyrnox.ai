import { adminGate } from '../../../../../lib/adminGate.js';
import { panelGateResponse, panelRead, panelReply, panelWindow } from '../../../../../lib/adminPanelApi.js';

const WINDOWS = [7, 30, 90];

/** GET /api/v1/admin/overview?days=7|30|90: platform and customer figures for the admin home (ADR-0414). */
export async function GET(req) {
  const g = await adminGate(req);
  if (g.response) return panelGateResponse(g);
  const args = panelWindow(req);
  if (!args || !WINDOWS.includes(args.p_days)) return panelReply({ error: 'filters_invalid' }, 400);
  return panelRead(g, 'admin_platform_overview', args, 'payments');
}
