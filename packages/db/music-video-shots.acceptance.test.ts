import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

const url = process.env.MUSIC_VIDEO_TEST_DATABASE_URL;
const local = (() => { try { return !!url && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; } })();
describe('music video shot dispatch (0635)', { skip: !local && 'MUSIC_VIDEO_TEST_DATABASE_URL must be localhost' }, () => {
  let pool: any, c: any;
  const one = async (sql: string, args: unknown[] = [], db = c) => (await db.query(sql, args)).rows[0];
  const rpc = async (name: string, args: unknown[] = [], db = c) =>
    (await one(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) r`, args, db)).r;
  const ok = (r: any) => { assert.equal(r.ok, true, JSON.stringify(r)); return r; };
  const user = async () => {
    const auth = randomUUID();
    await c.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@mv.accept.test`]);
    const id = (await one('SELECT public.signup_grant($1,$2) id', [auth, `${auth}@mv.accept.test`])).id;
    ok(await rpc('ledger_grant', [id, 500, 'grant:test', randomUUID()]));
    return { auth, id };
  };
  const fixture = async (operation = 'generation', model = 'ace-step', owner?: any, parent?: any) => {
    const u = owner || await user();
    const spec = (await one(`INSERT INTO public.music_prompt_specs(user_id,mode,model_id,prompt,instrumental,schema_version,provider_contract,suno_model)
      VALUES($1,'simple','ace-step','source song',true,'music-simple-v1','crun-suno-v1','v6') RETURNING id`, [u.id])).id;
    const q = (await one(`INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,provider_contract,
      unit_credits,total_credits,catalog_updated_at,expires_at) VALUES($1,$2,'ace-step','crun:suno/music-generate','crun-suno-v1',1,1,now(),now()+interval '5 minutes') RETURNING id`, [u.id, spec])).id;
    const r = (await one(`INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote,output_count)
      VALUES($1,$2,$3,'ace-step',$4,1,1) RETURNING id`, [u.id, q, spec, randomUUID()])).id;
    const job = ok(await rpc('ledger_debit', [u.id, randomUUID(), 1, 'debit:generation', 'ace-step', {}])).job_id;
    ok(await rpc('job_submitted', [job, 'crun', job]));
    const asset = ok(await rpc('job_stored', [job, 'crun', `music/${job}.mp3`, 'audio/mpeg', 1000, 'a'.repeat(64)])).asset_id;
    if (model !== 'ace-step') await c.query('UPDATE public.jobs SET model_id=$2 WHERE id=$1', [job, model]);
    const song = parent?.song || (await one("INSERT INTO public.music_songs(user_id,title) VALUES($1,'Fixture') RETURNING id", [u.id])).id;
    const version = (await one(`INSERT INTO public.music_song_versions(user_id,song_id,generation_request_id,job_id,audio_asset_id,operation,parent_version_id,version_number)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [u.id, song, r, job, asset, operation, parent?.version || null, parent ? 2 : 1])).id;
    await c.query(`INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id,song_id,song_version_id,status)
      VALUES($1,$2,1,$3,$4,$5,'ready')`, [u.id, r, job, song, version]);
    return { ...u, spec, song, version, job, asset, generation: r };
  };
  const press = async (seconds = 15) => {
    const f = await fixture();
    const q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, seconds, '9:16', 'blue',
      JSON.stringify(Array.from({ length: Math.ceil(seconds / 8) }, (_, i) => `shot ${i}`))]));
    const r = ok(await rpc('music_video_submit', [f.auth, q.quote_id, randomUUID()]));
    const internal = await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [r.request_id]);
    return { ...f, ...r, final_job_id: r.join_job_id, join_job_id: internal.join_job_id, q };
  };
  const claim = (db = c) => rpc('claim_music_video_dispatch', [], db);
  const record = (d: any, outcome: string, handle: string | null = null, code: string | null = null, retry: number | null = null, db = c) =>
    rpc('record_music_video_dispatch', [d.job_id, d.attempt_token, outcome, handle, code, retry], db);
  const recover = () => rpc('recover_music_video_dispatch', [100]);
  const row = (id: string) => one('SELECT d.*,j.state job_state,j.error_code FROM public.music_video_dispatch d JOIN public.jobs j ON j.id=d.job_id WHERE j.id=$1', [id]);
  const refunds = (id: string) => one('SELECT count(*)::int n FROM public.ledger_entries WHERE job_id=$1 AND delta>0', [id]);
  const cancel = (f: any, db = c) => rpc('music_video_cancel', [f.auth, f.request_id], db);
  const ageUnknown = (id: string) => c.query("UPDATE public.music_video_dispatch SET resolved_at=now()-interval '11 minutes' WHERE job_id=$1", [id]);
  const reconcile = async () => {
    for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_subscription_credits'])
      assert.equal((await c.query(`SELECT * FROM public.${fn}()`)).rowCount, 0, fn);
  };
  const seedLegacyFreeCredits = async (userId: string) => {
    // The hard paywall no longer grants signup credits. This mixed-bucket test
    // models an existing account whose earlier free balance is preserved.
    await c.query(`INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason,job_id)
      VALUES($1,50,50,'grant:signup',NULL)`, [userId]);
    await c.query(`UPDATE public.credit_balances
      SET balance=balance+50,free_balance=free_balance+50,updated_at=now() WHERE user_id=$1`, [userId]);
  };
  const store = async (id: string) => {
    ok(await rpc('job_submitted', [id, 'crun', id]));
    ok(await rpc('job_stored', [id, 'crun', `mv/${id}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
  };
  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 3, options: '-c statement_timeout=15000 -c lock_timeout=10000' });
    c = await pool.connect();
    const sql = await readFile(new URL('./schema/supabase/0635_music_video_shots.sql', import.meta.url), 'utf8');
    await c.query(sql); await c.query(sql);
    await c.query(await readFile(new URL('./schema/supabase/0636_music_video_join.sql', import.meta.url), 'utf8'));
    // Historical replay must never leave behavioural assertions on an older function body.
    for (const file of (await readdir(new URL('./schema/supabase/', import.meta.url))).sort()) {
      if (/^\d{4}_music_video_.*\.sql$/.test(file) && Number(file.slice(0, 4)) > 636)
        await c.query(await readFile(new URL(`./schema/supabase/${file}`, import.meta.url), 'utf8'));
    }
    assert.match((await c.query("SELECT pg_get_functiondef('public.music_video_submit(text,uuid,text)'::regprocedure) body")).rows[0].body, /music_video_reused_shots/);
    assert.match((await c.query("SELECT pg_get_functiondef('private.music_video_join_sources(uuid)'::regprocedure) body")).rows[0].body, /music_video_request_shots/);
  });
  beforeEach(async () => {
    await c.query('BEGIN');
    await c.query(`UPDATE public.provider_spend_policy SET admission_open=true,max_job_microusd=100000000,
      user_hour_microusd=100000000,user_day_microusd=100000000,global_hour_microusd=1000000000,global_day_microusd=1000000000`);
    await c.query('UPDATE public.provider_spend_provider_policy SET admission_open=true,hour_microusd=1000000000,day_microusd=1000000000');
    await c.query("UPDATE public.model_routes SET breaker_opened_at=NULL WHERE endpoint='crun:google/veo3-1-lite-t2v'");
  });
  afterEach(async () => { try { await reconcile(); } finally { await c.query('ROLLBACK'); } });
  after(async () => { if (c) c.release(); if (pool) await pool.end(); });

  it('claims one eligible job, holds on account/route gates without mutations, and fences request/job state', async () => {
    const f = await press(8), id = f.shot_job_ids[0];
    const original = await row(id);
    await c.query("UPDATE public.provider_spend_provider_policy SET admission_open=false WHERE provider='crun'");
    assert.equal((await claim()).held, true); assert.deepEqual(await row(id), original);
    await c.query("UPDATE public.provider_spend_provider_policy SET admission_open=true WHERE provider='crun'");
    await c.query("UPDATE public.model_routes SET breaker_opened_at=now() WHERE endpoint='crun:google/veo3-1-lite-t2v'");
    assert.equal((await claim()).held, true); assert.deepEqual(await row(id), original);
    await c.query("UPDATE public.model_routes SET breaker_opened_at=NULL WHERE endpoint='crun:google/veo3-1-lite-t2v'");
    for (const status of ['cancelled', 'stored', 'failed']) {
      await c.query('UPDATE public.music_video_requests SET status=$2 WHERE id=$1', [f.request_id, status]);
      assert.equal(await claim(), null);
    }
    await c.query("UPDATE public.music_video_requests SET status='joining' WHERE id=$1", [f.request_id]);
    await c.query("UPDATE public.jobs SET provider_job_id='already-sent' WHERE id=$1", [id]); assert.equal(await claim(), null);
    await c.query('UPDATE public.jobs SET provider_job_id=NULL WHERE id=$1', [id]);
    const d = await claim(); assert.equal(d.job_id, id); assert.equal(d.attempt_count, 0);
    assert.equal((await row(id)).state, 'STARTED'); assert.equal(await claim(), null);
  });
  it('validates evidence, rejects stale tokens, replays identical ACCEPTED evidence and projects once', async () => {
    await press(8); const d = await claim();
    for (const [outcome, handle, code, retry] of [[null, null, null, null], ['bad', null, null, null], ['ACCEPTED', null, null, null],
      ['REJECTED', 'unexpected', null, null], ['UNKNOWN', null, 'bad code', null], ['DEFERRED', null, null, 0]] as any[]) {
      assert.equal((await record(d, outcome, handle, code, retry)).code, 'INVALID_OUTCOME');
    }
    assert.equal((await record({ ...d, attempt_token: randomUUID() }, 'ACCEPTED', 'task')).code, 'ATTEMPT_MISMATCH');
    ok(await record(d, 'ACCEPTED', 'task')); assert.equal(ok(await record(d, 'ACCEPTED', 'task')).idempotent, true);
    assert.equal((await record({ ...d, attempt_token: randomUUID() }, 'ACCEPTED', 'task')).code, 'ATTEMPT_MISMATCH');
    assert.equal((await record(d, 'ACCEPTED', 'other')).code, 'OUTCOME_CONFLICT');
    await c.query("UPDATE public.jobs SET updated_at=now()-interval '3 hours' WHERE id=$1", [d.job_id]);
    ok(await rpc('sweep_stuck_jobs')); assert.equal((await row(d.job_id)).job_state, 'DEBITED', 'unprojected ACCEPTED is held');
    ok(await recover()); assert.equal((await row(d.job_id)).job_state, 'SUBMITTED');
    assert.ok((await row(d.job_id)).projected_at); ok(await recover()); assert.equal((await refunds(d.job_id)).n, 0);
    await c.query("UPDATE public.jobs SET updated_at=now()-interval '3 hours' WHERE id=$1", [d.job_id]);
    ok(await rpc('sweep_stuck_jobs')); assert.equal((await row(d.job_id)).job_state, 'REFUNDED', 'projected jobs retain the generic backstop');
  });
  it('DEFERRED and READY replay without consuming another attempt; old tokens cannot affect a new claim', async () => {
    await press(8); const d = await claim();
    ok(await record(d, 'DEFERRED', null, 'provider_rate_limited', 1));
    assert.equal(ok(await record(d, 'DEFERRED', null, 'provider_rate_limited', 1)).idempotent, true);
    assert.equal((await row(d.job_id)).attempt_count, 1); assert.equal(await claim(), null);
    await c.query("UPDATE public.music_video_dispatch SET retry_at=now()-interval '1 second' WHERE job_id=$1", [d.job_id]);
    const next = await claim(); assert.notEqual(next.attempt_token, d.attempt_token);
    assert.equal((await record(d, 'UNKNOWN')).code, 'ATTEMPT_MISMATCH');
    ok(await record(next, 'READY', null, 'provider_unavailable'));
    assert.equal(ok(await record(next, 'READY', null, 'provider_unavailable')).idempotent, true);
    assert.equal((await row(d.job_id)).attempt_count, 1);
  });
  it('stale STARTED becomes UNKNOWN, never auto-refunds even aged, and refuses both generic reconcile outcomes', async () => {
    await press(8); const d = await claim();
    await c.query("UPDATE public.music_video_dispatch SET started_at=now()-interval '3 minutes' WHERE job_id=$1", [d.job_id]);
    ok(await recover()); assert.equal((await row(d.job_id)).state, 'UNKNOWN');
    for (const outcome of ['ACCEPTED', 'REJECTED']) assert.equal((await rpc('reconcile_provider_submit_unknown',
      [d.job_id, outcome, outcome === 'ACCEPTED' ? 'task' : null])).code, 'MUSIC_VIDEO_RECONCILE_REQUIRED');
    await c.query("UPDATE public.jobs SET created_at=now()-interval '1 day',updated_at=now()-interval '1 day' WHERE id=$1", [d.job_id]);
    ok(await recover()); ok(await rpc('sweep_stuck_jobs'));
    assert.equal((await row(d.job_id)).job_state, 'DEBITED'); assert.equal((await row(d.job_id)).error_code, 'provider_outcome_unknown');
    assert.equal((await refunds(d.job_id)).n, 0);
    for (const outcome of ['REJECTED', 'READY', 'DEFERRED'])
      assert.equal((await record(d, outcome, null, null, 1)).code, 'OUTCOME_CONFLICT');
    ok(await record(d, 'ACCEPTED', 'late-task')); ok(await recover()); assert.equal((await row(d.job_id)).job_state, 'SUBMITTED');
  });
  it('operator reconciliation is token-fenced, delays rejection ten minutes, and settles/replays both ways', async () => {
    for (const outcome of ['ACCEPTED', 'REJECTED']) {
      const f = await press(8), d = await claim(); ok(await record(d, 'UNKNOWN'));
      const args = [d.job_id, d.attempt_token, outcome, outcome === 'ACCEPTED' ? 'task-' + d.job_id : null];
      assert.equal((await rpc('reconcile_music_video_dispatch_unknown', [d.job_id, randomUUID(), ...args.slice(2)])).code, 'ATTEMPT_MISMATCH');
      if (outcome === 'REJECTED') assert.equal((await rpc('reconcile_music_video_dispatch_unknown', args)).code, 'UNKNOWN_TOO_YOUNG');
      await ageUnknown(d.job_id); ok(await rpc('reconcile_music_video_dispatch_unknown', args));
      assert.equal(ok(await rpc('reconcile_music_video_dispatch_unknown', args)).idempotent, true);
      assert.equal((await row(d.job_id)).job_state, outcome === 'ACCEPTED' ? 'SUBMITTED' : 'REFUNDED');
      if (outcome === 'REJECTED') assert.equal((await one('SELECT reason FROM public.ledger_entries WHERE job_id=$1 AND delta>0', [d.job_id])).reason, 'refund:crun_unknown_reconciled');
      ok(await cancel(f));
    }
  });
  it('expired READY rows beyond one recovery batch cannot be claimed; five deferrals exhaust the budget', async () => {
    const f = await press(30);
    await c.query("UPDATE public.music_video_dispatch SET created_at=now()-interval '21 minutes' WHERE job_id=ANY($1::uuid[])", [f.shot_job_ids]);
    ok(await rpc('recover_music_video_dispatch', [1])); assert.equal(await claim(), null);
    ok(await recover());
    for (const id of f.shot_job_ids) { assert.equal((await row(id)).failure_code, 'supplier_unavailable'); assert.equal((await refunds(id)).n, 1); }
    const next = await press(8);
    for (let n = 1; n <= 5; n++) {
      const d = await claim(); ok(await record(d, 'DEFERRED', null, 'provider_rate_limited', 1));
      await c.query("UPDATE public.music_video_dispatch SET retry_at=now()-interval '1 second' WHERE job_id=$1", [d.job_id]);
      assert.equal((await row(d.job_id)).attempt_count, n);
    }
    assert.equal(await claim(), null); ok(await recover());
    assert.equal((await row(next.shot_job_ids[0])).failure_code, 'supplier_busy'); assert.equal((await refunds(next.shot_job_ids[0])).n, 1);
  });
  it('REJECTED refunds exactly once and preserves the moderation code on evidence replay', async () => {
    await press(8); const d = await claim(); ok(await record(d, 'REJECTED', null, 'provider_moderation'));
    ok(await recover()); assert.equal(ok(await record(d, 'REJECTED', null, 'provider_moderation')).idempotent, true); ok(await recover());
    assert.equal((await row(d.job_id)).error_code, 'provider_moderation'); assert.equal((await refunds(d.job_id)).n, 1);
  });
  it('cancel refunds READY plus the join, leaves STARTED/UNKNOWN/ACCEPTED held, and permits frozen refunds', async () => {
    const f = await press(30); const started = await claim(), unknown = await claim(), accepted = await claim();
    ok(await record(unknown, 'UNKNOWN')); ok(await record(accepted, 'ACCEPTED', 'task'));
    assert.equal((await cancel({ ...f, auth: randomUUID() })).code, 'NOT_FOUND');
    assert.equal(await rpc('freeze_account', [f.id, 'test', null]), false);
    const result = ok(await cancel(f)); assert.equal(result.refunded, 3); assert.equal(result.still_running, 3);
    const replay = ok(await cancel(f)); assert.equal(replay.idempotent, true); assert.equal(replay.refunded, 0); assert.equal(replay.still_running, 3);
    assert.equal(await claim(), null);
    for (const d of [started, unknown, accepted]) assert.equal((await refunds(d.job_id)).n, 0);
    ok(await recover()); assert.equal((await row(accepted.job_id)).job_state, 'SUBMITTED');
    assert.equal((await one('SELECT status FROM public.music_video_requests WHERE id=$1', [f.request_id])).status, 'cancelled');
  });
  it('cancel during the boundary then not_sent or circuit hold refunds in the evidence call itself', async () => {
    for (const outcome of ['DEFERRED', 'READY']) {
      const f = await press(8), d = await claim(); ok(await cancel(f));
      assert.equal((await refunds(d.job_id)).n, 0);
      ok(await record(d, outcome, null, 'provider_rate_limited', outcome === 'DEFERRED' ? 30 : null));
      assert.equal((await row(d.job_id)).job_state, 'REFUNDED'); assert.equal((await row(d.job_id)).failure_code, 'user_cancelled');
      assert.equal(ok(await record(d, outcome, null, 'provider_rate_limited', outcome === 'DEFERRED' ? 30 : null)).idempotent, true);
      assert.equal((await refunds(d.job_id)).n, 1);
      assert.equal((await one('SELECT reason FROM public.ledger_entries WHERE job_id=$1 AND delta>0', [d.job_id])).reason, 'refund:user_cancelled');
    }
  });
  it('recovery immediately settles a READY row belonging to an already cancelled request', async () => {
    const f = await press(8);
    await c.query('UPDATE public.music_video_dispatch SET recovery_checked_at=now() WHERE job_id=$1', [f.shot_job_ids[0]]);
    await c.query("UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", [f.request_id]);
    ok(await recover()); assert.equal((await row(f.shot_job_ids[0])).failure_code, 'user_cancelled');
    assert.equal((await refunds(f.shot_job_ids[0])).n, 1);
  });
  it('stored and failed requests refuse cancel; one refunded shot leaves delivered siblings charged and request failed', async () => {
    const f = await press(); const d = await claim(); ok(await record(d, 'REJECTED', null, 'provider_moderation')); ok(await recover());
    const other = f.shot_job_ids.find((id: string) => id !== d.job_id); await store(other);
    await c.query("UPDATE public.jobs SET updated_at=now()-interval '16 minutes' WHERE id=$1", [f.join_job_id]);
    ok(await rpc('sweep_stuck_jobs'));
    ok(await rpc('music_video_settle_joins', [100]));
    ok(await rpc('music_video_settle_lip_sync', [100]));
    assert.equal((await one('SELECT status FROM public.music_video_requests WHERE id=$1', [f.request_id])).status, 'failed');
    assert.equal((await refunds(other)).n, 0); assert.equal((await row(other)).job_state, 'STORED');
    assert.equal((await cancel(f)).code, 'NOT_CANCELLABLE');
    const stored = await press(8); for (const id of [...stored.shot_job_ids, stored.join_job_id, stored.final_job_id]) await store(id);
    assert.equal((await cancel(stored)).code, 'NOT_CANCELLABLE');
  });
  it('refunds restore Free and Subscription buckets and all three reconciliation functions stay empty', async () => {
    const f = await fixture(); await seedLegacyFreeCredits(f.id);
    ok(await rpc('subscription_grant', [f.id, 5, new Date(Date.now() + 86400000), randomUUID().replaceAll('-', '')]));
    const before = await one('SELECT balance,free_balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [f.id]);
    const q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'blue', '["one","two"]']));
    const r = ok(await rpc('music_video_submit', [f.auth, q.quote_id, randomUUID()]));
    const buckets = await one('SELECT sum(-free_delta)::int free,sum(-subscription_delta)::int sub FROM public.ledger_entries WHERE job_id=ANY($1::uuid[]) AND delta<0', [[...r.shot_job_ids, r.join_job_id]]);
    assert.ok(buckets.free > 0); assert.equal(buckets.sub, 5); ok(await cancel({ ...f, ...r }));
    assert.deepEqual(await one('SELECT balance,free_balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [f.id]), before);
  });
  it('one bad recovery row rolls back alone while other rows settle', async () => {
    await press(); const bad = await claim(), good = await claim();
    ok(await record(bad, 'ACCEPTED', 'claimed-handle')); ok(await rpc('job_submitted', [bad.job_id, 'crun', 'different-handle']));
    ok(await record(good, 'REJECTED', null, 'provider_moderation'));
    const r = await recover(); assert.equal(r.failed, 1); assert.equal(r.ok, false);
    assert.equal((await row(bad.job_id)).projected_at, null); assert.equal((await row(good.job_id)).job_state, 'REFUNDED');
  });
  it('an unrefundable row backs off while healthy shots are claimed, projected and refunded', async () => {
    const f = await press(30), bad = await claim(), accepted = await claim(), rejected = await claim();
    ok(await record(bad, 'REJECTED', null, 'provider_submit_failed'));
    // Inconsistent provider evidence makes this row unrefundable; no ledger mutation is faked.
    ok(await rpc('job_submitted', [bad.job_id, 'crun', 'unexpected-handle']));
    ok(await record(accepted, 'ACCEPTED', 'healthy-task'));
    ok(await record(rejected, 'REJECTED', null, 'provider_moderation'));
    const result = await recover(); assert.equal(result.failed, 1); assert.equal(result.ok, false);
    assert.equal((await row(bad.job_id)).state, 'REJECTED'); assert.equal((await refunds(bad.job_id)).n, 0);
    assert.equal((await row(accepted.job_id)).job_state, 'SUBMITTED');
    assert.equal((await row(rejected.job_id)).job_state, 'REFUNDED');
    const retry = await one(`SELECT recovery_checked_at>statement_timestamp()+interval '9 minutes' delayed
      FROM public.music_video_dispatch WHERE job_id=$1`, [bad.job_id]);
    assert.equal(retry.delayed, true);
    for (const d of [accepted, rejected]) assert.equal((await one(`SELECT recovery_checked_at<=statement_timestamp() checked
      FROM public.music_video_dispatch WHERE job_id=$1`, [d.job_id])).checked, true);
    const next = await claim(); assert.ok(next); assert.ok(f.shot_job_ids.includes(next.job_id));
    ok(await record(next, 'ACCEPTED', 'next-healthy-task')); ok(await recover());
    assert.equal((await row(next.job_id)).job_state, 'SUBMITTED');
    assert.equal(ok(await recover()).processed, 0, 'the failed row is not retried on the next recovery call');
    // Immediate cancelled-READY recovery must still respect a failed row's future retry time.
    await c.query("UPDATE public.music_video_dispatch SET state='READY' WHERE job_id=$1", [bad.job_id]);
    await c.query("UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", [f.request_id]);
    assert.equal(ok(await recover()).processed, 0);
    await c.query("UPDATE public.music_video_dispatch SET recovery_checked_at=now()-interval '31 seconds' WHERE job_id=$1", [bad.job_id]);
    assert.equal((await recover()).failed, 1, 'the unrefundable row is retried once the backoff expires');
  });
  it('purges only expired unreferenced quotes older than the rate window, respecting its limit', async () => {
    const f = await press(8);
    const clone = async (age: number, expiry: number) => (await one(`INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,
      shot_model_id,shot_credits,join_credits,total_credits,created_at,expires_at)
      SELECT user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,shot_model_id,shot_credits,join_credits,total_credits,
      now()-make_interval(mins=>$2),now()+make_interval(mins=>$3) FROM public.music_video_quotes WHERE id=$1 RETURNING id`, [f.q.quote_id, age, expiry])).id;
    const old = await clone(11, -1), old2 = await clone(12, -2), recent = await clone(6, -1), fresh = await clone(11, 1);
    // Reference an already expired quote without mutating the immutable quote.
    const referenced = await clone(11, -1);
    await c.query('INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key) VALUES($1,$2,$3)', [f.id, referenced, randomUUID()]);
    assert.equal(ok(await rpc('purge_music_video_quotes', [1])).purged, 1);
    ok(await rpc('purge_music_video_quotes', [1000]));
    for (const id of [old, old2]) assert.equal((await c.query('SELECT 1 FROM public.music_video_quotes WHERE id=$1', [id])).rowCount, 0);
    for (const id of [recent, fresh, referenced, f.q.quote_id]) assert.equal((await c.query('SELECT 1 FROM public.music_video_quotes WHERE id=$1', [id])).rowCount, 1);
  });
  it('public functions are service-only and the private refund helper is owner-only, all with an empty search path', async () => {
    const functions = (await c.query(`SELECT p.oid,p.proname,p.prosecdef,p.proconfig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname IN ('public','private') AND p.proname IN ('claim_music_video_dispatch','record_music_video_dispatch','recover_music_video_dispatch',
      'reconcile_music_video_dispatch_unknown','refund_music_video_dispatch','music_video_cancel','purge_music_video_quotes')`)).rows;
    assert.equal(functions.length, 7);
    for (const fn of functions) {
      assert.equal(fn.prosecdef, true); assert.ok(fn.proconfig.includes('search_path=""'));
      for (const role of ['anon', 'authenticated', 'service_role']) assert.equal((await one("SELECT has_function_privilege($1,$2::oid,'EXECUTE') yes", [role, fn.oid])).yes,
        role === 'service_role' && fn.proname !== 'refund_music_video_dispatch');
      assert.equal((await one("SELECT count(*)::int n FROM pg_proc p,LATERAL aclexplode(p.proacl) a WHERE p.oid=$1 AND a.grantee=0 AND a.privilege_type='EXECUTE'", [fn.oid])).n, 0);
    }
  });

  const concurrent = async (first: (db: any) => Promise<any>, second: (db: any) => Promise<any>) => {
    await c.query('COMMIT'); const a = await pool.connect(), b = await pool.connect();
    const run = async (db: any, fn: (db: any) => Promise<any>) => {
      await db.query('BEGIN'); try { const r = await fn(db); await db.query('COMMIT'); return r; }
      catch (e) { await db.query('ROLLBACK'); throw e; }
    };
    try {
      const results = await Promise.allSettled([run(a, first), run(b, second)]);
      for (const r of results) if (r.status === 'rejected') throw r.reason;
      return results.map((r: any) => r.value);
    } finally { a.release(); b.release(); await c.query('BEGIN'); }
  };
  const cleanup = async (f: any) => {
    ok(await cancel(f));
    for (const id of f.shot_job_ids) {
      const d = await row(id);
      if (d.state === 'STARTED') ok(await record(d, 'REJECTED', null, 'test_cleanup'));
    }
    ok(await recover()); await reconcile(); await c.query('COMMIT'); await c.query('BEGIN');
  };
  it('two concurrent claimers obtain distinct shots', async () => {
    const f = await press();
    const results = await concurrent(db => claim(db), db => claim(db));
    assert.ok(results[0]?.job_id); assert.ok(results[1]?.job_id); assert.notEqual(results[0].job_id, results[1].job_id);
    await cleanup(f);
  });
  it('claim SKIP LOCKED moves past a job held by another claimer', async () => {
    const f = await press(); await c.query('COMMIT');
    const a = await pool.connect();
    try {
      await a.query('BEGIN'); const first = await claim(a); const second = await claim();
      assert.ok(first?.job_id); assert.ok(second?.job_id); assert.notEqual(first.job_id, second.job_id); await a.query('COMMIT');
    } finally { await a.query('ROLLBACK'); a.release(); await c.query('BEGIN'); }
    await cleanup(f);
  });
  it('cancel racing claim has exactly one winner for the unsent shot and no double refund', async () => {
    const f = await press(8);
    const [d, cancelled] = await concurrent(db => claim(db), db => cancel(f, db)); ok(cancelled);
    if (d) {
      assert.equal(cancelled.still_running, 1); assert.equal(cancelled.refunded, 2);
      assert.equal((await refunds(d.job_id)).n, 0);
      ok(await record(d, 'DEFERRED', null, 'provider_rate_limited', 30));
    } else { assert.equal(cancelled.still_running, 0); assert.equal(cancelled.refunded, 3); }
    assert.equal(await claim(), null); assert.equal((await refunds(f.shot_job_ids[0])).n, 1);
    assert.equal((await refunds(f.join_job_id)).n, 1); await cleanup(f);
  });
});
