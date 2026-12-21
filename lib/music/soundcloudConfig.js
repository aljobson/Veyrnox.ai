import { musicRuntimeFlag } from '../musicRuntime.js';
import { soundcloudKey } from './soundcloudTokenCrypto.js';

/** The switch for new work. Off unless it is turned on; seeing the connection and disconnecting never depend on it. */
export const soundcloudPublishEnabled = (env = process.env) => musicRuntimeFlag('soundcloudPublish', env);

/**
 * Everything the server needs to talk to SoundCloud, or null when any part is missing: the app's client id and secret, an
 * https PUBLIC_HOST for the sign-in return address, and the key that encrypts stored tokens.
 */
export function soundcloudConfig(env = process.env) {
  const key = soundcloudKey(env);
  if (!env.SOUNDCLOUD_CLIENT_ID || !env.SOUNDCLOUD_CLIENT_SECRET || !env.PUBLIC_HOST || !key) return null;
  let origin;
  try { const url = new URL(env.PUBLIC_HOST); if (url.protocol !== 'https:') return null; origin = url.origin; } catch { return null; }
  return { clientId: env.SOUNDCLOUD_CLIENT_ID, clientSecret: env.SOUNDCLOUD_CLIENT_SECRET, env: origin, redirectUri: `${origin}/music/soundcloud/callback`, key };
}
