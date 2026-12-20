import { soundcloudPublishEnabled } from '../../../../../../lib/music/soundcloudConfig.js';
import { endConnection } from '../../../../../../lib/music/soundcloudConnection.js';
import { guarded, refusal, reply, soundcloudContext } from '../../../../../../lib/music/soundcloudRoute.js';
import { soundcloudLink } from '../../../../../../packages/adapters/music/soundcloud.js';

// Both answers work while the feature is off, so nobody is left with a connection they cannot see or end.
export const GET = guarded('connection', async request => {
  const current = await soundcloudContext(request, 'account');
  if (current.response) return current.response;
  const row = await current.deps.call('get_soundcloud_connection_status', { p_user_id: current.userId });
  const connected = row?.connected === true;
  return reply({ available: soundcloudPublishEnabled() && Boolean(current.deps.config), connected, needs_reconnect: row?.status === 'reconnect_required', username: connected || row?.status === 'reconnect_required' ? row.username ?? null : null, url: soundcloudLink(row?.permalink_url) });
});

export const DELETE = guarded('disconnect', async request => {
  const current = await soundcloudContext(request, 'account');
  if (current.response) return current.response;
  const ended = await endConnection({ userId: current.userId }, current.deps);
  // `revoked` is false when SoundCloud did not clearly confirm; the page then points to SoundCloud's own settings.
  return ended.ok ? reply({ connected: false, revoked: ended.remote === 'completed' || ended.remote === 'none' }) : refusal(ended.code);
});
