#!/usr/bin/env node
// 0749 (ADR-0412): scheduled posts can be cancelled, moved and restored from the Calendar.
// Runs against the full migration replay. Everything is rolled back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
// Every call runs as the role the Worker uses: 0694 was invisible to a test that ran as the owner of the tables.
const call = async (fn, ...args) => {
    await c.query('SET LOCAL ROLE service_role');
    try { return (await one(`SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')}) AS r`, args)).r; }
    finally { await c.query('RESET ROLE').catch(() => {}); }
};
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

async function person({ paid = true } = {}) {
    const auth = randomUUID();
    const email = `${auth}@test.veyrnox.ai`;
    await q('INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())', [auth, email]);
    const { id } = await one('SELECT id FROM public.users WHERE auth_id = $1', [auth]);
    const brand = (await call('get_or_create_default_social_brand', auth)).brand_id;
    if (paid) await plan(id, 'active');
    return { auth, id, email, brand };
}
const plan = (userId, status) => q(`INSERT INTO public.social_publish_subscriptions
    (user_id, plan_id, idempotency_key, price_usd_cents, consent_version, status, current_period_end)
    VALUES ($1, 'publish', $2, 2900, 'test', $3, now() + interval '20 days')`, [userId, `plan-${randomUUID()}`, status]);
const account = async (brand, network) => (await one(`INSERT INTO public.social_accounts (brand_id, network, external_account_id, status, access_token_enc)
    VALUES ($1, $2, $3, 'active', '\\x00') RETURNING id`, [brand, network, randomUUID()])).id;
async function post(owner, accounts) {
    const row = await one(`INSERT INTO public.social_posts (brand_id, created_by_user_id, status, scheduled_at, global_text, idempotency_key)
        VALUES ($1, $2, 'scheduled', $3, 'words', $4) RETURNING id, updated_at::text, scheduled_at::text`, [owner.brand, owner.id, inDays(2), randomUUID()]);
    for (const [id, network] of accounts) await q('INSERT INTO public.social_post_targets (post_id, account_id, network) VALUES ($1, $2, $3)', [row.id, id, network]);
    return row;
}
const statusOf = async (id) => (await one('SELECT status FROM public.social_posts WHERE id = $1', [id])).status;

await c.query('BEGIN');
try {
    const sql = (await readFile(new URL('../packages/db/schema/supabase/0749_social_calendar_open.sql', import.meta.url), 'utf8')).replace(/^(BEGIN|COMMIT);$/gm, '');
    await c.query(sql); await c.query(sql);

    // Calendar: the owner and a manager can list, move, cancel and restore; nobody else can.
    const owner = await person(), manager = await person({ paid: false }), viewer = await person({ paid: false }), stranger = await person();
    for (const [who, role] of [[manager, 'manager'], [viewer, 'viewer']]) {
        await q('INSERT INTO public.social_brand_members (brand_id, user_id, role, invited_by) VALUES ($1, $2, $3, $4)', [owner.brand, who.id, role, owner.id]);
    }
    const x = await account(owner.brand, 'twitter'), ig = await account(owner.brand, 'instagram');
    const both = [[x, 'twitter'], [ig, 'instagram']];
    const list = (who) => call('list_social_calendar_v2', who.auth, owner.brand, owner.auth, inDays(-1), inDays(20), null, null, null, null);
    const cancel = (who, p) => call('cancel_social_post_v2', who.auth, owner.brand, owner.auth, p.id, p.updated_at);
    const p1 = await post(owner, both);
    for (const who of [owner, manager, viewer]) {
        const got = await list(who);
        assert.equal(got.ok, true, JSON.stringify(got));
        assert.deepEqual([got.posts[0].can_cancel, got.posts[0].can_reschedule, got.posts[0].can_restore], [true, true, false]);
    }
    assert.equal((await list(stranger)).code, 'BRAND_NOT_FOUND');
    assert.equal((await cancel(viewer, p1)).code, 'FORBIDDEN');
    assert.equal((await cancel(stranger, p1)).code, 'BRAND_NOT_FOUND');
    const to = inDays(5);
    assert.equal((await call('reschedule_social_post_v2', manager.auth, owner.brand, owner.auth, p1.id, p1.scheduled_at, to)).ok, true);
    assert.equal((await call('reschedule_social_post_v2', manager.auth, owner.brand, owner.auth, p1.id, p1.scheduled_at, to)).idempotent, true, 'a repeat changes nothing');
    assert.equal((await cancel(owner, p1)).code, 'POST_CHANGED', 'an old copy of the post cannot cancel it');
    const fresh = await one('SELECT id, updated_at::text FROM public.social_posts WHERE id = $1', [p1.id]);
    const cancelled = await cancel(owner, fresh);
    assert.equal(cancelled.ok, true);
    assert.equal(await statusOf(p1.id), 'canceled');
    assert.equal((await cancel(owner, fresh)).idempotent, true);
    assert.equal((await call('restore_social_post_v2', owner.auth, owner.brand, owner.auth, p1.id, cancelled.updated_at, inDays(6))).ok, true);
    assert.equal(await statusOf(p1.id), 'scheduled');

    // One network has failed: the other can still be stopped. Once anything is on its way out, nothing can.
    const p2 = await post(owner, both);
    await q(`UPDATE public.social_post_targets SET publish_status = 'failed', attempts = 1, claimed_at = now() WHERE post_id = $1 AND network = 'instagram'`, [p2.id]);
    const failedAt = async () => (await one(`SELECT next_attempt_at::text AS at FROM public.social_post_targets WHERE post_id = $1 AND network = 'instagram'`, [p2.id])).at;
    const before = await failedAt();
    assert.equal((await call('reschedule_social_post_v2', owner.auth, owner.brand, owner.auth, p2.id, p2.scheduled_at, inDays(4))).ok, true);
    const stopped = await cancel(owner, await one('SELECT id, updated_at::text FROM public.social_posts WHERE id = $1', [p2.id]));
    assert.equal(stopped.ok, true);
    assert.equal((await call('restore_social_post_v2', owner.auth, owner.brand, owner.auth, p2.id, stopped.updated_at, inDays(5))).ok, true);
    assert.equal(await failedAt(), before, 'moving or restoring leaves the network that failed alone');
    for (const [set, why] of [[`publish_status = 'publishing', claimed_at = now()`, 'sending'], [`publish_status = 'published'`, 'sent'], [`attempts = 1, claimed_at = now()`, 'between tries']]) {
        const p = await post(owner, both);
        await q(`UPDATE public.social_post_targets SET ${set} WHERE post_id = $1 AND network = 'instagram'`, [p.id]);
        assert.equal((await cancel(owner, p)).code, 'POST_STARTED', why);
    }
    await c.query('SAVEPOINT closed');
    for (const role of ['anon', 'authenticated']) {
        for (const args of ["list_social_calendar_v2($1,$2,$1,now(),now(),null,null,null,null)", 'cancel_social_post_v2($1,$2,$1,$2,now())',
            'reschedule_social_post_v2($1,$2,$1,$2,now(),now())', 'restore_social_post_v2($1,$2,$1,$2,now(),now())']) {
            await c.query(`SET LOCAL ROLE ${role}`);
            await assert.rejects(c.query(`SELECT public.${args}`, [owner.auth, owner.brand]), { code: '42501' }, `${role} ${args}`);
            await c.query('ROLLBACK TO SAVEPOINT closed');
        }
    }
    console.log('publish calendar: ok');
} finally {
    await c.query('ROLLBACK');
    await c.end();
}
