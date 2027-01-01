import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildMusicVideoTimeline } from '../../lib/musicVideoTimeline.js';

const url = process.env.MUSIC_VIDEO_TEST_DATABASE_URL;
const local = (() => { try { return !!url && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; } })();
describe('music video redo (0643)', { skip: !local && 'MUSIC_VIDEO_TEST_DATABASE_URL must be localhost' }, () => {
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
  const job = (id: string, db = c) => one('SELECT * FROM public.jobs WHERE id=$1', [id], db);
  const request = (f: any) => one('SELECT * FROM public.music_video_requests WHERE id=$1', [f.request_id]);
  const next = () => rpc('music_video_next_join');
  const settle = async (limit = 100) => {
    const result = await rpc('music_video_settle_joins', [limit]);
    ok(await rpc('music_video_settle_lip_sync', [limit]));
    return result;
  };
  const refundCount = async (id: string) => (await one('SELECT count(*)::int n FROM public.ledger_entries WHERE job_id=$1 AND delta>0', [id])).n;
  const storeShots = async (f: any) => {
    for (const id of f.shot_job_ids) {
      if ((await job(id)).state === 'DEBITED') ok(await rpc('job_submitted', [id, 'crun', id]));
      else assert.equal((await job(id)).state, 'SUBMITTED');
      ok(await rpc('job_stored', [id, 'crun', `mv/${id}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
    }
  };
  const normalQuote = (f: any) => rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'blue', '["shot 0","shot 1"]']);
  const redoQuote = (f: any, ordinals: any = [], prompts: any = {}) => rpc('music_video_redo_quote', [f.auth, f.request_id, ordinals, JSON.stringify(prompts)]);
  const submit = async (f: any, q: any, key = randomUUID(), db = c) => {
    const r = await rpc('music_video_submit', [f.auth, q.quote_id, key], db);
    if (!r?.ok) return r;
    const internal = await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [r.request_id], db);
    return { ...r, final_job_id: r.join_job_id, join_job_id: internal.join_job_id };
  };
  const redo = async (f: any, ordinals: number[] = [], prompts = {}) => {
    const q = ok(await redoQuote(f, ordinals, prompts)); return { ...f, ...ok(await submit(f, q)), q };
  };
  const finishHidden = async (f: any) => {
    const claimed = await rpc('claim_music_video_lip_sync');
    assert.equal(claimed.job_id, f.final_job_id);
    ok(await rpc('record_music_video_lip_sync', [claimed.job_id, claimed.attempt_token, 'ACCEPTED', f.final_job_id, null]));
    ok(await rpc('job_stored', [f.final_job_id, 'fal', `mv/${f.final_job_id}.mp4`, 'video/mp4', 100, 'b'.repeat(64)]));
  };
  const finishJoin = async (f: any) => {
    const source = (await one('SELECT private.music_video_join_sources($1) r', [f.join_job_id])).r;
    assert.deepEqual(source.shots.map((s: any) => s.job_id), f.shot_job_ids);
    const doc = buildMusicVideoTimeline(source, f.shot_job_ids.map(() => 8));
    ok(await rpc('music_video_start_join', [f.join_job_id, doc.document, doc.seconds]));
    ok(await rpc('server_render_upload_grant', [f.join_job_id, 100]));
    ok(await rpc('finalize_server_render', [f.join_job_id, 100, 'a'.repeat(64), 720, 1280, doc.seconds, 30]));
    await finishHidden(f);
    assert.equal((await request(f)).status, 'stored');
  };
  const settled = async (stored = false) => {
    const f = await press(); await storeShots(f);
    if (stored) await finishJoin(f); else {
      ok(await rpc('music_video_fail_waiting_join', [f.join_job_id, 'test_failed_join']));
      ok(await rpc('music_video_settle_lip_sync', [100]));
    }
    return f;
  };
  const totals = (f: any) => one(`SELECT (SELECT count(*)::int FROM public.ledger_entries WHERE user_id=$1) entries,
    (SELECT count(*)::int FROM public.jobs WHERE user_id=$1) jobs,
    (SELECT count(*)::int FROM public.music_video_requests WHERE user_id=$1) requests,
    (SELECT balance FROM public.credit_balances WHERE user_id=$1) balance`, [f.id]);
  const refused = async (f: any, q: any, code: string, why = code) => {
    const before = await totals(f); assert.equal((await submit(f, q)).code, code, why); assert.deepEqual(await totals(f), before);
  };
  const ownJobs = async (f: any) => (await c.query('SELECT job_id FROM public.music_video_shots WHERE request_id=$1 ORDER BY ordinal', [f.request_id])).rows.map((r: any) => r.job_id);
  const debits = (ids: string[]) => one('SELECT count(*)::int n,coalesce(sum(-delta),0)::int credits FROM public.ledger_entries WHERE job_id=ANY($1::uuid[]) AND delta<0', [ids]);
  const reconcile = async () => {
    for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_subscription_credits'])
      assert.equal((await c.query(`SELECT * FROM public.${fn}()`)).rowCount, 0, fn);
  };
  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 3, options: '-c statement_timeout=15000 -c lock_timeout=5000' });
    c = await pool.connect();
    // CI clones this database only after replaying the complete migration chain. Reapplying
    // historical migrations here would overwrite the current schema before its drift guards run.
    assert.match((await one("SELECT pg_get_functiondef('public.music_video_submit(text,uuid,text)'::regprocedure) body")).body, /music_video_reused_shots/);
    assert.match((await one("SELECT pg_get_functiondef('private.music_video_join_sources(uuid)'::regprocedure) body")).body, /music_video_request_shots/);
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

  for (const scenario of ['refunded shot', 'failed join', 'disliked shot']) it(`${scenario}: explicit quote, exact debits, combined join and replay`, async () => {
    const f = await press();
    if (scenario === 'refunded shot') {
      await storeShots({ ...f, shot_job_ids: [f.shot_job_ids[1]] });
      ok(await rpc('ledger_refund', [f.shot_job_ids[0], f.id, f.q.shot_credits, 'refund:test'])); ok(await settle());
    } else { await storeShots(f); if (scenario === 'disliked shot') await finishJoin(f);
      else {
        ok(await rpc('music_video_fail_waiting_join', [f.join_job_id, 'test_failed_join']));
        ok(await settle());
      } }
    if (scenario === 'refunded shot') assert.deepEqual(await redoQuote(f), { ok: false, code: 'REDO_REQUIRED', ordinals: [1] });
    const ordinals = scenario === 'failed join' ? [] : [1], before = await totals(f);
    const q = ok(await redoQuote(f, ordinals)); assert.deepEqual(await totals(f), before);
    assert.deepEqual(q.reused, ordinals.length ? [2] : [1, 2]);
    assert.deepEqual(q.lines, [...ordinals.map(ordinal => ({ kind: 'shot', ordinal, credits: q.shot_credits })), { kind: 'join', credits: q.join_credits }]);
    assert.equal(q.total_credits, ordinals.length * q.shot_credits + q.join_credits);
    const key = randomUUID(), r = { ...f, ...ok(await submit(f, q, key)), q };
    const own = await ownJobs(r); assert.equal(own.length, ordinals.length);
    assert.deepEqual(await debits([...own, r.join_job_id, r.final_job_id]), { n: own.length + 2, credits: q.total_credits });
    assert.equal(before.balance - (await totals(f)).balance, q.total_credits);
    assert.deepEqual(ok(await submit(f, q, key)).shot_job_ids, r.shot_job_ids);
    assert.equal((await submit(f, f.q, key)).code, 'IDEMPOTENCY_CONFLICT');
    await storeShots({ ...r, shot_job_ids: own });
    assert.equal((await next()).join_job_id, r.join_job_id); await finishJoin(r);
    assert.deepEqual(await debits([r.join_job_id, r.final_job_id]), { n: 2, credits: q.join_credits });
    for (const n of q.reused) assert.equal(await refundCount(r.shot_job_ids[n - 1]), 0);
    if (scenario === 'disliked shot') assert.equal(await refundCount(f.shot_job_ids[0]), 0);
    const after = await totals(f); assert.equal(ok(await submit(f, q, key)).idempotent, true); assert.deepEqual(await totals(f), after);
  });
  it('refunded redo shot refunds only that new shot and join; cancel touches only newly purchased jobs', async () => {
    const f = await settled(), r = await redo(f, [1]), shot = (await ownJobs(r))[0];
    ok(await rpc('ledger_refund', [shot, f.id, r.q.shot_credits, 'refund:test'])); ok(await settle()); ok(await settle());
    for (const id of [shot, r.join_job_id, r.final_job_id]) assert.equal(await refundCount(id), 1);
    assert.equal((await one('SELECT sum(delta)::int credits FROM public.ledger_entries WHERE job_id=ANY($1::uuid[]) AND delta>0', [[shot, r.join_job_id, r.final_job_id]])).credits, r.q.total_credits);
    for (const id of f.shot_job_ids) assert.equal(await refundCount(id), 0);
    await c.query("UPDATE public.jobs SET created_at=now()-interval '61 seconds' WHERE user_id=$1", [f.id]);
    const cancelled = await redo(f, [2]); assert.equal(ok(await rpc('music_video_cancel', [f.auth, cancelled.request_id])).refunded, 3);
    assert.equal((await job(f.shot_job_ids[0])).state, 'STORED');
    assert.equal(await refundCount(f.shot_job_ids[0]), 0);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_dispatch WHERE job_id=ANY($1::uuid[])', [cancelled.shot_job_ids])).n, 2);
  });
  it('requires a settled owned source, including accepted, STARTED and UNKNOWN shots after cancel', async () => {
    const f = await press(8); assert.equal((await redoQuote(f, [1])).code, 'NOT_SETTLED');
    const other = await user(); assert.equal((await redoQuote({ ...f, auth: other.auth }, [1])).code, 'NOT_FOUND');
    const claim = await rpc('claim_music_video_dispatch'); assert.equal(claim.job_id, f.shot_job_ids[0]);
    ok(await rpc('music_video_cancel', [f.auth, f.request_id]));
    for (const outcome of ['STARTED', 'UNKNOWN', 'ACCEPTED']) {
      if (outcome !== 'STARTED') ok(await rpc('record_music_video_dispatch', [claim.job_id, claim.attempt_token, outcome, outcome === 'ACCEPTED' ? claim.job_id : null]));
      assert.equal((await redoQuote(f, [1])).code, 'SOURCE_STILL_RUNNING');
    }
    ok(await rpc('recover_music_video_dispatch')); await storeShots(f);
    ok(await redoQuote(f, []));
  });
  it('validates distinct in-range ordinals and prompt overrides with the original text limits', async () => {
    const f = await settled();
    for (const ordinals of [null, [0], [3], [1, 1], [null], [[1, 2]]]) assert.equal((await redoQuote(f, ordinals)).code, 'INVALID_INPUTS');
    for (const prompts of [null, [], { '2': 'unselected' }, { '01': 'alias' }, { what: 'x' }, { '1': 3 }, { '1': 'x'.repeat(801) }, { look: 'x'.repeat(201) }, { '1': 'bad\tcontrol' }])
      assert.equal((await redoQuote(f, [1], prompts)).code, 'INVALID_INPUTS');
    assert.equal((await redoQuote(f, [1], { '1': '' })).code, 'PROMPT_REQUIRED');
    assert.equal((await redoQuote(f, [], { look: '' })).code, 'LOOK_REQUIRED');
    const q = ok(await redoQuote(f, [2, 1], { '1': 'new shot', look: 'red' }));
    assert.deepEqual(await one('SELECT look,shot_prompts,redo_ordinals FROM public.music_video_quotes WHERE id=$1', [q.quote_id]), { look: 'red', shot_prompts: ['new shot', 'shot 1'], redo_ordinals: [1, 2] });
  });
  it('whitespace-only text is refused before charging, in normal and redo quotes', async () => {
    const f = await settled();
    const normal = (look: string, first: string) => rpc('music_video_quote', [f.auth, f.version, 60000, 0, 9, '9:16', look, JSON.stringify([first, 'shot 2'])]);
    for (const blank of [' ', '\n', ' \n ']) {
      assert.equal((await normal('blue', blank)).code, 'INVALID_INPUTS');
      assert.equal((await normal(blank, 'shot 1')).code, 'INVALID_INPUTS');
      assert.equal((await redoQuote(f, [1], { '1': blank })).code, 'INVALID_INPUTS');
      assert.equal((await redoQuote(f, [1], { look: blank })).code, 'INVALID_INPUTS');
    }
  });
  it('every unusable shot is required and reused shots are checked again before charging', async () => {
    const f = await settled(), q = ok(await redoQuote(f)), id = f.shot_job_ids[0];
    const other = await user(); await rpc('freeze_account', [other.id, 'evidence fixture', null]);
    const action = (await one('SELECT id FROM public.account_actions WHERE user_id=$1', [other.id])).id;
    const asset = await one('SELECT * FROM public.assets WHERE job_id=$1', [id]);
    const unrelated = ok(await rpc('ledger_debit', [(await user()).id, randomUUID(), 5, 'debit:generation', 'veo-3.1-lite-kie', {}])).job_id;
    await c.query('SAVEPOINT unexpiring'); await c.query('UPDATE public.assets SET expires_at=NULL WHERE job_id=$1', [id]);
    ok(await redoQuote(f)); ok(await submit(f, q)); await c.query('ROLLBACK TO unexpiring');
    for (const [sql, args] of [
      ['UPDATE public.assets SET held_at=now() WHERE job_id=$1', [id]],
      ["UPDATE public.assets SET expires_at=now()+interval '24 hours' WHERE job_id=$1", [id]],
      ['DELETE FROM public.assets WHERE job_id=$1', [id]],
      ['UPDATE public.jobs SET deleted_at=now() WHERE id=$1', [id]],
      ['UPDATE public.jobs SET user_id=$2 WHERE id=$1', [id, other.id]],
      ["INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes,sha256) VALUES($1,$2,'video/mp4',100,$3)", [id, `duplicate/${id}`, 'a'.repeat(64)]],
      ["INSERT INTO public.evidence_holds(action_id,job_id,r2_key,mime_type,size_bytes) VALUES($1,$2,$3,'video/mp4',100)", [action, unrelated, asset.r2_key]],
      ["INSERT INTO public.evidence_holds(action_id,job_id,r2_key,mime_type,size_bytes) VALUES($1,$2,$3,'video/mp4',100)", [action, id, `hold/${id}`]],
    ] as [string, any[]][]) {
      await c.query('SAVEPOINT unavailable'); await c.query(sql, args);
      assert.deepEqual(await redoQuote(f), { ok: false, code: 'REDO_REQUIRED', ordinals: [1] }, sql);
      ok(await redoQuote(f, [1])); await refused(f, q, 'NOT_REUSABLE'); await c.query('ROLLBACK TO unavailable');
    }
    await c.query('SAVEPOINT source'); await c.query("UPDATE public.music_video_requests SET status='debited' WHERE id=$1", [f.request_id]);
    await refused(f, q, 'NOT_SETTLED'); await c.query('ROLLBACK TO source');
  });
  it('deletion scrubs matching text through a redo chain, including unused quotes; submit then charges nothing', async () => {
    const f = await settled(), r = await redo(f, [1]); await storeShots({ ...r, shot_job_ids: await ownJobs(r) });
    ok(await rpc('music_video_fail_waiting_join', [r.join_job_id, 'test_failed_join']));
    ok(await settle());
    const copied = ok(await redoQuote(r, [1])), reused = ok(await redoQuote(r)), changed = ok(await redoQuote(r, [1], { '1': 'different' }));
    ok(await rpc('delete_user_job', [f.auth, f.shot_job_ids[0]]));
    for (const q of [f.q, r.q, copied, reused]) assert.deepEqual(await one('SELECT look,shot_prompts FROM public.music_video_quotes WHERE id=$1', [q.quote_id]), { look: '', shot_prompts: ['', 'shot 1'] });
    assert.equal((await one('SELECT look FROM public.music_video_quotes WHERE id=$1', [changed.quote_id])).look, 'blue');
    assert.deepEqual((await one('SELECT payload FROM public.music_video_dispatch WHERE job_id=$1', [r.shot_job_ids[0]])).payload, {});
    await refused(r, copied, 'PROMPT_REQUIRED'); await refused(r, reused, 'LOOK_REQUIRED');
    assert.equal((await redoQuote(f, [1])).code, 'LOOK_REQUIRED');
    assert.equal((await redoQuote(f, [1], { look: 'new' })).code, 'PROMPT_REQUIRED');
    ok(await redoQuote(f, [1], { look: 'new', '1': 'replacement' }));
    // A stored descendant can reuse its already bought, now text-scrubbed shot.
    const scrubbed = ok(await redoQuote(r, [], { look: 'new' }));
    await c.query('SAVEPOINT scrubbed'); ok(await submit(r, scrubbed)); await c.query('ROLLBACK TO scrubbed');
    // The same text checks apply to an otherwise valid unused normal quote.
    const normal = ok(await normalQuote(f));
    for (const [column, value, code] of [['shot_prompts', '["","shot 1"]', 'PROMPT_REQUIRED'], ['look', '', 'LOOK_REQUIRED']]) {
      await c.query('SAVEPOINT blank_normal'); await c.query('SET CONSTRAINTS ALL IMMEDIATE');
      await c.query('ALTER TABLE public.music_video_quotes DISABLE TRIGGER music_video_quote_immutable');
      await c.query(`UPDATE public.music_video_quotes SET ${column}=$2 WHERE id=$1`, [normal.quote_id, value]);
      await c.query('ALTER TABLE public.music_video_quotes ENABLE TRIGGER music_video_quote_immutable');
      await refused(f, normal, code); await c.query('ROLLBACK TO blank_normal');
    }
  });
  for (const state of ['READY', 'STARTED', 'UNKNOWN', 'ACCEPTED']) it(`live descendant (${state}) protects every ancestor until all work settles`, async () => {
    const f = await settled(), middle = await redo(f); await finishJoin(middle);
    const r = await redo(middle, [1], { '1': 'different text' }), own = (await ownJobs(r))[0];
    // The replaced ordinal is not reused by the descendant; lineage must still protect it.
    assert.equal((await rpc('delete_user_job', [f.auth, f.shot_job_ids[0]])).code, 'USED_BY_MUSIC_VIDEO');
    let claim: any;
    if (state !== 'READY') {
      claim = await rpc('claim_music_video_dispatch'); assert.equal(claim.job_id, own);
      if (state !== 'STARTED') ok(await rpc('record_music_video_dispatch', [own, claim.attempt_token, state, state === 'ACCEPTED' ? own : null]));
      ok(await rpc('music_video_cancel', [f.auth, r.request_id]));
    } else {
      // Models a cancelled request whose unsent dispatch still needs recovery.
      await c.query("UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", [r.request_id]);
    }
    for (const id of [...f.shot_job_ids, f.join_job_id, middle.join_job_id, own])
      assert.equal((await rpc('delete_user_job', [f.auth, id])).code, 'USED_BY_MUSIC_VIDEO');
    if (state === 'UNKNOWN') {
      await c.query("UPDATE public.music_video_dispatch SET resolved_at=now()-interval '11 minutes' WHERE job_id=$1", [own]);
      ok(await rpc('reconcile_music_video_dispatch_unknown', [own, claim.attempt_token, 'REJECTED']));
    } else if (state === 'STARTED') ok(await rpc('record_music_video_dispatch', [own, claim.attempt_token, 'READY']));
    else if (state === 'ACCEPTED') { ok(await rpc('recover_music_video_dispatch')); await storeShots({ ...r, shot_job_ids: [own] }); }
    else ok(await rpc('music_video_cancel', [f.auth, r.request_id]));
    ok(await rpc('delete_user_job', [f.auth, f.shot_job_ids[0]]));
    assert.equal((await one('SELECT shot_prompts FROM public.music_video_quotes WHERE id=$1', [r.q.quote_id])).shot_prompts[0], 'different text');
  });
  it('unresolved dispatch alone keeps a cancelled descendant live even when all jobs are terminal', async () => {
    const f = await settled(), r = await redo(f, [1]), id = (await ownJobs(r))[0];
    ok(await rpc('music_video_cancel', [f.auth, r.request_id]));
    for (const state of ['READY', 'STARTED', 'UNKNOWN', 'ACCEPTED']) {
      await c.query('UPDATE public.music_video_dispatch SET state=$2 WHERE job_id=$1', [id, state]);
      assert.equal((await rpc('delete_user_job', [f.auth, f.shot_job_ids[0]])).code, 'USED_BY_MUSIC_VIDEO');
    }
    await c.query("UPDATE public.music_video_dispatch SET state='CLOSED' WHERE job_id=$1", [id]);
    ok(await rpc('delete_user_job', [f.auth, f.shot_job_ids[0]]));
  });
  it('redo of redo preserves ordinal ownership and a chain can reuse the same job more than once', async () => {
    const f = await settled(), a = await redo(f); await finishJoin(a);
    const b = await redo(a, [2]); await storeShots({ ...b, shot_job_ids: await ownJobs(b) }); await finishJoin(b);
    assert.equal(b.shot_job_ids[0], f.shot_job_ids[0]); assert.notEqual(b.shot_job_ids[1], f.shot_job_ids[1]);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_reused_shots WHERE job_id=$1', [f.shot_job_ids[0]])).n, 2);
    for (const id of f.shot_job_ids) assert.equal(await refundCount(id), 0);
  });
  it('redo prices stay frozen while song, account, capacity, spend, rate and open-request limits apply atomically', async () => {
    const f = await settled(), q = ok(await redoQuote(f, [1]));
    for (const sql of [
      "UPDATE public.model_catalog SET credits_5s=credits_5s+1 WHERE id='veo-3.1-lite-kie'",
      "UPDATE public.model_catalog SET editor_render_rates=jsonb_set(editor_render_rates,'{flat_credits}','11') WHERE id='editor-server-render'",
    ]) {
      await c.query('SAVEPOINT frozen_price'); await c.query(sql); ok(await submit(f, q)); await c.query('ROLLBACK TO frozen_price');
    }
    for (const [sql, args, code] of [
      ["UPDATE public.music_songs SET status='trashed' WHERE id=$1", [f.song], 'SONG_NOT_ELIGIBLE'],
      ['SELECT public.freeze_account($1,$2,NULL)', [f.id, 'test'], 'ACCOUNT_FROZEN'],
      ['UPDATE public.provider_spend_policy SET max_job_microusd=1', [], 'PROVIDER_SPEND_LIMIT'],
      ['UPDATE public.user_inflight_policy SET enabled=true,max_inflight=1', [], 'PROVIDER_SPEND_LIMIT'],
    ] as [string, any[], string][]) {
      await c.query('SAVEPOINT guard'); await c.query(sql, args); await refused(f, q, code, sql); await c.query('ROLLBACK TO guard');
    }
    await c.query('SAVEPOINT capacity');
    for (let i = 0; i < 7; i++) { const id = randomUUID(); await c.query(`INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key)
      VALUES($1,$2,'capacity',$3,$4,303038464,$5)`, [id, f.auth, `editor-renders/${f.auth}/${id}.mp4`, 'a'.repeat(64), id]); }
    await refused(f, q, 'RENDER_LIMIT'); await c.query('ROLLBACK TO capacity');
    await c.query('SAVEPOINT rate');
    for (let i = 0; i < 5; i++) ok(await rpc('ledger_debit', [f.id, randomUUID(), 1, 'debit:generation', 'veo-3.1-lite-kie', {}]));
    await refused(f, q, 'RATE_LIMITED'); await c.query('ROLLBACK TO rate');
    await c.query('SAVEPOINT balance'); const balance = (await totals(f)).balance;
    ok(await rpc('ledger_debit', [f.id, randomUUID(), balance - 1, 'debit:generation', 'veo-3.1-lite-kie', {}]));
    await refused(f, q, 'INSUFFICIENT_BALANCE'); await c.query('ROLLBACK TO balance');
    ok(await submit(f, q)); ok(await submit(f, ok(await redoQuote(f)))); await refused(f, ok(await redoQuote(f)), 'TOO_MANY_OPEN');
  });
  it('normal and redo quotes share one twenty-quote window, cleanup and immutable provenance', async () => {
    const f = await settled(), q = ok(await redoQuote(f));
    for (const change of ["redo_ordinals='{1}'", 'redo_of_request_id=NULL', "look='changed'"]) {
      await c.query('SAVEPOINT immutable'); await assert.rejects(c.query(`UPDATE public.music_video_quotes SET ${change} WHERE id=$1`, [q.quote_id]), /MUSIC_VIDEO_QUOTE_IMMUTABLE/);
      await c.query('ROLLBACK TO immutable');
    }
    for (let i = 0; i < 18; i++) ok(i % 2 ? await redoQuote(f) : await normalQuote(f));
    assert.equal((await redoQuote(f)).code, 'RATE_LIMITED'); assert.equal((await normalQuote(f)).code, 'RATE_LIMITED');
    await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    await c.query('ALTER TABLE public.music_video_quotes DISABLE TRIGGER music_video_quote_immutable');
    await c.query("UPDATE public.music_video_quotes SET created_at=now()-interval '11 minutes',expires_at=now()-interval '6 minutes' WHERE user_id=$1", [f.id]);
    await c.query('ALTER TABLE public.music_video_quotes ENABLE TRIGGER music_video_quote_immutable');
    assert.ok(ok(await rpc('purge_music_video_quotes', [1000])).purged >= 19);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_quotes WHERE user_id=$1', [f.id])).n, 1);
    ok(await redoQuote(f));
  });
  it('account erasure removes incidental redo chains in FK-safe order and keeps the ledger', async () => {
    const source = await settled(), u = await user(); let parent: string | null = null, shot: string | null = null;
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const q = (await one(`INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,
        shot_model_id,shot_credits,join_credits,total_credits,contract_version,shot_seconds,supplier,shot_endpoint,clip_size,finishing,assembly_price,finish_price,redo_of_request_id)
        SELECT $1,song_version_id,song_duration_ms,start_ms,8,aspect,look,'["incidental"]',shot_model_id,shot_credits,join_credits,
        CASE WHEN $3::uuid IS NULL THEN shot_credits+join_credits ELSE join_credits END,
        contract_version,shot_seconds,supplier,shot_endpoint,clip_size,finishing,assembly_price,finish_price,$3
        FROM public.music_video_quotes WHERE id=$2 RETURNING id`, [u.id, source.q.quote_id, parent])).id;
      const join = ok(await rpc('ledger_debit', [u.id, randomUUID(), 10, 'debit:editor_render', 'editor-server-render', {}])).job_id;
      const r = (await one('INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key,join_job_id) VALUES($1,$2,$3,$4) RETURNING id', [u.id, q, randomUUID(), join])).id;
      if (!shot) { shot = ok(await rpc('ledger_debit', [u.id, randomUUID(), 5, 'debit:generation', 'veo-3.1-lite-kie', { prompt: 'incidental' }])).job_id;
        await c.query('INSERT INTO public.music_video_shots VALUES($1,1,$2)', [r, shot]);
        await storeShots({ shot_job_ids: [shot] });
      } else await c.query('INSERT INTO public.music_video_reused_shots VALUES($1,1,$2)', [r, shot]);
      ok(await rpc('music_video_fail_waiting_join', [join, 'test_failed_join'])); parent = r; ids.push(r);
    }
    const before = await totals(u), prepare = await rpc('prepare_account_deletion', [u.auth]); assert.equal(prepare.eligible, true, JSON.stringify(prepare));
    ok(await rpc('erase_account', [u.auth, prepare.confirmation_token])); await c.query('SET CONSTRAINTS ALL IMMEDIATE');
    for (const table of ['music_video_shots', 'music_video_reused_shots']) assert.equal((await one(`SELECT count(*)::int n FROM public.${table} WHERE request_id=ANY($1::uuid[])`, [ids])).n, 0);
    assert.equal((await totals(u)).entries, before.entries); assert.equal((await totals(u)).requests, 0);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_quotes WHERE user_id=$1', [u.id])).n, 0);
  });
  it('manual editor begin/finalize and deletion do not acquire owner advisory lock 261', async () => {
    // Supabase owns auth.mfa_factors; local databases get the columns the functions read.
    await c.query('CREATE TABLE IF NOT EXISTS auth.mfa_factors(user_id uuid,factor_type text,status text)');
    const u = await user(); await c.query('SELECT private.provision_personal_tenant($1)', [u.auth]);
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [u.auth]);
    const workspace = (await one('SELECT w.id FROM public.workspaces w JOIN public.organisations o ON o.id=w.organisation_id WHERE o.owner_id=$1', [u.auth])).id;
    const project = (await rpc('create_project', [workspace, 'manual fixture', randomUUID()])).project.id;
    await c.query('UPDATE public.editor_manual_commit_config SET enabled=true');
    const a = await pool.connect();
    try {
      await a.query('BEGIN'); await a.query('SELECT pg_advisory_xact_lock(261,hashtext($1))', [u.id]);
      for (const state of ['PENDING', 'DELIVERING']) {
        const id = ok(await rpc('ledger_debit', [u.id, randomUUID(), 5, 'debit:editor_manual_commit', 'editor-manual-commit', {}])).job_id, key = randomUUID();
        await c.query(`INSERT INTO public.editor_manual_commit_operations(actor_id,user_id,project_id,request_key,revision,source_fingerprint,source_hashes,job_id,credits,state)
          VALUES($1,$2,$3,$4,1,$5,'[]',$6,5,$7)`, [u.auth, u.id, project, key, (state === 'PENDING' ? 'a' : 'b').repeat(64), id, state]);
        ok(await rpc(state === 'PENDING' ? 'begin_manual_editor_delivery' : 'finalize_manual_editor_commit', [project, key]));
        assert.ok((await job(id)).deleted_at); ok(await rpc('delete_user_job', [u.auth, id]));
      }
      assert.equal((await one("SELECT count(*)::int n FROM pg_locks WHERE pid=pg_backend_pid() AND locktype='advisory' AND classid=261 AND objsubid=2")).n, 0);
    } finally { await a.query('ROLLBACK'); a.release(); }
  });
  for (const first of ['delete', 'submit']) it(`${first} racing the other operation serializes on owner before job locks`, async () => {
    const f = await settled(), q = ok(await redoQuote(f, [1])); await c.query('COMMIT');
    const a = await pool.connect(), b = await pool.connect(); let pending: Promise<any> | undefined;
    try {
      await a.query('BEGIN');
      const call = (kind: string, db: any) => kind === 'delete' ? rpc('delete_user_job', [f.auth, f.shot_job_ids[0]], db) : submit(f, q, randomUUID(), db);
      const won = ok(await call(first, a)), pid = (await one('SELECT pg_backend_pid() pid', [], b)).pid;
      pending = call(first === 'delete' ? 'submit' : 'delete', b); pending.catch(() => {});
      let waiting = false;
      for (let n = 0; n < 100; n++) {
        waiting = (await one("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND locktype='advisory' AND classid=261 AND NOT granted) yes", [pid])).yes;
        if (waiting) break; await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(waiting, true, 'the rival waits on the owner fence'); await a.query('COMMIT');
      const lost = await pending; assert.equal(lost.code, first === 'delete' ? 'PROMPT_REQUIRED' : 'USED_BY_MUSIC_VIDEO');
      if (first === 'submit') ok(await rpc('music_video_cancel', [f.auth, won.request_id]));
      else assert.equal((await one('SELECT count(*)::int n FROM public.music_video_requests WHERE quote_id=$1', [q.quote_id])).n, 0);
    } finally { await a.query('ROLLBACK'); if (pending) await pending.catch(() => {}); a.release(); b.release(); await c.query('BEGIN'); }
  });
  it('new table and functions have explicit service-only grants, forced RLS and deferred source FK', async () => {
    const table = 'public.music_video_reused_shots';
    assert.deepEqual(await one('SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass', [table]), { relrowsecurity: true, relforcerowsecurity: true });
    for (const role of ['anon', 'authenticated', 'service_role']) {
      assert.equal((await one("SELECT has_table_privilege($1,$2,'SELECT') yes", [role, table])).yes, role === 'service_role');
      assert.equal((await one("SELECT has_function_privilege($1,'public.music_video_redo_quote(text,uuid,integer[],jsonb)','EXECUTE') yes", [role])).yes, role === 'service_role');
    }
    const helpers = ['music_video_request_shots(uuid)', 'music_video_shot_usable(uuid,uuid)', 'music_video_redo_source(uuid,uuid)',
      'music_video_make_quote(text,uuid,bigint,bigint,integer,text,text,jsonb,uuid,integer[])', 'music_video_job_requests(uuid)',
      'music_video_request_live(uuid)', 'music_video_job_live(uuid)', 'music_video_erased_text(uuid,integer,text)'];
    for (const fn of helpers) for (const role of ['anon', 'authenticated', 'service_role'])
      assert.equal((await one("SELECT has_function_privilege($1,$2,'EXECUTE') yes", [role, `private.${fn}`])).yes, false, fn);
    assert.deepEqual(await one(`SELECT condeferrable,condeferred FROM pg_constraint WHERE conrelid='public.music_video_quotes'::regclass
      AND contype='f' AND confrelid='public.music_video_requests'::regclass`), { condeferrable: true, condeferred: true });
  });

  // 0727 (PASS 1/2, Security L-1 / QA L-2): Hailuo 02 and Wan 2.5 shots moved from kie to Crun. A redo of an order sold on
  // kie runs on Crun, so it pays at least today's price, and a redo of that redo cannot bring the old price back.
  const modelOrder = async (model: string, seconds: number, shots: number) => {
    const f = await fixture();
    ok(await rpc('ledger_grant', [f.id, 3000, 'grant:test', randomUUID()]));
    const q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, seconds, '16:9', '720p', 'blue',
      JSON.stringify(Array.from({ length: shots }, (_, i) => `shot ${i}`)), model]));
    return { ...f, ...ok(await submit(f, q)), q };
  };
  const failJoin = async (f: any, ids: string[] = f.shot_job_ids) => {
    await storeShots({ ...f, shot_job_ids: ids });
    ok(await rpc('music_video_fail_waiting_join', [f.join_job_id, 'test_failed_join']));
    ok(await rpc('music_video_settle_lip_sync', [100]));
  };
  // Rewrites a bought quote as it was sold before 0727, inside the test's rolled-back transaction. Replica role skips the
  // immutability trigger; the table's CHECKs (terms, total) still apply.
  const soldAs = async (quoteId: string, supplier: string, credits: number) => {
    await c.query('SET LOCAL session_replication_role = replica');
    const r = await c.query(`UPDATE public.music_video_quotes q SET supplier=$2::text,
      shot_endpoint=CASE WHEN $2::text='kie' THEN (SELECT k.endpoint FROM private.mv727_kie_shots() k WHERE k.model=q.shot_model_id) ELSE q.shot_endpoint END,
      shot_credits=$3::integer, total_credits=$3::integer*CASE WHEN q.redo_of_request_id IS NULL THEN jsonb_array_length(q.shot_prompts)
      ELSE cardinality(q.redo_ordinals) END+q.join_credits WHERE q.id=$1`, [quoteId, supplier, credits]);
    await c.query('SET LOCAL session_replication_role = origin');
    assert.equal(r.rowCount, 1);
  };
  const quoteRow = (id: string) => one('SELECT supplier,shot_endpoint,shot_credits FROM public.music_video_quotes WHERE id=$1', [id]);

  it('0727: a redo of a Wan order sold on kie at 93 pays 180 on Crun, a redo of that redo too, and a failed redo refunds its debit', async () => {
    const f = await modelOrder('wan-2.5-kie', 10, 2);
    assert.equal(f.q.shot_credits, 180);
    await failJoin(f); await soldAs(f.q.quote_id, 'kie', 93);
    const q1 = ok(await redoQuote(f, [1]));
    assert.equal(q1.shot_credits, 180, 'not the source order\'s 93');
    assert.equal(q1.total_credits, 180 + q1.join_credits);
    assert.deepEqual(await quoteRow(q1.quote_id), { supplier: 'crun', shot_endpoint: 'crun:wan/2-5-preview-t2v', shot_credits: 180 });
    const before = await totals(f), r1 = { ...f, ...ok(await submit(f, q1)), q: q1 }, [shot] = await ownJobs(r1);
    assert.equal(before.balance - (await totals(f)).balance, q1.total_credits);
    // A model order finishes with an assembly, so its final job is the join job (mv716_final): one join debit.
    assert.equal(r1.final_job_id, r1.join_job_id);
    const bought = [shot, r1.join_job_id];
    assert.deepEqual(await debits(bought), { n: 2, credits: q1.total_credits });
    assert.equal((await job(shot)).credits, 180);
    // The redo's shot fails: the shot and the join are refunded exactly what was debited.
    ok(await rpc('ledger_refund', [shot, f.id, 180, 'refund:test'])); ok(await settle()); ok(await settle());
    for (const id of bought) assert.equal(await refundCount(id), 1, id);
    assert.equal((await one('SELECT sum(delta)::int credits FROM public.ledger_entries WHERE job_id=ANY($1::uuid[]) AND delta>0', [bought])).credits, q1.total_credits);
    assert.equal((await totals(f)).balance, before.balance);
    // Redo of the redo, even if that redo had been sold on kie at 93 before 0727.
    await soldAs(q1.quote_id, 'kie', 93);
    const q2 = ok(await redoQuote(r1, [1]));
    assert.equal(q2.shot_credits, 180, 'a redo of a redo cannot carry 93');
    const r2 = { ...r1, ...ok(await submit(r1, q2)), q: q2 };
    assert.deepEqual(await debits(await ownJobs(r2)), { n: 1, credits: 180 });
  });

  it('0727: a redo on the supplier its order was sold on keeps that order\'s shot price; Hailuo 02 redos stay at 47', async () => {
    const g = await modelOrder('wan-2.5-kie', 10, 2);
    await failJoin(g); await soldAs(g.q.quote_id, 'crun', 150);
    const same = ok(await redoQuote(g, [1]));
    assert.equal(same.shot_credits, 150, 'the 0716 redo rule is unchanged on the same supplier');
    assert.deepEqual(await debits(await ownJobs({ ...g, ...ok(await submit(g, same)) })), { n: 1, credits: 150 });
    const h = await modelOrder('hailuo-02-kie', 12, 2);
    assert.equal(h.q.shot_credits, 47);
    await failJoin(h); await soldAs(h.q.quote_id, 'kie', 47);
    const hq = ok(await redoQuote(h, [2]));
    assert.equal(hq.shot_credits, 47);
    assert.deepEqual(await quoteRow(hq.quote_id), { supplier: 'crun', shot_endpoint: 'crun:minimax/hailuo-02', shot_credits: 47 });
    assert.deepEqual(await debits(await ownJobs({ ...h, ...ok(await submit(h, hq)) })), { n: 1, credits: 47 });
  });
});
