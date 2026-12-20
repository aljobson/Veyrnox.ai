import { musicRuntimeFlag } from '../musicRuntime.js';
import { soundcloudKey } from './soundcloudTokenCrypto.js';

/** The switch for new work. Off unless it is turned on; seeing the connection and disconnecting never depend on it. */
export const soundcloudPublishEnabled = (env = process.env) => musicRuntimeFlag('soundcloudPublish', env);

/**
 * Everything the server needs to talk to SoundCloud, or null when any part is missing. The list of SoundCloud plans that may
 * publish has no default: until the owner supplies the product ids SoundCloud confirmed, nobody can connect.
 */
export function soundcloudConfig(env = process.env) {
  const key = soundcloudKey(env);
  const products = (env.SOUNDCLOUD_CREATOR_PRODUCT_IDS || '').split(',').map(value => value.trim()).filter(Boolean);
  if (!env.SOUNDCLOUD_CLIENT_ID || !env.SOUNDCLOUD_CLIENT_SECRET || !env.PUBLIC_HOST || !key || !products.length) return null;
  let origin;
  try { const url = new URL(env.PUBLIC_HOST); if (url.protocol !== 'https:') return null; origin = url.origin; } catch { return null; }
  return { clientId: env.SOUNDCLOUD_CLIENT_ID, clientSecret: env.SOUNDCLOUD_CLIENT_SECRET, env: origin, redirectUri: `${origin}/music/soundcloud/callback`, key, products };
}
