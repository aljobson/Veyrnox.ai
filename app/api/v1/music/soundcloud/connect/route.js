import { startConnection } from '../../../../../../lib/music/soundcloudConnection.js';
import { guarded, jsonBody, refusal, reply, soundcloudContext } from '../../../../../../lib/music/soundcloudRoute.js';
import { isUuid } from '../../../../../../lib/validate.js';

/** POST { workspace_id, purpose } answers { authorizeUrl }, the SoundCloud page to open. `replace` is the person's explicit yes to switching accounts. */
export const POST = guarded('connect', async request => {
  const current = await soundcloudContext(request, 'everything');
  if (current.response) return current.response;
  const body = await jsonBody(request);
  if (body.response) return body.response;
  const { workspace_id: workspaceId, purpose = 'connect' } = body.value;
  if (!isUuid(workspaceId || '') || !['connect', 'replace'].includes(purpose)) return reply({ error: 'invalid_body' }, 400);
  const started = await startConnection({ userId: current.userId, workspaceId: workspaceId.toLowerCase(), session: current.session, purpose }, current.deps);
  return started.ok ? reply({ authorizeUrl: started.authorizeUrl }) : refusal(started.code);
});
