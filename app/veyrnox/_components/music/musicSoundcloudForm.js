// Plain rules behind the SoundCloud dialog, kept apart from the page so they can be tested without a browser.
export const SOUNDCLOUD_RETURN_KEY = 'veyrnox-soundcloud-return';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERRORS = {
  paid_plan_required: 'paid', soundcloud_subscription_required: 'plan', soundcloud_quota_exhausted: 'quota', soundcloud_verification_unavailable: 'verify',
  soundcloud_reconnect_required: 'reconnect', soundcloud_not_connected: 'reconnect', soundcloud_publish_in_progress: 'progress', idempotency_conflict: 'progress',
  song_on_hold: 'hold', song_changed: 'changed', not_found: 'changed', soundcloud_file_too_large: 'large', soundcloud_file_unsupported: 'type',
  publication_not_allowed: 'policy', soundcloud_sign_in_expired: 'expired', music_soundcloud_unavailable: 'off', soundcloud_not_configured: 'off',
};
export const soundcloudErrorKey = code => `app.music.soundcloud.error.${ERRORS[code] || 'other'}`;

/** A send whose answer never reached this page. The song may be on SoundCloud, so the page must not say that it failed. */
export const sendUnclear = error => !ERRORS[error?.code] && !(error?.status >= 400 && error.status < 500);

export const splitTags = text => [...new Set(String(text || '').split(',').map(tag => tag.trim().replace(/"/g, '')).filter(Boolean))].slice(0, 10).map(tag => tag.slice(0, 40));

export const publishBody = ({ versionId, title, description, tags, sharing, rights }) => ({
  version_id: versionId, title: title.trim(), description: description.trim(), tags: splitTags(tags), sharing: sharing === 'public' ? 'public' : 'private', rights_confirmed: rights === true,
});

/** SoundCloud's own sign-in page and nothing else: the address comes from our server, but a wrong one must never be opened. */
export function signInUrl(value) {
  try { const url = new URL(value); return url.origin === 'https://secure.soundcloud.com' && url.pathname === '/authorize' ? url.href : null; } catch { return null; }
}

/** SoundCloud's official player. Only for a public song: a private one needs its secret link, which Veyrnox does not keep. */
export function playerUrl(publish) {
  if (publish?.state !== 'published' || publish.sharing !== 'public' || !publish.url) return null;
  return `https://w.soundcloud.com/player/?${new URLSearchParams({ url: publish.url, auto_play: 'false', show_comments: 'false' })}`;
}

/** Where to go after signing in: the song it started from, or the library. */
export const returnPath = songId => (UUID.test(songId || '') ? `/app/music/songs/${songId}` : '/app/music/library');
