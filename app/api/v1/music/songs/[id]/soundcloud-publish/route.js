import { parsePublish, publicPublish, publishSong } from '../../../../../../../lib/music/soundcloudPublish.js';
import { guarded, jsonBody, publishDeps, refusal, reply, songWorkspace, soundcloudContext } from '../../../../../../../lib/music/soundcloudRoute.js';
import { isUuid } from '../../../../../../../lib/validate.js';

/** Earlier publishes of this song, newest first. Available while the feature is off. */
export const GET = guarded('publish status', async (request, { params }) => {
  const { id } = await params;
  if (!isUuid(id || '')) return reply({ error: 'song_id_invalid' }, 400);
  const current = await soundcloudContext(request, 'account');
  if (current.response) return current.response;
  const workspaceId = await songWorkspace({ userId: current.userId, songId: id, cfg: current.cfg });
  if (!workspaceId) return reply({ error: 'not_found' }, 404);
  const read = () => current.deps.call('get_soundcloud_publish_status', { p_user_id: current.userId, p_song_id: id });
  let rows = await read();
  // An upload whose server stopped half way has no one left to report it: its time limit turns it into "unknown", never a resend.
  if (rows?.some(row => row.state === 'submitting' && Date.now() - Date.parse(row.updated_at) > 600_000)) {
    await current.deps.call('recover_abandoned_soundcloud_publishes', { p_limit: 50 });
    rows = await read();
  }
  return reply({ workspace_id: workspaceId, publishes: (rows || []).map(publicPublish) });
});

export const POST = guarded('publish', async (request, { params }) => {
  const { id } = await params;
  if (!isUuid(id || '')) return reply({ error: 'song_id_invalid' }, 400);
  const current = await soundcloudContext(request, 'everything');
  if (current.response) return current.response;
  const body = await jsonBody(request);
  if (body.response) return body.response;
  const input = parsePublish(body.value);
  if (!input.ok) return reply({ error: input.error }, 400);
  const workspaceId = await songWorkspace({ userId: current.userId, songId: id, cfg: current.cfg });
  if (!workspaceId) return reply({ error: 'not_found' }, 404);
  const result = await publishSong({ userId: current.userId, workspaceId, songId: id, input }, publishDeps(current));
  return result.ok ? reply({ publish: { id: result.publishId, state: result.state, sharing: input.sharing, url: result.permalinkUrl ?? null } }, 201) : refusal(result.code);
});
