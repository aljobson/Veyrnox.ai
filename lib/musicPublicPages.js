// Server reads for the public music pages (app/veyrnox/music): the page title and
// a real 404 for a track that is not published. The client components still load
// the full track and profile from /api/music/public and /api/music/profiles.
import { rpc } from '../packages/db/supabase-client.js';
import { publicMusicProfileHasContent } from './musicActors.js';
import { publicMusicAlbum } from './musicAlbums.js';

const TRACK_PATH = /^(?:\/veyrnox)?\/music\/tracks\/([^/]+)\/?$/;
export const TRACK_SLUG_RE = /^[a-f0-9]{24}$/; // app/api/music/public/[slug]/route.js
export const CREATOR_HANDLE_RE = /^[a-z][a-z0-9_]{2,29}$/; // app/api/music/profiles/[handle]/route.js
const LOOKUP_TIMEOUT_MS = 2000;

/**
 * The published track for a slug, or null when there is none.
 * Throws when the read fails, so a caller can tell "missing" from "unknown".
 */
export async function readPublishedTrack(slug, cfg, call = rpc) {
    if (!TRACK_SLUG_RE.test(String(slug || ''))) return null;
    const result = await call('music_resolve_publication', { p_slug: slug }, { ...cfg, timeoutMs: LOOKUP_TIMEOUT_MS });
    return result?.ok && result.track ? result.track : null;
}

/**
 * The public creator profile for a handle, or null. Throws when the read fails.
 * A profile with no published song or album is null, exactly like an unknown handle, by the same rule as
 * /api/music/profiles/<handle> (UAT 2026-12-21 C-8): its name never reaches a title or og data. `albums` is
 * musicAlbumsEnabled(); when albums are on and their read fails, the answer is unknown, so this throws.
 */
export async function readPublicProfile(handle, cfg, call = rpc, { albums = false } = {}) {
    if (!CREATOR_HANDLE_RE.test(String(handle || ''))) return null;
    const options = { ...cfg, timeoutMs: LOOKUP_TIMEOUT_MS };
    const result = await call('music_read_public_profile', { p_handle: handle }, options);
    if (!result?.ok || !result.profile) return null;
    if (publicMusicProfileHasContent(result.tracks, [])) return result.profile;
    if (!albums) return null;
    const list = await call('music_list_profile_albums', { p_handle: handle }, options);
    if (!list?.ok) throw new Error('profile_albums_unavailable');
    return publicMusicProfileHasContent([], (list.albums || []).map((value) => publicMusicAlbum(value)).filter(Boolean)) ? result.profile : null;
}

/**
 * True when a /music/tracks/<slug> address surely names no published track, so
 * middleware.js answers a real 404 instead of the streamed "not found" page.
 * Not remembered: an unpublished track must disappear at once. Any doubt (no
 * configuration, a failed read) lets the page decide as before.
 */
export async function isUnpublishedTrackPage(pathname, cfg, call = rpc) {
    const match = TRACK_PATH.exec(String(pathname || ''));
    if (!match) return false;
    let slug;
    try { slug = decodeURIComponent(match[1]); } catch { return true; }
    if (!TRACK_SLUG_RE.test(slug)) return true;
    if (!cfg?.supabaseUrl || !cfg?.serviceRoleKey) return false;
    try {
        return (await readPublishedTrack(slug, cfg, call)) === null;
    } catch {
        return false;
    }
}

/** "Title — Creator" for a published track; null when nothing is known. */
export function trackPageTitle(track) {
    const title = String(track?.title || '').trim();
    if (!title) return null;
    const by = String(track.display_name || '').trim() || (track.handle ? `@${track.handle}` : '');
    return by ? `${title} — ${by}` : title;
}

/** The creator's display name, or @handle. */
export function creatorPageTitle(profile) {
    const name = String(profile?.display_name || '').trim();
    if (name) return name;
    return profile?.handle ? `@${profile.handle}` : null;
}
