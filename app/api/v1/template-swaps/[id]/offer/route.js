/**
 * GET /api/v1/template-swaps/:id/offer: the price this signed-in account pays for one swap template (ADR-0351 amendment 24).
 *
 * The public answer (/api/catalog?template_swap=) has one price for everyone. An account named in the `templateSwapRoute` runtime
 * setting may be charged on another row, so its template page asks here. `{ offer: null }` means "use the public offer": every
 * other account gets that with no database or storage read. The charge is still decided and checked by POST /api/v1/generations.
 * Never names the supplier, the private row or the setting.
 * Errors: 401 not_authenticated, 404 template_swap_not_found, 503 offer_unavailable.
 */
import { NextResponse } from 'next/server';
import { envConfig } from '../../../../../../packages/db/supabase-client.js';
import { capabilityFor } from '../../../../../../lib/modelCapabilities.js';
import { checkTemplateSwapVideoSource } from '../../../../../../lib/templateSwapClipGeneration.js';
import { loadTemplateSwapClip, loadTemplateSwapDispatch } from '../../../../../../lib/templateSwapClipGate.js';
import { templateSwapPilot } from '../../../../../../lib/templateSwapPilot.js';

const answer = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(req, { params }) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId) return answer({ error: 'not_authenticated' }, 401);
    if (!templateSwapPilot(authId)) return answer({ offer: null });
    const { id } = await params;
    const cfg = envConfig();
    const clip = await loadTemplateSwapClip(id, cfg);
    if (!clip) return answer({ error: 'template_swap_not_found' }, 404);
    const dispatch = await loadTemplateSwapDispatch(clip.modelRow, cfg, { authId });
    if (!dispatch.ok) return answer({ error: 'offer_unavailable' }, 503);
    // The row's own record may refuse a clip the public offer takes, for example one over 5.00 s.
    if (!checkTemplateSwapVideoSource(id, clip.source, capabilityFor(dispatch.row.provider_endpoint)).ok) return answer({ error: 'template_swap_not_found' }, 404);
    return answer({ offer: { ...clip.template, credits: dispatch.row.credits_5s } });
}
