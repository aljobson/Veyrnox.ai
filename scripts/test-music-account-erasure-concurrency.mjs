#!/usr/bin/env node
/**
 * A report against a person's Music content and their account erasure, on two connections (0649).
 * Committed fixtures live only in an isolated database; the supplied one is never written.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required (local replay database)');
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw new Error('Local test database required');
const dbName = `music_erasure_${randomUUID().replaceAll('-', '')}`;
const isolated = new URL(url); isolated.pathname = `/${dbName}`;
const admin = new pg.Client({ connectionString: url });
let created = false, a, b;

const val = async (client, sql, args = []) => Object.values((await client.query(sql, args)).rows[0])[0];

async function signUp() {
    const authId = randomUUID();
    await a.query('INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ($1, $2, now())', [authId, `${authId}@example.test`]);
    return { authId, userId: await val(a, 'SELECT id FROM public.users WHERE auth_id = $1', [authId]) };
}

/** An owner with one reportable album and a deletion token, plus somebody to report it. */
async function fixture() {
    const owner = await signUp(), reporter = await signUp();
    const album = await val(a, `INSERT INTO public.music_albums (user_id, title, create_key) VALUES ($1, 'Album', $2) RETURNING id`,
        [owner.userId, randomUUID()]);
    const plan = await val(a, 'SELECT public.prepare_account_deletion($1)', [owner.authId]);
    assert.equal(plan.eligible, true, JSON.stringify(plan));
    return { owner, reporter, album, token: plan.confirmation_token };
}

const report = (client, f) => client.query(`INSERT INTO public.music_album_reports (album_id, reporter_id, category, details, idempotency_key)
    VALUES ($1, $2, 'other', 'Fixture report', $3)`, [f.album, f.reporter.userId, randomUUID()]);
const erase = (client, f) => val(client, 'SELECT public.erase_account($1, $2)', [f.owner.authId, f.token]);

/** `first` holds a transaction open; `second` must wait for it, then see what it committed. */
async function race(first, second) {
    await a.query('BEGIN');
    await first(a);
    let settled = false;
    const waiting = second(b).then((value) => ({ value }), (error) => ({ error })).finally(() => { settled = true; });
    await delay(500);
    assert.equal(settled, false, 'the second writer waits');
    await a.query('COMMIT');
    return waiting;
}

await admin.connect();
try {
    await admin.query(`CREATE DATABASE ${dbName} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`); created = true;
    await promisify(execFile)(process.execPath, ['scripts/replay-migrations.mjs'], {
        cwd: new URL('..', import.meta.url), env: { ...process.env, DATABASE_URL: isolated.href }, maxBuffer: 8 * 1024 * 1024,
    });
    a = new pg.Client({ connectionString: isolated.href }); b = new pg.Client({ connectionString: isolated.href });
    await a.connect(); await b.connect();
    await b.query("SET statement_timeout='10s'");

    // The report is first: the erasure waits, then refuses.
    const reported = await fixture();
    const refused = await race((client) => report(client, reported), (client) => erase(client, reported));
    assert.deepEqual(refused.value?.blockers, ['open_report'], JSON.stringify(refused.value || refused.error?.message));

    // The erasure is first: the report waits, then is turned away.
    const erased = await fixture();
    const late = await race(async (client) => assert.equal((await erase(client, erased)).ok, true), (client) => report(client, erased));
    assert.equal(late.error?.code, '23514', late.error?.message || 'the late report was accepted');
    assert.equal(await val(a, 'SELECT count(*)::int FROM public.music_album_reports WHERE album_id = $1', [erased.album]), 0);

    console.log('music account erasure concurrency: ok');
} finally {
    await a?.end(); await b?.end();
    if (created) await admin.query(`DROP DATABASE ${dbName}`);
    await admin.end();
}
