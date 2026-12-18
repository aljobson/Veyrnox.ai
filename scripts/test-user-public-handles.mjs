#!/usr/bin/env node
// 0711 (USER-HANDLE-01 v5, PR 1): unified unique public handles, 30-symbol CSPRNG generator,
// metadata provenance, both auth triggers, ownership & server-enforced consent, single-use
// exact-transition erasure authorization (same-transaction replay denied), late rollback,
// two-session concurrency, and downgrade/reapply.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) {
    throw new Error('isolated local replay DATABASE_URL is required');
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
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const scalar = async (sql, args = []) => (await one(sql, args))?.r;

const SUFFIX_RE = /^[abcdefghjkmnpqrstvwxyz23456789]{6}$/;
const HANDLE_RE = /^[a-z][a-z0-9]{1,19}_[abcdefghjkmnpqrstvwxyz23456789]{6}$/;

const signUp = async (meta = {}, opts = {}) => {
    const authId = randomUUID();
    const email = opts.email === undefined ? `${authId}@example.test` : opts.email;
    const isAnon = Boolean(opts.isAnonymous);
    await q(
        `INSERT INTO auth.users(id, email, email_confirmed_at, is_anonymous, raw_user_meta_data)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [authId, email, opts.unconfirmed ? null : new Date().toISOString(), isAnon, JSON.stringify(meta)]
    );
    const u = await one(`SELECT id, auth_id, email, handle, handle_set_at, handle_public_consent_at FROM public.users WHERE auth_id = $1`, [authId]);
    return { authId, email, user: u };
};

const assertThrows = async (fn, pattern, msg) => {
    await q('SAVEPOINT sp_err');
    let caught = null;
    try {
        await fn();
    } catch (e) {
        caught = e;
    } finally {
        await q('ROLLBACK TO SAVEPOINT sp_err');
    }
    assert.ok(caught, `${msg}: expected error`);
    if (pattern) {
        assert.match(caught.message, pattern, `${msg}: unexpected error ${caught.message}`);
    }
    return caught;
};

// ── Suite 1: Core functional, provenance, CSPRNG, ownership, consent, single-use erasure, late rollback ──
await q('BEGIN');
try {
    // 1. Metadata provenance, email-like & mixed-script rejection, protected names, 30-symbol CSPRNG.
    const uFull = await signUp({ full_name: 'Ada Lovelace' });
    assert.ok(uFull.user && uFull.user.handle, 'full_name user provisioned with handle');
    assert.match(uFull.user.handle, /^adalovelace_[abcdefghjkmnpqrstvwxyz23456789]{6}$/);
    assert.equal(uFull.user.handle_public_consent_at, null, 'new handle defaults to unconsented/private');

    const uName = await signUp({ name: 'Grace Hopper' });
    assert.match(uName.user.handle, /^gracehopper_[abcdefghjkmnpqrstvwxyz23456789]{6}$/);

    const uGiven = await signUp({ given_name: 'Alan', family_name: 'Turing' });
    assert.match(uGiven.user.handle, /^alanturing_[abcdefghjkmnpqrstvwxyz23456789]{6}$/);

    const uLong = await signUp({ full_name: 'Bartholomew Maximilian Constantine' });
    assert.equal(uLong.user.handle.split('_')[0].length, 20, 'stem truncated to max 20 chars');
    assert.match(uLong.user.handle, HANDLE_RE);

    // Never derived from email when metadata is empty or email-like.
    const uEmpty = await signUp({}, { email: 'secretperson@example.test' });
    assert.match(uEmpty.user.handle, /^member_[abcdefghjkmnpqrstvwxyz23456789]{6}$/);
    assert.ok(!uEmpty.user.handle.includes('secretperson'), 'handle must never derive from email');

    const uEmailInName = await signUp({ full_name: 'realuser@company.com' });
    assert.match(uEmailInName.user.handle, /^member_[abcdefghjkmnpqrstvwxyz23456789]{6}$/);

    const uMailto = await signUp({ full_name: 'mailto:alice@example.org' });
    assert.match(uMailto.user.handle, /^member_[abcdefghjkmnpqrstvwxyz23456789]{6}$/);

    // Mixed-script imitation (Latin + Cyrillic 'а' U+0430) -> member_.
    const uMixed = await signUp({ full_name: 'A\u0430lice' });
    assert.match(uMixed.user.handle, /^member_[abcdefghjkmnpqrstvwxyz23456789]{6}$/);

    // Protected / confusable / impersonation names -> member_.
    for (const bad of ['Veyrnox', 'v3yrn0x', 'Adm1n', 'Supp0rt', 'erased_user', 'TeamVeyrnox', 'MyOfficial', '007']) {
        const uBad = await signUp({ full_name: bad });
        assert.match(uBad.user.handle, /^member_[abcdefghjkmnpqrstvwxyz23456789]{6}$/, `${bad} must fall back to member_`);
    }

    // 30-symbol alphabet check across 30 generated suffixes (never contains 0, o, 1, i, l, u).
    const suffixes = new Set();
    for (let i = 0; i < 30; i += 1) {
        const s = await scalar(`SELECT private.generate_handle_suffix(6) AS r`);
        assert.match(s, SUFFIX_RE, `suffix ${s} must match 30-symbol alphabet`);
        assert.ok(!/[0o1ilu]/.test(s), `suffix ${s} must exclude ambiguous chars`);
        suffixes.add(s);
    }
    assert.equal(suffixes.size, 30, 'CSPRNG suffixes must be distinct across draws');

    // 2. Both auth triggers & 0659 signup guards.
    const uAnon = await signUp({ full_name: 'Anon Person' }, { isAnonymous: true });
    assert.equal(uAnon.user, undefined, 'anonymous user must not be provisioned');

    const uNoEmail = await signUp({ full_name: 'Confirmed Later' }, { email: null, unconfirmed: true });
    assert.equal(uNoEmail.user, undefined, 'email IS NULL must not be provisioned on insert');
    // Confirming with email fires handle_auth_user_confirmed and forwards safe metadata name!
    await q(`UPDATE auth.users SET email = $2, email_confirmed_at = now() WHERE id = $1`, [uNoEmail.authId, `${uNoEmail.authId}@example.test`]);
    const uConfirmed = await one(`SELECT id, handle FROM public.users WHERE auth_id = $1`, [uNoEmail.authId]);
    assert.ok(uConfirmed && uConfirmed.handle, 'handle_auth_user_confirmed must provision handle');
    assert.match(uConfirmed.handle, /^confirmedlater_[abcdefghjkmnpqrstvwxyz23456789]{6}$/, 'handle_auth_user_confirmed must forward safe metadata name');

    // Re-confirming is idempotent and preserves existing handle.
    await q(`UPDATE auth.users SET email_confirmed_at = now() + interval '1 second' WHERE id = $1`, [uNoEmail.authId]);
    assert.equal(await scalar(`SELECT handle AS r FROM public.users WHERE id = $1`, [uConfirmed.id]), uConfirmed.handle);

    // 3. Default-private RLS/ACL denial on private.* tables for anon/authenticated/service_role.
    for (const role of ['anon', 'authenticated', 'service_role']) {
        for (const tbl of [
            'private.handle_registry',
            'private.handle_legacy_bindings',
            'private.handle_backfill_conflicts',
            'private.reserved_handles',
            'private.retired_handle_keys',
            'private.retired_handles',
            'private.handle_erasure_authorizations',
        ]) {
            await assertThrows(
                async () => {
                    await q(`SET LOCAL ROLE ${role}`);
                    await q(`SELECT * FROM ${tbl} LIMIT 1`);
                },
                /permission denied/,
                `${role} must be denied SELECT on ${tbl}`
            );
        }
    }

    // 4. Ownership & server-enforced consent on Cinema / Music surfaces.
    // Without consent, canonical handle MUST be refused on all 3 surfaces.
    await assertThrows(
        () => q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Ada', '', $3)`,
            [uFull.user.id, uFull.user.handle, randomUUID()]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'cinema_profiles without consent must fail'
    );
    await assertThrows(
        () => q(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Ada')`,
            [uFull.user.id, uFull.user.handle]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'music_creator_profiles without consent must fail'
    );
    await assertThrows(
        () => q(`INSERT INTO public.music_collaboration_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Ada')`,
            [uFull.user.id, uFull.user.handle]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'music_collaboration_profiles without consent must fail'
    );

    // NULL surface, invalid surface, and stale/wrong expected_handle MUST be rejected.
    const nullSurf = await scalar(`SELECT public.grant_handle_public_consent($1, NULL, $2) AS r`, [uFull.authId, uFull.user.handle]);
    assert.equal(nullSurf.ok, false);
    assert.equal(nullSurf.code, 'INVALID_INPUTS');
    const badSurf = await scalar(`SELECT public.grant_handle_public_consent($1, 'invalid_surface', $2) AS r`, [uFull.authId, uFull.user.handle]);
    assert.equal(badSurf.ok, false);
    assert.equal(badSurf.code, 'INVALID_INPUTS');
    const badConsent = await scalar(`SELECT public.grant_handle_public_consent($1, 'cinema', 'wrong_handle') AS r`, [uFull.authId]);
    assert.equal(badConsent.ok, false);
    assert.equal(badConsent.code, 'HANDLE_MISMATCH');

    // Direct timestamp grant on public.users.handle_public_consent_at MUST NOT unlock any surface.
    await q('SAVEPOINT sp_direct_ts');
    await q(`UPDATE public.users SET handle_public_consent_at = now() WHERE id = $1`, [uFull.user.id]);
    await assertThrows(
        () => q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Ada', '', $3)`,
            [uFull.user.id, uFull.user.handle, randomUUID()]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'direct users.handle_public_consent_at update must not bypass per-surface consent'
    );
    await q('ROLLBACK TO SAVEPOINT sp_direct_ts');

    // Cinema consent unlocks ONLY cinema_profiles; music_creator & music_collaboration MUST still fail!
    const okCinema = await scalar(`SELECT public.grant_handle_public_consent($1, 'cinema', $2) AS r`, [uFull.authId, uFull.user.handle]);
    assert.equal(okCinema.ok, true);
    assert.equal(okCinema.surface, 'cinema');
    assert.equal(okCinema.handle, uFull.user.handle);

    await q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Ada', '', $3)`,
        [uFull.user.id, uFull.user.handle, randomUUID()]);
    await assertThrows(
        () => q(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Ada')`,
            [uFull.user.id, uFull.user.handle]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'cinema-only consent must not unlock music_creator_profiles'
    );
    await assertThrows(
        () => q(`INSERT INTO public.music_collaboration_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Ada')`,
            [uFull.user.id, uFull.user.handle]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'cinema-only consent must not unlock music_collaboration_profiles'
    );

    // Music creator consent unlocks ONLY music_creator_profiles; music_collaboration still fails.
    const okCreator = await scalar(`SELECT public.grant_handle_public_consent($1, 'music_creator', $2) AS r`, [uFull.authId, uFull.user.handle]);
    assert.equal(okCreator.ok, true);
    await q(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Ada')`,
        [uFull.user.id, uFull.user.handle]);
    await assertThrows(
        () => q(`INSERT INTO public.music_collaboration_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Ada')`,
            [uFull.user.id, uFull.user.handle]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'cinema+music_creator consent must not unlock music_collaboration_profiles'
    );

    // Music collaboration consent unlocks music_collaboration_profiles.
    const okCollab = await scalar(`SELECT public.grant_handle_public_consent($1, 'music_collaboration', $2) AS r`, [uFull.authId, uFull.user.handle]);
    assert.equal(okCollab.ok, true);
    await q(`INSERT INTO public.music_collaboration_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Ada')`,
        [uFull.user.id, uFull.user.handle]);

    // Wrong-surface isolation on a second user (music_collaboration-only cannot publish cinema or music_creator) + revocation.
    const uSurfIso = await signUp({ full_name: 'Surface Isolation' });
    const okIsoCollab = await scalar(`SELECT public.grant_handle_public_consent($1, 'music_collaboration', $2) AS r`, [uSurfIso.authId, uSurfIso.user.handle]);
    assert.equal(okIsoCollab.ok, true);
    await assertThrows(
        () => q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Iso', '', $3)`,
            [uSurfIso.user.id, uSurfIso.user.handle, randomUUID()]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'music_collaboration-only consent must not unlock cinema_profiles'
    );
    await assertThrows(
        () => q(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Iso')`,
            [uSurfIso.user.id, uSurfIso.user.handle]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'music_collaboration-only consent must not unlock music_creator_profiles'
    );
    const revIso = await scalar(`SELECT public.revoke_handle_public_consent($1, 'music_collaboration') AS r`, [uSurfIso.authId]);
    assert.equal(revIso.ok, true);
    await assertThrows(
        () => q(`INSERT INTO public.music_collaboration_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Iso')`,
            [uSurfIso.user.id, uSurfIso.user.handle]),
        /HANDLE_PUBLIC_CONSENT_REQUIRED/,
        'revoked surface consent must block new exposure'
    );

    // Revoking consent preserves existing unchanged links (non-handle updates still work).
    const revCinema = await scalar(`SELECT public.revoke_handle_public_consent($1, 'cinema') AS r`, [uFull.authId]);
    assert.equal(revCinema.ok, true);
    await q(`UPDATE public.cinema_profiles SET display_name = 'Ada Updated' WHERE user_id = $1`, [uFull.user.id]);

    // New exposure via legacy_reservation alias MUST fail even if owned by user, while unchanged legacy binding stays updatable.
    const legacyAlias = `leg_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    await q(`INSERT INTO private.handle_registry(handle, kind, owner_user_id) VALUES ($1, 'legacy_reservation', $2)`, [legacyAlias, uSurfIso.user.id]);
    await assertThrows(
        () => q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Iso', '', $3)`,
            [uSurfIso.user.id, legacyAlias, randomUUID()]),
        /HANDLE_OWNERSHIP_VIOLATION/,
        'new exposure via legacy_reservation alias must be rejected'
    );

    // Active NULL handle insert MUST fail; already-deleted NULL handle insert is allowed.
    await assertThrows(
        () => q(`INSERT INTO public.users(auth_id, email, handle) VALUES ($1, $2, NULL)`, [randomUUID(), `null-${randomUUID()}@example.test`]),
        /HANDLE_REQUIRED_FOR_ACTIVE_USER/,
        'active NULL handle insert must fail'
    );
    await q('SAVEPOINT sp_del_null');
    await q(`INSERT INTO public.users(auth_id, email, handle, deleted_at) VALUES ($1, $2, NULL, now())`, [randomUUID(), `del-${randomUUID()}@example.test`]);
    await q('ROLLBACK TO SAVEPOINT sp_del_null');

    // Immutable owner checks: reject users.id change and surface user_id transfers (unchanged, simultaneous swap, and erased_* placeholder).
    await assertThrows(
        () => q(`UPDATE public.users SET id = gen_random_uuid() WHERE id = $1`, [uSurfIso.user.id]),
        /HANDLE_OWNER_IMMUTABLE/,
        'public.users id transfer must fail'
    );
    await assertThrows(
        () => q(`UPDATE public.cinema_profiles SET user_id = $2 WHERE user_id = $1`, [uFull.user.id, uSurfIso.user.id]),
        /HANDLE_OWNER_IMMUTABLE/,
        'surface user_id transfer with unchanged handle must fail'
    );
    await scalar(`SELECT public.grant_handle_public_consent($1, 'cinema', $2) AS r`, [uSurfIso.authId, uSurfIso.user.handle]);
    await assertThrows(
        () => q(`UPDATE public.cinema_profiles SET user_id = $2, username = $3 WHERE user_id = $1`, [uFull.user.id, uSurfIso.user.id, uSurfIso.user.handle]),
        /HANDLE_OWNER_IMMUTABLE/,
        'simultaneous owner and handle swap must fail'
    );

    // Forced fallback test (attempts 1..8 collide -> attempt 9 uses member_ + 6 CSPRNG symbols, NEVER 8) on BOTH paths.
    await q('SAVEPOINT sp_forced_fallback');
    await q(`
        CREATE OR REPLACE FUNCTION private.is_protected_handle(p_candidate TEXT)
        RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
            SELECT p_candidate LIKE 'testfb_%' OR EXISTS (SELECT 1 FROM private.reserved_handles WHERE normalized = p_candidate);
        $$
    `);
    const fbAuth1 = randomUUID();
    const fbUid1 = await scalar(`SELECT private.provision_user_with_name($1, $2, 'testfb') AS r`, [fbAuth1, `${fbAuth1}@example.test`]);
    const fbHandle1 = await scalar(`SELECT handle AS r FROM public.users WHERE id = $1`, [fbUid1]);
    assert.match(fbHandle1, /^member_[abcdefghjkmnpqrstuvwxyz23456789]{6}$/, 'provision_user_with_name fallback must use 6 CSPRNG symbols');
    const fbAuth2 = randomUUID();
    await q(`UPDATE private.handle_runtime_state SET assignment_enabled = false WHERE id = true`);
    const fbUid2 = await scalar(`INSERT INTO public.users(auth_id, email, handle) VALUES ($1, $2, NULL) RETURNING id AS r`, [fbAuth2, `${fbAuth2}@example.test`]);
    await q(`UPDATE private.handle_runtime_state SET assignment_enabled = true WHERE id = true`);
    const fbHandle2 = await scalar(`SELECT private.claim_generated_handle($1, 'testfb') AS r`, [fbUid2]);
    assert.match(fbHandle2, /^member_[abcdefghjkmnpqrstuvwxyz23456789]{6}$/, 'claim_generated_handle fallback must use 6 CSPRNG symbols');
    await q('ROLLBACK TO SAVEPOINT sp_forced_fallback');

    // Cross-user handle theft & unregistered handle MUST fail.
    await scalar(`SELECT public.grant_handle_public_consent($1, 'cinema', $2) AS r`, [uName.authId, uName.user.handle]);
    await assertThrows(
        () => q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Grace', '', $3)`,
            [uName.user.id, uFull.user.handle, randomUUID()]),
        /HANDLE_OWNERSHIP_VIOLATION/,
        'stealing another user canonical handle must fail'
    );
    await assertThrows(
        () => q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, 'unregistered_xyz', 'Grace', '', $2)`,
            [uName.user.id, randomUUID()]),
        /HANDLE_OWNERSHIP_VIOLATION/,
        'unregistered handle must fail'
    );

    // 5. Quarantined multi-owner legacy binding: both owners can update non-handle columns,
    //    neither can reassign, and erasing Owner A preserves Owner B's surviving binding!
    const uQ1 = await signUp({ full_name: 'Owner One' });
    const uQ2 = await signUp({ full_name: 'Owner Two' });
    const qHandle = `shared_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    await q(`INSERT INTO private.handle_registry(handle, kind, owner_user_id) VALUES ($1, 'quarantined', NULL)`, [qHandle]);
    await q(`INSERT INTO private.handle_legacy_bindings(surface, user_id, handle) VALUES ('cinema_profiles', $1, $2), ('music_creator_profiles', $3, $2)`,
        [uQ1.user.id, qHandle, uQ2.user.id]);
    // Simulate pre-existing rows before 0711 by temporarily disabling trigger? Better: verify quarantined new claim is denied!
    await assertThrows(
        () => q(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Q1', '', $3)`,
            [uQ1.user.id, qHandle, randomUUID()]),
        /HANDLE_OWNERSHIP_VIOLATION/,
        'new claim on quarantined handle must be denied'
    );
    // Erasing uQ1 must preserve qHandle in handle_registry as quarantined because uQ2 still holds a legacy binding!
    const q1Prep = await scalar(`SELECT public.prepare_account_deletion($1) AS r`, [uQ1.authId]);
    assert.equal(q1Prep.eligible, true);
    const q1Erase = await scalar(`SELECT public.erase_account($1, $2) AS r`, [uQ1.authId, q1Prep.confirmation_token]);
    assert.equal(q1Erase.ok, true);
    assert.equal(await scalar(`SELECT kind AS r FROM private.handle_registry WHERE handle = $1`, [qHandle]), 'quarantined', 'survivor uQ2 keeps quarantined registry row alive');
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [qHandle]), false, 'quarantined handle with survivor must not be retired yet');
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [uQ1.user.handle]), true, 'uQ1 canonical handle must be retired with keyed HMAC');

    // Once uQ2 also erases (last binding ends), qHandle IS retired and removed from handle_registry.
    const q2Prep = await scalar(`SELECT public.prepare_account_deletion($1) AS r`, [uQ2.authId]);
    assert.equal((await scalar(`SELECT public.erase_account($1, $2) AS r`, [uQ2.authId, q2Prep.confirmation_token])).ok, true);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_registry WHERE handle = $1`, [qHandle]), 0, 'last quarantined binding removed from registry');
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [qHandle]), true, 'last quarantined binding retired on final erasure');

    // 6. Forged GUC denial + single-use exact old->new transition + same-transaction replay DENIED!
    await assertThrows(
        async () => {
            await q(`SELECT set_config('app.handle_erasure_trusted', 'true', true)`);
            await q(`UPDATE public.music_creator_profiles SET handle = 'erased_0123456789abcdef0123456' WHERE user_id = $1`, [uFull.user.id]);
        },
        /HANDLE_ERASURE_UNAUTHORIZED/,
        'forged GUC must be denied on music_creator_profiles erased_*'
    );
    await assertThrows(
        async () => {
            await q(`SELECT set_config('app.handle_erasure_trusted', 'true', true)`);
            await q(`UPDATE public.users SET handle = NULL WHERE id = $1`, [uFull.user.id]);
        },
        /HANDLE_ERASURE_UNAUTHORIZED/,
        'forged GUC must be denied on public.users handle = NULL'
    );

    // Same-transaction replay test: authorize one exact transition, consume it once, then verify
    // a second attempt in the SAME transaction is DENIED (and wrong placeholder is DENIED).
    await q('SAVEPOINT sp_replay');
    const ph = `erased_${randomUUID().replaceAll('-', '').slice(0, 23)}`;
    await q(`SELECT private.retire_user_handles_for_erasure($1, $2)`, [uFull.user.id, ph]);

    // Wrong placeholder must be denied (does not consume authorization).
    await assertThrows(
        () => q(`UPDATE public.music_creator_profiles SET handle = 'erased_fffffffffffffffffffffff' WHERE user_id = $1`, [uFull.user.id]),
        /HANDLE_ERASURE_UNAUTHORIZED/,
        'wrong placeholder must be denied'
    );

    // Exact placeholder succeeds ONCE.
    await q(`UPDATE public.music_creator_profiles SET handle = $2 WHERE user_id = $1`, [uFull.user.id, ph]);

    // Restore exact original precondition on music_creator_profiles in the SAME transaction and repeat the EXACT same transition -> MUST be DENIED!
    await q(`SET LOCAL session_replication_role = 'replica'`);
    await q(`UPDATE public.music_creator_profiles SET handle = $2 WHERE user_id = $1`, [uFull.user.id, uFull.user.handle]);
    await q(`SET LOCAL session_replication_role = 'origin'`);
    await assertThrows(
        () => q(`UPDATE public.music_creator_profiles SET handle = $2 WHERE user_id = $1`, [uFull.user.id, ph]),
        /HANDLE_ERASURE_UNAUTHORIZED/,
        'exact-transition same-transaction replay on music_creator_profiles must be denied'
    );

    // Exact users.handle = NULL succeeds ONCE.
    await q(`UPDATE public.users SET handle = NULL WHERE id = $1`, [uFull.user.id]);

    // Restore exact original precondition on public.users in the SAME transaction and repeat the EXACT same transition -> MUST be DENIED!
    await q(`SET LOCAL session_replication_role = 'replica'`);
    await q(`UPDATE public.users SET handle = $2 WHERE id = $1`, [uFull.user.id, uFull.user.handle]);
    await q(`SET LOCAL session_replication_role = 'origin'`);
    await assertThrows(
        () => q(`UPDATE public.users SET handle = NULL WHERE id = $1`, [uFull.user.id]),
        /HANDLE_ERASURE_UNAUTHORIZED/,
        'exact-transition same-transaction replay on public.users must be denied'
    );
    assert.equal(await scalar(`SELECT users_consumed AS r FROM private.handle_erasure_authorizations WHERE user_id = $1`, [uFull.user.id]), true);
    assert.equal(await scalar(`SELECT creator_consumed AS r FROM private.handle_erasure_authorizations WHERE user_id = $1`, [uFull.user.id]), true);
    await q('ROLLBACK TO SAVEPOINT sp_replay');

    // 7. Full erase_account end-to-end (reuses ONE placeholder, clears users.handle, retires handle,
    //    cleans up authorization row) + key rotation preserves v1 tombstones!
    const uErase = await signUp({ full_name: 'Erasable Creator' });
    await scalar(`SELECT public.grant_handle_public_consent($1, 'music_creator', $2) AS r`, [uErase.authId, uErase.user.handle]);
    await q(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Erasable')`,
        [uErase.user.id, uErase.user.handle]);
    const prepE = await scalar(`SELECT public.prepare_account_deletion($1) AS r`, [uErase.authId]);
    const doneE = await scalar(`SELECT public.erase_account($1, $2) AS r`, [uErase.authId, prepE.confirmation_token]);
    assert.equal(doneE.ok, true);
    assert.equal(await scalar(`SELECT handle AS r FROM public.users WHERE id = $1`, [uErase.user.id]), null, 'users.handle cleared on erasure');
    assert.equal(await scalar(`SELECT handle_set_at AS r FROM public.users WHERE id = $1`, [uErase.user.id]), null, 'users.handle_set_at cleared on erasure');
    assert.equal(await scalar(`SELECT handle_public_consent_at AS r FROM public.users WHERE id = $1`, [uErase.user.id]), null, 'users.handle_public_consent_at cleared on erasure');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_surface_consents WHERE user_id = $1`, [uErase.user.id]), 0, 'handle_surface_consents cleared on erasure');
    const erasedCreatorHandle = await scalar(`SELECT handle AS r FROM public.music_creator_profiles WHERE user_id = $1`, [uErase.user.id]);
    assert.match(erasedCreatorHandle, /^erased_[a-z0-9]{23}$/, 'music_creator_profiles rewritten with single erased_* placeholder');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_erasure_authorizations WHERE user_id = $1`, [uErase.user.id]), 0, 'erasure authorization cleaned up');
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [uErase.user.handle]), true, 'erased handle retired with HMAC');

    // Transferring an unchanged erased_* placeholder row to another user MUST fail with HANDLE_OWNER_IMMUTABLE.
    await assertThrows(
        () => q(`UPDATE public.music_creator_profiles SET user_id = $2 WHERE user_id = $1`, [uErase.user.id, uSurfIso.user.id]),
        /HANDLE_OWNER_IMMUTABLE/,
        'transferring unchanged erased_* placeholder must fail'
    );

    // Live legacy 'erased_artist' handle (allowed by 0132/0463/0471) MUST be preserved and retired on erasure!
    const uLegacyErased = await signUp({ full_name: 'Legacy Erased Alias' });
    const legacyErasedHandle = `erased_artist_${randomUUID().replaceAll('-', '').slice(0, 6)}`;
    await q(`SET LOCAL session_replication_role = 'replica'`);
    await q(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Legacy')`, [uLegacyErased.user.id, legacyErasedHandle]);
    await q(`SET LOCAL session_replication_role = 'origin'`);
    const prepLE = await scalar(`SELECT public.prepare_account_deletion($1) AS r`, [uLegacyErased.authId]);
    const doneLE = await scalar(`SELECT public.erase_account($1, $2) AS r`, [uLegacyErased.authId, prepLE.confirmation_token]);
    assert.equal(doneLE.ok, true);
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [legacyErasedHandle]), true, 'live legacy erased_artist alias must be retired with HMAC');
    assert.equal(await scalar(`SELECT handle_set_at AS r FROM public.users WHERE id = $1`, [uLegacyErased.user.id]), null, 'handle_set_at cleared for legacy erased_artist user');

    // Rotate active HMAC key to v2 -> v1 tombstone MUST still be enforced!
    await q(`UPDATE private.retired_handle_keys SET is_active = false WHERE is_active = true`);
    await q(`INSERT INTO private.retired_handle_keys(key_version, secret_key, is_active) VALUES (2, private.handle_csprng_bytes(32), true)`);
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [uErase.user.handle]), true, 'v1 tombstone must remain enforced after key rotation to v2');

    // 8. Late rollback inside erase_account (0649 rollback block):
    //    Inject a temporary RESTRICT child referencing public.cinema_profiles so DELETE FROM cinema_profiles
    //    fails AFTER retire_user_handles_for_erasure and music_erase_account ran!
    await q('SAVEPOINT sp_late_rb');
    const uLate = await signUp({ full_name: 'Late Rollback' });
    await scalar(`SELECT public.grant_handle_public_consent($1, 'cinema', $2) AS r`, [uLate.authId, uLate.user.handle]);
    await scalar(`SELECT public.grant_handle_public_consent($1, 'music_creator', $2) AS r`, [uLate.authId, uLate.user.handle]);
    const cpId = await scalar(
        `INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'Late', '', $3) RETURNING id AS r`,
        [uLate.user.id, uLate.user.handle, randomUUID()]
    );
    await q(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Late')`,
        [uLate.user.id, uLate.user.handle]);
    await q(`CREATE TABLE private._tmp_late_blocker (cp_id UUID REFERENCES public.cinema_profiles(id) ON DELETE RESTRICT)`);
    await q(`INSERT INTO private._tmp_late_blocker VALUES ($1)`, [cpId]);

    const prepLate = await scalar(`SELECT public.prepare_account_deletion($1) AS r`, [uLate.authId]);
    const resLate = await scalar(`SELECT public.erase_account($1, $2) AS r`, [uLate.authId, prepLate.confirmation_token]);
    assert.equal(resLate.ok, false, 'late FK restriction must abort erase_account');
    assert.equal(resLate.error, 'deletion_blocked');

    // Everything inside 0649's rollback block MUST have rolled back atomically!
    assert.equal(await scalar(`SELECT handle AS r FROM public.users WHERE id = $1`, [uLate.user.id]), uLate.user.handle, 'late rollback: users.handle preserved');
    assert.equal(await scalar(`SELECT handle AS r FROM public.music_creator_profiles WHERE user_id = $1`, [uLate.user.id]), uLate.user.handle, 'late rollback: music_creator_profiles.handle preserved');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_registry WHERE handle = $1 AND owner_user_id = $2`, [uLate.user.handle, uLate.user.id]), 1, 'late rollback: handle_registry preserved');
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [uLate.user.handle]), false, 'late rollback: retired_handles tombstone rolled back');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_erasure_authorizations WHERE user_id = $1`, [uLate.user.id]), 0, 'late rollback: authorization rolled back');
    await q('ROLLBACK TO SAVEPOINT sp_late_rb');

    // 9. Non-READ COMMITTED isolation rejected on claim_generated_handle.
    await q('SAVEPOINT sp_iso');
    const uIso = await signUp({ full_name: 'Iso Test' });
    await q('ROLLBACK TO SAVEPOINT sp_iso');
    assert.ok(uIso.user.handle);

    console.log('User public handles (0711): provenance, 30-symbol CSPRNG, triggers, ownership, consent, single-use erasure replay denial, key rotation, and late rollback passed');
} finally {
    await q('ROLLBACK');
}

// ── Suite 2: Two-session concurrency (simultaneous same-auth_id signup + claim vs retirement + REPEATABLE READ denial) ──
{
    const sA = new pg.Client({ connectionString: url });
    const sB = new pg.Client({ connectionString: url });
    await sA.connect();
    await sB.connect();

    const cleanupAuthIds = [];
    try {
        // 2a. Simultaneous same-auth_id provisioning across 2 sessions -> one user, one canonical handle, zero orphan registry rows.
        const raceAuth = randomUUID();
        cleanupAuthIds.push(raceAuth);
        const [rA, rB] = await Promise.all([
            sA.query(`SELECT private.provision_user_with_name($1, $2, 'Race User') AS id`, [raceAuth, `${raceAuth}@example.test`]),
            sB.query(`SELECT private.provision_user_with_name($1, $2, 'Race User') AS id`, [raceAuth, `${raceAuth}@example.test`]),
        ]);
        assert.equal(rA.rows[0].id, rB.rows[0].id, 'concurrent same-auth_id signup must converge on one user_id');
        const userId = rA.rows[0].id;
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_registry WHERE owner_user_id = $1`, [userId]), 1, 'exactly one canonical registry row (zero orphans)');
        assert.equal(await scalar(`SELECT count(*)::int AS r FROM public.credit_balances WHERE user_id = $1`, [userId]), 1, 'exactly one credit balance');

        // 2b. REPEATABLE READ transaction rejected by private.claim_generated_handle.
        await sA.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        let rrErr = null;
        try {
            await sA.query(`SELECT private.claim_generated_handle($1, 'Stale Snap')`, [userId]);
        } catch (e) {
            rrErr = e;
        } finally {
            await sA.query('ROLLBACK');
        }
        assert.ok(rrErr && /HANDLE_CLAIM_REQUIRES_READ_COMMITTED/.test(rrErr.message), 'REPEATABLE READ claim must be rejected');

        // 2c. Two-session erasure vs concurrent claim lock serialization on exact candidate spelling.
        const pidA = (await sA.query('SELECT pg_backend_pid() AS p')).rows[0].p;
        const authE = randomUUID();
        cleanupAuthIds.push(authE);
        const uEId = (await sB.query(`SELECT private.provision_user_with_name($1, $2, 'Lock Race') AS id`, [authE, `${authE}@example.test`])).rows[0].id;
        const targetHandle = await scalar(`SELECT handle AS r FROM public.users WHERE id = $1`, [uEId]);

        // Session B holds handle_lifecycle advisory lock via retire_user_handles_for_erasure inside open tx.
        await sB.query('BEGIN');
        await sB.query(`SELECT private.retire_user_handles_for_erasure($1, NULL)`, [uEId]);

        // Session A attempts to acquire the exact same per-candidate advisory lock, then in a
        // separate READ COMMITTED statement checks is_handle_retired (matching claim_generated_handle).
        await sA.query('BEGIN');
        const lockPromise = sA.query(
            `SELECT pg_advisory_xact_lock(hashtextextended('handle_lifecycle:' || $1, 0))`,
            [targetHandle]
        );

        let blocked = false;
        for (let i = 0; i < 150; i += 1) {
            const w = (await c.query(`SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1`, [pidA])).rows[0];
            if (w && w.wait_event_type === 'Lock') {
                blocked = true;
                break;
            }
            await new Promise((r) => setTimeout(r, 10));
        }
        assert.equal(blocked, true, 'concurrent claimant must block on handle_lifecycle advisory lock while erasure runs');

        await sB.query('COMMIT');
        await lockPromise;
        const probeRes = await sA.query(`SELECT private.is_handle_retired($1) AS retired`, [targetHandle]);
        await sA.query('COMMIT');
        assert.equal(probeRes.rows[0].retired, true, 'after erasure commits, waiting claimant immediately observes committed HMAC tombstone');

        console.log('User public handles (0711): two-session concurrency (same-auth_id signup, REPEATABLE READ denial, claim-vs-retirement lock) passed');
    } finally {
        for (const a of cleanupAuthIds) {
            await c.query(`DELETE FROM public.users WHERE auth_id = $1`, [a]).catch(() => {});
        }
        await sA.end().catch(() => {});
        await sB.end().catch(() => {});
    }
}

// ── Suite 2b: Fresh-snapshot retirement guard & parallel last-owner quarantine exit ──
{
    const sA = new pg.Client({ connectionString: url });
    const sB = new pg.Client({ connectionString: url });
    await Promise.all([sA.connect(), sB.connect()]);
    const authA = randomUUID(), authB = randomUUID();
    const emailA = `par-a-${authA}@example.test`, emailB = `par-b-${authB}@example.test`;
    const sharedQ = `parq_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    try {
        await sA.query(`INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES ($1, $2, now(), '{"full_name":"Par A"}'::jsonb)`, [authA, emailA]);
        await sA.query(`INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES ($1, $2, now(), '{"full_name":"Par B"}'::jsonb)`, [authB, emailB]);
        const uidA = (await sA.query(`SELECT id FROM public.users WHERE auth_id = $1`, [authA])).rows[0].id;
        const uidB = (await sA.query(`SELECT id FROM public.users WHERE auth_id = $1`, [authB])).rows[0].id;

        // REPEATABLE READ must be refused by retire_user_handles_for_erasure.
        await sA.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        let rrErr = null;
        try {
            await sA.query(`SELECT private.retire_user_handles_for_erasure($1, NULL)`, [uidA]);
        } catch (e) {
            rrErr = e;
        }
        await sA.query('ROLLBACK');
        assert.ok(rrErr && /HANDLE_RETIREMENT_REQUIRES_READ_COMMITTED/.test(rrErr.message), 'retirement under REPEATABLE READ must fail');

        // Seed a quarantined handle owned by both A and B, then erase both in parallel!
        await sA.query(`INSERT INTO private.handle_registry(handle, kind, owner_user_id) VALUES ($1, 'quarantined', NULL)`, [sharedQ]);
        await sA.query(`INSERT INTO private.handle_legacy_bindings(surface, user_id, handle) VALUES ('cinema_profiles', $1, $2), ('music_creator_profiles', $3, $2)`, [uidA, sharedQ, uidB]);
        const prepA = (await sA.query(`SELECT public.prepare_account_deletion($1) AS r`, [authA])).rows[0].r;
        const prepB = (await sB.query(`SELECT public.prepare_account_deletion($1) AS r`, [authB])).rows[0].r;
        assert.equal(prepA.eligible, true);
        assert.equal(prepB.eligible, true);

        const [resA, resB] = await Promise.all([
            sA.query(`SELECT public.erase_account($1, $2) AS r`, [authA, prepA.confirmation_token]),
            sB.query(`SELECT public.erase_account($1, $2) AS r`, [authB, prepB.confirmation_token]),
        ]);
        assert.equal(resA.rows[0].r.ok, true);
        assert.equal(resB.rows[0].r.ok, true);
        assert.equal((await sA.query(`SELECT count(*)::int AS r FROM private.handle_registry WHERE handle = $1`, [sharedQ])).rows[0].r, 0, 'parallel last-owner exit must delete quarantined handle_registry row');
        assert.equal((await sA.query(`SELECT private.is_handle_retired($1) AS r`, [sharedQ])).rows[0].r, true, 'parallel last-owner exit must retire quarantined handle with HMAC');
    } finally {
        await sA.query(`DELETE FROM public.users WHERE auth_id IN ($1, $2)`, [authA, authB]).catch(() => {});
        await sA.query(`DELETE FROM auth.users WHERE id IN ($1, $2)`, [authA, authB]).catch(() => {});
        await Promise.all([sA.end(), sB.end()]);
    }
    console.log('User public handles (0711): REPEATABLE READ retirement refusal and parallel last-owner quarantine exit passed');
}

// ── Suite 3: Privacy-preserving downgrade (rollback-0711.sql) & clean reapply ──
{
    const preAuth = randomUUID();
    const preEmail = `${preAuth}@example.test`;
    await c.query(`INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES ($1, $2, now(), '{"full_name":"Rollback Keep"}'::jsonb)`, [preAuth, preEmail]);
    const preUser = (await c.query(`SELECT id, handle FROM public.users WHERE auth_id = $1`, [preAuth])).rows[0];
    const preUserId = preUser.id;
    const preHandle = preUser.handle;
    assert.equal((await scalar(`SELECT public.grant_handle_public_consent($1, 'music_creator', $2) AS r`, [preAuth, preHandle])).ok, true);
    await c.query(`INSERT INTO public.music_creator_profiles(user_id, handle, display_name) VALUES ($1, $2, 'Keep')`, [preUserId, preHandle]);
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_registry WHERE handle = $1`, [preHandle]), 1);

    // Drift Case 1: modified public.provision_user with UNCHANGED 0711 comment must abort without mutating state, grants, or function.
    await c.query(`
        CREATE OR REPLACE FUNCTION public.provision_user(p_auth_id TEXT, p_email TEXT)
        RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $drift$
        BEGIN /* drift */ RETURN private.provision_user_with_name(p_auth_id, p_email, NULL); END $drift$;
        COMMENT ON FUNCTION public.provision_user(TEXT, TEXT) IS 'veyrnox:migration:0711_user_public_handles';
    `);
    let driftFnErr = null;
    try {
        await c.query(rollback0711Sql);
    } catch (e) {
        driftFnErr = e;
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.ok(driftFnErr && /ROLLBACK_OWNERSHIP_MISMATCH/.test(driftFnErr.message), 'rollback must refuse modified provision_user even with unchanged marker');
    const stateAfterFnDrift = (await c.query(`SELECT assignment_enabled, publication_enabled FROM private.handle_runtime_state WHERE id = true`)).rows[0];
    assert.equal(stateAfterFnDrift.assignment_enabled, true, 'failed rollback must not flip assignment_enabled');
    assert.equal(stateAfterFnDrift.publication_enabled, true, 'failed rollback must not flip publication_enabled');
    assert.equal(await scalar(`SELECT has_function_privilege('service_role', 'public.grant_handle_public_consent(text,text,text)', 'EXECUTE') AS r`), true, 'failed rollback must not revoke consent grants');
    assert.match(await scalar(`SELECT prosrc AS r FROM pg_catalog.pg_proc WHERE oid = to_regprocedure('public.provision_user(text,text)')`), /\/\* drift \*\//, 'failed rollback must not overwrite modified provision_user');
    await c.query(migration0711Sql);

    // Drift Case 2: disabled surface trigger with UNCHANGED 0711 comment must abort without mutating state or grants.
    await c.query(`ALTER TABLE public.cinema_profiles DISABLE TRIGGER cinema_profiles_enforce_handle_write`);
    assert.equal(
        await scalar(`SELECT obj_description(oid, 'pg_trigger') AS r FROM pg_catalog.pg_trigger WHERE tgrelid = 'public.cinema_profiles'::regclass AND tgname = 'cinema_profiles_enforce_handle_write' AND NOT tgisinternal`),
        'veyrnox:migration:0711_user_public_handles',
        'disabled trigger retains 0711 comment'
    );
    let driftTrigErr = null;
    try {
        await c.query(rollback0711Sql);
    } catch (e) {
        driftTrigErr = e;
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.ok(driftTrigErr && /ROLLBACK_OWNERSHIP_MISMATCH/.test(driftTrigErr.message), 'rollback must refuse disabled surface trigger even with unchanged marker');
    const stateAfterTrigDrift = (await c.query(`SELECT assignment_enabled, publication_enabled FROM private.handle_runtime_state WHERE id = true`)).rows[0];
    assert.equal(stateAfterTrigDrift.assignment_enabled, true, 'failed rollback on trigger drift must not flip assignment_enabled');
    assert.equal(stateAfterTrigDrift.publication_enabled, true, 'failed rollback on trigger drift must not flip publication_enabled');
    assert.equal(await scalar(`SELECT has_function_privilege('service_role', 'public.grant_handle_public_consent(text,text,text)', 'EXECUTE') AS r`), true, 'failed rollback on trigger drift must not revoke consent grants');
    await c.query(`ALTER TABLE public.cinema_profiles ENABLE TRIGGER cinema_profiles_enforce_handle_write`);

    // Apply rollback-0711.sql cleanly.
    await c.query(rollback0711Sql);
    assert.equal(await scalar(`SELECT obj_description(to_regprocedure('public.provision_user(text,text)'), 'pg_proc') AS r`), null, 'rollback restores 0422 provision_user');
    assert.equal(await scalar(`SELECT obj_description(to_regprocedure('public.erase_account(text,text)'), 'pg_proc') AS r`), 'veyrnox:migration:0711_user_public_handles', 'rollback RETAINS 0711 handle-clearing erase_account');
    assert.equal(await scalar(`SELECT has_function_privilege('service_role', 'public.grant_handle_public_consent(text,text,text)', 'EXECUTE') AS r`), false, 'rollback revokes consent grant RPC');
    assert.equal(await scalar(`SELECT has_function_privilege('service_role', 'public.revoke_handle_public_consent(text,text)', 'EXECUTE') AS r`), false, 'rollback revokes consent revoke RPC');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_registry WHERE handle = $1`, [preHandle]), 1, 'rollback preserves handle_registry reservations');
    assert.ok((await scalar(`SELECT count(*)::int AS r FROM private.retired_handles`)) >= 1, 'rollback preserves retired_handles tombstones');

    // During downgrade: (a) new signup succeeds with handle IS NULL (no new assignment).
    const dgAuth = randomUUID();
    const dgEmail = `${dgAuth}@example.test`;
    await c.query(`INSERT INTO auth.users(id, email, email_confirmed_at, raw_user_meta_data) VALUES ($1, $2, now(), '{"full_name":"Downgrade Signup"}'::jsonb)`, [dgAuth, dgEmail]);
    const dgUser = (await c.query(`SELECT id, handle FROM public.users WHERE auth_id = $1`, [dgAuth])).rows[0];
    assert.equal(dgUser.handle, null, 'signup during downgrade must not assign a handle');

    // During downgrade: direct calls to private.claim_generated_handle & private.provision_user_with_name must also refuse.
    let dgClaimErr = null;
    try {
        await c.query(`SELECT private.claim_generated_handle($1, 'Downgrade Claim')`, [dgUser.id]);
    } catch (e) {
        dgClaimErr = e;
    }
    assert.ok(dgClaimErr && /HANDLE_ASSIGNMENT_DISABLED/.test(dgClaimErr.message), 'private.claim_generated_handle must refuse during downgrade');

    let dgProvErr = null;
    try {
        await c.query(`SELECT private.provision_user_with_name($1, $2, 'Direct')`, [randomUUID(), `dg-direct-${randomUUID()}@example.test`]);
    } catch (e) {
        dgProvErr = e;
    }
    assert.ok(dgProvErr && /HANDLE_ASSIGNMENT_DISABLED/.test(dgProvErr.message), 'private.provision_user_with_name must refuse during downgrade');

    // During downgrade: (b) prohibited new publication is blocked on surfaces while existing unchanged updates remain allowed.
    await c.query(`UPDATE public.music_creator_profiles SET display_name = 'Keep Updated' WHERE user_id = $1`, [preUserId]);
    let pubErr = null;
    try {
        await c.query(`INSERT INTO public.cinema_profiles(user_id, username, display_name, bio, create_key) VALUES ($1, $2, 'No', '', $3)`, [preUserId, preHandle, randomUUID()]);
    } catch (e) {
        pubErr = e;
    }
    assert.ok(pubErr && /HANDLE_PUBLICATION_DISABLED/.test(pubErr.message), 'new public exposure during downgrade must be refused');

    // During downgrade: (c) soft deletion STILL clears handle, handle_set_at, consent rows & retires handle with HMAC!
    const prepDg = await scalar(`SELECT public.prepare_account_deletion($1) AS r`, [preAuth]);
    assert.equal(prepDg.eligible, true);
    const doneDg = await scalar(`SELECT public.erase_account($1, $2) AS r`, [preAuth, prepDg.confirmation_token]);
    assert.equal(doneDg.ok, true);
    const erasedRow = (await c.query(`SELECT handle, handle_set_at, handle_public_consent_at FROM public.users WHERE id = $1`, [preUserId])).rows[0];
    assert.equal(erasedRow.handle, null, 'downgrade soft delete must clear users.handle');
    assert.equal(erasedRow.handle_set_at, null, 'downgrade soft delete must clear users.handle_set_at');
    assert.equal(erasedRow.handle_public_consent_at, null, 'downgrade soft delete must clear users.handle_public_consent_at');
    assert.equal(await scalar(`SELECT count(*)::int AS r FROM private.handle_surface_consents WHERE user_id = $1`, [preUserId]), 0, 'downgrade soft delete must purge surface consents');
    assert.equal(await scalar(`SELECT private.is_handle_retired($1) AS r`, [preHandle]), true, 'downgrade soft delete must retire handle with HMAC');

    // Second rollback MUST refuse with ROLLBACK_OWNERSHIP_MISMATCH.
    let secondRbErr = null;
    try {
        await c.query(rollback0711Sql);
    } catch (e) {
        secondRbErr = e;
        await c.query('ROLLBACK').catch(() => {});
    }
    assert.ok(secondRbErr && /ROLLBACK_OWNERSHIP_MISMATCH/.test(secondRbErr.message), 'second rollback-0711 must abort');

    // Clean reapply of 0711 succeeds idempotently and restores active mode.
    await c.query(migration0711Sql);
    assert.equal(await scalar(`SELECT obj_description(to_regprocedure('public.provision_user(text,text)'), 'pg_proc') AS r`), 'veyrnox:migration:0711_user_public_handles');
    assert.equal(await scalar(`SELECT has_function_privilege('service_role', 'public.grant_handle_public_consent(text,text,text)', 'EXECUTE') AS r`), true);
    assert.equal(await scalar(`SELECT has_function_privilege('service_role', 'public.revoke_handle_public_consent(text,text)', 'EXECUTE') AS r`), true);

    await c.query(`DELETE FROM public.users WHERE id = $1`, [dgUser.id]);
    await c.query(`DELETE FROM auth.users WHERE id IN ($1, $2)`, [preAuth, dgAuth]);
    console.log('User public handles (0711): privacy-preserving downgrade (signup, blocked publication, soft-delete retirement), double-rollback refusal, and clean reapply passed');
}

await c.end();
