#!/usr/bin/env node
/**
 * Account deletion with Music content (ADR-0111 amendment 4, migration 0649).
 * Runs against a full replay of the migrations, inside a rolled-back transaction.
 */
import pg from 'pg';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { activateTestPublicHandle } from './lib/test-public-handle.mjs';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is required'); process.exit(2); }
const c = new pg.Client({ connectionString: url });
await c.connect();

const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const val = async (sql, args = []) => Object.values(await one(sql, args))[0];
const call = (fn, ...args) => val(`SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')})`, args);
const count = (table, column, id) => val(`SELECT count(*)::int FROM public.${table} WHERE ${column} = $1`, [id]);
const hex = () => randomUUID().replaceAll('-', '').repeat(2);

async function signUp() {
    const authId = randomUUID();
    await c.query('INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, $2, now())', [authId, `${authId}@example.test`]);
    const userId = await val('SELECT id FROM public.users WHERE auth_id = $1', [authId]);
    const handle = await activateTestPublicHandle(c, authId, 'music_creator');
    await activateTestPublicHandle(c, authId, 'music_collaboration');
    return { authId, userId, handle };
}

async function song(u, title) {
    const id = randomUUID(), version = randomUUID(), key = randomUUID();
    const reserved = await call('music_reserve_mixdown', u.authId, id, version, randomUUID(), randomUUID(), key,
        title, 1920044, 'a'.repeat(64), 10, '[]', false, false);
    assert.equal(reserved.ok, true, JSON.stringify(reserved));
    assert.equal((await call('music_commit_mixdown', u.authId, key, version, 1920044, 'a'.repeat(64), 10)).ok, true);
    const row = await one(`SELECT v.job_id, v.audio_asset_id, a.r2_key FROM public.music_song_versions v
        JOIN public.assets a ON a.id = v.audio_asset_id WHERE v.id = $1`, [version]);
    return { song: id, version, job: row.job_id, asset: row.audio_asset_id, r2Key: row.r2_key };
}

/** One account with a published, shared song and a row in most private Music tables. */
async function musician() {
    const u = await signUp();
    const track = await song(u, 'Private working title');
    const published = await call('music_publish_song', u.authId, track.song, track.version, u.handle, 'Real Name',
        true, false, 'test-erasure', randomUUID());
    assert.equal(published.ok, true, JSON.stringify(published));
    const slug = published.publication.slug;
    const publication = await val('SELECT id FROM public.music_publications WHERE slug = $1', [slug]);
    const shareHash = hex();
    assert.equal((await call('music_create_share_link', u.authId, track.song, track.version, shareHash, randomUUID())).ok, true);

    const quote = await call('music_create_quote', u.authId, 'A private prompt about my family', 'Private spec title', 'ace-step');
    assert.equal(quote.ok, true, JSON.stringify(quote));
    await c.query(`INSERT INTO public.music_lyric_drafts (user_id, model_id, lyrics, title)
        VALUES ($1, 'ace-step', '[Verse]\nPrivate words', 'Private draft')`, [u.userId]);
    const playlist = await val(`INSERT INTO public.music_playlists (user_id, title, create_key)
        VALUES ($1, 'Private playlist', $2) RETURNING id`, [u.userId, randomUUID()]);
    await c.query('INSERT INTO public.music_playlist_items (playlist_id, user_id, song_id, position) VALUES ($1, $2, $3, 1)',
        [playlist, u.userId, track.song]);
    const album = await val(`INSERT INTO public.music_albums (user_id, title, description, create_key)
        VALUES ($1, 'Private album', 'About me', $2) RETURNING id`, [u.userId, randomUUID()]);
    await c.query('INSERT INTO public.music_album_items (album_id, user_id, song_id, position) VALUES ($1, $2, $3, 1)',
        [album, u.userId, track.song]);
    await c.query(`INSERT INTO public.music_song_feedback (song_id, user_id, value) VALUES ($1, $2, 'like')`, [track.song, u.userId]);

    const attestation = await val(`INSERT INTO public.music_rights_attestations (user_id, scope, statement_version, claims)
        VALUES ($1, 'owned_audio_source', 'music-source-rights-v1', '{"recording_use": true, "composition_use": true}') RETURNING id`, [u.userId]);
    const sourceKey = `music-sources/${randomUUID()}/${randomUUID()}.mp3`;
    await c.query(`INSERT INTO public.music_source_assets (id, user_id, rights_attestation_id, r2_key, filename, mime_type, size_bytes, idempotency_key)
        VALUES ($1, $2, $3, $4, 'my voice memo.mp3', 'audio/mpeg', 10, $5)`, [randomUUID(), u.userId, attestation, sourceKey, randomUUID()]);

    // A shared workspace with one collaborator, and this account collaborating in theirs.
    const friend = await signUp();
    await call('music_set_collaboration_profile', u.authId, u.handle, 'Real Name');
    const shared = (await call('music_create_workspace', u.authId, 'Our songs', randomUUID())).workspace.id;
    const theirs = (await call('music_create_workspace', friend.authId, 'Their songs', randomUUID())).workspace.id;
    for (const [workspace, member, owner] of [[shared, friend.userId, u.userId], [theirs, u.userId, friend.userId]]) {
        await c.query(`INSERT INTO public.music_workspace_members (workspace_id, user_id, role, invited_by)
            VALUES ($1, $2, 'collaborator', $3)`, [workspace, member, owner]);
    }
    await c.query('INSERT INTO public.music_creator_follows (follower_id, creator_user_id) VALUES ($1, $2)', [friend.userId, u.userId]);
    return { u, friend, track, slug, publication, shareHash, album, sourceKey, shared, theirs, attestation };
}

const money = (u) => val(`SELECT jsonb_build_object(
    'entries', (SELECT count(*) FROM public.ledger_entries WHERE user_id = $1),
    'balance', (SELECT balance FROM public.credit_balances WHERE user_id = $1))`, [u.userId]);
const prepare = (u) => call('prepare_account_deletion', u.authId);
const erase = (u, token) => call('erase_account', u.authId, token);

async function rolledBack(fn) {
    await c.query('SAVEPOINT s');
    try { await fn(); } finally { await c.query('ROLLBACK TO SAVEPOINT s'); }
}

await c.query('BEGIN');
try {
    // 0656 unlists the base Music offer; this fixture quotes it, so list it inside the transaction.
    await c.query("UPDATE public.model_catalog SET active = true WHERE id = 'ace-step'");
    // 1. The whole of it goes in one call.
    const m = await musician();
    // A stored second supplier take (0645) is a file too.
    const take = `crun/task/${'a'.repeat(16)}-take2.audio`;
    await c.query(`INSERT INTO public.music_supplier_tracks (job_id, ordinal, user_id, take_r2_key, take_upload_deadline)
        VALUES ($1, 2, $2, $3, now())`, [m.track.job, m.u.userId, take]);
    await c.query(`INSERT INTO public.fal_dispatch (job_id, endpoint, payload) VALUES ($1, 'fal-ai/test', '{"prompt":"private"}')`, [m.track.job]);
    const pending = `music-sources/${randomUUID()}/${randomUUID()}.mp3`;
    await c.query(`INSERT INTO public.music_source_assets (id, user_id, rights_attestation_id, r2_key, filename, mime_type, size_bytes, idempotency_key, put_expires_at)
        VALUES ($1, $2, $3, $4, 'pending.mp3', 'audio/mpeg', 10, $5, now() + interval '15 minutes')`,
        [randomUUID(), m.u.userId, m.attestation, pending, randomUUID()]);
    const before = await money(m.u);
    const plan = await prepare(m.u);
    assert.equal(plan.eligible, true, `not eligible: ${JSON.stringify(plan)}`);
    const result = await erase(m.u, plan.confirmation_token);
    assert.equal(result.ok, true, JSON.stringify(result));
    const id = m.u.userId;

    // Files: queued for the reaper, rows detached.
    assert.equal(await count('assets', 'job_id', m.track.job), 0);
    assert.equal(await val('SELECT audio_asset_id FROM public.music_song_versions WHERE id = $1', [m.track.version]), null);
    for (const key of [m.track.r2Key, m.sourceKey]) assert.equal(await count('asset_reap_queue', 'r2_key', key), 1, key);

    assert.deepEqual(await val('SELECT payload FROM public.fal_dispatch WHERE job_id = $1', [m.track.job]), {});
    assert.equal(await val(`SELECT not_before > now() + interval '19 minutes' FROM public.asset_reap_queue WHERE r2_key = $1`, [pending]), true);

    assert.equal(await count('music_supplier_tracks', 'user_id', m.u.userId), 0);
    assert.equal(await count('asset_reap_queue', 'r2_key', take), 1, 'second take queued');

    // A mixdown's upload address may still be valid: neither a committed key nor its asset row reaps early.
    assert.equal(await val(`SELECT not_before > now() + interval '19 minutes' FROM public.asset_reap_queue WHERE r2_key = $1`,
        [m.track.r2Key]), true, 'committed mixdown waits for its upload address');

    // Nothing public still resolves.
    for (const [fn, arg] of [['music_resolve_publication', m.slug], ['music_resolve_publication_asset', m.slug],
        ['music_resolve_share_link', m.shareHash], ['music_resolve_shared_asset', m.shareHash],
        ['music_read_public_profile', m.u.handle]]) {
        assert.equal((await call(fn, arg)).code, 'NOT_FOUND', fn);
    }

    // Deleted outright.
    for (const table of ['music_lyric_drafts', 'music_playlists', 'music_playlist_items', 'music_albums', 'music_album_items',
        'music_share_links', 'music_song_feedback', 'music_workspace_members', 'music_collaboration_profiles']) {
        assert.equal(await count(table, 'user_id', id), 0, table);
    }
    assert.equal(await count('music_workspace_members', 'workspace_id', m.shared), 0, 'the collaborator lost access');
    assert.equal(await count('music_workspaces', 'id', m.shared), 0);
    assert.equal(await count('music_workspaces', 'id', m.theirs), 1, 'the other person keeps their workspace');
    assert.equal(await count('music_creator_follows', 'creator_user_id', id), 0);

    // Words blanked, skeletons kept.
    assert.deepEqual(await one('SELECT title, status, visibility FROM public.music_songs WHERE id = $1', [m.track.song]),
        { title: 'Deleted song', status: 'trashed', visibility: 'private' });
    assert.deepEqual(await one('SELECT prompt, title FROM public.music_prompt_specs WHERE user_id = $1 AND prompt <> $2 LIMIT 1', [id, 'erased']), undefined);
    assert.equal(await val(`SELECT count(*)::int FROM public.music_prompt_specs WHERE user_id = $1 AND title IS NOT NULL AND title <> 'erased'`, [id]), 0);
    assert.deepEqual(await q('SELECT DISTINCT status, filename FROM public.music_source_assets WHERE user_id = $1', [id]),
        [{ status: 'deleted', filename: 'erased' }]);
    assert.equal(await val('SELECT status FROM public.music_publications WHERE id = $1', [m.publication]), 'unpublished');
    const profile = await one('SELECT handle, display_name FROM public.music_creator_profiles WHERE user_id = $1', [id]);
    assert.equal(profile.display_name, 'Deleted creator');
    assert.match(profile.handle, /^erased_[0-9a-f]+$/);
    // The default workspace still holds the song's row, with nothing of the person's in it.
    assert.equal(await val(`SELECT count(*)::int FROM public.music_workspaces WHERE user_id = $1
        AND (name <> 'Deleted workspace' OR status <> 'archived')`, [id]), 0);

    // Kept: proof of the rights claim, and the money.
    assert.equal(await count('music_rights_attestations', 'id', m.attestation), 1);
    assert.deepEqual(await money(m.u), before);
    assert.equal((await q('SELECT * FROM public.reconcile_balances()')).length, 0);

    // 2. A replay is a no-op, and the friend is untouched.
    assert.equal((await erase(m.u, plan.confirmation_token)).replayed, true);
    assert.equal((await prepare(m.friend)).eligible, true);

    // A writer that got past the look-up cannot add words after the erasure.
    for (const [sql, code] of [
        [`INSERT INTO public.music_collaboration_profiles (user_id, handle, display_name) VALUES ($1, 'late_writer', 'Real Name')`, 'P0001'],
        [`INSERT INTO public.music_lyric_drafts (user_id, model_id, lyrics) VALUES ($1, 'ace-step', 'late')`, '23514'],
        [`INSERT INTO public.music_workspaces (user_id, name) VALUES ($1, 'late')`, '23514'],
    ]) {
        await rolledBack(() => assert.rejects(c.query(sql, [id]), { code }));
    }

    // 3. An open report on their song, album or comment stops deletion, and nothing else.
    const reports = {
        song: (x) => c.query(`INSERT INTO public.music_song_reports (publication_id, reporter_id, category, details)
            VALUES ($1, $2, 'other', 'Fixture report')`, [x.publication, x.friend.userId]),
        album: (x) => c.query(`INSERT INTO public.music_album_reports (album_id, reporter_id, category, details, idempotency_key)
            VALUES ($1, $2, 'other', 'Fixture report', $3)`, [x.album, x.friend.userId, randomUUID()]),
        comment: async (x) => {
            const comment = await val(`INSERT INTO public.music_comments (publication_id, author_id, body)
                VALUES ($1, $2, 'Words') RETURNING id`, [x.publication, x.u.userId]);
            await c.query(`INSERT INTO public.music_comment_reports (comment_id, reporter_id, category, details)
                VALUES ($1, $2, 'other', 'Fixture report')`, [comment, x.friend.userId]);
        },
    };
    for (const [name, report] of Object.entries(reports)) {
        await rolledBack(async () => {
            const x = await musician();
            const token = (await prepare(x.u)).confirmation_token;
            await report(x);
            assert.deepEqual((await prepare(x.u)).blockers, ['open_report'], name);
            assert.equal((await erase(x.u, token)).error, 'deletion_blocked', name);
            assert.equal(await val('SELECT audio_asset_id IS NOT NULL FROM public.music_song_versions WHERE id = $1', [x.track.version]), true, `${name}: nothing erased`);
        });
    }
    // A report filed on an album that is later erased keeps a blank album row.
    await rolledBack(async () => {
        const x = await musician();
        await reports.album(x);
        await c.query(`UPDATE public.music_album_reports SET status = 'dismissed' WHERE album_id = $1`, [x.album]);
        assert.equal((await erase(x.u, (await prepare(x.u)).confirmation_token)).ok, true);
        assert.deepEqual(await one('SELECT title, description, status, slug FROM public.music_albums WHERE id = $1', [x.album]),
            { title: 'Deleted album', description: '', status: 'deleted', slug: null });
    });

    // A job the provider finished but nothing has stored yet is still in flight.
    await rolledBack(async () => {
        const x = await musician();
        const token = (await prepare(x.u)).confirmation_token;
        await c.query(`INSERT INTO public.jobs (user_id, idempotency_key, model_id, credits, state, inputs)
            VALUES ($1, $2, 'test-model', 3, 'SUCCEEDED', '{}')`, [x.u.userId, randomUUID()]);
        assert.deepEqual((await prepare(x.u)).blockers, ['generation_in_progress']);
        assert.equal((await erase(x.u, token)).error, 'deletion_blocked');
    });

    // 4. A Music table nobody has classified still refuses the account.
    await rolledBack(async () => {
        const u = await signUp();
        await c.query('CREATE TABLE public.music_zz_unclassified (user_id uuid REFERENCES public.users(id))');
        await c.query('INSERT INTO public.music_zz_unclassified VALUES ($1)', [u.userId]);
        assert.deepEqual((await prepare(u)).blockers, ['music_content_present']);
    });

    // 5. Only the owner role may call the eraser.
    for (const role of ['anon', 'authenticated', 'service_role']) {
        await rolledBack(async () => {
            await c.query(`SET LOCAL ROLE ${role}`);
            await assert.rejects(c.query('SELECT private.music_erase_account($1)', [id]), { code: '42501' });
        });
    }
    console.log('music account erasure: ok');
} finally {
    await c.query('ROLLBACK');
    await c.end();
}
