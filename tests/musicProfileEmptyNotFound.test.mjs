import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { GET as publicProfile } from '../app/api/music/profiles/[handle]/route.js';
import { musicExploreHandler } from '../lib/musicExplore.js';
import { publicMusicProfileHasContent } from '../lib/musicActors.js';

// UAT 2026-12-21 C-8: after a creator unpublished everything, /api/music/profiles/<handle> still answered 200 with an
// empty profile carrying creator_id. A profile with nothing published now answers exactly like an unknown handle.
const AUTH = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';
const ALBUM_ID = '33333333-3333-4333-8333-333333333333';
const PUB_ID = '44444444-4444-4444-8444-444444444444';
const SLUG = 'a'.repeat(24);
const ALBUM_SLUG = 'b'.repeat(24);
const profile = { handle: 'creator', display_name: 'Creator', creator_id: ACTOR };
const track = { slug: SLUG, title: 'Harbour Lights', published_at: '2026-12-01T00:00:00Z', commercial_status: 'personal', creator_id: ACTOR };
const album = { id: ALBUM_ID, slug: ALBUM_SLUG, album_type: 'ep', handle: 'creator', creator_id: ACTOR, title: 'Harbour',
    description: '', published_at: '2026-12-01T00:00:00Z', tracks: [{ publication_id: PUB_ID, slug: SLUG, title: 'Harbour Lights', position: 1 }] };

const original = { ...process.env };
const originalFetch = globalThis.fetch;
afterEach(() => {
    for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
    Object.assign(process.env, original); globalThis.fetch = originalFetch;
});
function on({ albums = false } = {}) {
    process.env.MUSIC_RUNTIME_FLAGS = JSON.stringify({ ui: true, schema: true, library: true, distribution: true, publication: true,
        blocks: true, ...(albums ? { playlists: true, albums: true } : {}) });
    process.env.SUPABASE_URL = 'https://example.invalid'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
}
// The anonymous route talks to PostgREST through fetch; answer each RPC by name.
function database(answers) {
    const calls = [];
    globalThis.fetch = async (url) => {
        const name = decodeURIComponent(String(url).split('/rpc/')[1] || '');
        calls.push(name);
        const value = answers[name];
        if (value instanceof Error) return new Response('{}', { status: 500 });
        return Response.json(value ?? null);
    };
    return calls;
}
const anonymous = async () => publicProfile(new Request('https://example.invalid/api/music/profiles/creator'), { params: Promise.resolve({ handle: 'creator' }) });
const viewer = (answers) => {
    const calls = [];
    const rpcCall = async (name) => { calls.push(name); if (name === 'consume_account_read_request') return { ok: true }; return answers[name] ?? null; };
    const handler = musicExploreHandler({ kind: 'profile', rpcCall });
    return { calls, read: () => handler(new Request('https://example.invalid/api/v1/music/explore/creators/creator', { headers: { 'x-veyrnox-auth-id': AUTH } }),
        { params: Promise.resolve({ handle: 'creator' }) }) };
};

test('the rule: a profile is public only while it has a published song or album', () => {
    assert.equal(publicMusicProfileHasContent([], []), false);
    assert.equal(publicMusicProfileHasContent(undefined, null), false);
    assert.equal(publicMusicProfileHasContent([track], []), true);
    assert.equal(publicMusicProfileHasContent([], [album]), true);
});

test('anonymous: an emptied profile is a 404 with no creator id, like an unknown handle', async () => {
    on();
    const calls = database({ music_read_public_profile: { ok: true, profile, tracks: [] } });
    const response = await anonymous();
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const text = await response.text();
    assert.deepEqual(JSON.parse(text), { error: 'not_found' });
    assert.doesNotMatch(text, new RegExp(ACTOR));
    assert.deepEqual(calls, ['music_read_public_profile'], 'no social read for an empty profile');
    database({ music_read_public_profile: { ok: false, code: 'NOT_FOUND' } });
    assert.deepEqual(await (await anonymous()).json(), { error: 'not_found' }, 'same answer as an unknown handle');
});

test('anonymous: a profile with a published song or album still loads', async () => {
    on();
    database({ music_read_public_profile: { ok: true, profile, tracks: [track] } });
    const withSong = await anonymous();
    assert.equal(withSong.status, 200);
    assert.equal((await withSong.json()).tracks[0].slug, SLUG);
    on({ albums: true });
    database({ music_read_public_profile: { ok: true, profile, tracks: [] }, music_list_profile_albums: { ok: true, albums: [album] } });
    const withAlbum = await anonymous();
    assert.equal(withAlbum.status, 200);
    assert.equal((await withAlbum.json()).albums[0].slug, ALBUM_SLUG);
});

test('anonymous: an album lookup failure on a songless profile is temporary, not a false 404', async () => {
    on({ albums: true });
    database({ music_read_public_profile: { ok: true, profile, tracks: [] }, music_list_profile_albums: new Error('down') });
    const response = await anonymous();
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), new RegExp(ACTOR));
});

test('signed-in mirror applies the same rule', async () => {
    on();
    const empty = viewer({ music_read_public_profile_for_viewer: { ok: true, profile, tracks: [] } });
    const response = await empty.read();
    assert.equal(response.status, 404);
    const text = await response.text();
    assert.deepEqual(JSON.parse(text), { error: 'not_found' });
    assert.doesNotMatch(text, new RegExp(ACTOR));
    assert.equal(empty.calls.includes('music_social_summary'), false);
    const full = viewer({ music_read_public_profile_for_viewer: { ok: true, profile, tracks: [track] } });
    assert.equal((await full.read()).status, 200);
    on({ albums: true });
    const failed = viewer({ music_read_public_profile_for_viewer: { ok: true, profile, tracks: [] }, music_list_profile_albums_for_viewer: null });
    assert.equal((await failed.read()).status, 503);
});
