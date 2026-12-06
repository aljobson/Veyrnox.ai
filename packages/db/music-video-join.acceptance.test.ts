import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { buildMusicVideoTimeline } from '../../lib/musicVideoTimeline.js';

const url = process.env.MUSIC_VIDEO_TEST_DATABASE_URL;
const local = (() => { try { return !!url && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; } })();
describe('music video joins (0636)', { skip: !local && 'MUSIC_VIDEO_TEST_DATABASE_URL must be localhost' }, () => {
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
      ok(await rpc('job_submitted', [id, 'crun', id]));
      ok(await rpc('job_stored', [id, 'crun', `mv/${id}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
    }
  };
  const ready = async (seconds = 15) => { const f = await press(seconds); await storeShots(f); return f; };
  const finishHidden = async (f: any) => {
    const claimed = await rpc('claim_music_video_lip_sync');
    assert.equal(claimed.job_id, f.final_job_id);
    ok(await rpc('record_music_video_lip_sync', [claimed.job_id, claimed.attempt_token, 'ACCEPTED', f.final_job_id, null]));
    ok(await rpc('job_stored', [f.final_job_id, 'fal', `mv/${f.final_job_id}.mp4`, 'video/mp4', 100, 'b'.repeat(64)]));
  };
  const document = async (f: any) => {
    const source = (await one('SELECT private.music_video_join_sources($1) r', [f.join_job_id])).r;
    return buildMusicVideoTimeline(source, f.shot_job_ids.map(() => 8)).document;
  };
  const launch = async (f: any, db = c, doc?: any) => rpc('music_video_start_join', [f.join_job_id, doc || await document(f),
    (await one('SELECT length_seconds FROM public.music_video_quotes WHERE id=$1', [f.q.quote_id])).length_seconds], db);
  const reconcile = async () => {
    for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_subscription_credits'])
      assert.equal((await c.query(`SELECT * FROM public.${fn}()`)).rowCount, 0, fn);
  };
  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 3, options: '-c statement_timeout=15000 -c lock_timeout=10000' });
    c = await pool.connect();
    const sql = await readFile(new URL('./schema/supabase/0636_music_video_join.sql', import.meta.url), 'utf8');
    await c.query(sql); await c.query(sql);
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
  });
  afterEach(async () => { try { await reconcile(); } finally { await c.query('ROLLBACK'); } });
  after(async () => { if (c) c.release(); if (pool) await pool.end(); });

  it('all shots stored -> one join -> 50 MiB Library asset, exactly one original debit', async () => {
    const f = await ready(); const selected = await next(); assert.equal(selected.join_job_id, f.join_job_id);
    assert.deepEqual(selected.shots.map((s: any) => s.job_id), f.shot_job_ids);
    ok(await launch(f)); const j = await job(f.join_job_id);
    assert.equal(j.inputs.music_video, true); assert.equal(j.inputs.kind, 'editor-render');
    assert.equal(j.editor_render_output_key, `editor-renders/${f.auth}/${j.inputs.output_id}.mp4`);
    assert.equal((await request(f)).status, 'joining'); assert.equal(await next(), null);
    assert.equal((await launch(f, c, j.inputs.document)).code, 'JOIN_NOT_READY');
    ok(await rpc('server_render_upload_grant', [j.id, 52428800]));
    for (let repeat = 0; repeat < 2; repeat++) ok(await rpc('finalize_server_render', [j.id, 52428800, 'a'.repeat(64), 720, 1280, 15, 30]));
    assert.equal((await request(f)).status, 'joining'); assert.equal((await job(j.id)).state, 'STORED');
    await finishHidden(f); assert.equal((await request(f)).status, 'stored');
    assert.equal((await one('SELECT count(*)::int n FROM public.ledger_entries WHERE job_id=$1', [j.id])).n, 1);
    const saved = await one('SELECT * FROM public.editor_library_renders WHERE source_job_id=$1', [j.id]);
    assert.equal(Number(saved.size_bytes), 52428800); assert.equal(saved.music_video_join, true);
    for (const id of [`j-${j.id}`, `e-${saved.id}`]) assert.equal(Number(ok(await rpc('server_render_source', [f.auth, id])).size_bytes), 52428800);
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [f.auth]);
    const read = await rpc('read_editor_library_renders', [saved.id]);
    assert.equal(Number(read.renders[0].size_bytes), 52428800);
  });
  it('the finishing pass can be accepted by Crun (0664): the supplier is recorded, others are refused, and a five-argument call still means fal', async () => {
    const f = await ready(); await next(); ok(await launch(f)); const j = await job(f.join_job_id);
    ok(await rpc('server_render_upload_grant', [j.id, 52428800]));
    ok(await rpc('finalize_server_render', [j.id, 52428800, 'a'.repeat(64), 720, 1280, 15, 30]));
    const claimed = await rpc('claim_music_video_lip_sync'); assert.equal(claimed.job_id, f.final_job_id);
    const bad = await rpc('record_music_video_lip_sync', [claimed.job_id, claimed.attempt_token, 'ACCEPTED', f.final_job_id, null, 'kie']);
    assert.equal(bad.ok, false); assert.equal(bad.code, 'INVALID_SUPPLIER');
    assert.equal((await job(f.final_job_id)).state, 'DEBITED', 'a refused supplier changes nothing');
    ok(await rpc('record_music_video_lip_sync', [claimed.job_id, claimed.attempt_token, 'ACCEPTED', f.final_job_id, null, 'crun']));
    const accepted = await job(f.final_job_id);
    assert.equal(accepted.state, 'SUBMITTED'); assert.equal(accepted.provider, 'crun'); assert.equal(accepted.provider_job_id, f.final_job_id);
    ok(await rpc('job_stored', [f.final_job_id, 'crun', `mv/${f.final_job_id}.mp4`, 'video/mp4', 100, 'c'.repeat(64)]));
    assert.equal((await request(f)).status, 'stored');
    assert.equal(await refundCount(f.final_job_id), 0);
    await reconcile();
  });
  it('a five-argument record still defaults to fal, as the previous Worker calls it', async () => {
    const f = await ready(); await next(); ok(await launch(f)); const j = await job(f.join_job_id);
    ok(await rpc('server_render_upload_grant', [j.id, 52428800]));
    ok(await rpc('finalize_server_render', [j.id, 52428800, 'a'.repeat(64), 720, 1280, 15, 30]));
    const claimed = await rpc('claim_music_video_lip_sync');
    ok(await rpc('record_music_video_lip_sync', [claimed.job_id, claimed.attempt_token, 'ACCEPTED', 'task-2', null]));
    assert.equal((await job(f.final_job_id)).provider, 'fal');
  });
  it('Library cap stays 25 MiB for ordinary rows and join provenance cannot be forged or changed', async () => {
    const f = await ready(), doc = await document(f);
    const ordinary = ok(await rpc('admit_server_render', [f.auth, randomUUID(), doc, '720p', 15, 'Ordinary']));
    const j = await job(ordinary.job_id);
    for (const music of [false, true]) {
      await c.query('SAVEPOINT ordinary_cap');
      await assert.rejects(c.query(`INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key,source_job_id,asset_id,music_video_join)
        VALUES($1,$2,'ordinary',$3,$4,52428800,$5,$6,NULL,$7)`,
        [j.inputs.output_id, f.auth, j.inputs.output_key, 'a'.repeat(64), randomUUID(), music ? j.id : null, music]));
      await c.query('ROLLBACK TO ordinary_cap');
    }
    ok(await launch(f)); ok(await rpc('server_render_upload_grant', [f.join_job_id, 52428800]));
    ok(await rpc('finalize_server_render', [f.join_job_id, 52428800, 'a'.repeat(64), 720, 1280, 15, 30]));
    await c.query('SAVEPOINT provenance');
    await assert.rejects(c.query('UPDATE public.editor_library_renders SET music_video_join=false WHERE source_job_id=$1', [f.join_job_id]));
    await c.query('ROLLBACK TO provenance');
  });
  it('selection and locked start reject every unavailable shot/song and disabled account/request', async () => {
    const f = await ready(), doc = await document(f), shot = f.shot_job_ids[0];
    for (const [sql, id] of [
      ['DELETE FROM public.assets WHERE job_id=$1', shot],
      ['UPDATE public.assets SET held_at=now() WHERE job_id=$1', shot],
      ['UPDATE public.jobs SET deleted_at=now() WHERE id=$1', shot],
      ["UPDATE public.jobs SET state='FAILED' WHERE id=$1", shot],
      // The song asset has an ON DELETE RESTRICT FK; detach its job to model a missing owned source.
      ['UPDATE public.assets SET job_id=(SELECT join_job_id FROM public.music_video_requests WHERE user_id=(SELECT user_id FROM public.jobs WHERE id=$1) LIMIT 1) WHERE job_id=$1', f.job],
      ['UPDATE public.assets SET held_at=now() WHERE job_id=$1', f.job],
      ['UPDATE public.jobs SET deleted_at=now() WHERE id=$1', f.job],
      ["UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", f.request_id],
    ]) {
      await c.query('SAVEPOINT unavailable'); await c.query(sql, [id]);
      assert.equal(await next(), null, sql); assert.equal((await launch(f, c, doc)).code, 'JOIN_NOT_READY', sql);
      await c.query('ROLLBACK TO unavailable');
    }
    await c.query('SAVEPOINT frozen'); await rpc('freeze_account', [f.id, 'test freeze', null]);
    assert.equal(await next(), null); assert.equal((await launch(f, c, doc)).code, 'JOIN_NOT_READY'); await c.query('ROLLBACK TO frozen');
    await c.query('SAVEPOINT duplicate');
    await c.query(`INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes,sha256) VALUES($1,$2,'video/mp4',100,$3)`, [shot, `duplicate/${randomUUID()}`, 'a'.repeat(64)]);
    assert.equal(await next(), null); await c.query('ROLLBACK TO duplicate');
    const other = await fixture(); await rpc('freeze_account', [other.id, 'evidence fixture', null]);
    const action = (await one('SELECT id FROM public.account_actions WHERE user_id=$1', [other.id])).id;
    for (const id of [shot, f.job]) for (const byKey of [true, false]) {
      await c.query('SAVEPOINT evidence'); const asset = await one('SELECT * FROM public.assets WHERE job_id=$1', [id]);
      await c.query(`INSERT INTO public.evidence_holds(action_id,job_id,r2_key,mime_type,size_bytes) VALUES($1,$2,$3,$4,100)`,
        [action, byKey ? other.job : id, byKey ? asset.r2_key : `evidence/${randomUUID()}`, asset.mime_type]);
      assert.equal(await next(), null); assert.equal((await launch(f, c, doc)).code, 'JOIN_NOT_READY');
      await c.query('ROLLBACK TO evidence');
    }
  });
  it('retained song assets keep admission availability even past their original asset expiry', async () => {
    const f = await ready();
    await c.query("UPDATE public.assets SET expires_at=now()-interval '1 day' WHERE id=$1", [f.asset]);
    assert.equal((await next()).join_job_id, f.join_job_id); ok(await launch(f));
  });
  it('a persistently blocked oldest join yields to a younger user after each deferral', async () => {
    const first = await ready(), second = await ready();
    await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '2 minutes' WHERE id=$1", [first.request_id]);
    assert.equal((await next()).join_job_id, first.join_job_id);
    const before = await job(first.join_job_id);
    for (let attempt = 0; attempt < 2; attempt++) {
      ok(await rpc('music_video_defer_join', [first.join_job_id, 120]));
      assert.deepEqual(await job(first.join_job_id), before);
      assert.ok((await request(first)).join_retry_at > new Date(Date.now() + 110000));
      assert.equal((await next()).join_job_id, second.join_job_id);
      if (attempt === 0) await c.query("UPDATE public.music_video_requests SET join_retry_at=now()-interval '1 second' WHERE id=$1", [first.request_id]);
    }
    ok(await launch(second)); assert.equal((await job(second.join_job_id)).state, 'SUBMITTED');
    assert.equal(await refundCount(first.join_job_id), 0);
  });
  it('deferral refuses started, refunded, non-music, cancelled and expired jobs without changes', async () => {
    const f = await ready(), doc = await document(f);
    for (const retry of [null, 0, 601]) assert.equal((await rpc('music_video_defer_join', [f.join_job_id, retry])).code, 'JOIN_NOT_WAITING');
    assert.equal((await rpc('music_video_defer_join', [f.shot_job_ids[0], 120])).code, 'NOT_FOUND');
    for (const mutation of [
      () => launch(f, c, doc),
      () => rpc('music_video_fail_waiting_join', [f.join_job_id, 'test_refund']),
      () => c.query("UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", [f.request_id]),
      () => c.query("UPDATE public.jobs SET provider='concat-render' WHERE id=$1", [f.join_job_id]),
      () => c.query("UPDATE public.jobs SET provider_job_id='unexpected' WHERE id=$1", [f.join_job_id]),
      () => c.query("UPDATE public.music_video_requests SET created_at=now()-interval '91 minutes' WHERE id=$1", [f.request_id]),
    ]) {
      await c.query('SAVEPOINT not_waiting'); await mutation();
      const j = await job(f.join_job_id), r = await request(f);
      assert.equal((await rpc('music_video_defer_join', [f.join_job_id, 120])).ok, false);
      assert.deepEqual(await job(f.join_job_id), j); assert.deepEqual(await request(f), r);
      await c.query('ROLLBACK TO not_waiting');
    }
  });
  it('settlement counts only successful non-idempotent refund results', async () => {
    const f = await ready();
    await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '91 minutes' WHERE id=$1", [f.request_id]);
    for (const result of [{ ok: false }, { ok: false, idempotent: false }, { ok: true, idempotent: true }, { ok: true, idempotent: false }]) {
      await c.query('SAVEPOINT refund_result');
      // Exercise returned refusals/replays independently of exceptions and of the real ledger invariant.
      await c.query("SELECT set_config('test.join_refund_result',$1,true)", [JSON.stringify(result)]);
      await c.query(`CREATE OR REPLACE FUNCTION private.music_video_refund_join(p_join_job_id UUID,p_code TEXT,p_reason TEXT)
        RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$ SELECT current_setting('test.join_refund_result')::jsonb $$`);
      assert.equal((await settle()).processed, result.ok && result.idempotent === false ? 1 : 0);
      await c.query('ROLLBACK TO refund_result');
    }
    assert.equal(ok(await settle()).processed, 1); assert.equal(ok(await settle()).processed, 0);
    assert.equal(await refundCount(f.join_job_id), 1);
  });
  it('busy release delays selection and restart reuses immutable output key and resets observations', async () => {
    const f = await ready(), doc = await document(f); ok(await launch(f, c, doc)); const original = await job(f.join_job_id);
    await c.query('UPDATE public.jobs SET editor_render_unknown_at=now(),editor_render_last_callback_at=now() WHERE id=$1', [original.id]);
    ok(await rpc('music_video_release_join', [original.id, 120]));
    assert.equal((await job(original.id)).state, 'DEBITED'); assert.equal((await job(original.id)).provider, null);
    assert.equal(await next(), null); assert.equal((await launch(f, c, doc)).code, 'JOIN_NOT_READY');
    await c.query("UPDATE public.music_video_requests SET join_retry_at=now()-interval '1 second' WHERE id=$1", [f.request_id]);
    assert.equal((await next()).join_job_id, original.id); ok(await launch(f, c, doc)); const restarted = await job(original.id);
    assert.equal(restarted.inputs.output_id, original.inputs.output_id); assert.equal(restarted.editor_render_output_key, original.editor_render_output_key);
    assert.equal(restarted.editor_render_upload_grants, 0); assert.equal(restarted.editor_render_unknown_at, null); assert.equal(restarted.editor_render_last_callback_at, null);
    assert.ok(restarted.editor_render_started_at >= original.editor_render_started_at);
    ok(await rpc('server_render_upload_grant', [original.id, 100]));
    assert.equal((await rpc('music_video_release_join', [original.id, 120])).code, 'JOIN_NOT_RELEASABLE');
    assert.equal((await job(original.id)).state, 'SUBMITTED');
  });
  it('a FAILED shot waits for its refund; a REFUNDED shot refunds the join only once', async () => {
    const f = await press(), id = f.shot_job_ids[0];
    await c.query("UPDATE public.jobs SET state='FAILED' WHERE id=$1", [id]); ok(await settle());
    assert.equal((await job(f.join_job_id)).state, 'DEBITED');
    ok(await rpc('ledger_refund', [id, f.id, (await job(id)).credits, 'refund:test']));
    ok(await settle()); ok(await settle()); assert.equal(await refundCount(f.join_job_id), 1);
    assert.equal((await job(f.join_job_id)).error_code, 'music_video_shot_failed');
    assert.equal((await one('SELECT reason FROM public.ledger_entries WHERE job_id=$1 AND delta>0', [f.join_job_id])).reason, 'refund:music_video_shot_failed');
  });
  it('generic and join sweeps leave a waiting join until 90 minutes; SUBMITTED belongs to render recovery', async () => {
    const f = await ready(), doc = await document(f);
    await c.query("UPDATE public.jobs SET created_at=now()-interval '80 minutes',updated_at=now()-interval '80 minutes' WHERE id=$1", [f.join_job_id]);
    await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '80 minutes' WHERE id=$1", [f.request_id]);
    ok(await rpc('sweep_stuck_jobs')); ok(await settle()); assert.equal((await job(f.join_job_id)).state, 'DEBITED');
    ok(await launch(f, c, doc)); ok(await rpc('server_render_upload_grant', [f.join_job_id, 100]));
    assert.equal((await rpc('observe_server_render', [f.join_job_id, 'ended', new Date()])).lost, false);
    await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '91 minutes' WHERE id=$1", [f.request_id]);
    ok(await settle()); assert.equal((await job(f.join_job_id)).state, 'SUBMITTED'); assert.equal(await refundCount(f.join_job_id), 0);
  });
  it('deadline crossed after selection returns JOIN_EXPIRED without changes; backlog cannot start', async () => {
    const f = await ready(), doc = await document(f); assert.equal((await next()).join_job_id, f.join_job_id);
    await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '91 minutes' WHERE id=$1", [f.request_id]);
    const before = await job(f.join_job_id), req = await request(f);
    assert.equal((await launch(f, c, doc)).code, 'JOIN_EXPIRED'); assert.deepEqual(await job(f.join_job_id), before); assert.deepEqual(await request(f), req);
    assert.equal(await next(), null); ok(await settle()); assert.equal((await job(f.join_job_id)).error_code, 'music_video_join_deadline');
    const backlog = [];
    for (let i = 0; i < 27; i++) backlog.push(await ready(5));
    await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '91 minutes' WHERE id=ANY($1::uuid[])", [backlog.map(f => f.request_id)]);
    assert.equal(ok(await settle(25)).processed, 25); assert.equal(await next(), null);
    assert.equal(ok(await settle(25)).processed, 2);
    for (const f of backlog) assert.equal(await refundCount(f.join_job_id), 1);
  });
  it('waiting failure is idempotent, rejects invalid codes and refuses an already started join', async () => {
    for (const code of ['music_video_shot_unmeasurable', 'music_video_shots_too_short', 'music_video_document_invalid',
      'music_video_source_missing', 'music_video_source_size_mismatch', 'music_video_source_invalid_size']) {
      const f = await ready();
      assert.equal((await rpc('music_video_fail_waiting_join', [f.join_job_id, 'bad code'])).code, 'INVALID_ERROR');
      ok(await rpc('music_video_fail_waiting_join', [f.join_job_id, code])); ok(await rpc('music_video_fail_waiting_join', [f.join_job_id, code]));
      assert.equal(await refundCount(f.join_job_id), 1); assert.equal((await job(f.join_job_id)).error_code, code);
    }
    const f = await ready(); ok(await launch(f));
    assert.equal((await rpc('music_video_fail_waiting_join', [f.join_job_id, 'music_video_shots_too_short'])).code, 'JOIN_STARTED');
    assert.equal(await refundCount(f.join_job_id), 0);
  });
  it('oversized document refused before transition and oversize join uploads refused', async () => {
    const f = await ready(), doc = await document(f);
    assert.equal((await launch(f, c, { ...doc, brief: 'x'.repeat(40001) })).code, 'INVALID_RENDER');
    assert.equal((await job(f.join_job_id)).state, 'DEBITED'); ok(await launch(f));
    assert.equal((await rpc('server_render_upload_grant', [f.join_job_id, 52428801])).code, 'RENDER_TOO_LARGE');
    assert.equal((await job(f.join_job_id)).editor_render_upload_grants, 0);
    ok(await rpc('server_render_upload_grant', [f.join_job_id, 100]));
    ok(await rpc('finalize_server_render', [f.join_job_id, 52428801, 'a'.repeat(64), 720, 1280, 15, 30]));
    assert.equal((await job(f.join_job_id)).state, 'REFUNDED');
  });
  it('ordinary clocks and 25 MiB cap remain; capacity accounts for 50 MiB waiting joins', async () => {
    const f = await ready(), doc = await document(f);
    const ordinary = ok(await rpc('admit_server_render', [f.auth, randomUUID(), doc, '720p', 15, 'Ordinary']));
    assert.equal((await job(ordinary.job_id)).editor_render_started_at, null);
    assert.equal((await rpc('server_render_upload_grant', [ordinary.job_id, 26214401])).code, 'RENDER_TOO_LARGE');
    ok(await rpc('server_render_upload_grant', [ordinary.job_id, 26214400]));
    await c.query("UPDATE public.jobs SET created_at=now()-interval '46 minutes' WHERE id=$1", [ordinary.job_id]);
    assert.equal((await rpc('server_render_upload_grant', [ordinary.job_id, 26214400])).code, 'UPLOAD_CLOSED');
    assert.equal((await rpc('observe_server_render', [ordinary.job_id, 'ended', new Date()])).lost, true);
    for (let i = 0; i < 6; i++) {
      const id = randomUUID(); await c.query(`INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key)
        VALUES($1,$2,'reserved',$3,$4,26214400,$5)`, [id, f.auth, `editor-renders/${f.auth}/${id}.mp4`, 'a'.repeat(64), randomUUID()]);
    }
    assert.equal((await rpc('admit_server_render', [f.auth, randomUUID(), doc, '720p', 15, 'Competing'])).code, 'RENDER_LIMIT');
    ok(await launch(f)); // 150 MiB ordinary storage + this 50 MiB join = the 200 MiB owner cap.
    assert.equal((await one('SELECT private.editor_render_capacity($1,$2,26214400) ok', [f.id, f.auth])).ok, false);
  });
  it('all cancellation/reconciliation paths refuse joining; real failures still refund', async () => {
    const f = await ready();
    for (const id of [...f.shot_job_ids, f.join_job_id]) {
      assert.equal((await rpc('get_user_job_cancel', [f.auth, id])).cancellable, false);
      assert.equal((await rpc('cancel_user_job', [f.auth, id])).ok, false);
      assert.equal((await rpc('reconcile_provider_submit_unknown', [id, 'REJECTED'])).code, 'MUSIC_VIDEO_RECONCILE_REQUIRED');
    }
    ok(await launch(f)); const j = await job(f.join_job_id), r = await request(f);
    assert.equal((await rpc('music_video_cancel', [f.auth, f.request_id])).code, 'NOT_CANCELLABLE');
    assert.equal((await rpc('fail_server_render', [j.id, 'user_cancelled'])).code, 'NOT_CANCELLABLE');
    assert.deepEqual(await job(j.id), j); assert.deepEqual(await request(f), r); assert.equal(await refundCount(j.id), 0);
    ok(await rpc('fail_server_render', [j.id, 'render_timeout'])); ok(await rpc('fail_server_render', [j.id, 'render_timeout']));
    ok(await rpc('music_video_settle_lip_sync', [100]));
    assert.equal(await refundCount(j.id), 1); assert.equal((await request(f)).status, 'failed');
    for (const id of f.shot_job_ids) assert.equal((await job(id)).state, 'STORED');
  });
  it('a failed assembly refunds the finishing pass in the same call: one state, one refund per debit (0670)', async () => {
    const f = await ready(); ok(await launch(f)); const j = await job(f.join_job_id);
    ok(await rpc('fail_server_render', [j.id, 'render_invalid']));
    // No settle sweep has run: the page must never see "joining" beside a part refund.
    assert.equal((await job(f.final_job_id)).state, 'REFUNDED');
    assert.equal((await job(f.final_job_id)).error_code, 'music_video_assembly_failed');
    assert.equal((await request(f)).status, 'failed');
    const view = (await one('SELECT private.music_video_view($1) v', [f.request_id])).v;
    assert.equal(view.status, 'failed'); assert.equal(view.join.refunded, true); assert.equal(view.join.state, 'REFUNDED');
    const join = view.receipt.filter((l: any) => l.kind === 'join');
    assert.deepEqual(join.map((l: any) => l.type), ['debit', 'refund']);
    assert.equal(join[0].credits, join[1].credits);
    // Replays and the sweep add nothing: exactly one compensating row per debit.
    ok(await rpc('fail_server_render', [j.id, 'render_invalid'])); await settle();
    for (const id of [f.join_job_id, f.final_job_id]) {
      assert.equal(await refundCount(id), 1);
      assert.equal((await one('SELECT count(*)::int n FROM public.ledger_entries WHERE job_id=$1 AND delta<0', [id])).n, 1);
    }
    for (const id of f.shot_job_ids) assert.equal((await job(id)).state, 'STORED');
  });
  it('service-only entry points and private helpers have explicit privileges and empty search paths', async () => {
    const publicFns = ['music_video_next_join()', 'music_video_start_join(uuid,jsonb,numeric)', 'music_video_fail_waiting_join(uuid,text)',
      'music_video_release_join(uuid,integer)', 'music_video_defer_join(uuid,integer)', 'music_video_settle_joins(integer)'];
    const privateFns = ['music_video_join_job(uuid)', 'music_video_join_sources(uuid)', 'music_video_refund_join(uuid,text,text)', 'music_video_render_guard()'];
    for (const [schema, list] of [['public', publicFns], ['private', privateFns]] as const) for (const name of list) {
      const signature = `${schema}.${name}`;
      for (const role of ['anon', 'authenticated', 'service_role'])
        assert.equal((await one("SELECT has_function_privilege($1,$2,'EXECUTE') yes", [role, signature])).yes, schema === 'public' && role === 'service_role', signature);
      const meta = await one('SELECT prosecdef,proconfig FROM pg_proc WHERE oid=$1::regprocedure', [signature]);
      assert.equal(meta.prosecdef, true); assert.ok(meta.proconfig.includes('search_path=""'));
    }
  });
  it('concurrent start against waiting failure has only one winner; no double debit/refund', async () => {
    const f = await ready(), doc = await document(f); await c.query('COMMIT');
    const a = await pool.connect(), b = await pool.connect();
    try {
      const [started, failed] = await Promise.all([
        rpc('music_video_start_join', [f.join_job_id, doc, 15], a),
        rpc('music_video_fail_waiting_join', [f.join_job_id, 'music_video_shot_unmeasurable'], b),
      ]);
      assert.equal(Number(started.ok) + Number(failed.ok), 1);
      const j = await job(f.join_job_id);
      assert.ok(['SUBMITTED', 'REFUNDED'].includes(j.state));
      assert.equal(await refundCount(j.id), started.ok ? 0 : 1);
      if (started.ok) ok(await rpc('fail_server_render', [j.id, 'test_cleanup']));
      assert.equal((await one('SELECT count(*)::int n FROM public.ledger_entries WHERE job_id=$1 AND delta<0', [j.id])).n, 1);
    } finally { a.release(); b.release(); await c.query('BEGIN'); }
  });
  it('SKIP LOCKED selects another ready request and failed settlement rows back off', async () => {
    const f = await ready(), other = await ready(); await c.query('COMMIT'); const a = await pool.connect();
    try {
      await a.query('BEGIN'); await a.query('SELECT id FROM public.jobs WHERE id=$1 FOR UPDATE', [f.join_job_id]);
      assert.equal((await next()).join_job_id, other.join_job_id); await a.query('ROLLBACK');
      for (const item of [f, other]) ok(await rpc('music_video_fail_waiting_join', [item.join_job_id, 'test_cleanup']));
    } finally { await a.query('ROLLBACK'); a.release(); await c.query('BEGIN'); }
    const bad = await ready(), good = await ready();
    await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '91 minutes' WHERE id=ANY($1::uuid[])", [[bad.request_id, good.request_id]]);
    // A per-row fault must roll back that refund and allow healthy work through the batch.
    await c.query("SELECT set_config('test.join_fault',$1,true)", [bad.join_job_id]);
    await c.query(`CREATE FUNCTION pg_temp.reject_join_refund() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.job_id=current_setting('test.join_fault')::uuid AND NEW.delta>0 THEN RAISE EXCEPTION 'fixture refund fault'; END IF; RETURN NEW; END $$`);
    await c.query('CREATE TRIGGER test_join_refund_fault BEFORE INSERT ON public.ledger_entries FOR EACH ROW EXECUTE FUNCTION pg_temp.reject_join_refund()');
    const settled = await settle(); assert.equal(settled.failed, 1); assert.equal(settled.processed, 1);
    assert.equal((await job(bad.join_job_id)).state, 'DEBITED'); assert.equal(await refundCount(good.join_job_id), 1);
    assert.equal(ok(await settle()).processed, 0); assert.ok((await request(bad)).join_checked_at > new Date());
  });
});
