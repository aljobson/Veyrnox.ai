#!/usr/bin/env node
// 0172 (docs/product/ISSUES.md S5): a new function is not callable by PUBLIC,
// anon or authenticated unless a migration grants it on purpose. Runs against
// the full migration replay (ledger-tests.yml). Every fixture is rolled back.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const can = async (role, fn) => (await q('SELECT has_function_privilege($1, $2, $3) AS p', [role, fn, 'EXECUTE']))[0].p;

// Every function the browser roles may call, each granted explicitly by the
// migration named. A new entry here is a deliberate decision, not a default.
const BROWSER_CALLABLE = new Set([
    // ADR-0362: deliberate tenant-JWT wrappers and their private implementations.
    'public.reserve_project_file(uuid,text,bigint,text)',
    'private.reserve_project_file(uuid,text,bigint,text)',
    'public.consume_project_file_inspection(uuid,uuid)',
    'private.consume_project_file_inspection(uuid,uuid)',
    'public.set_pro_project_head(uuid,integer,uuid,text)',
    'private.set_pro_project_head(uuid,integer,uuid,text)',

    'public.applied_migration_names()',         // 0034, anon: migration-ledger CI check
    'public.catalog_watch()',                   // 0030, anon: fal-catalog-watch; active fal rows only since 0256
    'public.reconcile_status()',                // 0128, anon: reconcile-watch
    'public.spend_watch_status()',              // 0444, anon: spend-watch; verdict only, no figures (ADR-0328)
    'public.unknown_jobs_status()',             // 0688, anon: staff alert; two fixed words, no figures (ADR-0401)
    'public.recovery_status()',                 // 0131, anon: recovery-health
    'public.rest_mfa_guard()',                  // 0789, every API role: PostgREST runs it before each request
    // ADR-0245 film studio cloud
    // ADR-0361 required client-version overloads; legacy signatures delegate with 4.
    'public.save_music_beat_project(uuid,integer,text,text,text,text,integer)',
    'public.remove_music_beat_project(uuid,integer,integer)',
    'private.save_music_beat_project(uuid,integer,text,text,text,text,integer)',
    'private.remove_music_beat_project(uuid,integer,integer)',
    // ADR-0345 music beat cloud
    'public.save_music_beat_project(uuid,integer,text,text,text,text)',
    'private.save_music_beat_project(uuid,integer,text,text,text,text)',
    'public.remove_music_beat_project(uuid,integer)',
    'private.remove_music_beat_project(uuid,integer)',
    'public.reserve_music_beat_take(uuid,text,bigint,numeric)',
    'private.reserve_music_beat_take(uuid,text,bigint,numeric)',
    'public.confirm_music_beat_take(uuid,uuid,bigint)',
    'private.confirm_music_beat_take(uuid,uuid,bigint)',
    'public.read_music_beat_take(uuid,uuid)',
    'private.read_music_beat_take(uuid,uuid)',
    'public.save_film_studio(uuid,integer,text,text,text)',
    'public.remove_film_studio(uuid,integer)',
    'private.save_film_studio(uuid,integer,text,text,text)',
    'private.remove_film_studio(uuid,integer)',
    'public.create_project(uuid,text,text)',    // 0135+, authenticated: tenant wrappers (ADR-0051)
    'public.mutate_project(uuid,integer,text,boolean)',
    'public.save_project_document(uuid,integer,jsonb,text,integer)',
    // 0622: authenticated manual-editor reserve/finalize/cancel/status wrappers. Their
    // private implementations repeat the same actor/project role checks.
    'public.quote_manual_editor_commit(uuid,jsonb)',
    'public.save_paid_project_document(uuid,integer,jsonb,text,integer)',
    'public.manual_editor_commit_status(uuid,text)',
    'public.finalize_manual_editor_commit(uuid,text)',
    'public.begin_manual_editor_delivery(uuid,text)',
    'public.cancel_manual_editor_commit(uuid,text)',
    'private.quote_manual_editor_commit(uuid,jsonb)',
    'private.save_paid_project_document(uuid,integer,jsonb,text,integer)',
    'private.manual_editor_commit_status(uuid,text)',
    'private.finalize_manual_editor_commit(uuid,text)',
    'private.begin_manual_editor_delivery(uuid,text)',
    'private.cancel_manual_editor_commit(uuid,text)',
    'public.reserve_project_asset(uuid,text,bigint,text)',
    'public.consume_project_asset_inspection(uuid,uuid)',
    'private.create_project(uuid,text,text)',
    'private.mutate_project(uuid,integer,text,boolean)',
    'public.create_project_folder(uuid,uuid,text,text)',
    'public.mutate_project_folder(uuid,integer,text,boolean)',
    'public.move_project_to_folder(uuid,integer,uuid)',
    'private.create_project_folder(uuid,uuid,text,text)',
    'private.mutate_project_folder(uuid,integer,text,boolean)',
    'private.move_project_to_folder(uuid,integer,uuid)',
    'private.save_project_document(uuid,integer,jsonb,text,integer)',
    'private.reserve_project_asset(uuid,text,bigint,text)',
    'private.org_role(uuid)',
    'private.workspace_role(uuid)',
    'private.project_role(uuid)',
    // 0285: actor-owned private Library renders; only the Worker settles inspection.
    'public.reserve_editor_library_render(text,text,bigint,boolean,text)',
    'private.reserve_editor_library_render(text,text,bigint,boolean,text)',
    'public.read_editor_library_renders(uuid)',
    'private.read_editor_library_renders(uuid)',
    'private.editor_render_available(uuid,uuid,text)',
    'public.remove_editor_library_render(uuid)',
    'private.remove_editor_library_render(uuid)',
    'private.music_owns_user(uuid)',            // 0457: authenticated, RLS-only Music ownership helper
    // 0280: authenticated, RLS-scoped brand/review invokers and their private operations.
    'public.read_editor_brand_kit(uuid)',
    'public.save_editor_brand_kit(uuid,integer,jsonb,text)',
    'public.read_editor_review(uuid,integer,uuid)',
    'public.add_editor_review_comment(uuid,integer,integer,text,text)',
    'public.resolve_editor_review_comment(uuid,uuid,integer,boolean,text)',
    'private.read_editor_brand_kit(uuid)',
    'private.save_editor_brand_kit(uuid,integer,jsonb,text)',
    'private.read_editor_review(uuid,integer,uuid)',
    'private.add_editor_review_comment(uuid,integer,integer,text,text)',
    'private.resolve_editor_review_comment(uuid,uuid,integer,boolean,text)',
]);

try {
    const migration = await readFile(new URL('../packages/db/schema/supabase/0172_default_execute_revoke_public.sql', import.meta.url), 'utf8');
    await c.query('BEGIN'); await c.query(migration); await c.query(migration); await c.query('ROLLBACK');

    // A function created now, in either schema, is callable by no browser role.
    await c.query('BEGIN');
    await q('CREATE FUNCTION public.zz_probe_0172() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$');
    await q('CREATE FUNCTION private.zz_probe_0172() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$');
    for (const fn of ['public.zz_probe_0172()', 'private.zz_probe_0172()']) {
        for (const role of ['public', 'anon', 'authenticated']) assert.equal(await can(role, fn), false, `${role} on ${fn}`);
    }
    await c.query('ROLLBACK');

    // Control: with PUBLIC's default restored, the same probe leaks to anon —
    // the check above is not passing by accident.
    await c.query('BEGIN');
    await q('ALTER DEFAULT PRIVILEGES GRANT EXECUTE ON FUNCTIONS TO PUBLIC');
    await q('CREATE FUNCTION public.zz_probe_0172() RETURNS int LANGUAGE sql AS $$ SELECT 1 $$');
    assert.equal(await can('anon', 'public.zz_probe_0172()'), true);
    await c.query('ROLLBACK');

    // Today's surface: nothing outside the allowlist, extension members aside.
    const exposed = await q(`
        SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS fn,
               pg_catalog.oidvectortypes(p.proargtypes) AS types, n.nspname, p.proname
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('public', 'private')
          AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
          AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))`);
    const unexpected = exposed
        .map((r) => `${r.nspname}.${r.proname}(${r.types.replace(/\s+/g, '').replace(/character varying/g, 'varchar')})`)
        .filter((sig) => !BROWSER_CALLABLE.has(sig));
    assert.deepEqual(unexpected, [], 'functions callable by anon/authenticated without an allowlist entry');
    assert.equal(await can('public', 'public.ledger_entries_append_only()'), false);
    // Publish kits are deliberately outside the tenant-JWT editor surface.
    for (const fn of ['public.set_social_brand_kit_link(text,uuid,uuid)', 'public.get_social_brand_kit(text,uuid)', 'private.social_kit_workspace_role(uuid,uuid)']) {
        for (const role of ['anon', 'authenticated']) assert.equal(await can(role, fn), false);
        assert.equal(await can('service_role', fn), true);
    }
    for (const role of ['anon', 'authenticated']) {
        for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) {
            assert.equal((await q("SELECT has_table_privilege($1,'public.social_brand_kit_links',$2) AS p", [role, privilege]))[0].p, false);
        }
    }

    console.log(`Default privileges: new functions in public/private are not callable by PUBLIC/anon/authenticated; ${exposed.length} browser-callable functions, all allowlisted.`);
} finally { await c.end(); }
