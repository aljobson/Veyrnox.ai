import { accountReadLimit } from '../../../../../lib/accountReadLimit.js';
import { musicReferencesEnabled, validMusicAuthId } from '../../../../../lib/musicBackend.js';
import { resolveMusicReference } from '../../../../../lib/musicReferenceLinks.js';
import { envConfig } from '../../../../../packages/db/supabase-client.js';
import {
  buildSoundcloudTemplatePreview,
  parseSoundcloudPreviewUrl,
} from '../../../../../lib/soundcloudTemplatePreview.js';

const reply = (body, status = 200) => Response.json(body, {
  status,
  headers: { 'Cache-Control': 'no-store' },
});

const STATUS_BY_ERROR = {
  reference_url_invalid: 400,
  reference_provider_not_supported: 400,
  reference_not_found: 404,
  reference_not_embeddable: 422,
  reference_metadata_invalid: 422,
  reference_upstream_rate_limited: 503,
  reference_upstream_timeout: 504,
  reference_upstream_unavailable: 502,
};

// Read-only: resolves a pasted SoundCloud track for preview. Writes nothing.
export async function GET(request) {
  const authId = request.headers.get('x-veyrnox-auth-id');
  if (!validMusicAuthId(authId)) return reply({ error: 'not_authenticated' }, 401);
  if (!musicReferencesEnabled()) return reply({ error: 'references_not_open' }, 503);

  // Each lookup calls SoundCloud's oEmbed service, so cap it per account before any outbound request.
  const cfg = envConfig();
  const limited = await accountReadLimit(authId, cfg, { error: 'not_authenticated' }, 401);
  if (limited) return limited;

  const url = new URL(request.url).searchParams.get('url') || '';
  const parsed = parseSoundcloudPreviewUrl(url);
  if (!parsed.ok) return reply({ error: parsed.error }, 400);

  const resolved = await resolveMusicReference(parsed);
  if (!resolved.ok) {
    return reply({ error: resolved.error }, STATUS_BY_ERROR[resolved.error] || 400);
  }
  return reply({ preview: buildSoundcloudTemplatePreview(resolved) });
}
