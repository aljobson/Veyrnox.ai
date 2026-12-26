import { trendDrafts } from '../../../../../../lib/trendDrafts.js';

// Same verified identity boundary as /api/v1/templates/:id/prompt.
// Returning editable text never submits a generation or charges credits.
export async function GET(request, { params }) {
  const headers = { 'Cache-Control': 'private, no-store' };
  if (!request.headers.get('x-veyrnox-auth-id')) {
    return Response.json({ error: 'not_authenticated' }, { status: 401, headers });
  }
  const { id } = await params;
  if (!Object.hasOwn(trendDrafts, id)) {
    return Response.json({ error: 'trend_not_found' }, { status: 404, headers });
  }
  return Response.json({ prompt: trendDrafts[id] }, { headers });
}
