// Run only against a disposable local database replayed through 0667. Rolled back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', 'postgres'].includes(new URL(url).hostname)) throw Error('isolated local replay database required');
const { default: pg } = await import('pg');
const c = new pg.Client({ connectionString: url });
await c.connect();
const one = async (sql, args = []) => (await c.query(sql, args)).rows[0]?.r;
const REASON = 'Owner approved a Music test pass for the QA account (fixture).';
try {
    await c.query('BEGIN');
    const sql = (await readFile(new URL('../packages/db/schema/supabase/0652_music_plan_passes.sql', import.meta.url), 'utf8'))
        .replace(/^BEGIN;\n/m, '').replace(/^COMMIT;\n?$/m, '');
    await c.query(sql); await c.query(sql);
    const standingSql = (await readFile(new URL('../packages/db/schema/supabase/0667_music_standing_plan_pass.sql', import.meta.url), 'utf8'))
        .replace(/^BEGIN;\n/m, '').replace(/^COMMIT;\n?$/m, '');
    await c.query(standingSql); await c.query(standingSql);
    const user = async () => { const auth = randomUUID(); return { auth, id: await one('SELECT public.signup_grant($1,$2) r', [auth, `${auth}@example.invalid`]) }; };
    const grant = (id, key, days, reason = REASON) => one('SELECT public.grant_music_plan_pass($1,$2,$3,$4) r', [id, key, days, reason]);
    const gate = ({ id }) => one('SELECT private.music_paid_plan_active($1) r', [id]);
    const shown = ({ auth }) => one('SELECT public.music_plan_pass_active($1) r', [auth]);
    const money = async (id) => one(`SELECT jsonb_build_object('b',(SELECT to_jsonb(b)-'updated_at' FROM public.credit_balances b WHERE user_id=$1),
        'l',(SELECT count(*) FROM public.ledger_entries WHERE user_id=$1),'s',(SELECT count(*) FROM public.credit_subscriptions WHERE user_id=$1)) r`, [id]);
    const a = await user(), b = await user();
    const before = await money(a.id);

    for (const [days, reason, code] of [[0, REASON, 'BAD_DAYS'], [15, REASON, 'BAD_DAYS'], [null, REASON, 'BAD_DAYS'], [1, 'short', 'REASON_REQUIRED'], [1, null, 'REASON_REQUIRED']])
        assert.equal((await grant(a.id, 'pass-key-1', days, reason)).code, code);
    assert.equal((await grant(a.id, 'short', 1)).code, 'IDEMPOTENCY_KEY_REQUIRED');
    assert.equal((await grant(randomUUID(), 'pass-key-1', 1)).code, 'USER_NOT_FOUND');
    assert.equal(await gate(a), false, 'a refused grant changes nothing');

    const first = await grant(a.id, 'pass-key-1', 3);
    assert.equal(first.ok, true);
    assert.deepEqual([await gate(a), await shown(a), await gate(b), await shown(b)], [true, true, false, false], 'only the named account');
    assert.equal(await one('SELECT public.music_plan_pass_active($1) r', ['not-a-user']), false);
    const replay = await grant(a.id, 'pass-key-1', 3);
    assert.deepEqual([replay.idempotent, replay.pass_id, replay.expires_at], [true, first.pass_id, first.expires_at]);
    assert.equal((await grant(a.id, 'pass-key-1', 4)).code, 'IDEMPOTENCY_KEY_REUSED');
    assert.equal((await grant(a.id, 'pass-key-2', 3)).code, 'PASS_ALREADY_ACTIVE');
    assert.deepEqual(await money(a.id), before, 'no credits, ledger row or subscription');

    // The real Custom path: refused without the pass, quoted and charged its normal price with it.
    const draft = async ({ id }) => (await c.query(`INSERT INTO public.music_lyric_drafts(user_id,provider_contract,model_id,lyrics,styles,title)
        VALUES($1,'crun-suno-v1','ace-step-1.5','[Verse] harbour','indie','T') RETURNING id,revision`, [id])).rows[0];
    const quote = async (u) => { const d = await draft(u); return one(`SELECT public.music_create_custom_quote($1,'crun-suno-v1',$2,$3,false,true,180,'v6','auto',50,0.5,25,NULL) r`, [u.auth, d.id, d.revision]); };
    // 0684 pauses Music Pro; the cases below quote it, so sell it inside this transaction.
    await c.query("UPDATE public.model_catalog SET active = true WHERE id = 'ace-step-1.5'");
    await c.query('SAVEPOINT song');
    assert.equal((await one("SELECT public.ledger_grant($1,100,'grant:test_music_plan_pass',$2) r", [a.id, randomUUID()])).ok, true);
    assert.equal((await quote(b)).code, 'PLAN_UNAVAILABLE');
    const q = await quote(a);
    assert.deepEqual([q.ok, q.total_credits], [true, 18]);
    const submit = () => one('SELECT public.music_submit_pair($1,$2::uuid,$3) r', [a.auth, q.quote_id, 'pass.submit.0001']);
    const sent = await submit();
    assert.equal(sent.ok, true, JSON.stringify(sent));
    assert.equal((await submit()).idempotent, true);
    assert.equal(await one("SELECT sum(delta)::int r FROM public.ledger_entries WHERE user_id=$1 AND delta<0", [a.id]), -18);
    await c.query('ROLLBACK TO SAVEPOINT song');

    // A quote made under a pass cannot be spent after the pass is revoked.
    await c.query('SAVEPOINT revoked');
    await one("SELECT public.ledger_grant($1,100,'grant:test_music_plan_pass',$2) r", [a.id, randomUUID()]);
    const stale = await quote(a);
    const revoke = (key, id = a.id) => one('SELECT public.revoke_music_plan_pass($1,$2) r', [id, key]);
    assert.equal((await revoke('pass-key-x')).code, 'PASS_NOT_FOUND');
    assert.equal((await revoke('pass-key-1', b.id)).code, 'PASS_NOT_FOUND', 'another account cannot be named');
    const ended = await revoke('pass-key-1');
    assert.equal(ended.ok, true);
    assert.deepEqual(await revoke('pass-key-1'), ended, 'a replay returns the same answer');
    assert.deepEqual([await gate(a), await shown(a)], [false, false]);
    assert.equal((await one('SELECT public.music_submit_pair($1,$2::uuid,$3) r', [a.auth, stale.quote_id, 'pass.submit.0002'])).code, 'PLAN_UNAVAILABLE');
    assert.equal((await grant(a.id, 'pass-key-1', 3)).revoked, true, 'a replayed key never revives a revoked pass');
    assert.equal(await gate(a), false);
    assert.equal((await grant(a.id, 'pass-key-3', 1)).ok, true);
    assert.deepEqual(await revoke('pass-key-1'), ended);
    assert.equal(await gate(a), true, 'a replayed revoke leaves a later pass alone');
    await c.query('ROLLBACK TO SAVEPOINT revoked');

    for (const [label, change] of [['expired', "UPDATE public.paid_music_passes SET expires_at=now()-interval '1 second' WHERE user_id=$1"],
        ['frozen', 'UPDATE public.users SET frozen_at=now() WHERE id=$1'], ['held', "UPDATE public.users SET hold_until=now()+interval '1 day' WHERE id=$1"], ['deleted', 'UPDATE public.users SET deleted_at=now() WHERE id=$1']]) {
        await c.query('SAVEPOINT s');
        await c.query(change, [a.id]);
        assert.deepEqual([await gate(a), await shown(a)], [false, false], label);
        if (label === 'expired') assert.deepEqual([(await grant(a.id, 'pass-key-1', 3)).live, (await grant(a.id, 'pass-key-1', 3)).idempotent], [false, true], 'an expired replay says it is not live');
        if (label === 'held') assert.equal((await grant(a.id, 'pass-key-9', 1)).code, 'ACCOUNT_HELD');
        if (label === 'frozen') assert.equal((await grant(a.id, 'pass-key-9', 1)).code, 'ACCOUNT_FROZEN');
        if (label === 'deleted') assert.equal(await one('SELECT count(*)::int r FROM public.paid_music_passes WHERE user_id=$1', [a.id]), 0);
        await c.query('ROLLBACK TO SAVEPOINT s');
    }
    // The real deletion flow: a live pass neither blocks the account nor survives it.
    await c.query('SAVEPOINT erase');
    const gone = randomUUID();
    await c.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1::uuid,$2,now())', [gone, `${gone}@example.invalid`]);
    const goneId = (await c.query('SELECT id FROM public.users WHERE auth_id=$1', [gone])).rows[0].id;
    assert.equal((await grant(goneId, 'pass-key-d', 3)).ok, true);
    const plan = await one('SELECT public.prepare_account_deletion($1) r', [gone]);
    assert.deepEqual([plan.eligible, plan.blockers], [true, []]);
    assert.equal((await one('SELECT public.erase_account($1,$2) r', [gone, plan.confirmation_token])).ok, true);
    assert.equal(await one('SELECT count(*)::int r FROM public.paid_music_passes WHERE user_id=$1', [goneId]), 0);
    await c.query('ROLLBACK TO SAVEPOINT erase');

    // A standing pass (amendment 1): no end, the same scope and stops, at most five live.
    await c.query('SAVEPOINT standing');
    const standing = (id, key, reason = REASON) => one('SELECT public.grant_standing_music_plan_pass($1,$2,$3) r', [id, key, reason]);
    assert.equal((await standing(a.id, 'stand-key-1', 'short')).code, 'REASON_REQUIRED');
    assert.equal((await standing(a.id, 'short')).code, 'IDEMPOTENCY_KEY_REQUIRED');
    assert.equal((await standing(randomUUID(), 'stand-key-1')).code, 'USER_NOT_FOUND');
    const kept = await standing(a.id, 'stand-key-1');
    assert.deepEqual([kept.ok, kept.live, kept.expires_at], [true, true, 'infinity'], 'granted over the live timed pass');
    assert.deepEqual([await gate(a), await shown(a), await gate(b)], [true, true, false]);
    assert.equal((await standing(a.id, 'stand-key-1')).pass_id, kept.pass_id, 'a replay returns the same pass');
    assert.equal((await standing(a.id, 'stand-key-2')).code, 'PASS_ALREADY_ACTIVE');
    assert.equal((await standing(a.id, 'pass-key-1')).code, 'IDEMPOTENCY_KEY_REUSED', 'a timed key cannot turn standing');
    assert.equal((await grant(a.id, 'stand-key-1', 3)).code, 'IDEMPOTENCY_KEY_REUSED', 'a standing key cannot turn timed');
    await c.query("UPDATE public.paid_music_passes SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND days IS NOT NULL", [a.id]);
    assert.equal(await gate(a), true, 'the timed pass running out leaves the standing one');
    assert.deepEqual(await money(a.id), before, 'still no credits, ledger row or subscription');
    for (const change of ['UPDATE public.users SET frozen_at=now() WHERE id=$1', "UPDATE public.users SET hold_until=now()+interval '1 day' WHERE id=$1"]) {
        await c.query('SAVEPOINT stop'); await c.query(change, [a.id]);
        assert.equal(await gate(a), false, change);
        await c.query('ROLLBACK TO SAVEPOINT stop');
    }
    assert.equal((await one('SELECT public.revoke_music_plan_pass($1,$2) r', [a.id, 'stand-key-1'])).ok, true);
    assert.deepEqual([await gate(a), await shown(a)], [false, false], 'revoke ends a standing pass at once');
    assert.equal((await standing(a.id, 'stand-key-1')).revoked, true, 'a replay never revives it');
    for (let i = 0; i < 5; i += 1) assert.equal((await standing((await user()).id, `stand-cap-${i}x`)).ok, true);
    assert.equal((await standing(b.id, 'stand-key-b')).code, 'STANDING_PASS_LIMIT');
    await assert.rejects(c.query("INSERT INTO public.paid_music_passes(user_id,idempotency_key,reason,days,expires_at) VALUES($1,'raw-key-1',$2,NULL,now())", [b.id, REASON]), /standing_check/);
    await c.query('ROLLBACK TO SAVEPOINT standing');

    for (const role of ['anon', 'authenticated']) {
        for (const fn of ['grant_standing_music_plan_pass(uuid,text,text)', 'grant_music_plan_pass(uuid,text,integer,text)', 'revoke_music_plan_pass(uuid,text)', 'music_plan_pass_active(text)'])
            assert.equal(await one("SELECT has_function_privilege($1,$2,'EXECUTE') r", [role, `public.${fn}`]), false, `${role} ${fn}`);
        assert.equal(await one("SELECT has_table_privilege($1,'public.paid_music_passes','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') r", [role]), false);
    }
    console.log('PASS Music test pass: limits, scope, replay, revoke, expiry, freeze, erasure, price, standing passes and grants');
} finally { await c.query('ROLLBACK').catch(() => {}); await c.end(); }
