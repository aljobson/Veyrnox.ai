#!/usr/bin/env node
// 0789: a token without the second factor is refused by the database API once the
// account has a verified authenticator. Runs on the full replay; everything rolls back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw new Error('local DATABASE_URL required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;

// What PostgREST does before a request: take the request's role and claims, then call the guard.
async function request(role, claims) {
    await q('SAVEPOINT request');
    try {
        await q("SELECT set_config('request.jwt.claims',$1,true), set_config('request.jwt.claim.sub',$2,true)", [JSON.stringify({ role, ...claims }), claims.sub ?? '']);
        await q(`SET LOCAL ROLE ${role}`);
        await q('SELECT public.rest_mfa_guard()');
        return 'allowed';
    } catch (error) {
        return `${error.code} ${error.message}`;
    } finally {
        await q('ROLLBACK TO SAVEPOINT request');
    }
}

try {
    await q('BEGIN');
    if (!(await q("SELECT 1 FROM pg_roles WHERE rolname='authenticator'")).length) await q('CREATE ROLE authenticator NOLOGIN');
    await q('CREATE TABLE IF NOT EXISTS auth.mfa_factors(id uuid PRIMARY KEY,user_id uuid,factor_type text,status text)');
    const migration = await readFile(new URL('../packages/db/schema/supabase/0789_rest_mfa_guard.sql', import.meta.url), 'utf8');
    await c.query(migration); await c.query(migration);

    const enrolled = randomUUID(), unfinished = randomUUID(), plain = randomUUID();
    await q("INSERT INTO auth.mfa_factors(id,user_id,factor_type,status) VALUES($1,$2,'totp','verified'),($3,$4,'totp','unverified')",
        [randomUUID(), enrolled, randomUUID(), unfinished]);

    const REFUSED = 'PT403 MFA_REQUIRED';
    const cases = [
        ['enrolled account, password only', 'authenticated', { sub: enrolled, aal: 'aal1' }, REFUSED],
        ['enrolled account, no level in the token', 'authenticated', { sub: enrolled }, REFUSED],
        ['enrolled account, connected app at the first level', 'authenticated', { sub: enrolled, aal: 'aal1', client_id: 'app' }, REFUSED],
        ['enrolled account, second factor given', 'authenticated', { sub: enrolled, aal: 'aal2' }, 'allowed'],
        ['enrolment started but not verified', 'authenticated', { sub: unfinished, aal: 'aal1' }, 'allowed'],
        ['no two-factor on the account', 'authenticated', { sub: plain, aal: 'aal1' }, 'allowed'],
        ['service role', 'service_role', {}, 'allowed'],
        ['anonymous', 'anon', {}, 'allowed'],
    ];
    for (const [name, role, claims, expected] of cases) assert.equal(await request(role, claims), expected, name);

    const [setting] = await q("SELECT rolconfig FROM pg_roles WHERE rolname='authenticator'");
    assert.ok(setting.rolconfig?.includes('pgrst.db_pre_request=public.rest_mfa_guard'), 'PostgREST is told to run the guard');
    console.log(`REST second factor: ${cases.length} request kinds checked; the guard is registered for every request.`);
} finally {
    await q('ROLLBACK').catch(() => {});
    await c.end();
}
