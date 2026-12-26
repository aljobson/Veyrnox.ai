import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { musicBlocksDatabase } from './test-support/music-blocks-bootstrap.ts';

const DATABASE_URL = process.env.DATABASE_URL;
const NOT_FOUND = { ok: false, code: 'NOT_FOUND' };
const FROZEN = { ok: false, code: 'ACCOUNT_FROZEN' };

describe('Music and a Frozen account (0642)', { skip: !DATABASE_URL && 'DATABASE_URL not set', concurrency: false }, () => {
    let db, isolated, admin, listener;
    const value = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    const call = (fn, args = []) => value(`SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')})`, args);
    const hex = () => randomUUID().replaceAll('-', '');

    async function signup() {
        const auth = randomUUID();
        await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
        const user = await value('SELECT id FROM public.users WHERE auth_id=$1', [auth]);
        const claimed = await call('claim_own_generated_handle', [auth]);
        assert.equal(claimed.ok, true, JSON.stringify(claimed));
        const consent = await call('grant_handle_public_consent', [auth, 'music_creator', claimed.handle]);
        assert.equal(consent.ok, true, JSON.stringify(consent));
        return { auth, user, handle: claimed.handle };
    }
    async function song(u) {
        const id = randomUUID(), version = randomUUID(), key = randomUUID();
        assert.equal((await call('music_reserve_mixdown', [u.auth, id, version, randomUUID(), randomUUID(), key,
            'Freeze test pop', 1920044, 'a'.repeat(64), 10, '[]', false, false])).ok, true);
        assert.equal((await call('music_commit_mixdown', [u.auth, key, version, 1920044, 'a'.repeat(64), 10])).ok, true);
        return { song: id, version, job: await value('SELECT job_id FROM public.music_song_versions WHERE id=$1', [version]) };
    }
    const publish = (u, track, key = randomUUID()) => call('music_publish_song',
        [u.auth, track.song, track.version, u.handle, 'Creator', true, false, 'test-freeze', key]);
    const share = (u, track, hash, key = randomUUID()) => call('music_create_share_link',
        [u.auth, track.song, track.version, hash, key]);
    const patchAlbum = (u, album, revision, action, publications = null) => value(
        'SELECT public.music_patch_album($1,$2,$3,$4,NULL,NULL,NULL,NULL,$5::uuid[],$6)',
        [u.auth, album, revision, action, publications, randomUUID()]);

    const rename = (u, album, revision) => value(
        "SELECT public.music_patch_album($1,$2,$3,'update','Renamed','single','',NULL,NULL,$4)",
        [u.auth, album, revision, randomUUID()]);

    // One creator with a published, shared, ranked song on a published album, and an unpublished one.
    async function creator() {
        const u = await signup(), track = await song(u), spare = await song(u);
        const publishKey = randomUUID(), shareKey = randomUUID(), hash = hex() + hex();
        const published = await publish(u, track, publishKey);
        assert.equal(published.ok, true, JSON.stringify(published));
        const slug = published.publication.slug;
        assert.equal((await share(u, track, hash, shareKey)).ok, true);
        assert.equal((await call('music_set_publication_ranking', [u.auth, track.song, true])).ok, true);
        const publication = await value('SELECT id FROM public.music_publications WHERE slug=$1', [slug]);
        const album = randomUUID(), draft = randomUUID();
        for (const id of [album, draft]) {
            assert.equal((await call('music_create_album', [u.auth, id, 'Album', 'single', '', null, randomUUID()])).ok, true);
        }
        const revisions = {};
        for (const id of [album, draft]) revisions[id] = (await patchAlbum(u, id, 0, 'replace', [publication])).album.revision;
        const live = await patchAlbum(u, album, revisions[album], 'publish');
        assert.equal(live.ok, true, JSON.stringify(live));
        return { u, track, spare, slug, hash, publishKey, shareKey, publication, album: live.album.slug,
            liveId: album, liveRevision: live.album.revision, draft, draftRevision: revisions[draft] };
    }

    // Every way someone other than the owner can reach the song.
    async function visibility(c) {
        const has = (result) => JSON.stringify(result).includes(c.slug);
        const rails = await call('music_public_rails', [c.slug]);
        return {
            track: (await call('music_resolve_publication', [c.slug])).ok,
            audio: (await call('music_resolve_publication_asset', [c.slug])).ok,
            profile: (await call('music_read_public_profile', [c.u.handle])).ok,
            share: (await call('music_resolve_share_link', [c.hash])).ok,
            sharedAudio: (await call('music_resolve_shared_asset', [c.hash])).ok,
            rails: rails.ok,
            comments: (await call('music_comments_read', [c.slug, null, null])).ok,
            viewerComments: (await call('music_comments_read_for_viewer', [c.slug, listener.auth, null])).ok,
            album: (await call('music_read_public_album', [c.album])).ok,
            profileAlbums: (await call('music_list_profile_albums', [c.u.handle])).albums.length === 1,
            discover: JSON.stringify(await call('music_discover_albums_for_viewer', [listener.auth])).includes(c.album),
            bestOf: has(await call('music_best_of_playlists')),
        };
    }
    const all = (state) => (seen) => assert.deepEqual(seen, Object.fromEntries(Object.keys(seen).map((k) => [k, state])));
    const shown = all(true), hidden = all(false);

    const freeze = (u, reason) => db.query('SELECT public.freeze_account($1,$2,NULL,0,0)', [u.user, reason]);
    const unfreeze = async (u) => assert.equal((await call('unfreeze_account', [u.user, 'test', 'reviewed'])).ok, true);
    const escalate = async (u, track) => assert.equal(
        (await call('record_csam_escalation', [admin.auth, u.user, track.job, 'test', randomUUID()])).ok, true);
    const takedown = async (u, track) => {
        const result = await call('record_content_violation', [admin.auth, u.user, track.job, 'takedown', 'test', randomUUID()]);
        assert.equal(result.ok, true, JSON.stringify(result));
        return result;
    };

    async function assertCannotPublish(c) {
        assert.deepEqual(await publish(c.u, c.spare), FROZEN);
        assert.deepEqual(await publish(c.u, c.track), FROZEN);
        assert.deepEqual(await share(c.u, c.spare, hex() + hex()), FROZEN);
        assert.deepEqual(await patchAlbum(c.u, c.draft, c.draftRevision, 'publish'), FROZEN);
        // A published album cannot be changed either; an unpublished one still can.
        assert.deepEqual(await rename(c.u, c.liveId, c.liveRevision), FROZEN);
        assert.deepEqual(await patchAlbum(c.u, c.liveId, c.liveRevision, 'replace', [c.publication]), FROZEN);
        const renamed = await rename(c.u, c.draft, c.draftRevision);
        assert.equal(renamed.ok, true, JSON.stringify(renamed));
    }

    before(async () => {
        isolated = await musicBlocksDatabase(DATABASE_URL);
        const pg = (await import('pg')).default;
        db = new pg.Client({ connectionString: isolated.connectionString });
        await db.connect();
        admin = await signup();
        await db.query('UPDATE public.users SET is_admin=true WHERE id=$1', [admin.user]);
        await db.query("INSERT INTO public.admin_roles(user_id,role) VALUES($1,'owner')", [admin.user]);
        listener = await signup();
    });
    after(async () => {
        try { if (db) await db.end(); }
        finally { if (isolated) await isolated.cleanup(); }
    });

    it('a Freeze over a payment keeps public songs up and refuses new ones', async () => {
        const c = await creator();
        shown(await visibility(c));
        await freeze(c.u, 'dispute_created');
        shown(await visibility(c));
        await assertCannotPublish(c);
        // Earlier requests still replay, and the owner can still take things down.
        assert.equal((await publish(c.u, c.track, c.publishKey)).idempotent, true);
        assert.equal((await share(c.u, c.track, c.hash, c.shareKey)).idempotent, true);
        assert.equal((await patchAlbum(c.u, c.liveId, c.liveRevision, 'unpublish')).ok, true);
        assert.equal((await call('music_unpublish_song', [c.u.auth, c.track.song, randomUUID()])).ok, true);
    });

    it('an escalation hides everything the account has public, until it is unfrozen', async () => {
        const c = await creator(), other = await song(c.u);
        await escalate(c.u, other);
        hidden(await visibility(c));
        assert.deepEqual(await call('music_resolve_publication', [c.slug]), NOT_FOUND);
        assert.deepEqual(await call('music_resolve_share_link', [c.hash]), NOT_FOUND);
        await assertCannotPublish(c);
        assert.equal((await call('music_get_song', [c.u.auth, c.track.song])).ok, true);
        await unfreeze(c.u);
        shown(await visibility(c));
        assert.equal((await publish(c.u, c.spare)).ok, true);
    });

    it('an escalation of an account already Frozen over a payment also hides', async () => {
        const c = await creator(), other = await song(c.u);
        await freeze(c.u, 'dispute_created');
        shown(await visibility(c));
        await escalate(c.u, other);
        hidden(await visibility(c));
    });

    it('a third strike hides, and a Freeze over a payment after an unfreeze does not', async () => {
        const c = await creator();
        for (let i = 0; i < 2; i++) await takedown(c.u, await song(c.u));
        shown(await visibility(c));
        assert.equal((await takedown(c.u, await song(c.u))).frozen, true);
        hidden(await visibility(c));
        await unfreeze(c.u);
        await freeze(c.u, 'dispute_created');
        shown(await visibility(c));
    });

    it('a third strike on an account already Frozen over a payment hides until an appeal removes it', async () => {
        const c = await creator(), songs = [await song(c.u), await song(c.u), await song(c.u)];
        await freeze(c.u, 'dispute_created');
        let last;
        for (const track of songs) last = await takedown(c.u, track);
        hidden(await visibility(c));
        const appeal = await call('submit_content_appeal', [c.u.auth, last.action_id, 'please look again']);
        assert.equal(appeal.ok, true, JSON.stringify(appeal));
        const decided = await call('decide_content_appeal', [admin.auth, appeal.appeal_id, 'upheld', 'mistake', randomUUID()]);
        assert.equal(decided.ok, true, JSON.stringify(decided));
        assert.equal(decided.unfrozen, false);
        shown(await visibility(c));
    });

    // The escalation is not appealable, so another appeal must not lift its Freeze.
    it('an upheld appeal about something else does not lift an escalation', async () => {
        const c = await creator(), escalated = await song(c.u), removed = await song(c.u);
        const action = await takedown(c.u, removed);
        await escalate(c.u, escalated);
        const appeal = await call('submit_content_appeal', [c.u.auth, action.action_id, 'please look again']);
        assert.equal(appeal.ok, true, JSON.stringify(appeal));
        const decided = await call('decide_content_appeal', [admin.auth, appeal.appeal_id, 'upheld', 'mistake', randomUUID()]);
        assert.equal(decided.ok, true, JSON.stringify(decided));
        assert.equal(decided.unfrozen, false);
        hidden(await visibility(c));
    });

    it('a takedown upheld on appeal does not count against a later Freeze', async () => {
        const c = await creator();
        for (let i = 0; i < 3; i++) await takedown(c.u, await song(c.u));
        await unfreeze(c.u);
        const later = await song(c.u);
        await freeze(c.u, 'dispute_created');
        const action = await takedown(c.u, later);
        const appeal = await call('submit_content_appeal', [c.u.auth, action.action_id, 'please look again']);
        assert.equal(appeal.ok, true, JSON.stringify(appeal));
        assert.equal((await call('decide_content_appeal', [admin.auth, appeal.appeal_id, 'upheld', 'mistake', randomUUID()])).ok, true);
        shown(await visibility(c));
    });

    it('a hidden creator takes no places in album discovery', async () => {
        assert.equal(await value(`SELECT prosrc LIKE '%private.music_creator_hidden(a.user_id)%LIMIT 50%' FROM pg_proc
            WHERE oid=to_regproc('public.music_discover_albums_for_viewer')`), true);
    });

    it('a hidden creator is left out of other listings and ranking', async () => {
        const kept = await creator(), gone = await creator();
        await freeze(gone.u, 'content:csam_escalation');
        const rails = await call('music_public_rails', [kept.slug]);
        assert.equal(JSON.stringify(rails).includes(gone.slug), false);
        for (let i = 0; i < 20; i++) {
            const result = await call('labs_rank_next_pair', [listener.auth]);
            assert.equal(JSON.stringify(result).includes(gone.slug), false);
        }
    });

    it('applies twice and keeps the helper private', async () => {
        const c = await creator();
        const migration = await readFile(new URL('./schema/supabase/0642_music_frozen_accounts.sql', import.meta.url), 'utf8');
        await db.query(migration); await db.query(migration);
        for (const role of ['anon', 'authenticated']) {
            assert.equal(await value("SELECT has_function_privilege($1,'private.music_creator_hidden(uuid)','EXECUTE')", [role]), false);
        }
        await freeze(c.u, 'content:csam_escalation');
        hidden(await visibility(c));
    });

    // Some of these answer the same either way for a test song (no lyrics, no plays),
    // so also check that no later migration has restated one without its line.
    it('every function that serves a creator still carries the check', async () => {
        for (const name of ['music_resolve_publication', 'music_resolve_publication_asset', 'music_read_public_profile',
            'music_resolve_share_link', 'music_resolve_shared_asset', 'music_public_rails', 'music_public_lyrics',
            'music_public_play_count', 'music_best_of_playlists', 'music_read_public_album', 'music_social_summary',
            'music_comments_read', 'music_comments_read_for_viewer', 'music_count_public_play', 'labs_rank_next_pair']) {
            assert.equal(await value(`SELECT prosrc LIKE '%private.music_creator_hidden(%' FROM pg_proc
                WHERE oid=to_regproc($1)`, [`public.${name}`]), true, name);
        }
    });
});
