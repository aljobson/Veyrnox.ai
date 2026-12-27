#!/usr/bin/env node
// 0759 and 0760 (ADR-0413): reviews, feeds, shared brands and account deletion.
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
async function post(owner, accounts, { status = 'scheduled', at = inDays(2), batch = null } = {}) {
    const row = await one(`INSERT INTO public.social_posts (brand_id, created_by_user_id, status, scheduled_at, global_text, idempotency_key, draft_batch_id)
        VALUES ($1, $2, $3, $4, 'words', $5, $6) RETURNING id, updated_at::text, scheduled_at::text`, [owner.brand, owner.id, status, at, randomUUID(), batch]);
    for (const [id, network] of accounts) await q('INSERT INTO public.social_post_targets (post_id, account_id, network) VALUES ($1, $2, $3)', [row.id, id, network]);
    return row;
}
const review = async (owner, p, batch) => {
    const r = await one(`INSERT INTO public.social_approval_requests (brand_id, post_id, draft_batch_id, requester_user_id, policy)
        VALUES ($1, $2, $3, $4, 'any') RETURNING id`, [owner.brand, p.id, batch, owner.id]);
    const v = await one(`INSERT INTO public.social_approval_reviewers (request_id, email) VALUES ($1, 'client@test.veyrnox.ai') RETURNING id`, [r.id]);
    await q(`INSERT INTO public.social_approval_events (request_id, actor_user_id, action) VALUES ($1, $2, 'requested')`, [r.id, owner.id]);
    return { request: r.id, reviewer: v.id };
};
const statusOf = async (id) => (await one('SELECT status FROM public.social_posts WHERE id = $1', [id])).status;

await c.query('BEGIN');
try {
    for (const file of ['0759_social_review_and_feeds', '0760_account_deletion_publish_posts']) {
        const sql = (await readFile(new URL(`../packages/db/schema/supabase/${file}.sql`, import.meta.url), 'utf8')).replace(/^(BEGIN|COMMIT);$/gm, '');
        await c.query(sql); await c.query(sql);
    }

    // Reviews: the draft list cannot release a post its reviewers hold, and discarding it closes the request.
    const owner = await person();
    const both = [[await account(owner.brand, 'twitter'), 'twitter'], [await account(owner.brand, 'instagram'), 'instagram']];
    const batch = randomUUID();
    const held = await post(owner, both, { status: 'draft', batch });
    const asked = await review(owner, held, batch);
    assert.equal((await call('list_social_post_drafts', owner.auth, owner.brand)).drafts.find((d) => d.id === held.id).awaiting_review, true);
    assert.equal((await call('approve_social_post_batch', owner.auth, owner.brand, batch)).code, 'AWAITING_REVIEW');
    assert.equal(await statusOf(held.id), 'draft');
    const plain = await post(owner, both, { status: 'draft', batch });
    assert.equal((await call('approve_social_post_batch', owner.auth, owner.brand, batch)).approved, 1);
    assert.deepEqual([await statusOf(plain.id), await statusOf(held.id)], ['scheduled', 'draft']);
    assert.equal((await call('decide_social_approval', asked.reviewer, 'approved', null)).request_status, 'approved');
    assert.equal(await statusOf(held.id), 'scheduled', 'the reviewer still can');
    const batch2 = randomUUID();
    const dropped = await post(owner, both, { status: 'draft', batch: batch2 });
    const asked2 = await review(owner, dropped, batch2);
    assert.equal((await call('discard_social_post_drafts', owner.auth, owner.brand, batch2, null)).discarded, 1);
    assert.equal((await one('SELECT status FROM public.social_approval_requests WHERE id = $1', [asked2.request])).status, 'canceled');
    assert.equal((await one(`SELECT count(*)::int n FROM public.social_approval_events WHERE request_id = $1 AND action = 'canceled' AND actor_user_id IS NOT NULL`,
        [asked2.request])).n, 1, 'the review log says who withdrew it');

    // Feeds.
    const feed = async (who, accounts, auto) => {
        const queue = (await one(`INSERT INTO public.social_publish_queues (brand_id, name, timezone, account_ids)
            VALUES ($1, $2, 'Europe/London', $3) RETURNING id`, [who.brand, randomUUID().slice(0, 30), accounts])).id;
        for (let day = 1; day <= 7; day++) await q('INSERT INTO public.social_publish_queue_slots (queue_id, iso_weekday, minute_of_day) VALUES ($1, $2, 600)', [queue, day]);
        const save = (id, on) => call('save_social_publish_autolist', who.auth, who.brand, id, queue, 'Feed', 'https://example.com/feed', '{{title}}\n{{link}}', 30, true, on);
        const { autolist_id: id } = await save(null, auto);
        return { id, turnOn: () => save(id, true) };
    };
    const items = (id, ...titles) => call('record_social_publish_autolist_refresh', id,
        JSON.stringify(titles.map((title) => ({ external_id: randomUUID(), title, link: 'https://example.com/a' }))), null, null, false);
    const writer = await person();
    const accounts = {};
    for (const n of ['twitter', 'instagram', 'bluesky', 'linkedin']) accounts[n] = await account(writer.brand, n);
    const f = await feed(writer, Object.values(accounts), false);
    await items(f.id, 'Old story');
    await f.turnOn();
    await items(f.id, 'S'.repeat(400), '日'.repeat(200));
    const run = await call('schedule_social_publish_autolist_items', f.id, 10);
    assert.deepEqual(run, { ok: true, scheduled: 2 }, 'the story left for review stays out');
    const sent = await q(`SELECT i.title, t.network, t.text_override AS words, p.global_text FROM public.social_publish_autolist_items i
        JOIN public.social_posts p ON p.id = i.post_id JOIN public.social_post_targets t ON t.post_id = p.id WHERE i.autolist_id = $1`, [f.id]);
    assert.deepEqual([...new Set(sent.map((s) => s.network))].sort(), ['bluesky', 'linkedin', 'twitter'], 'never to a network that needs a picture');
    for (const s of sent) {
        const words = s.words ?? s.global_text;
        const limit = { twitter: s.title.startsWith('日') ? 140 : 280, bluesky: 300, linkedin: 3000 }[s.network];
        assert.ok([...words].length <= limit, `${s.network} ${[...words].length}`);
        assert.ok(words.endsWith('\nhttps://example.com/a'), 'the link is whole');
    }
    assert.equal((await call('schedule_social_publish_autolist_items', f.id, 10)).scheduled, 0, 'a second run posts nothing twice');

    // A feed whose queue holds only picture networks says so, and a lapsed plan stops the feed.
    const lapsed = await person();
    const only = await account(lapsed.brand, 'instagram');
    const queue = (await one(`INSERT INTO public.social_publish_queues (brand_id, name, timezone, account_ids)
        VALUES ($1, 'Q', 'Europe/London', $2) RETURNING id`, [lapsed.brand, [only]])).id;
    const pictureFeed = (await call('save_social_publish_autolist', lapsed.auth, lapsed.brand, null, queue, 'F', 'https://example.com/f', '{{title}}', 30, true, true)).autolist_id;
    assert.equal((await call('schedule_social_publish_autolist_items', pictureFeed, 10)).code, 'NO_TEXT_ACCOUNTS');
    await q('UPDATE public.social_publish_autolists SET next_refresh_at = now() - interval \'10 years\' WHERE id = $1', [pictureFeed]);
    await q(`UPDATE public.social_publish_subscriptions SET status = 'ended', ended_at = now() WHERE user_id = $1`, [lapsed.id]);
    assert.equal((await call('claim_due_social_publish_autolists', 10)).autolists.some((a) => a.id === pictureFeed), false);
    assert.deepEqual(await call('schedule_social_publish_autolist_items', pictureFeed, 10), { ok: true, scheduled: 0 });

    // Shared brands and invitations.
    const boss = await person(), guest = await person({ paid: false });
    await q(`INSERT INTO public.social_brand_members (brand_id, user_id, role, invited_by) VALUES ($1, $2, 'editor', $3)`, [boss.brand, guest.id, boss.id]);
    const brands = (await call('list_social_brand_access', guest.auth)).brands;
    assert.deepEqual(brands.map((b) => [b.role, b.owner_email]), [['owner', null], ['editor', boss.email]]);
    await call('invite_social_team_member', boss.auth, boss.brand, 'new@test.veyrnox.ai', 'viewer');
    const invite = async () => (await call('list_social_team', boss.auth, boss.brand)).invitations[0].expired;
    assert.equal(await invite(), false);
    await q(`UPDATE public.social_brand_invitations SET created_at = now() - interval '30 days', expires_at = now() - interval '1 day' WHERE brand_id = $1`, [boss.brand]);
    assert.equal(await invite(), true);

    // Deleting an account that has a boost draft, a scheduled feed post, a post in review and a live link page.
    const leaver = await person({ paid: false });
    const acc = [[await account(leaver.brand, 'twitter'), 'twitter']];
    const boosted = await post(leaver, acc), fed = await post(leaver, acc), reviewBatch = randomUUID();
    const reviewed = await post(leaver, acc, { status: 'draft', batch: reviewBatch });
    await review(leaver, reviewed, reviewBatch);
    await q(`INSERT INTO public.social_ad_campaigns (brand_id, source_post_id, created_by_user_id, network, mode, name, objective, daily_budget_cents, currency)
        VALUES ($1, $2, $3, 'meta', 'boost', 'B', 'traffic', 500, 'USD')`, [leaver.brand, boosted.id, leaver.id]);
    const ran = await one(`INSERT INTO public.social_ad_campaigns (brand_id, source_post_id, created_by_user_id, network, mode, name, objective, daily_budget_cents, currency, status, provider_campaign_id)
        VALUES ($1, $2, $3, 'meta', 'boost', 'Ran', 'traffic', 500, 'USD', 'completed', 'c-1') RETURNING id`, [leaver.brand, boosted.id, leaver.id]);
    const q2 = (await one(`INSERT INTO public.social_publish_queues (brand_id, name, timezone, account_ids) VALUES ($1, 'Q', 'UTC', $2) RETURNING id`, [leaver.brand, [acc[0][0]]])).id;
    const a2 = (await one(`INSERT INTO public.social_publish_autolists (brand_id, queue_id, created_by_user_id, name, feed_url, auto_schedule) VALUES ($1, $2, $3, 'F', 'https://example.com/f', true) RETURNING id`, [leaver.brand, q2, leaver.id])).id;
    await q(`INSERT INTO public.social_publish_autolist_items (autolist_id, external_id, title, link, status, post_id) VALUES ($1, '1', 'T', 'https://example.com', 'scheduled', $2)`, [a2, fed.id]);
    const slug = `qa-${randomUUID().slice(0, 8)}`;
    await q(`INSERT INTO public.social_smartlinks (brand_id, slug, title, theme, published) VALUES ($1, $2, 'Mine', 'light', true)`, [leaver.brand, slug]);
    assert.equal((await call('read_social_smartlink_public', slug)).ok, true);
    const token = (await call('prepare_account_deletion', leaver.auth)).confirmation_token;
    const erased = await call('erase_account', leaver.auth, token);
    assert.equal(erased.ok, true, JSON.stringify(erased));
    assert.deepEqual(await q('SELECT id, mode, source_post_id FROM public.social_ad_campaigns WHERE brand_id = $1', [leaver.brand]),
        [{ id: ran.id, mode: 'standalone', source_post_id: null }], 'a boost that ran keeps its record, a draft goes');
    assert.equal((await call('read_social_smartlink_public', slug)).ok, false, 'the link page is down');
    const left = await q('SELECT id, status, global_text FROM public.social_posts WHERE brand_id = $1', [leaver.brand]);
    assert.deepEqual(left, [{ id: reviewed.id, status: 'canceled', global_text: '' }]);
    assert.equal((await one(`SELECT count(*)::int AS n FROM public.social_approval_reviewers v JOIN public.social_approval_requests r ON r.id = v.request_id
        WHERE r.brand_id = $1 AND v.email LIKE '%client%'`, [leaver.brand])).n, 0);
    assert.equal((await one('SELECT enabled FROM public.social_publish_autolists WHERE id = $1', [a2])).enabled, false);
    console.log('publish reviews, feeds, brands, deletion: ok');
} finally {
    await c.query('ROLLBACK');
    await c.end();
}
