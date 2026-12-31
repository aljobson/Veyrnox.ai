#!/usr/bin/env node
// 0763, 0764 and 0792 (ADR-0413): reviews, feeds, shared brands, team removal and account deletion.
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
    for (const file of ['0763_social_review_and_feeds', '0764_account_deletion_publish_posts', '0792_social_member_feeds_stop']) {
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

    // A feed says what its address and its caption say. When the person behind either loses the right to schedule posts, it stops
    // and what it had waiting becomes drafts.
    const lead = await person();
    const text = [await account(lead.brand, 'bluesky')];
    const join = async (role) => {
        const who = await person({ paid: false });
        await q('INSERT INTO public.social_brand_members (brand_id, user_id, role, invited_by) VALUES ($1, $2, $3, $4)', [lead.brand, who.id, role, lead.id]);
        return who;
    };
    const teamQueue = (await one(`INSERT INTO public.social_publish_queues (brand_id, name, timezone, account_ids)
        VALUES ($1, 'Team', 'Europe/London', $2) RETURNING id`, [lead.brand, text])).id;
    for (let day = 1; day <= 7; day++) for (const minute of [540, 600, 660]) {
        await q('INSERT INTO public.social_publish_queue_slots (queue_id, iso_weekday, minute_of_day) VALUES ($1, $2, $3)', [teamQueue, day, minute]);
    }
    const saveFeed = (who, name, { id = null, url = 'https://example.com/feed', enabled = true, auto = true } = {}) =>
        call('save_social_publish_autolist', who.auth, lead.brand, id, teamQueue, name, url, '{{title}}', 30, enabled, auto);
    const feedState = async (id) => (await one('SELECT enabled, auto_schedule AS auto FROM public.social_publish_autolists WHERE id = $1', [id]));
    const posts = (id) => q(`SELECT p.id, p.status, p.created_by_user_id AS author FROM public.social_publish_autolist_items i
        JOIN public.social_posts p ON p.id = i.post_id WHERE i.autolist_id = $1 ORDER BY p.scheduled_at`, [id]);
    const publishes = async (id, title) => { await items(id, title); return (await call('schedule_social_publish_autolist_items', id, 10)).scheduled; };
    const change = (who, action, role = null) => call('change_social_team_member', lead.auth, lead.brand, who.id, action, role);
    const RUNNING = { enabled: true, auto: true }, STOPPED = { enabled: false, auto: false };

    const sam = await join('editor'), kim = await join('manager');
    const ids = {};
    for (const [name, who] of [['sam', sam], ['kim', kim], ['lead', lead], ['moved', lead]]) ids[name] = (await saveFeed(who, name)).autolist_id;
    for (const id of Object.values(ids)) assert.equal(await publishes(id, 'First'), 1);
    assert.equal((await posts(ids.sam))[0].author, sam.id, 'the post names the person whose feed it is');

    // Pointing someone else's feed at your own address makes it yours; renaming it does not.
    await saveFeed(sam, 'moved', { id: ids.moved, url: 'https://sam.example/feed' });
    await saveFeed(lead, 'moved again', { id: ids.moved, url: 'https://sam.example/feed' });
    await saveFeed(sam, 'lead renamed', { id: ids.lead });
    assert.equal(await publishes(ids.sam, 'Second'), 1);
    const [first] = await posts(ids.sam);
    await q(`UPDATE public.social_post_targets SET publish_status = 'publishing', attempts = 1, claimed_at = now() WHERE post_id = $1`, [first.id]);
    const byHand = await post({ brand: lead.brand, id: sam.id }, [[text[0], 'bluesky']]);

    assert.equal((await change(sam, 'role', 'manager')).ok, true);
    assert.deepEqual(await feedState(ids.sam), RUNNING, 'a role that can still schedule keeps its feeds');
    assert.equal((await change(sam, 'remove')).ok, true);
    assert.deepEqual([await feedState(ids.sam), await feedState(ids.moved)], [STOPPED, STOPPED]);
    assert.deepEqual([await feedState(ids.kim), await feedState(ids.lead)], [RUNNING, RUNNING], 'nobody else is affected');
    assert.equal(await publishes(ids.sam, 'After removal'), 0);
    await q(`UPDATE public.social_publish_autolists SET next_refresh_at = now() - interval '10 years' WHERE id = ANY($1)`, [Object.values(ids)]);
    const claimed = (await call('claim_due_social_publish_autolists', 10)).autolists.map((a) => a.id);
    assert.deepEqual([claimed.includes(ids.sam), claimed.includes(ids.moved), claimed.includes(ids.kim)], [false, false, true]);
    assert.deepEqual((await posts(ids.sam)).map((p) => p.status), ['scheduled', 'draft'], 'one being sent is left to finish');
    assert.deepEqual((await posts(ids.kim)).map((p) => p.status), ['scheduled']);
    assert.deepEqual((await posts(ids.moved)).map((p) => p.status), ['scheduled'], 'this one came from the owner\'s address');
    assert.equal(await statusOf(byHand.id), 'scheduled', 'a post made by hand stays, as before');
    assert.deepEqual((await one(`SELECT detail FROM public.social_team_events WHERE brand_id = $1 AND action = 'removed'`, [lead.brand])).detail,
        { role: 'manager', feeds_paused: 2, posts_held: 1 });

    // A teammate releases the drafts, and turning the feed on again makes it theirs.
    const waiting = (await call('list_social_post_drafts', lead.auth, lead.brand)).drafts;
    assert.equal(waiting.length, 1);
    assert.equal((await call('approve_social_post_batch', lead.auth, lead.brand, waiting[0].draft_batch_id)).approved, 1);
    assert.equal((await saveFeed(kim, 'sam', { id: ids.sam, url: 'https://example.com/feed' })).ok, true);
    assert.equal(await publishes(ids.sam, 'Third'), 1);
    assert.equal((await posts(ids.sam)).at(-1).author, kim.id);
    assert.equal((await saveFeed(sam, 'sam', { id: ids.sam })).code, 'BRAND_NOT_FOUND');

    // Losing the role stops them the same way, and a post a teammate has approved is not held twice.
    assert.equal((await change(kim, 'role', 'viewer')).ok, true);
    assert.deepEqual([await feedState(ids.kim), await feedState(ids.sam), await feedState(ids.lead)], [STOPPED, STOPPED, RUNNING]);
    const parked = (await call('list_social_post_drafts', lead.auth, lead.brand)).drafts;
    assert.deepEqual([parked.length, new Set(parked.map((d) => d.draft_batch_id)).size], [2, 1]);
    await call('approve_social_post_batch', lead.auth, lead.brand, parked[0].draft_batch_id);
    assert.equal((await change(kim, 'remove')).ok, true);
    assert.equal((await call('list_social_post_drafts', lead.auth, lead.brand)).drafts.length, 0);

    // Nothing a teammate does to the feed in the meantime keeps it running once its author has gone.
    const ann = await join('editor'), CAPTION = 'Buy at https://ann.example';
    const edit = (who, name, id, { url = `https://example.com/${name}`, caption = '{{title}}', on = true } = {}) =>
        call('save_social_publish_autolist', who.auth, lead.brand, id, teamQueue, name, url, caption, 30, on, on);
    const made = {};
    for (const [name, who] of [['recaptioned', ann], ['toggled', ann], ['deleted', ann], ['captioned', lead],
        ['untouched', lead], ['corrected', lead], ['unlisted', lead], ['restored', lead]]) {
        made[name] = (await edit(who, name, null)).autolist_id;
    }
    await edit(lead, 'recaptioned', made.recaptioned, { caption: 'New: {{title}}' });
    await edit(lead, 'toggled', made.toggled, { on: false });
    await edit(lead, 'toggled', made.toggled);
    await edit(ann, 'captioned', made.captioned, { caption: CAPTION });
    await edit(ann, 'untouched', made.untouched);
    for (const name of ['corrected', 'unlisted']) await edit(ann, name, made[name], { caption: CAPTION });
    await edit(ann, 'restored', made.restored, { url: 'https://ann.example/feed' });
    for (const id of Object.values(made)) assert.equal(await publishes(id, 'Ann'), 1);
    // The owner tidies up before removing her. What she had already queued, or her address had already supplied, is still hers.
    const queued = {};
    for (const name of ['deleted', 'corrected', 'unlisted']) [queued[name]] = await posts(made[name]);
    for (const name of ['deleted', 'unlisted']) assert.equal((await call('delete_social_publish_autolist', lead.auth, lead.brand, made[name])).ok, true);
    await edit(lead, 'corrected', made.corrected);
    await items(made.restored, 'Left over');
    await edit(lead, 'restored', made.restored);
    assert.equal((await call('schedule_social_publish_autolist_items', made.restored, 10)).scheduled, 0, 'items from her address go with it');
    assert.equal((await change(ann, 'remove')).ok, true);
    for (const name of ['recaptioned', 'toggled', 'captioned']) {
        assert.deepEqual(await feedState(made[name]), STOPPED, name);
        assert.deepEqual((await posts(made[name])).map((p) => p.status), ['draft'], name);
    }
    for (const [name, { id }] of Object.entries(queued)) assert.equal(await statusOf(id), 'draft', name);
    assert.deepEqual((await posts(made.restored)).map((p) => p.status), ['draft']);
    for (const name of ['corrected', 'restored']) assert.deepEqual(await feedState(made[name]), RUNNING, `${name} says nothing of hers now`);
    assert.deepEqual(await feedState(made.untouched), RUNNING, 'saving a feed without changing what it says does not make it yours');
    // Saved again by a teammate, it is theirs, words included.
    const ben = await join('editor');
    await edit(ben, 'captioned', made.captioned, { caption: CAPTION });
    assert.deepEqual(await feedState(made.captioned), RUNNING);
    await change(ben, 'remove');
    assert.deepEqual(await feedState(made.captioned), STOPPED);

    // Deleting your own account is leaving too.
    const zoe = await join('editor');
    const zoes = (await edit(zoe, 'zoe', null)).autolist_id;
    assert.equal(await publishes(zoes, 'Zoe'), 1);
    const goodbye = await call('prepare_account_deletion', zoe.auth);
    assert.equal((await call('erase_account', zoe.auth, goodbye.confirmation_token)).ok, true);
    assert.deepEqual([await feedState(zoes), (await posts(zoes)).map((p) => p.status)], [STOPPED, ['draft']]);
    assert.deepEqual(await feedState(made.untouched), RUNNING);
    assert.equal((await edit(lead, 'zoe', zoes)).ok, true);
    assert.equal(await publishes(zoes, 'Taken over'), 1);
    assert.equal((await posts(zoes)).at(-1).author, lead.id);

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
