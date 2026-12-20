import { completeConnection } from '../../../../../../lib/music/soundcloudConnection.js';
import { guarded, jsonBody, refusal, reply, soundcloudContext } from '../../../../../../lib/music/soundcloudRoute.js';

/** POST { code, state } from our own return page. Finishes the sign-in for the same person and session that started it. */
export const POST = guarded('callback', async request => {
  const current = await soundcloudContext(request, 'everything');
  if (current.response) return current.response;
  const body = await jsonBody(request);
  if (body.response) return body.response;
  const { code, state } = body.value;
  if (typeof code !== 'string' || typeof state !== 'string') return reply({ error: 'invalid_body' }, 400);
  const done = await completeConnection({ userId: current.userId, session: current.session, code, state }, current.deps);
  return done.ok ? reply({ connected: true, username: done.username }) : refusal(done.code);
});
