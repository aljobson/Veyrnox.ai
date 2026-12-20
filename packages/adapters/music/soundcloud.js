import { fetchWithTimeout } from '../../../lib/fetchWithTimeout.js';

// The only SoundCloud calls Veyrnox makes: sign-in, token refresh, "who am I", one track upload and disconnect. Every address
// is fixed here, and a redirect answer is refused, so a token can never be sent to another host. There is no general proxy.
const AUTHORIZE = 'https://secure.soundcloud.com/authorize';
const TOKEN = 'https://secure.soundcloud.com/oauth/token';
const ME = 'https://api.soundcloud.com/me';
const TRACKS = 'https://api.soundcloud.com/tracks';
const DISCONNECT = 'https://api.soundcloud.com/disconnect';
const MAX_JSON = 256 * 1024;
const UPLOAD_MS = 120_000;

/** `status` is SoundCloud's answer, or 0 when there was none. `code` is ours and safe to log; no provider text is kept. */
export class SoundcloudError extends Error {
  constructor(code, status = 0) { super(code); this.name = 'SoundcloudError'; this.code = code; this.status = status; }
}

async function call(url, init, { timeoutMs = 10_000, request = fetchWithTimeout } = {}) {
  let response;
  try { response = await request(url, { ...init, redirect: 'manual' }, timeoutMs, MAX_JSON); } catch { throw new SoundcloudError('soundcloud_unreachable'); }
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) throw new SoundcloudError('soundcloud_redirect_refused', response.status || 302);
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new SoundcloudError(body?.error === 'invalid_grant' ? 'soundcloud_invalid_grant' : 'soundcloud_refused', response.status);
  return body;
}

const bearer = token => ({ Authorization: `OAuth ${token}`, Accept: 'application/json; charset=utf-8' });

export function authorizeUrl({ clientId, redirectUri, state, challenge }) {
  const url = new URL(AUTHORIZE);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state }).toString();
  return url.href;
}

async function tokens(fields, cfg, options) {
  const body = await call(TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json; charset=utf-8' },
    body: new URLSearchParams({ ...fields, client_id: cfg.clientId, client_secret: cfg.clientSecret }).toString(),
  }, options);
  const text = value => typeof value === 'string' && value.length > 0 && value.length <= 4096;
  if (!text(body?.access_token) || !text(body.refresh_token) || !Number.isFinite(body.expires_in) || body.expires_in < 60 || body.expires_in > 31_536_000) throw new SoundcloudError('soundcloud_grant_unexpected', 200);
  return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresAt: new Date(Date.now() + body.expires_in * 1000).toISOString() };
}

export const exchangeCode = ({ code, verifier, redirectUri }, cfg, options) => tokens({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri }, cfg, options);
export const refreshTokens = (refreshToken, cfg, options) => tokens({ grant_type: 'refresh_token', refresh_token: refreshToken }, cfg, options);

const link = (value, hosts) => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.port && hosts.some(host => url.hostname === host || url.hostname.endsWith(`.${host}`)) && url.href.length <= 512 ? url.href : null; } catch { return null; }
};
export const soundcloudLink = value => link(value, ['soundcloud.com']);

/** The account behind a token. `subject` is SoundCloud's fixed number for it, never the name, which can change. */
export async function readMe(accessToken, options) {
  const me = await call(ME, { method: 'GET', headers: bearer(accessToken) }, options);
  const id = String(me?.urn ?? me?.id ?? '').replace(/^soundcloud:users:/, '');
  const username = typeof me?.username === 'string' ? me.username.trim().slice(0, 255) : '';
  if (!/^\d{1,32}$/.test(id) || !username) throw new SoundcloudError('soundcloud_profile_unexpected', 200);
  const left = me.quota?.unlimited_upload_quota === true ? Infinity : me.quota?.upload_seconds_left ?? me.upload_seconds_left;
  return {
    subject: `soundcloud:users:${id}`, username,
    permalinkUrl: soundcloudLink(me.permalink_url), avatarUrl: link(me.avatar_url, ['sndcdn.com', 'soundcloud.com']),
    products: (Array.isArray(me.subscriptions) ? me.subscriptions : []).map(row => row?.product?.id).filter(value => typeof value === 'string' || typeof value === 'number').map(String),
    uploadSecondsLeft: left === Infinity || Number.isFinite(left) ? left : null,
  };
}

/** Sends one track, once. It is never repeated here: after an unclear answer the track may already exist. */
export async function uploadTrack({ accessToken, audio, mimeType, fileName, title, description, tags, sharing }, options) {
  const form = new FormData();
  form.set('track[title]', title);
  form.set('track[sharing]', sharing);
  if (description) form.set('track[description]', description);
  if (tags) form.set('track[tag_list]', tags);
  form.set('track[asset_data]', new Blob([audio], { type: mimeType }), fileName);
  const track = await call(TRACKS, { method: 'POST', headers: bearer(accessToken), body: form }, { timeoutMs: UPLOAD_MS, ...options });
  const id = String(track?.urn ?? track?.id ?? '').replace(/^soundcloud:tracks:/, '');
  if (!/^\d{1,32}$/.test(id)) throw new SoundcloudError('soundcloud_track_unexpected', 200);
  return { trackId: id, permalinkUrl: soundcloudLink(track.permalink_url) };
}

export const disconnect = (accessToken, options) => call(DISCONNECT, { method: 'POST', headers: bearer(accessToken) }, options);
