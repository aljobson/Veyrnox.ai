// Run only against the disposable local database built by replay-migrations.mjs.
// 0711 (USER-HANDLE-01 v5, Stage 1 Prepared / Inert): additive schema, phase-constrained
// runtime-state singleton, forced RLS/REVOKE, 30-symbol CSPRNG & normalization helpers,
// keyed-HMAC retirement lookup, prepared-stage non-NULL user-field guard, legacy compatibility
// across raw inserts / signup / Cinema / Music / erasure, and provenance-guarded rollback-0711.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) {
    throw Error('isolated local replay database required');
}

const migration0711Sql = await readFile(
    new URL('../packages/db/schema/supabase/0711_user_public_handles.sql', import.meta.url),
    'utf8'
);
const rollback0711Sql = await readFile(
    new URL('../packages/db/schema/rollbacks/rollback-0711.sql', import.meta.url),
    'utf8'
);

const c = new pg.Client({ connectionString: url });
await c.connect();
const scalar = async (sql, args = []) => (await c.query(sql, args)).rows[0]?.r;

// ── Suite 1: Schema, provenance, runtime-state invariants, RLS/ACL, and inert helpers ──
try {
    await c.query('BEGIN');

    // 1. Provenance markers on all 9 private tables, index, 8 functions, and prepared trigger.
    const expectedMarker = 'veyrnox:migration:0711_user_public_handles';
    const privateTables = [
        'private.handle_registry',
        'private.handle_legacy_bindings',
        'private.handle_backfill_conflicts',
        'private.reserved_handles',
        'private.retired_handle_keys',
        'private.retired_handles',
        'private.handle_erasure_authorizations',
        'private.handle_surface_consents',
        'private.handle_runtime_state',
    ];
    for (const tbl of privateTables) {
        assert.equal(await scalar(`SELECT obj_description($1::regclass, 'pg_class') AS r`, [tbl]), expectedMarker, `${tbl} marker`);
        const rls = (await c.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_catalog.pg_class WHERE oid = $1::regclass`, [tbl])).rows[0];
        assert.equal(rls.relrowsecurity, true, `${tbl} RLS enabled`);
        assert.equal(rls.relforcerowsecurity, true, `${tbl} FORCE RLS enabled`);
        for (const role of ['anon', 'authenticated', 'service_role']) {
            assert.equal(await scalar(`SELECT has_table_privilege($1, $2, 'SELECT') AS r`, [role, tbl]), false, `${role} denied SELECT on ${tbl}`);
            assert.equal(await scalar(`SELECT has_table_privilege($1, $2, 'INSERT') AS r`, [role, tbl]), false, `${role} denied INSERT on ${tbl}`);
            assert.equal(await scalar(`SELECT has_table_privilege($1, $2, 'UPDATE') AS r`, [role, tbl]), false, `${role} denied UPDATE on ${tbl}`);
        }
    }
    assert.equal(
        await scalar(`SELECT obj_description('public.users_handle_unique_idx'::regclass, 'pg_class') AS r`),
        expectedMarker,
        'users_handle_unique_idx marker'
    );

    const privateFns = [
        'private.handle_csprng_bytes(integer)',
        'private.handle_hmac_sha256(text,bytea)',
        'private.generate_handle_suffix(integer)',
        'private.is_protected_handle(text)',
        'private.normalize_handle_stem(text)',
        'private.extract_safe_profile_name(jsonb)',
        'private.is_handle_retired(text)',
        'private.guard_prepared_user_handle_fields()',
    ];
    for (const fn of privateFns) {
        assert.equal(await scalar(`SELECT obj_description(to_regprocedure($1), 'pg_proc') AS r`, [fn]), expectedMarker, `${fn} marker`);
        for (const role of ['anon', 'authenticated', 'service_role']) {
            assert.equal(await scalar(`SELECT has_function_privilege($1, $2, 'EXECUTE') AS r`, [role, fn]), false, `${role} denied EXECUTE on ${fn}`);
        }
    }

    // Confirm production signup/erasure/consent functions were NOT installed or overwritten in Stage 1.
    assert.equal(await scalar(`SELECT to_regprocedure('public.grant_handle_public_consent(text,text,text)') AS r`), null, 'no consent grant RPC in prepared stage');
    assert.equal(await scalar(`SELECT to_regprocedure('public.revoke_handle_public_consent(text,text)') AS r`), null, 'no consent revoke RPC in prepared stage');
    assert.equal(await scalar(`SELECT obj_description(to_regprocedure('public.provision_user(text,text)'), 'pg_proc') AS r`), null, 'provision_user untouched in prepared stage');
    assert.notEqual(
        await scalar(`SELECT obj_description(to_regprocedure('public.erase_account(text,text)'), 'pg_proc') AS r`),
        expectedMarker,
        'erase_account untouched in prepared stage'
    );

    // 2. Runtime-state singleton invariants.
    const rt = (await c.query(`SELECT id, phase, assignment_enabled, publication_enabled FROM private.handle_runtime_state WHERE id = true`)).rows[0];
    assert.deepEqual(rt, { id: true, phase: 'prepared', assignment_enabled: false, publication_enabled: false });

    // Inconsistent phase/flag combinations must fail CHECK constraint.
    for (const [phase, assign, pub] of [
        ['prepared', true, false],
        ['prepared', false, true],
        ['downgraded', true, true],
        ['enforced', false, false],
        ['enforced', true, false],
        ['invalid_phase', false, false],
    ]) {
        await c.query('SAVEPOINT bad_rt');
        await assert.rejects(
            c.query(`UPDATE private.handle_runtime_state SET phase = $1, assignment_enabled = $2, publication_enabled = $3 WHERE id = true`, [phase, assign, pub]),
            (e) => e.code === '23514',
            `inconsistent runtime state (${phase}, ${assign}, ${pub}) must fail CHECK`
        );
        await c.query('ROLLBACK TO SAVEPOINT bad_rt');
    }

    // 3. Inert 30-symbol CSPRNG suffix generator (no ambiguous chars l/i/o/u/0/1).
    const allowed = /^[abcdefghjkmnpqrstvwxyz23456789]{6}$/;
    const seen = new Set();
    for (let i = 0; i < 40; i++) {
        const sfx = await scalar(`SELECT private.generate_handle_suffix(6) AS r`);
        assert.match(sfx, allowed, `suffix ${sfx} matches 30-symbol alphabet`);
        seen.add(sfx);
    }
    assert.ok(seen.size >= 38, 'CSPRNG suffixes have high entropy');

    // 4. Inert normalization, protected/impersonation checks (including line-352 erased% rule), and safe profile-name extraction.
    assert.equal(await scalar(`SELECT private.is_protected_handle('erased') AS r`), true);
    assert.equal(await scalar(`SELECT private.is_protected_handle('erased_12345') AS r`), true);
    assert.equal(await scalar(`SELECT private.is_protected_handle('erasedartist') AS r`), true);
    assert.equal(await scalar(`SELECT private.is_protected_handle('admin') AS r`), true);
    assert.equal(await scalar(`SELECT private.is_protected_handle('veyrnox_staff') AS r`), true);
    assert.equal(await scalar(`SELECT private.is_protected_handle('alice_creator') AS r`), false);

    assert.equal(await scalar(`SELECT private.normalize_handle_stem('Alice Example') AS r`), 'aliceexample');
    assert.equal(await scalar(`SELECT private.normalize_handle_stem('alice@example.com') AS r`), 'member');
    assert.equal(await scalar(`SELECT private.normalize_handle_stem('mailto:alice@example.com') AS r`), 'member');
    assert.equal(await scalar(`SELECT private.normalize_handle_stem('admin') AS r`), 'member');
    assert.equal(await scalar(`SELECT private.normalize_handle_stem('A\u0430lice') AS r`), 'member', 'mixed Latin+Cyrillic falls back to member');
    assert.equal(await scalar(`SELECT length(private.normalize_handle_stem('averylongdisplaynameexceedingtwentycharacters')) <= 20 AS r`), true);

    assert.equal(
        await scalar(`SELECT private.extract_safe_profile_name('{"full_name":"Ada Lovelace","email":"secret@example.com"}'::jsonb) AS r`),
        'Ada Lovelace'
    );
    assert.equal(
        await scalar(`SELECT private.extract_safe_profile_name('{"given_name":"Grace","family_name":"Hopper"}'::jsonb) AS r`),
        'Grace Hopper'
    );
    assert.equal(
        await scalar(`SELECT private.extract_safe_profile_name('{"email":"only@example.com","sub":"12345"}'::jsonb) AS r`),
        null
    );

    // 5. Keyed-HMAC retired handle lookup + key rotation (in rolled-back tx).
    const activeKeys = await scalar(`SELECT count(*)::int AS r FROM private.retired_handle_keys WHERE is_active`);
    assert.equal(activeKeys, 1, 'v1 active HMAC key seeded');
    assert.equal(await scalar(`SELECT private.is_handle_retired('fresh_test_abc234') AS r`), false);
    const v1Key = (await c.query(`SELECT key_version, secret_key FROM private.retired_handle_keys WHERE is_active`)).rows[0];
    await c.query(
        `INSERT INTO private.retired_handles (key_version, handle_mac) VALUES ($1, private.handle_hmac_sha256('rotated_handle_234567', $2))`,
        [v1Key.key_version, v1Key.secret_key]
    );
    await c.query(`UPDATE private.retired_handle_keys SET is_active = false WHERE key_version = $1`, [v1Key.key_version]);
    await c.query(`INSERT INTO private.retired_handle_keys (key_version, secret_key, is_active) VALUES ($1, private.handle_csprng_bytes(32), true)`, [v1Key.key_version + 1]);
    assert.equal(await scalar(`SELECT private.is_handle_retired('rotated_handle_234567') AS r`), true, 'retired handle stays recognized across HMAC key rotation');

    // 6. Prepared-stage legacy compatibility: raw active INSERT INTO public.users, signup, all 3 surfaces, and legacy erase_account.
    const rawId = randomUUID();
    const rawAuth = randomUUID();
    await c.query(`INSERT INTO public.users(id, auth_id, email) VALUES ($1, $2, $3)`, [rawId, rawAuth, `${rawId}@raw.test`]);
    assert.equal(await scalar(`SELECT handle AS r FROM public.users WHERE id = $1`, [rawId]), null, 'raw active INSERT succeeds with handle IS NULL');

    // Direct non-NULL writes to any of the 3 new handle columns must be refused in prepared state.
    for (const [label, sql, args] of [
        ['INSERT with handle', `INSERT INTO public.users(id, auth_id, email, handle) VALUES ($1, $2, $3, 'alice_234567')`, [randomUUID(), randomUUID(), 'direct1@example.test']],
        ['INSERT with handle_set_at', `INSERT INTO public.users(id, auth_id, email, handle_set_at) VALUES ($1, $2, $3, now())`, [randomUUID(), randomUUID(), 'direct2@example.test']],
        ['INSERT with handle_public_consent_at', `INSERT INTO public.users(id, auth_id, email, handle_public_consent_at) VALUES ($1, $2, $3, now())`, [randomUUID(), randomUUID(), 'direct3@example.test']],
        ['UPDATE handle', `UPDATE public.users SET handle = 'alice_234567' WHERE id = $1`, [rawId]],
        ['UPDATE handle_set_at', `UPDATE public.users SET handle_set_at = now() WHERE id = $1`, [rawId]],
        ['UPDATE handle_public_consent_at', `UPDATE public.users SET handle_public_consent_at = now() WHERE id = $1`, [rawId]],
    ]) {
        await c.query('SAVEPOINT deny_nonnull');
        await assert.rejects(c.query(sql, args), /HANDLE_PREPARED_STATE_WRITE_DENIED/, `${label} must be refused in prepared state`);
        await c.query('ROLLBACK TO SAVEPOINT deny_nonnull');
    }

    // Legacy auth signup + Cinema + Music Creator + Music Collaboration profile writes all continue working unchanged.
    const legacyAuth = randomUUID();
    await c.query(`INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())`, [legacyAuth, `${legacyAuth}@legacy.test`]);
    const legacyUserId = await scalar(`SELECT id AS r FROM public.users WHERE auth_id = $1`, [legacyAuth]);
    assert.ok(legacyUserId);
    assert.equal(await scalar(`SELECT handle AS r FROM public.users WHERE id = $1`, [legacyUserId]), null);

    const legacyTag = legacyUserId.replaceAll('-', '').slice(0, 12);
    await c.query(
        `INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Legacy', '', $3)`,
        [legacyUserId, `leg_cin_${legacyTag}`, randomUUID()]
    );
    await c.query(
        `INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Legacy')`,
        [legacyUserId, `leg_mus_${legacyTag}`]
    );
    await c.query(
        `INSERT INTO public.music_collaboration_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Legacy')`,
        [legacyUserId, `leg_col_${legacyTag}`]
    );

    // Legacy erase_account succeeds unchanged.
    const prep = await scalar(`SELECT public.prepare_account_deletion($1) AS r`, [legacyAuth]);
    assert.equal(prep.eligible, true);
    const erased = await scalar(`SELECT public.erase_account($1, $2) AS r`, [legacyAuth, prep.confirmation_token]);
    assert.equal(erased.ok, true);

    // Missing runtime state row must fail closed on public.users write.
    await c.query('SAVEPOINT missing_rt');
    await c.query(`DELETE FROM private.handle_runtime_state WHERE id = true`);
    await assert.rejects(
        c.query(`INSERT INTO public.users(id, auth_id, email) VALUES ($1, $2, $3)`, [randomUUID(), randomUUID(), 'missing-rt@example.test']),
        /HANDLE_RUNTIME_STATE_INVALID/,
        'missing runtime state must fail closed'
    );
    await c.query('ROLLBACK TO SAVEPOINT missing_rt');

    // Enforced phase without replacing prepared guard must also fail closed.
    await c.query('SAVEPOINT unexpected_enforced');
    await c.query(`UPDATE private.handle_runtime_state SET phase = 'enforced', assignment_enabled = true, publication_enabled = true WHERE id = true`);
    await assert.rejects(
        c.query(`INSERT INTO public.users(id, auth_id, email) VALUES ($1, $2, $3)`, [randomUUID(), randomUUID(), 'enforced-guard@example.test']),
        /HANDLE_PREPARED_GUARD_UNEXPECTED_PHASE/,
        'prepared guard must fail closed if phase is enforced'
    );
    await c.query('ROLLBACK TO SAVEPOINT unexpected_enforced');

    await c.query('ROLLBACK');
    console.log('User public handles (0711 prepared): schema, provenance, runtime-state invariants, RLS/ACL, helpers, HMAC rotation, and legacy compatibility passed');
} catch (err) {
    await c.query('ROLLBACK').catch(() => {});
    throw err;
}

// ── Suite 2: Replay non-reset, unchanged-marker rollback drift refusal, and prepared -> downgraded rollback ──
{
    // Replay of 0711 in prepared state succeeds idempotently.
    await c.query(migration0711Sql);
    const rtAfterReplay = (await c.query(`SELECT phase, assignment_enabled, publication_enabled FROM private.handle_runtime_state WHERE id = true`)).rows[0];
    assert.deepEqual(rtAfterReplay, { phase: 'prepared', assignment_enabled: false, publication_enabled: false });

    // Drift Case 1: modified private.guard_prepared_user_handle_fields() with UNCHANGED 0711 comment must abort rollback without mutating state.
    await c.query(`
        CREATE OR REPLACE FUNCTION private.guard_prepared_user_handle_fields()
        RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $drift$
        BEGIN /* drift */ RETURN NEW; END $drift$;
        COMMENT ON FUNCTION private.guard_prepared_user_handle_fields() IS 'veyrnox:migration:0711_user_public_handles';
    `);
    let driftFnErr = null;
    try {
        await c.query(rollback0711Sql);
    } catch (e) {
        driftFnErr = e;
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.ok(driftFnErr && /ROLLBACK_OWNERSHIP_MISMATCH/.test(driftFnErr.message), 'rollback must refuse modified guard function even with unchanged marker');
    assert.equal(await scalar(`SELECT phase AS r FROM private.handle_runtime_state WHERE id = true`), 'prepared', 'failed rollback must not mutate phase');
    assert.match(
        await scalar(`SELECT prosrc AS r FROM pg_catalog.pg_proc WHERE oid = to_regprocedure('private.guard_prepared_user_handle_fields()')`),
        /\/\* drift \*\//,
        'failed rollback must not overwrite modified function'
    );
    await c.query(migration0711Sql);

    // Drift Case 2: disabled prepared guard trigger with UNCHANGED 0711 comment must abort rollback without mutating state.
    await c.query(`ALTER TABLE public.users DISABLE TRIGGER users_guard_prepared_handle_fields`);
    assert.equal(
        await scalar(`SELECT obj_description(oid, 'pg_trigger') AS r FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.users'::regclass AND tgname = 'users_guard_prepared_handle_fields' AND NOT tgisinternal`),
        'veyrnox:migration:0711_user_public_handles'
    );
    let driftTrigErr = null;
    try {
        await c.query(rollback0711Sql);
    } catch (e) {
        driftTrigErr = e;
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.ok(driftTrigErr && /ROLLBACK_OWNERSHIP_MISMATCH/.test(driftTrigErr.message), 'rollback must refuse disabled trigger even with unchanged marker');
    assert.equal(await scalar(`SELECT phase AS r FROM private.handle_runtime_state WHERE id = true`), 'prepared', 'failed rollback on trigger drift must not mutate phase');
    await c.query(`ALTER TABLE public.users ENABLE TRIGGER users_guard_prepared_handle_fields`);

    // Clean rollback-0711.sql transitions prepared -> downgraded, leaving additive schema inert.
    await c.query(rollback0711Sql);
    const rtDowngraded = (await c.query(`SELECT phase, assignment_enabled, publication_enabled FROM private.handle_runtime_state WHERE id = true`)).rows[0];
    assert.deepEqual(rtDowngraded, { phase: 'downgraded', assignment_enabled: false, publication_enabled: false });

    // During downgraded: legacy NULL-handle insert still works, non-NULL handle write still denied.
    const dgId = randomUUID();
    const dgAuth = randomUUID();
    await c.query(`INSERT INTO public.users(id, auth_id, email) VALUES ($1, $2, $3)`, [dgId, dgAuth, `${dgId}@dg.test`]);
    await assert.rejects(
        c.query(`UPDATE public.users SET handle = 'alice_234567' WHERE id = $1`, [dgId]),
        /HANDLE_PREPARED_STATE_WRITE_DENIED/,
        'downgraded state still denies direct non-NULL handle writes'
    );
    await c.query(`DELETE FROM public.users WHERE id = $1`, [dgId]);

    // Second rollback MUST refuse with ROLLBACK_OWNERSHIP_MISMATCH.
    let secondRbErr = null;
    try {
        await c.query(rollback0711Sql);
    } catch (e) {
        secondRbErr = e;
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.ok(secondRbErr && /ROLLBACK_OWNERSHIP_MISMATCH/.test(secondRbErr.message), 'second rollback-0711 must abort');

    // Replaying 0711 after downgrade MUST NOT reset phase back to prepared (ON CONFLICT DO NOTHING).
    await c.query(migration0711Sql);
    assert.equal(
        await scalar(`SELECT phase AS r FROM private.handle_runtime_state WHERE id = true`),
        'downgraded',
        'replaying 0711 must never reset runtime-state phase'
    );

    // Restore prepared state for subsequent tests sharing this disposable DB.
    await c.query(`UPDATE private.handle_runtime_state SET phase = 'prepared', assignment_enabled = false, publication_enabled = false, updated_at = now() WHERE id = true`);
    console.log('User public handles (0711 prepared): replay non-reset, unchanged-marker drift refusal, and prepared->downgraded rollback passed');
}

await c.end();
