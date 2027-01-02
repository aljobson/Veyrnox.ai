#!/usr/bin/env node
// A debit key belongs to one order (ADR-0374 amendment 5). Runs against the full
// migration replay (ledger-tests.yml), on a local database. Everything is rolled back.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw Error('DATABASE_URL required');
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(connectionString).hostname)) throw Error('Local test database required');

const db = new pg.Client({ connectionString });
const value = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const call = (fn, ...args) => value(`SELECT public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')})`, args);

const SECONDS = 10, BYTES = 1920044, SHA = 'a'.repeat(64), SOURCE_URL = 'https://fixture.invalid/source.mp3';
const auth = randomUUID();
const song = { id: randomUUID(), version: randomUUID() };
const second = { id: randomUUID(), version: randomUUID() };
let user;

const edit = (submit) => (quote, key) => call(submit, auth, song.id, quote, key, SOURCE_URL);
/** Every paid song order: its price, and the order itself. */
const ORDERS = [
    { name: 'a song',
        quote: () => call('music_create_quote', auth, 'Calm piano', 'Piano', 'ace-step-1.5'),
        submit: (quote, key) => call('music_submit_pair', auth, quote, key) },
    { name: 'a cover', submit: edit('music_submit_cover_pair'),
        quote: () => call('music_create_cover_quote', auth, song.id, song.version, 'Jazz', 50, true, SECONDS) },
    { name: 'a longer ending', submit: edit('music_submit_extend_pair'),
        quote: () => call('music_create_extend_quote', auth, song.id, song.version, 'Keys', true, SECONDS) },
    { name: 'a replaced part', submit: edit('music_submit_replace_pair'),
        quote: () => call('music_create_replace_quote', auth, song.id, song.version, 'Keys', 1, 3, true, SECONDS) },
    { name: 'an added section', submit: edit('music_submit_add_section_pair'),
        quote: () => call('music_create_add_section_quote', auth, song.id, song.version, 'end', 10, null, 'Keys', true, SECONDS) },
    { name: 'a mashup',
        quote: () => call('music_create_remix_quote', auth, 'mashup', song.id, song.version, second.id, second.version, 'Blend', 50, null, null, null, true, SECONDS),
        submit: (quote, key) => call('music_submit_remix_pair', auth, song.id, quote, key, `music-remix-sources/${user}/${randomUUID()}.wav`, SOURCE_URL, SECONDS) },
    { name: 'all stems', submit: edit('music_submit_stem_request'),
        quote: () => call('music_create_stem_quote', auth, song.id, song.version, true) },
    { name: 'one instrument', submit: edit('music_submit_target_stem_request'),
        quote: () => call('music_create_target_stem_quote', auth, song.id, song.version, 'drums', true, SECONDS) },
    { name: 'an added track', submit: edit('music_submit_track_add_request'),
        quote: () => call('music_create_track_add_quote', auth, song.id, song.version, 'instrumental', 'Strings', null, 'auto', true, false, SECONDS, BYTES) },
];
const MODELS = ['ace-step-1.5', 'stable-audio-3-cover', 'ace-step-extend', 'ace-step-replace-section', 'ace-step-add-section',
    'stable-audio-3-mashup', 'mureka-stems-v3', 'sam-audio-target-stem', 'mureka-audio-upload', 'mureka-track-add-v8'];

const debit = (key, credits, reason, model, inputs) => call('ledger_debit', user, key, credits, reason, model, inputs);
const balance = () => value('SELECT balance FROM public.credit_balances WHERE user_id=$1', [user]);

async function priced(order) {
    const quote = await order.quote();
    assert.equal(quote.ok, true, `${order.name}: ${JSON.stringify(quote)}`);
    return { id: quote.quote_id, credits: quote.total_credits ?? quote.unit_credits };
}

async function addSong({ id, version }) {
    const key = randomUUID(), asset = randomUUID();
    const reserved = await call('music_reserve_mixdown', auth, id, version, randomUUID(), asset, key, 'Source', BYTES, SHA, SECONDS, '[]', false, false);
    assert.equal(reserved.ok, true, JSON.stringify(reserved));
    assert.equal((await call('music_commit_mixdown', auth, key, version, BYTES, SHA, SECONDS)).ok, true);
    await db.query("UPDATE public.assets SET mime_type='audio/mpeg' WHERE id=$1", [asset]);
}

describe('a debit key belongs to one order', () => {
    before(async () => {
        await db.connect();
        await db.query('BEGIN');
        await db.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [auth, `${auth}@example.invalid`]);
        user = await value('SELECT id FROM public.users WHERE auth_id=$1', [auth]);
        await db.query(`INSERT INTO public.credit_subscriptions(user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,current_period_end)
            SELECT $1,id,$2,price_usd_cents,credits,'test','active',now()+interval '1 day' FROM public.credit_subscription_plans WHERE active LIMIT 1`, [user, randomUUID()]);
        assert.equal((await call('ledger_grant', user, 1000, 'paid order key test', randomUUID())).ok, true);
        await db.query('UPDATE public.model_catalog SET active=true WHERE id=ANY($1)', [MODELS]);
        await db.query("UPDATE public.provider_spend_provider_policy SET admission_open=true WHERE provider='crun'");
        await addSong(song);
        await addSong(second);
    });
    beforeEach(() => db.query('SAVEPOINT one_test'));
    afterEach(() => db.query('ROLLBACK TO SAVEPOINT one_test'));
    after(async () => { await db.query('ROLLBACK'); await db.end(); });

    for (const order of ORDERS) {
        it(`charges ${order.name} once when the same press arrives twice`, async () => {
            const key = `order.${randomUUID()}`, quote = await priced(order), start = await balance();

            const first = await order.submit(quote.id, key);
            const again = await order.submit(quote.id, key);

            assert.equal(first.ok, true, JSON.stringify(first));
            assert.deepEqual({ ok: again.ok, idempotent: again.idempotent, order: again.request_id }, { ok: true, idempotent: true, order: first.request_id });
            assert.equal(start - await balance(), quote.credits);
        });
    }

    for (const reason of ['debit:music_generation', 'debit:music_stems', 'debit:music_target_stem', 'debit:music_track_upload',
        'debit:music_track_add', 'debit:editor_render', 'debit:speech_analysis', 'debit:a_later_tool']) {
        it(`repeats ${reason} only for the same model, price and inputs`, async () => {
            const key = `order.${randomUUID()}`, inputs = { order: 'one' }, start = await balance();
            const first = await debit(key, 3, reason, 'seedance-2.0-fast', inputs);

            const same = await debit(key, 3, reason, 'seedance-2.0-fast', inputs);
            const others = [
                await debit(key, 3, reason, 'background-remove-fast', inputs),
                await debit(key, 4, reason, 'seedance-2.0-fast', inputs),
                await debit(key, 3, reason, 'seedance-2.0-fast', { order: 'two' }),
            ];

            assert.deepEqual({ ok: same.ok, idempotent: same.idempotent, job: same.job_id }, { ok: true, idempotent: true, job: first.job_id });
            assert.deepEqual(others.map((answer) => answer.code), Array(3).fill('IDEMPOTENCY_CONFLICT'));
            assert.equal(start - await balance(), 3);
        });
    }
});

describe('two orders that take one key at the same moment', () => {
    const one = new pg.Client({ connectionString }), two = new pg.Client({ connectionString });
    const account = randomUUID();
    let owner, pid;

    before(async () => {
        await Promise.all([one.connect(), two.connect()]);
        await one.query('INSERT INTO auth.users(id,email) VALUES($1,$2)', [account, `${account}@example.invalid`]);
        owner = (await one.query('SELECT id FROM public.users WHERE auth_id=$1', [account])).rows[0].id;
        pid = (await one.query('SELECT pg_backend_pid() pid')).rows[0].pid;
    });
    afterEach(() => one.query('ROLLBACK'));
    after(async () => {
        try {
            // Only the other order's job was committed: the credits and the debit were rolled back.
            for (const table of ['provider_spend_reservations', 'jobs', 'credit_balances']) await two.query(`DELETE FROM public.${table} WHERE user_id=$1`, [owner]);
            await two.query('DELETE FROM public.users WHERE id=$1', [owner]);
            await two.query('DELETE FROM auth.users WHERE id=$1', [account]);
        } finally { await Promise.all([one.end(), two.end()]); }
    });
    const waitForLock = async () => {
        for (const end = Date.now() + 10_000; Date.now() < end;) {
            await two.query('SELECT pg_stat_clear_snapshot()');
            if ((await two.query("SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND wait_event_type='Lock'", [pid])).rowCount) return;
        }
        assert.fail('the second order did not wait for the first');
    };

    for (const [name, stored, expected] of [
        ['refuses the one that comes second', { order: 'two' }, { ok: false, code: 'IDEMPOTENCY_CONFLICT' }],
        ['returns the first job when both are the same order', { order: 'one' }, { ok: true, idempotent: true }],
    ]) {
        it(name, async () => {
            const key = `order.${randomUUID()}`;
            await one.query('BEGIN');
            await one.query("SELECT public.ledger_grant($1,10,'paid order key test',$2)", [owner, randomUUID()]);
            await two.query('BEGIN');
            await two.query(`INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,inputs,state)
                VALUES($1,$2,'seedance-2.0-fast',3,$3,'DEBITED')`, [owner, key, stored]);

            const debited = one.query(`SELECT public.ledger_debit($1,$2,3,'debit:music_stems','seedance-2.0-fast','{"order":"one"}') answer`, [owner, key]);
            await waitForLock();
            await two.query('COMMIT');
            const { answer } = (await debited).rows[0];

            assert.deepEqual(Object.fromEntries(Object.keys(expected).map((field) => [field, answer[field]])), expected);
            assert.equal((await one.query('SELECT balance FROM public.credit_balances WHERE user_id=$1', [owner])).rows[0].balance, 10);
        });
    }
});
