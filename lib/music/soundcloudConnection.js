import * as soundcloud from '../../packages/adapters/music/soundcloud.js';
import { bytea, open, seal, SOUNDCLOUD_KEY_VERSION, toHex, tokenBinding, verifierBinding } from './soundcloudTokenCrypto.js';

// Connecting, keeping and ending a SoundCloud connection. The database decides every race (who may start, finish or replace);
// this file encrypts, calls SoundCloud and hands the result over. `deps.call(name, args)` runs one database function.
const CHANNEL = 'web';
const LEASE_SECONDS = 120;
const REFRESH_WITHIN_MS = 120_000;

const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const refuse = code => ({ ok: false, code });
const STATE = /^[A-Za-z0-9_-]{43}\.([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Starts a sign-in. The secret half stays on the server, encrypted; the browser gets only the SoundCloud address. */
export async function startConnection({ userId, workspaceId, session, purpose }, { call, config }) {
  const state = `${base64url(crypto.getRandomValues(new Uint8Array(32)))}.${workspaceId}`;
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(64)));
  const digest = await sha256(state);
  const started = await call('create_soundcloud_oauth_attempt', {
    p_user_id: userId, p_workspace_id: workspaceId, p_initiating_session_generation: session, p_client_channel: CHANNEL, p_purpose: purpose,
    p_redirect_uri: config.redirectUri, p_state_digest: bytea(digest),
    p_pkce_verifier_enc: await seal(verifier, verifierBinding({ env: config.env, workspaceId, userId, session, channel: CHANNEL, stateHex: toHex(digest) }), config.key),
    p_ttl_seconds: 600,
  });
  if (!started?.ok) return refuse(started?.code);
  return { ok: true, authorizeUrl: soundcloud.authorizeUrl({ clientId: config.clientId, redirectUri: config.redirectUri, state, challenge: base64url(await sha256(verifier)) }) };
}

/** Tells SoundCloud to end an old grant, then records whether that is certain. Never throws: the local change already stands. */
async function endRemoteGrant(revocationId, readToken, { call, sc = soundcloud }) {
  let outcome = 'completed';
  try { await sc.disconnect(await readToken()); } catch (error) { if (error?.status !== 401) outcome = 'ambiguous'; }
  try { await call('resolve_soundcloud_subject_revocation', { p_revocation_id: revocationId, p_outcome: outcome }); } catch { outcome = 'ambiguous'; }
  return outcome;
}

const openHandoff = (handoff, kind, config) => open(handoff[`${kind}_token_enc_hex`], tokenBinding({
  env: config.env, workspaceId: handoff.workspace_id, userId: handoff.user_id, subject: handoff.soundcloud_subject,
  generation: handoff.connection_generation, revision: handoff.token_revision ?? handoff.expected_token_revision, kind,
}), config.key);

async function sealPair(grant, parts, config) {
  return {
    p_access_token_enc: await seal(grant.accessToken, tokenBinding({ ...parts, env: config.env, kind: 'access' }), config.key),
    p_refresh_token_enc: await seal(grant.refreshToken, tokenBinding({ ...parts, env: config.env, kind: 'refresh' }), config.key),
    p_key_version: SOUNDCLOUD_KEY_VERSION, p_token_expires_at: grant.expiresAt,
  };
}

/** Finishes a sign-in. Any failure after SoundCloud gave a token ends that token again. */
export async function completeConnection({ userId, session, code, state }, deps) {
  const { call, config, sc = soundcloud } = deps;
  const workspaceId = STATE.exec(state || '')?.[1]?.toLowerCase();
  if (!workspaceId || typeof code !== 'string' || !code || code.length > 2048) return refuse('INVALID_ARGUMENT');
  const digest = await sha256(state);
  const attempt = await call('consume_soundcloud_oauth_attempt', {
    p_user_id: userId, p_workspace_id: workspaceId, p_initiating_session_generation: session, p_client_channel: CHANNEL,
    p_redirect_uri: config.redirectUri, p_state_digest: bytea(digest),
  });
  if (!attempt?.ok) return refuse(attempt?.code);

  let grant = null;
  let subject = null;
  const giveUp = async failure => {
    try {
      const cleaned = await call('cleanup_failed_soundcloud_callback', { p_user_id: userId, p_state_digest: bytea(digest), p_raw_soundcloud_subject: subject, p_has_transient_token: Boolean(grant), p_lease_seconds: LEASE_SECONDS });
      if (grant && cleaned?.should_revoke_remote) await endRemoteGrant(cleaned.revocation_id, async () => grant.accessToken, deps);
    } catch (error) { console.error('[soundcloud] sign-in cleanup failed:', error?.code || error?.message); }
    return refuse(failure);
  };
  try {
    const verifier = await open(attempt.pkce_verifier_enc_hex, verifierBinding({ env: config.env, workspaceId, userId, session, channel: CHANNEL, stateHex: toHex(digest) }), config.key);
    grant = await sc.exchangeCode({ code, verifier, redirectUri: config.redirectUri }, config);
    const me = await sc.readMe(grant.accessToken);
    subject = me.subject;
    if (!me.products.some(id => config.products.includes(id))) return await giveUp('SOUNDCLOUD_SUBSCRIPTION_REQUIRED');
    const committed = await call('commit_soundcloud_callback', {
      p_user_id: userId, p_workspace_id: workspaceId, p_initiating_session_generation: session, p_client_channel: CHANNEL, p_purpose: attempt.purpose,
      p_state_digest: bytea(digest), p_raw_soundcloud_subject: subject, p_soundcloud_username: me.username,
      p_soundcloud_permalink_url: me.permalinkUrl, p_soundcloud_avatar_url: me.avatarUrl,
      ...await sealPair(grant, { workspaceId, userId, subject, generation: Number(attempt.expected_connection_generation) + 1, revision: 1 }, config),
      p_has_old_remote_token: true, p_revocation_lease_seconds: LEASE_SECONDS,
    });
    if (!committed?.ok) return await giveUp(committed?.code);
    const old = committed.replaced_revocation_handoff;
    if (old?.revocation_id) await endRemoteGrant(old.revocation_id, () => openHandoff(old, 'access', config), deps);
    return { ok: true, username: me.username };
  } catch (error) {
    console.error('[soundcloud] sign-in failed:', error?.code || error?.name);
    return giveUp(error?.name === 'SoundcloudError' ? 'SOUNDCLOUD_VERIFICATION_UNAVAILABLE' : 'SOUNDCLOUD_CONNECT_FAILED');
  }
}

/** Ends the connection here first, always. SoundCloud is told afterwards when the keys to do so are available. */
export async function endConnection({ userId }, deps) {
  const ended = await deps.call('disconnect_soundcloud_connection', { p_user_id: userId, p_has_remote_token: Boolean(deps.config), p_lease_seconds: LEASE_SECONDS });
  if (!ended?.ok) return refuse(ended?.code);
  const handoff = ended.revocation_handoff;
  if (!handoff?.revocation_id) return { ok: true, remote: deps.config ? 'none' : 'unknown' };
  if (!deps.config) return { ok: true, remote: 'unknown' };
  return { ok: true, remote: await endRemoteGrant(handoff.revocation_id, () => openHandoff(handoff, 'access', deps.config), deps) };
}

async function refreshConnection({ userId }, { call, config, sc = soundcloud }) {
  const claim = await call('claim_soundcloud_refresh_attempt', { p_user_id: userId, p_lease_seconds: 60 });
  if (!claim?.ok) return refuse(claim?.code);
  const ids = { p_user_id: userId, p_attempt_id: claim.attempt_id, p_raw_soundcloud_subject: claim.soundcloud_subject, p_connection_generation: claim.connection_generation, p_expected_token_revision: claim.expected_token_revision };
  try {
    const grant = await sc.refreshTokens(await openHandoff({ ...claim, user_id: userId }, 'refresh', config), config);
    const saved = await call('commit_soundcloud_refresh_attempt', { ...ids, ...await sealPair(grant, { workspaceId: claim.workspace_id, userId, subject: claim.soundcloud_subject, generation: claim.connection_generation, revision: Number(claim.expected_token_revision) + 1 }, config) });
    return saved?.ok ? { ok: true } : refuse(saved?.code);
  } catch (error) {
    // SoundCloud's refresh token works once. After an unclear answer it may be spent, so the person reconnects; it is never tried again.
    console.error('[soundcloud] refresh failed:', error?.code || error?.name);
    await call('fail_soundcloud_refresh_attempt', ids);
    return refuse('SOUNDCLOUD_RECONNECT_REQUIRED');
  }
}

/** A usable access token for one purpose, refreshed first when it is about to end. The token must not leave the server. */
export async function accessFor({ userId, purpose, publishId = null, attemptId = null }, deps) {
  const args = { p_user_id: userId, p_purpose: purpose, p_publish_id: publishId, p_submission_attempt_id: attemptId };
  let handoff = await deps.call('get_soundcloud_access_token_handoff', args);
  if (!handoff?.ok) return refuse(handoff?.code);
  if (Date.parse(handoff.token_expires_at) - Date.now() < REFRESH_WITHIN_MS) {
    const refreshed = await refreshConnection({ userId }, deps);
    if (!refreshed.ok) return refreshed;
    handoff = await deps.call('get_soundcloud_access_token_handoff', args);
    if (!handoff?.ok) return refuse(handoff?.code);
  }
  return { ok: true, handoff, accessToken: await openHandoff({ ...handoff, user_id: userId }, 'access', deps.config) };
}

/** Is this still the same SoundCloud account, on a plan that may publish? Asked again before every upload. */
export async function verifyAccount({ userId }, deps) {
  const { call, config, sc = soundcloud } = deps;
  const access = await accessFor({ userId, purpose: 'eligibility_check' }, deps);
  if (!access.ok) return access;
  let me;
  try { me = await sc.readMe(access.accessToken); } catch (error) {
    if (error?.status !== 401) return refuse('SOUNDCLOUD_VERIFICATION_UNAVAILABLE');
    await call('mark_soundcloud_reconnect_required_on_401', { p_user_id: userId, p_raw_soundcloud_subject: access.handoff.soundcloud_subject, p_connection_generation: access.handoff.connection_generation, p_token_revision: access.handoff.token_revision });
    return refuse('SOUNDCLOUD_RECONNECT_REQUIRED');
  }
  if (me.subject !== access.handoff.soundcloud_subject) return refuse('SOUNDCLOUD_RECONNECT_REQUIRED');
  if (!me.products.some(id => config.products.includes(id))) return refuse('SOUNDCLOUD_SUBSCRIPTION_REQUIRED');
  return { ok: true, me, handoff: access.handoff };
}
