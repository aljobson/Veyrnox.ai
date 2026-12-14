// Shared fixtures for the three test-unknown-submit-*.mjs scripts (0688, ADR-0401) and
// test-fal-ended-place.mjs (0693, ADR-0402).
// They write committed rows and change shared settings, so they refuse anything but a
// disposable local database.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) {
    throw new Error('a disposable local DATABASE_URL is required');
}
export const MIGRATION = new URL('../../packages/db/schema/supabase/0688_unknown_submit_settle.sql', import.meta.url);
export const GUIDES = ['provider-spend-guards', 'fal-ended-places'].map((n) => new URL(`../../docs/operations/${n}.md`, import.meta.url));
export const UNKNOWN = 'provider_outcome_unknown';
export const EXPIRED = 'provider_outcome_expired';
export const FAL = { model: 'uat-sfx-fal', endpoint: 'fal-ai/flux-2-pro' };
export const FREE = 'uat-sfx-free';

export const pool = new pg.Pool({ connectionString: url, max: 12 });
// A check that fails closes its connections while a query may still wait; that must not end the whole run.
export const connect = async () => { const c = new pg.Client({ connectionString: url }); c.on('error', () => {}); await c.connect(); return c; };
/** Start a query that has to wait. It is awaited later, so a check that fails before that stays a normal failure. */
export const later = (c, sql, args = []) => { const p = c.query(sql, args); p.catch(() => {}); return p; };
export const q = async (sql, args = []) => (await pool.query(sql, args)).rows;
export const one = async (sql, args = []) => (await q(sql, args))[0];
export const val = async (sql, args = []) => { const r = await one(sql, args); return r && Object.values(r)[0]; };

let failed = 0, passed = 0;
export async function check(name, run) {
    try {
        await reset();
        await run();
        passed++; console.log(`  ok ${name}`);
    } catch (e) { failed++; console.error(`  FAIL ${name}: ${e.message.split('\n').slice(0, 12).join(' | ')}`); }
}
export async function finish() {
    console.log(`${passed} passed, ${failed} failed`);
    await pool.end();
    if (failed) process.exitCode = 1;
}

/** SQL block `name` of the operator guides: the tests run what staff will run. */
export async function guideSql(name) {
    const text = (await Promise.all(GUIDES.map((g) => readFile(g, 'utf8').catch(() => '')))).join('\n');
    const found = text.match(new RegExp(`<!-- sql:${name} -->\\s*\`\`\`sql\\n([\\s\\S]*?)\`\`\``));
    assert.ok(found, `guide block ${name} is missing`);
    return found[1];
}

/** What staff paste for `<encoded id>`: the real output of the script, for an id copied from a supplier. */
export function encodedId(id) {
    const r = spawnSync(process.execPath, [new URL('../encode-supplier-id.mjs', import.meta.url).pathname], { input: `${id}\n`, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
}

/** One-time setup: generous supplier ceilings, and the two models the fixtures need. */
export async function setup() {
    await q(`UPDATE public.provider_spend_policy SET user_hour_microusd=1000000000,user_day_microusd=1000000000,
        global_hour_microusd=1000000000,global_day_microusd=1000000000`);
    await q('UPDATE public.provider_spend_provider_policy SET admission_open=true,hour_microusd=1000000000,day_microusd=1000000000');
    await q('ALTER TABLE public.model_catalog DROP CONSTRAINT IF EXISTS model_catalog_zero_free_allowance_check');
    await q('ALTER TABLE public.model_catalog DROP CONSTRAINT IF EXISTS model_catalog_zero_free_budget_check');
    for (const [id, provider, endpoint, cost, perDay] of [[FAL.model, 'fal', FAL.endpoint, 0.03, 0], [FREE, 'crun', 'crun:uat/sfx-free', 0.01, 20]]) {
        await q(`INSERT INTO public.model_catalog(id,name,provider,provider_endpoint,modality,credits_5s,provider_cost_per_unit,cost_unit,
            gated_flag,active,free_allowance_per_day,free_allowance_daily_budget)
            VALUES($1,'Unknown submit test',$6,$2,'text-to-image',10,$3,'per_generation',false,true,$4,$5) ON CONFLICT(id) DO NOTHING`,
            [id, endpoint, cost, perDay, perDay * 5, provider]);
    }
    for (const c of ['daily_budget_microusd', 'daily_limit', 'outstanding_limit']) {
        await q(`ALTER TABLE public.fal_capacity_policy DROP CONSTRAINT IF EXISTS fal_capacity_policy_${c}_check`);
    }
    await q(`UPDATE public.fal_capacity_policy SET enabled=true,provider_account='test',model_id=$1,outstanding_limit=10000,
        daily_limit=100000,daily_budget_microusd=1000000000`, [FAL.model]);
    await q("UPDATE public.model_catalog SET active=true WHERE id IN ('ace-step','suno-sounds')");
}

/** Leaves no unknown job, settlement or alert behind, and the switch on with the shipped limits. */
export async function reset() {
    await q("UPDATE public.jobs SET state='FAILED',error_code='test_done' WHERE state='DEBITED'");
    if (!await val("SELECT to_regclass('public.unknown_submit_policy') IS NOT NULL")) return;
    await q('DELETE FROM public.unknown_submit_settlements');
    await q("DELETE FROM public.security_alerts WHERE rule_id='SEC-009'");
    await q(`INSERT INTO public.unknown_submit_policy(updated_by) VALUES('test') ON CONFLICT DO NOTHING`);
    await policy({ enabled: true, hold_minutes: 15, batch_limit: 25, daily_refund_limit: 5 });
}
export async function policy(fields) {
    const names = Object.keys(fields);
    await q(`UPDATE public.unknown_submit_policy SET ${names.map((n, i) => `${n}=$${i + 1}`).join(',')},updated_by='test'`, Object.values(fields));
}

export async function user(credits = 1000) {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    const id = await val('SELECT id FROM public.users WHERE auth_id=$1', [auth]);
    assert.equal((await val("SELECT public.ledger_grant($1,$2,'grant:test',$3)", [id, credits, randomUUID()])).ok, true);
    // A free use needs the sign-up grant.
    await q("INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason) VALUES($1,1,1,'grant:signup')", [id]);
    await q('UPDATE public.credit_balances SET balance=balance+1,free_balance=free_balance+1 WHERE user_id=$1', [id]);
    return { id, auth };
}
/** Minutes are ages: created and marked that many minutes ago. */
export async function age(id, marked, created = marked) {
    const ago = (m) => `now()-interval '1 second'*${Math.round(m * 60)}`;
    await q(`UPDATE public.jobs SET created_at=${ago(created)},updated_at=${ago(marked)} WHERE id=$1`, [id]);
    for (const t of ['fal_dispatch', 'crun_dispatch']) {
        await q(`UPDATE public.${t} SET resolved_at=${ago(marked)} WHERE job_id=$1 AND resolved_at IS NOT NULL`, [id]);
    }
}
export const mark = (id) => val('SELECT public.job_submit_rejected($1,$2)', [id, UNKNOWN]);
export async function sounds(u, { marked = 16, created = marked, key = `sfx.${randomUUID()}`, inputs = {}, model = 'suno-sounds', credits = 4 } = {}) {
    const r = await val("SELECT public.ledger_debit($1,$2,$3,'debit:generation',$4,$5::jsonb)", [u.id, key, credits, model, JSON.stringify(inputs)]);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal((await mark(r.job_id)).ok, true);
    await age(r.job_id, marked, created);
    return r.job_id;
}
export async function freeJob(u, { marked = 16, created = marked } = {}) {
    const r = await val("SELECT public.submit_free_job($1,$2,$3,'{}'::jsonb)", [u.id, `free.${randomUUID()}`, FREE]);
    assert.equal(r.taken, true, JSON.stringify(r));
    await mark(r.job_id);
    await age(r.job_id, marked, created);
    return r.job_id;
}
/** A fal job whose durable send record reached `outcome` (UNKNOWN unless told otherwise). */
export async function fal(u, { marked = 16, created = marked, outcome = UNKNOWN } = {}) {
    const inputs = { prompt: 'test' };
    const r = await val('SELECT public.admit_fal_dispatch($1,$2,$3,$4,$4,$5,false)', [u.id, randomUUID(), FAL.model, inputs, FAL.endpoint]);
    assert.equal(r.ok, true, JSON.stringify(r));
    const token = (await val('SELECT public.claim_fal_dispatch($1)', [r.job_id])).attempt_token;
    if (outcome === UNKNOWN) assert.equal((await val("SELECT public.record_fal_dispatch($1,$2,'UNKNOWN',NULL)", [r.job_id, token])).ok, true);
    await age(r.job_id, marked, created);
    return { id: r.job_id, token };
}
/** One Music request; songs=2 asks for the two-song form. Each job is UNKNOWN when `unknown` holds its position. */
export async function music(u, { marked = 16, created = marked, unknown = [0], songs = 1 } = {}) {
    const quote = await val("SELECT public.music_create_quote($1,'test song',NULL,'ace-step')", [u.auth]);
    assert.equal(quote.ok, true, JSON.stringify(quote));
    const r = await val('SELECT public.music_submit_pair($1,$2,$3)', [u.auth, quote.quote_id, `song.${randomUUID()}`]);
    assert.equal(r.ok, true, JSON.stringify(r));
    const jobs = [...r.job_ids];
    assert.equal(jobs.length, 1);
    if (songs === 2) jobs.push(await secondSong(u, r));
    const tokens = [];
    for (const [i, id] of jobs.entries()) {
        if (!unknown.includes(i)) continue;
        tokens[i] = (await val('SELECT public.claim_crun_dispatch($1)', [id])).attempt_token;
        assert.equal((await val("SELECT public.record_crun_dispatch($1,$2,'UNKNOWN')", [id, tokens[i]])).ok, true);
        await age(id, marked, created);
    }
    return { jobs, tokens, request: r.request_id };
}
/** Today's requests always ask for one song; older rows hold two. Adds the second job in that older form. */
async function secondSong(u, r) {
    const d = await val("SELECT public.ledger_debit($1,$2,credits,'debit:music_generation',model_id,inputs) FROM public.jobs WHERE id=$3",
        [u.id, `song.${randomUUID()}.2`, r.job_ids[0]]);
    assert.equal(d.ok, true, JSON.stringify(d));
    await q('UPDATE public.music_generation_requests SET output_count=2 WHERE id=$1', [r.request_id]);
    await q('INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id) VALUES($1,$2,2,$3)', [u.id, r.request_id, d.job_id]);
    await q('INSERT INTO public.crun_dispatch(job_id,endpoint,payload) SELECT $1,endpoint,payload FROM public.crun_dispatch WHERE job_id=$2', [d.job_id, r.job_ids[0]]);
    return d.job_id;
}

export const settle = async () => {
    const r = await val('SELECT public.settle_unknown_submits()');
    assert.equal(r.ok, true);
    return r;
};
/** A new key for each call, as staff take it from a new list. Give a key to send the same command again. */
export const release = (id, by = 'Alex', reason = 'not_found_at_supplier', key = randomUUID()) =>
    val('SELECT public.release_unknown_submit($1,$2,$3,$4)', [id, by, reason, key]);
export const status = async () => { const r = await val('SELECT public.unknown_jobs_status()'); return `${r.status} ${r.reason}`; };
export const job = (id) => one('SELECT state::text,error_code,provider_job_id FROM public.jobs WHERE id=$1', [id]);
export const record = (id) => one('SELECT * FROM public.unknown_submit_settlements WHERE job_id=$1', [id]);
export const refunds = (id) => q("SELECT delta,reason FROM public.ledger_entries WHERE job_id=$1 AND delta>0", [id]);
export const balance = (u) => val('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id]);
export const alerts = () => q("SELECT entity,event_count,status,dedup_key,title,severity,tags FROM public.security_alerts WHERE rule_id='SEC-009'");

/** Everything settle could touch for one job and its account, as text: equal means nothing changed. */
export const picture = (id) => val(`SELECT jsonb_build_object('job',to_jsonb(j),
    'fal',(SELECT to_jsonb(d) FROM public.fal_dispatch d WHERE d.job_id=j.id),'crun',(SELECT to_jsonb(d) FROM public.crun_dispatch d WHERE d.job_id=j.id),
    'video',(SELECT to_jsonb(d) FROM public.music_video_dispatch d WHERE d.job_id=j.id),
    'lip',(SELECT to_jsonb(d) FROM public.music_video_lip_sync_dispatch d WHERE d.job_id=j.id),
    'ledger',(SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM public.ledger_entries l WHERE l.user_id=j.user_id),
    'balance',(SELECT to_jsonb(b) FROM public.credit_balances b WHERE b.user_id=j.user_id))::text FROM public.jobs j WHERE j.id=$1`, [id]);
export const held = async (id) => { assert.equal((await job(id)).state, 'DEBITED'); assert.equal((await refunds(id)).length, 0); };
/** Refunded exactly once, with this reason, recorded as `by`. */
export async function refunded(id, { reason = 'refund:submit_unknown_expired', by = 'auto', credits } = {}) {
    assert.deepEqual({ state: (await job(id)).state, code: (await job(id)).error_code }, { state: 'REFUNDED', code: EXPIRED });
    const entries = await refunds(id);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].reason, reason);
    if (credits) assert.equal(entries[0].delta, credits);
    const r = await record(id);
    assert.equal(r.ended_by, by); assert.ok(r.settled_at); assert.equal(r.failures, 0);
}
/** Make one step fail for one job: a trigger that raises. Returns the undo. */
export async function breakStep(table, event, condition) {
    const name = `test_break_${randomUUID().slice(0, 8)}`;
    await q(`CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'forced failure'; END $f$`);
    await q(`CREATE TRIGGER ${name} BEFORE ${event} ON ${table} FOR EACH ROW WHEN (${condition}) EXECUTE FUNCTION public.${name}()`);
    return () => q(`DROP TRIGGER ${name} ON ${table}; DROP FUNCTION public.${name}()`);
}
/** Failed jobs wait longer after each failure; tests do not. */
export const retryNow = (id) => q('UPDATE public.unknown_submit_settlements SET next_try_at=now() WHERE job_id=$1 AND next_try_at IS NOT NULL', [id]);
/** Wait until a connection is blocked on a lock. */
export async function blocked(pid) {
    for (let i = 0; i < 1000; i++) {
        if (await val("SELECT wait_event_type='Lock' FROM pg_stat_activity WHERE pid=$1", [pid])) return;
        await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('connection never waited for a lock');
}
