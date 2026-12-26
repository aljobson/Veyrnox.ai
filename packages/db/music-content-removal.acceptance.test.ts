import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { musicBlocksDatabase } from './test-support/music-blocks-bootstrap.ts';

const DATABASE_URL = process.env.DATABASE_URL;

describe('Music content removal (0640)', { skip: !DATABASE_URL && 'DATABASE_URL not set', concurrency: false }, () => {
    let db, isolated, admin;
    const value = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
    const call = (fn, args) => value(`SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')})`, args);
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
            'Removal test track', 1920044, 'a'.repeat(64), 10, '[]', false, false])).ok, true);
        assert.equal((await call('music_commit_mixdown', [u.auth, key, version, 1920044, 'a'.repeat(64), 10])).ok, true);
        const row = (await db.query(`SELECT v.job_id, v.audio_asset_id, a.r2_key FROM public.music_song_versions v
            JOIN public.assets a ON a.id=v.audio_asset_id WHERE v.id=$1`, [version])).rows[0];
        return { song: id, version, job: row.job_id, asset: row.audio_asset_id, r2Key: row.r2_key };
    }
    const publish = (u, track) => call('music_publish_song', [u.auth, track.song, track.version, u.handle, 'Creator',
        true, false, 'test-removal', randomUUID()]);
    const share = async (u, track) => {
        const hash = randomUUID().replaceAll('-', '').repeat(2);
        const result = await call('music_create_share_link', [u.auth, track.song, track.version, hash, randomUUID()]);
        assert.equal(result.ok, true, JSON.stringify(result));
        return { hash, link: result.link };
    };
    const money = (u) => value(`SELECT jsonb_build_object('entries',(SELECT count(*) FROM public.ledger_entries WHERE user_id=$1),
        'balance',(SELECT balance FROM public.credit_balances WHERE user_id=$1))`, [u.user]);
    const takedown = (u, track) => call('record_content_violation', [admin.auth, u.user, track.job, 'takedown', 'test removal', randomUUID()]);
    const escalate = (u, track) => call('record_csam_escalation', [admin.auth, u.user, track.job, 'test removal', randomUUID()]);

    async function assertGone(u, track, slug, hash) {
        assert.equal(await value('SELECT count(*)::int FROM public.assets WHERE job_id=$1', [track.job]), 0);
        assert.equal(await value('SELECT audio_asset_id FROM public.music_song_versions WHERE id=$1', [track.version]), null);
        assert.equal((await call('get_user_asset', [u.auth, track.job])).ok, false);
        for (const [fn, arg] of [['music_resolve_publication', slug], ['music_resolve_publication_asset', slug],
            ['music_resolve_share_link', hash], ['music_resolve_shared_asset', hash]]) {
            assert.deepEqual(await call(fn, [arg]), { ok: false, code: 'NOT_FOUND' }, fn);
        }
        assert.equal(await value('SELECT status FROM public.music_publications WHERE slug=$1', [slug]), 'blocked');
        const owned = await call('music_get_song', [u.auth, track.song]);
        assert.equal(owned.ok, true);
        assert.equal(owned.song.current_version.capabilities.playback, false);
    }
    async function published() {
        const u = await signup(), track = await song(u), clean = await song(u);
        const publication = await publish(u, track);
        assert.equal(publication.ok, true, JSON.stringify(publication));
        const shared = await share(u, track), kept = await share(u, clean);
        return { u, track, clean, kept, slug: publication.publication.slug, hash: shared.hash };
    }
    // After an escalation the account's other files are kept but not served (0642).
    async function assertUntouched(u, clean, kept, served = true) {
        assert.equal(await value('SELECT audio_asset_id FROM public.music_song_versions WHERE id=$1', [clean.version]), clean.asset);
        assert.equal((await call('get_user_asset', [u.auth, clean.job])).ok, true);
        assert.equal((await call('music_resolve_shared_asset', [kept.hash])).ok, served);
    }

    before(async () => {
        isolated = await musicBlocksDatabase(DATABASE_URL);
        const pg = (await import('pg')).default;
        db = new pg.Client({ connectionString: isolated.connectionString });
        await db.connect();
        admin = await signup();
        await db.query('UPDATE public.users SET is_admin=true WHERE id=$1', [admin.user]);
        await db.query("INSERT INTO public.admin_roles(user_id,role) VALUES($1,'owner')", [admin.user]);
    });
    after(async () => {
        try { if (db) await db.end(); }
        finally { if (isolated) await isolated.cleanup(); }
    });

    it('a takedown stops owner, public and shared access and queues the file', async () => {
        const { u, track, clean, kept, slug, hash } = await published();
        const before = await money(u);
        const result = await takedown(u, track);
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(result.assets_removed, 1);
        await assertGone(u, track, slug, hash);
        await assertUntouched(u, clean, kept);
        assert.equal(await value('SELECT count(*)::int FROM public.asset_reap_queue WHERE r2_key=$1', [track.r2Key]), 1);
        assert.deepEqual(await money(u), before);
    });
    it('an escalation holds the file as evidence and never queues it', async () => {
        const { u, track, clean, kept, slug, hash } = await published();
        const before = await money(u);
        const result = await escalate(u, track);
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(result.preserved, 1);
        assert.equal(result.frozen, true);
        await assertGone(u, track, slug, hash);
        await assertUntouched(u, clean, kept, false);
        assert.equal(await value('SELECT count(*)::int FROM public.evidence_holds WHERE job_id=$1 AND r2_key=$2', [track.job, track.r2Key]), 1);
        assert.equal(await value('SELECT count(*)::int FROM public.asset_reap_queue WHERE r2_key=$1', [track.r2Key]), 0);
        assert.deepEqual(await money(u), before);
    });
    it('a removed version cannot be published or shared afterwards', async () => {
        const u = await signup(), track = await song(u);
        assert.equal((await takedown(u, track)).ok, true);
        // A takedown also holds generation; publishing is checked on its own.
        const publication = await publish(u, track);
        assert.equal(publication.publication.status, 'blocked');
        assert.deepEqual(await call('music_resolve_publication', [publication.publication.slug]), { ok: false, code: 'NOT_FOUND' });
        const { hash, link } = await share(u, track);
        assert.notEqual(link.revoked_at, null);
        assert.deepEqual(await call('music_resolve_share_link', [hash]), { ok: false, code: 'NOT_FOUND' });
    });
    it('a removed version cannot be cropped, rendered or mixed into a new copy', async () => {
        for (const remove of [takedown, escalate]) {
            const u = await signup(), track = await song(u), cropId = randomUUID();
            assert.equal((await remove(u, track)).ok, true);
            const before = await value('SELECT count(*)::int FROM public.music_song_versions WHERE user_id=$1', [u.user]);
            await assert.rejects(call('music_commit_rendered_wav_crop', [u.auth, track.song, track.version, cropId,
                randomUUID(), randomUUID(), `music-renders/${u.user}/${cropId}.wav`, 960044, 'b'.repeat(64), 0, 5, 10, 5, randomUUID()]), /no file/);
            await assert.rejects(call('music_crop_song', [u.auth, track.song, track.version, randomUUID(), 0, 5, 10, randomUUID()]), /no file/);
            // An escalation freezes the account, which refuses the mixdown first.
            if (remove === takedown) {
                const mixed = randomUUID(), key = randomUUID();
                const reserved = await call('music_reserve_mixdown', [u.auth, randomUUID(), mixed, randomUUID(), randomUUID(), key,
                    'Mix', 1920044, 'c'.repeat(64), 10, JSON.stringify([{ song_id: track.song, version_id: track.version }]), false, false]);
                if (reserved.ok) await assert.rejects(call('music_commit_mixdown', [u.auth, key, mixed, 1920044, 'c'.repeat(64), 10]), /no file/);
                else assert.equal(reserved.code, 'SOURCE_UNAVAILABLE');
            }
            assert.equal(await value('SELECT count(*)::int FROM public.music_song_versions WHERE user_id=$1', [u.user]), before);
        }
    });
    it('a clean version can still be cropped', async () => {
        const u = await signup(), track = await song(u), cropId = randomUUID();
        const result = await call('music_commit_rendered_wav_crop', [u.auth, track.song, track.version, cropId,
            randomUUID(), randomUUID(), `music-renders/${u.user}/${cropId}.wav`, 960044, 'b'.repeat(64), 0, 5, 10, 5, randomUUID()]);
        assert.equal(result.ok, true, JSON.stringify(result));
    });
    it('a warning changes nothing', async () => {
        const { u, track, slug, hash } = await published();
        assert.equal((await call('record_content_violation', [admin.auth, u.user, track.job, 'warning', 'test', randomUUID()])).ok, true);
        assert.equal((await call('music_resolve_publication', [slug])).ok, true);
        assert.equal((await call('music_resolve_shared_asset', [hash])).ok, true);
    });
    it('a takedown of a target-stem job drops the pair', async () => {
        const u = await signup(), source = await song(u);
        const job = await value(`INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,state,inputs)
            VALUES($1,$2,'test-model',1,'STORED','{}') RETURNING id`, [u.user, randomUUID()]);
        const ids = [];
        for (let i = 0; i < 2; i++) ids.push(await value(`INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes,sha256)
            VALUES($1,$2,'audio/mpeg',10,$3) RETURNING id`, [job, `stems/${randomUUID()}.mp3`, 'a'.repeat(64)]));
        // The pair's request needs a quote and a catalog route this test does not exercise.
        await db.query('SET session_replication_role = replica');
        await db.query('INSERT INTO public.music_target_stem_assets(request_id,user_id,target_asset_id,residual_asset_id) VALUES($1,$2,$3,$4)',
            [randomUUID(), u.user, ids[0], ids[1]]);
        await db.query('SET session_replication_role = origin');
        const result = await takedown(u, { job });
        assert.equal(result.assets_removed, 2);
        assert.equal(await value('SELECT count(*)::int FROM public.music_target_stem_assets WHERE user_id=$1', [u.user]), 0);
        assert.equal((await call('get_user_asset', [u.auth, source.job])).ok, true);
    });
    it('keeps versions immutable, keeps the file reference protected, and replays', async () => {
        const u = await signup(), track = await song(u);
        await assert.rejects(db.query("UPDATE public.music_song_versions SET provenance='{}' WHERE id=$1", [track.version]), /immutable/);
        await assert.rejects(db.query('UPDATE public.music_song_versions SET audio_asset_id=NULL, version_number=9 WHERE id=$1', [track.version]), /immutable/);
        await assert.rejects(db.query('DELETE FROM public.assets WHERE id=$1', [track.asset]), { code: '23503' });
        const migration = await readFile(new URL('./schema/supabase/0640_music_content_removal.sql', import.meta.url), 'utf8');
        await db.query(migration); await db.query(migration);
        for (const name of ['music_version_update_guard', 'music_remove_content', 'music_block_removed_publication', 'music_revoke_removed_share', 'music_require_version_file', 'music_require_source_file']) {
            for (const role of ['anon', 'authenticated', 'service_role']) {
                assert.equal(await value("SELECT has_function_privilege($1,$2,'EXECUTE')", [role, `private.${name}()`]), false);
            }
        }
        assert.equal((await takedown(u, track)).ok, true);
    });
});
