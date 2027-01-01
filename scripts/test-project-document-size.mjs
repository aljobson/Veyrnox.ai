#!/usr/bin/env node
// The project document size ceiling and the daily storage ceiling (0797, ADR-0416).
// Throwaway LOCAL database only; everything is rolled back.
import pg from 'pg';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { jsonbTextBytes } from '../lib/projectOddlingsDocument.js';
import { captionedProject } from '../tests/fixtures/captionedProject.mjs';

const APP_MAX_BYTES = 131072;
const MAX_STORED_BYTES = 163840;
const ODDLINGS_MAX_BYTES = 32768;
const BULK_ROW_CHARS = 16 * 1024 * 1024;

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL must identify a throwaway local test database');
const url = new URL(connectionString);
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !/^\/(rebuild_check|[a-z0-9_]+_test)$/.test(url.pathname)) {
    throw new Error('Document size tests refuse remote databases and non-test database names');
}
const db = new pg.Client({ connectionString });
await db.connect();
let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log(`ok ${passed} - ${name}`); };
const scalar = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const admin = () => db.query('RESET ROLE');
const actor = async (id) => {
    await admin();
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [id]);
    await db.query('SET LOCAL ROLE authenticated');
};
const rejects = async (sql, args, code, detail) => {
    await db.query('SAVEPOINT rejection');
    try {
        await assert.rejects(db.query(sql, args), (error) => error.code === code && (detail === undefined || error.detail === detail), `${code} ${detail || ''}`);
    } finally { await db.query('ROLLBACK TO SAVEPOINT rejection'); }
};
const SAVE = 'SELECT public.save_project_document($1,$2,$3,$4,$5)';
const INSERT = `INSERT INTO public.project_document_versions(project_id, revision, document, actor_id, expected_revision, request_key)
    VALUES($1, $2, $3, $4, $2::integer - 1, $5)`;
const revisions = (project) => scalar('SELECT count(*)::integer FROM public.project_document_versions WHERE project_id=$1', [project]);

/** The same document, padded through a caption's text until Postgres stores exactly `bytes` of JSON text. */
function paddedTo(doc, bytes) {
    const [first, ...rest] = doc.timeline.text;
    const padding = 'x'.repeat(bytes - jsonbTextBytes(doc));
    return { ...doc, timeline: { ...doc.timeline, text: [{ ...first, text: first.text + padding }, ...rest] } };
}

/** 64 MiB of revisions in four rows. Only a table without the size rule and compression takes them: the caller rolls back. */
async function storeBulkRows(project, person, age) {
    await admin();
    await db.query('ALTER TABLE public.project_document_versions DROP CONSTRAINT project_document_versions_document_check');
    await db.query('ALTER TABLE public.project_document_versions ALTER COLUMN document SET STORAGE EXTERNAL');
    await db.query(
        `INSERT INTO public.project_document_versions(project_id, revision, document, actor_id, created_at, expected_revision, request_key)
         SELECT $1, g, jsonb_build_object('pad', repeat('x', $2::integer)), $3, now() - $4::interval, g - 1, 'bulk-row-' || g
         FROM generate_series(1, 4) g`, [project, BULK_ROW_CHARS, person, age]);
}

async function newPerson() {
    await admin();
    const id = randomUUID();
    await db.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [id, `size-${id}@example.invalid`]);
    const workspace = await scalar('SELECT w.id FROM public.workspaces w JOIN public.organisations o ON o.id=w.organisation_id WHERE o.owner_id=$1', [id]);
    const project = async (name) => {
        await admin();
        return scalar('INSERT INTO public.projects(workspace_id, owner_id, name) VALUES($1,$2,$3) RETURNING id', [workspace, id, name]);
    };
    return { id, project };
}

try {
    await db.query('BEGIN');
    await db.query('GRANT USAGE ON SCHEMA auth TO authenticated');
    const owner = await newPerson();
    const project = await owner.project('Long talk');
    const long = captionedProject(project, 150);

    await check('150 captions with word timing save, reopen and replay without a second revision', async () => {
        assert.ok(jsonbTextBytes(long) > APP_MAX_BYTES, 'the stored text is over 128 KiB, so a 128 KiB ceiling here would refuse it');
        await actor(owner.id);
        const saved = await scalar(SAVE, [project, 0, long, 'size-long-save', null]);
        assert.equal(saved.revision, 1);
        assert.deepEqual(await scalar('SELECT document FROM public.project_document_versions WHERE project_id=$1 AND revision=1', [project]), long);
        const again = await scalar(SAVE, [project, 0, long, 'size-long-save', null]);
        assert.equal(again.idempotent, true);
        assert.equal(again.revision, 1);
        assert.equal(await revisions(project), 1);
        await rejects(SAVE, [project, 0, { ...long, brief: 'Changed' }, 'size-long-save', null], 'PT409');
    });

    await check('a long revision and a short one both restore as new revisions', async () => {
        const short = captionedProject(project, 2, { wordTiming: false });
        assert.equal((await scalar(SAVE, [project, 1, short, 'size-short-save', null])).revision, 2);
        const restored = await scalar(SAVE, [project, 2, null, 'size-restore-long', 1]);
        assert.equal(restored.revision, 3);
        assert.equal(restored.restored_from, 1);
        assert.deepEqual(restored.document, long);
        assert.equal((await scalar(SAVE, [project, 2, null, 'size-restore-long', 1])).idempotent, true);
        assert.deepEqual((await scalar(SAVE, [project, 3, null, 'size-restore-short', 2])).document, short);
    });

    await check('the ceiling is exact: 163,840 stored bytes save, one more is refused and writes nothing', async () => {
        const edge = await owner.project('Edge');
        await actor(owner.id);
        const exact = paddedTo(captionedProject(edge, 150), MAX_STORED_BYTES);
        assert.equal(await scalar('SELECT octet_length($1::jsonb::text)', [exact]), MAX_STORED_BYTES);
        assert.equal((await scalar(SAVE, [edge, 0, exact, 'size-edge-exact', null])).revision, 1);
        await rejects(SAVE, [edge, 1, paddedTo(captionedProject(edge, 150), MAX_STORED_BYTES + 1), 'size-edge-over', null], 'PT400');
        assert.equal(await revisions(edge), 1);
    });

    await check('numbers written out in full count towards the ceiling, and the counter agrees with Postgres', async () => {
        const numbers = await owner.project('Numbers');
        const placedAt = (x) => {
            const doc = captionedProject(numbers, 150);
            return { ...doc, timeline: { ...doc.timeline, text: doc.timeline.text.map((title) => ({ ...title, x })) } };
        };
        const leftover = placedAt(0.3 - 0.2 - 0.1 + 1e-7), tiny = placedAt(Number.MIN_VALUE);
        for (const doc of [leftover, tiny]) {
            assert.ok(Buffer.byteLength(JSON.stringify(doc)) <= APP_MAX_BYTES, 'the JSON alone fits the app limit');
            assert.equal(await scalar('SELECT octet_length($1::jsonb::text)', [doc]), jsonbTextBytes(doc));
        }
        await actor(owner.id);
        assert.equal((await scalar(SAVE, [numbers, 0, leftover, 'size-number-leftover', null])).revision, 1);
        assert.ok(jsonbTextBytes(tiny) > MAX_STORED_BYTES);
        await rejects(SAVE, [numbers, 1, tiny, 'size-number-tiny', null], 'PT400');
    });

    await check('the table itself holds the same ceiling, and Oddlings keep 32 KiB', async () => {
        const direct = await owner.project('Direct');
        const over = paddedTo(captionedProject(direct, 150), MAX_STORED_BYTES + 1);
        await rejects(INSERT, [direct, 1, over, owner.id, 'size-direct-over'], '23514');
        const oddlings = (bytes) => {
            const base = { schema_version: 4, project_id: direct, oddlings: '' };
            return { ...base, oddlings: 'x'.repeat(bytes - jsonbTextBytes(base)) };
        };
        await rejects(INSERT, [direct, 1, oddlings(ODDLINGS_MAX_BYTES + 1), owner.id, 'size-oddlings-over'], '23514');
        await db.query(INSERT, [direct, 1, oddlings(ODDLINGS_MAX_BYTES), owner.id, 'size-oddlings-exact']);
        assert.equal(await scalar("SELECT convalidated FROM pg_constraint WHERE conname='project_document_versions_document_check'"), true);
    });

    await check('a person who stored 64 MiB in the last day is refused until it ages out; nobody else is', async () => {
        const daily = await owner.project('Daily'), bulk = await owner.project('Bulk');
        const doc = captionedProject(daily, 1, { wordTiming: false });
        await db.query('SAVEPOINT bulk_rows');
        await storeBulkRows(bulk, owner.id, '25 hours');
        await actor(owner.id);
        assert.equal((await scalar(SAVE, [daily, 0, doc, 'size-daily-first', null])).revision, 1, 'rows older than a day do not count');
        await admin();
        await db.query('ALTER TABLE public.project_document_versions DISABLE TRIGGER project_document_immutable');
        await db.query("UPDATE public.project_document_versions SET created_at=now() - interval '2 hours' WHERE project_id=$1", [bulk]);
        const audits = () => scalar('SELECT count(*)::integer FROM public.audit_events WHERE actor_id=$1', [owner.id]);
        const before = await audits();
        await actor(owner.id);
        await rejects(SAVE, [daily, 1, { ...doc, brief: 'Second' }, 'size-daily-second', null], 'PT429', 'daily_document_bytes');
        await rejects(SAVE, [daily, 1, null, 'size-daily-restore', 1], 'PT429', 'daily_document_bytes');
        assert.equal((await scalar(SAVE, [daily, 0, doc, 'size-daily-first', null])).idempotent, true, 'a replay still answers');
        await admin();
        assert.equal(await audits(), before);
        assert.equal(await revisions(daily), 1);
        await rejects(INSERT, [daily, 2, doc, owner.id, 'size-daily-direct'], 'PT429', 'daily_document_bytes');
        const other = await newPerson(), theirs = await other.project('Theirs');
        await actor(other.id);
        assert.equal((await scalar(SAVE, [theirs, 0, captionedProject(theirs, 1), 'size-other-save', null])).revision, 1);
        await admin();
        await db.query('ROLLBACK TO SAVEPOINT bulk_rows');
    });

    await check('a paid save refused for storage takes no credits and writes nothing', async () => {
        const PAID_SAVE = 'SELECT public.save_paid_project_document($1,$2,$3,$4,$5)';
        const payer = await newPerson(), paid = await payer.project('Paid'), bulk = await payer.project('Paid bulk');
        const args = [paid, 0, captionedProject(paid, 1), 'size-paid-save', 5];
        await admin();
        const user = await scalar('SELECT id FROM public.users WHERE auth_id=$1', [payer.id]);
        await db.query('SAVEPOINT paid_rows');
        await db.query('UPDATE public.editor_manual_commit_config SET enabled=true');
        // auth.mfa_factors is Supabase's own table and is not in a rebuilt schema, so the payer has already proved it.
        await db.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: payer.id, aal: 'aal2' })]);
        await db.query("SELECT public.ledger_grant($1, 10, 'grant:test', 'size-paid-grant')", [user]);
        const state = async () => {
            await admin();
            return scalar(`SELECT jsonb_build_object(
                'balance', (SELECT to_jsonb(b) FROM public.credit_balances b WHERE b.user_id=$1),
                'ledger', (SELECT count(*) FROM public.ledger_entries WHERE user_id=$1),
                'jobs', (SELECT count(*) FROM public.jobs WHERE user_id=$1),
                'receipts', (SELECT count(*) FROM public.editor_manual_commit_receipts WHERE user_id=$1),
                'operations', (SELECT count(*) FROM public.editor_manual_commit_operations WHERE user_id=$1),
                'revisions', (SELECT count(*) FROM public.project_document_versions WHERE project_id=$2))`, [user, paid]);
        };
        const before = await state();
        assert.equal(before.balance.balance, 10);
        // The same save with room to store it does charge, so the refusal below is what keeps the credits.
        await db.query('SAVEPOINT room');
        await actor(payer.id);
        assert.equal((await scalar(PAID_SAVE, args)).credits, 5);
        const charged = await state();
        assert.deepEqual([charged.balance.balance, charged.jobs, charged.operations, charged.revisions], [5, 1, 1, 1]);
        await db.query('ROLLBACK TO SAVEPOINT room');
        await storeBulkRows(bulk, payer.id, '2 hours');
        await actor(payer.id);
        await rejects(PAID_SAVE, args, 'PT429', 'daily_document_bytes');
        assert.deepEqual(await state(), before);
        await db.query('ROLLBACK TO SAVEPOINT paid_rows');
    });

    await check('no browser role can call the storage check', async () => {
        for (const role of ['anon', 'authenticated', 'service_role']) {
            assert.equal(await scalar("SELECT has_function_privilege($1, 'private.project_document_daily_bytes()', 'EXECUTE')", [role]), false, role);
        }
    });
} finally {
    await db.query('ROLLBACK').catch(() => {});
    await db.end();
}
console.log(`${passed} project document size checks passed (fixtures rolled back)`);
