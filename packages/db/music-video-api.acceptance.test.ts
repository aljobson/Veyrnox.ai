import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { buildMusicVideoTimeline } from '../../lib/musicVideoTimeline.js';

const url = process.env.MUSIC_VIDEO_TEST_DATABASE_URL;
const local = (() => { try { return !!url && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; } })();
describe('music video API (0644)', { skip: !local && 'MUSIC_VIDEO_TEST_DATABASE_URL must be localhost' }, () => {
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
    const assembly = await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [r.request_id]);
    return { ...f, ...r, assembly_job_id: assembly.join_job_id, q };
  };
  const job = (id: string, db = c) => one('SELECT * FROM public.jobs WHERE id=$1', [id], db);
  const request = (f: any) => one('SELECT * FROM public.music_video_requests WHERE id=$1', [f.request_id]);
  const settle = async (limit = 100) => {
    const joined = await rpc('music_video_settle_joins', [limit]);
    ok(await rpc('music_video_settle_lip_sync', [limit]));
    return joined;
  };
  const refundCount = async (id: string) => (await one('SELECT count(*)::int n FROM public.ledger_entries WHERE job_id=$1 AND delta>0', [id])).n;
  const storeShots = async (f: any) => {
    for (const id of f.shot_job_ids) {
      if ((await job(id)).state === 'DEBITED') ok(await rpc('job_submitted', [id, 'crun', id]));
      else assert.equal((await job(id)).state, 'SUBMITTED');
      ok(await rpc('job_stored', [id, 'crun', `mv/${id}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
    }
  };
  const redoQuote = (f: any, ordinals: any = [], prompts: any = {}) => rpc('music_video_redo_quote', [f.auth, f.request_id, ordinals, JSON.stringify(prompts)]);
  const submit = (f: any, q: any, key = randomUUID(), db = c) => rpc('music_video_submit', [f.auth, q.quote_id, key], db);
  const redo = async (f: any, ordinals: number[] = [], prompts = {}) => {
    const q = ok(await redoQuote(f, ordinals, prompts)), submitted = ok(await submit(f, q));
    const assembly = await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [submitted.request_id]);
    return { ...f, ...submitted, assembly_job_id: assembly.join_job_id, q };
  };
  const finishAssembly = async (f: any) => {
    const source = (await one('SELECT private.music_video_join_sources($1) r', [f.assembly_job_id])).r;
    assert.deepEqual(source.shots.map((s: any) => s.job_id), f.shot_job_ids);
    const doc = buildMusicVideoTimeline(source, f.shot_job_ids.map(() => 8));
    ok(await rpc('music_video_start_join', [f.assembly_job_id, doc.document, doc.seconds]));
    ok(await rpc('server_render_upload_grant', [f.assembly_job_id, 100]));
    ok(await rpc('finalize_server_render', [f.assembly_job_id, 100, 'a'.repeat(64), 720, 1280, doc.seconds, 30]));
    assert.equal((await request(f)).status, 'joining');
  };
  const finishJoin = async (f: any) => {
    await finishAssembly(f);
    const claim = await rpc('claim_music_video_lip_sync');
    assert.equal(claim.job_id, f.join_job_id);
    // 0662: the finishing pass gets the song and the exact segment, so it can send real audio instead of the assembly's.
    const seconds = (await one(`SELECT inputs->>'seconds' s FROM public.jobs WHERE id=$1`, [f.assembly_job_id])).s;
    assert.ok(claim.song && typeof claim.song.r2_key === 'string' && claim.song.size_bytes > 0, JSON.stringify(claim));
    assert.equal(typeof claim.song.mime_type, 'string');
    assert.equal(Number(claim.song.seconds), Number(seconds));
    assert.ok(Number.isFinite(Number(claim.song.start_ms)) && Number(claim.song.start_ms) >= 0);
    ok(await rpc('record_music_video_lip_sync', [claim.job_id, claim.attempt_token, 'ACCEPTED', f.join_job_id, null]));
    ok(await rpc('job_stored', [f.join_job_id, 'fal', `mv/${f.join_job_id}.mp4`, 'video/mp4', 100, 'b'.repeat(64)]));
    assert.equal((await request(f)).status, 'stored');
  };
  const settled = async (stored = false) => {
    const f = await press(); await storeShots(f);
    if (stored) await finishJoin(f); else {
      ok(await rpc('music_video_fail_waiting_join', [f.assembly_job_id, 'test_failed_join']));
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
  const reconcile = async () => {
    for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_subscription_credits'])
      assert.equal((await c.query(`SELECT * FROM public.${fn}()`)).rowCount, 0, fn);
  };
  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 3, options: '-c statement_timeout=15000 -c lock_timeout=5000' });
    c = await pool.connect();
    const files = (await readdir(new URL('./schema/supabase/', import.meta.url))).sort().filter(f => /^\d{4}_music_video_.*\.sql$/.test(f) && Number(f.slice(0, 4)) >= 639);
    for (let replay = 0; replay < 2; replay++) for (const file of files)
      await c.query(await readFile(new URL(`./schema/supabase/${file}`, import.meta.url), 'utf8'));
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
  const view = async (f: any) => ok(await rpc('music_video_get', [f.auth, f.request_id])).video;
  const list = (auth: string, limit = 10, beforeId: string | null = null) => rpc('music_video_list', [auth, limit, beforeId]);
  const shotLine = (f: any, ordinal: number, type = 'debit') => ({ kind: 'shot', ordinal, type, credits: f.q.shot_credits });
  const joinLine = (f: any, type = 'debit') => ({ kind: 'join', ordinal: null, type, credits: f.q.join_credits });
  const lines = (v: any) => v.receipt.map(({ created_at, ...line }: any) => { assert.ok(created_at); return line; });
  // The receipt must equal the ledger, whatever the function computed.
  const matchesLedger = async (f: any, v: any) => {
    const assembly = f.assembly_job_id || (await request(f)).join_job_id;
    const ids = [...await ownJobs(f), assembly, f.join_job_id];
    const rows = await one(`SELECT coalesce(sum(-delta) FILTER(WHERE delta<0),0)::int charged,coalesce(sum(delta) FILTER(WHERE delta>0),0)::int refunded,
      count(*)::int n FROM public.ledger_entries WHERE job_id=ANY($1::uuid[])`, [ids]);
    assert.deepEqual({ charged: v.charged_credits, refunded: v.refunded_credits }, { charged: rows.charged, refunded: rows.refunded });
  };
  const phone = async (f: any) => assert.equal((await rpc('register_push_token', [f.auth, `ExponentPushToken[${randomUUID().replaceAll('-', '').slice(0, 22)}]`, 'ios', null, null, true])).ok, true);
  const pushes = async (f: any) => { await rpc('push_enqueue_job_events', [1000]);
    return (await c.query(`SELECT o.kind,o.job_id FROM public.push_outbox o WHERE o.user_id=$1 AND o.job_id IS DISTINCT FROM $2 ORDER BY o.kind,o.job_id`, [f.id, f.job])).rows; };
  const refundShot = async (f: any, n: number) => ok(await rpc('ledger_refund', [f.shot_job_ids[n - 1], f.id, f.q.shot_credits, 'refund:test']));

  it('sends look and shot text to the supplier, in the job and in the frozen payload', async () => {
    const f = await fixture(), look = 'l'.repeat(200), shot = 's'.repeat(800), prompt = `${look}\n${shot}`;
    const q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 8, '16:9', look, JSON.stringify([shot])]));
    const r = ok(await submit(f, q)), row = await one('SELECT j.inputs,d.payload FROM public.jobs j JOIN public.music_video_dispatch d ON d.job_id=j.id WHERE j.id=$1', [r.shot_job_ids[0]]);
    assert.deepEqual(row, { inputs: { prompt, aspect_ratio: '16:9' }, payload: { model: 'google/veo3-1-lite-t2v', input: { prompt, duration: 8, resolution: '720p', aspect_ratio: '16:9' } } });
    const s = await settled(), changed = await redo(s, [2], { '2': 'other', look: 'red' });
    assert.equal((await job((await ownJobs(changed))[0])).inputs.prompt, 'red\nother');
  });
  it('AI controls refuse a new press without a write, and never a paid replay', async () => {
    const f = await fixture(), make = () => rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'blue', '["a","b"]']);
    const q = ok(await make()), key = randomUUID(), first = ok(await submit(f, q, key)), second = ok(await make());
    await c.query("INSERT INTO public.user_ai_controls(user_id,ai_disabled,reason,updated_by) VALUES($1,true,'test',$1)", [f.id]);
    await refused(f, second, 'AI_DISABLED');
    const before = await totals(f), replay = ok(await submit(f, q, key));
    assert.equal(replay.idempotent, true); assert.equal(replay.request_id, first.request_id); assert.deepEqual(await totals(f), before);
    await c.query('UPDATE public.user_ai_controls SET ai_disabled=false WHERE user_id=$1', [f.id]);
    ok(await submit(f, second));
  });
  it('the lowest of ten, the user limit and the global limit must fit the whole press', async () => {
    const f = await fixture(), q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'blue', '["a","b"]']));
    // The song job already took one slot; two shots plus assembly and private finish need four more.
    const tooFew = async (why: string) => { const before = await totals(f), r = await submit(f, q);
      assert.equal(r.code, 'RATE_LIMITED', why); assert.ok(r.retry_after_seconds >= 1 && r.retry_after_seconds <= 60); assert.deepEqual(await totals(f), before); };
    await c.query("INSERT INTO public.user_ai_controls(user_id,gen_limit_per_window,reason,updated_by) VALUES($1,4,'test',$1)", [f.id]);
    await tooFew('user limit');
    await c.query('UPDATE public.user_ai_controls SET gen_limit_per_window=10 WHERE user_id=$1', [f.id]);
    await c.query('DELETE FROM public.ai_limit_policy');
    await c.query("INSERT INTO public.ai_limit_policy(singleton,gen_limit_per_window,reason,updated_by) VALUES(true,4,'test',$1)", [f.id]);
    await tooFew('global limit');
    await c.query('UPDATE public.ai_limit_policy SET gen_limit_per_window=5');
    ok(await submit(f, q));
  });
  it('seven taken slots refuse a five-slot press before any write', async () => {
    const f = await fixture(), q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 20, '9:16', 'blue', '["a","b","c"]']));
    for (let i = 0; i < 6; i++) ok(await rpc('ledger_debit', [f.id, randomUUID(), 1, 'debit:generation', 'veo-3.1-lite-kie', {}]));
    await refused(f, q, 'RATE_LIMITED');
    const ids = (await c.query('SELECT id FROM public.jobs WHERE user_id=$1 AND model_id=$2 LIMIT 2', [f.id, 'veo-3.1-lite-kie'])).rows.map((row: any) => row.id);
    await c.query("UPDATE public.jobs SET created_at=now()-interval '61 seconds' WHERE id=ANY($1::uuid[])", [ids]);
    ok(await submit(f, q));
  });
  it('a press that can never fit is LIMIT_TOO_LOW even in an empty window; one that can is bought', async () => {
    const f = await fixture(), q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'blue', '["a","b"]']));
    await c.query("UPDATE public.jobs SET created_at=now()-interval '2 minutes' WHERE user_id=$1", [f.id]);
    await c.query("INSERT INTO public.user_ai_controls(user_id,gen_limit_per_window,reason,updated_by) VALUES($1,2,'test',$1)", [f.id]);
    await refused(f, q, 'LIMIT_TOO_LOW'); assert.deepEqual(await submit(f, q), { ok: false, code: 'LIMIT_TOO_LOW' });
    await c.query('UPDATE public.user_ai_controls SET gen_limit_per_window=4 WHERE user_id=$1', [f.id]); ok(await submit(f, q));
  });
  it('Retry-After counts from the oldest job in the window', async () => {
    const f = await fixture(), q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'blue', '["a","b"]']));
    await c.query("INSERT INTO public.user_ai_controls(user_id,gen_limit_per_window,reason,updated_by) VALUES($1,4,'test',$1)", [f.id]);
    await c.query("UPDATE public.jobs SET created_at=now()-interval '20 seconds' WHERE user_id=$1", [f.id]);
    const r = await submit(f, q); assert.deepEqual([r.code, r.retry_after_seconds], ['RATE_LIMITED', 40]);
  });
  it('the window counts the redone shots only, not every shot of the video', async () => {
    const f = await press(30); await storeShots(f); ok(await rpc('music_video_fail_waiting_join', [f.assembly_job_id, 'test_failed_join']));
    ok(await rpc('music_video_settle_lip_sync', [100]));
    // Seven slots are taken. One shot plus both private finishing jobs fit in ten.
    assert.equal((await totals(f)).jobs, 7); await redo(f, [1]);
  });
  it('the generation switch stops a new press without a write, and never a paid replay', async () => {
    const f = await fixture(), make = () => rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'blue', '["a","b"]']);
    const q = ok(await make()), key = randomUUID(), first = ok(await submit(f, q, key)), second = ok(await make());
    await c.query("INSERT INTO public.runtime_switches(key,state,reason,updated_by) VALUES('generation','off','test',$1) ON CONFLICT(key) DO UPDATE SET state='off'", [f.id]);
    await refused(f, second, 'FEATURE_PAUSED');
    const before = await totals(f), replay = ok(await submit(f, q, key));
    assert.deepEqual([replay.idempotent, replay.request_id], [true, first.request_id]); assert.deepEqual(await totals(f), before);
    await c.query("DELETE FROM public.runtime_switches WHERE key='generation'"); ok(await submit(f, second));
  });
  it('refunded_credits is the ledger refund; an ended cycle expires its part again', async () => {
    const f = await fixture(), grant = (days: number) => rpc('subscription_grant', [f.id, 5, new Date(Date.now() + days * 86400000), randomUUID().replaceAll('-', '')]);
    ok(await grant(1));
    const q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 8, '9:16', 'blue', '["a"]'])), p = { ...f, ...ok(await submit(f, q)), q };
    assert.equal((await one('SELECT subscription_delta d FROM public.ledger_entries WHERE job_id=$1', [p.shot_job_ids[0]])).d, -5);
    ok(await grant(2)); // the renewal ends the cycle that paid for the shot
    const before = await totals(f); ok(await rpc('music_video_cancel', [f.auth, p.request_id])); const v = await view(p);
    assert.equal(v.refunded_credits, q.total_credits); await matchesLedger(p, v);
    assert.equal((await totals(f)).balance, before.balance + q.total_credits - 5);
  });
  it('detail shows an open press: ids, debits, idempotency key and what can be done', async () => {
    const f = await fixture(), q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 15, '9:16', 'private look', '["private a","private b"]']));
    const key = randomUUID(), p = { ...f, ...ok(await submit(f, q, key)), q }, v = await view(p);
    assert.deepEqual(v.shots, p.shot_job_ids.map((id: string, i: number) => ({ ordinal: i + 1, job_id: id, state: 'DEBITED', error_code: null, credits: q.shot_credits, refunded: false, reused: false })));
    assert.deepEqual(v.join, { job_id: p.join_job_id, state: 'DEBITED', refunded: false });
    assert.deepEqual([v.id, v.idempotency_key, v.status, v.aspect, v.length_seconds, v.redo_of], [p.request_id, key, 'debited', '9:16', 15, null]);
    assert.deepEqual([v.can_cancel, v.can_redo, v.charged_credits, v.refunded_credits], [true, false, q.total_credits, 0]);
    assert.deepEqual(lines(v), [shotLine(p, 1), shotLine(p, 2), joinLine(p)]); await matchesLedger(p, v);
    assert.ok(!/private|r2_key|prompt|blue/.test(JSON.stringify(v)), 'no text, no storage key');
  });
  it('detail follows real refunds, a redo and a stored join', async () => {
    const f = await press(); await refundShot(f, 1); await storeShots({ ...f, shot_job_ids: [f.shot_job_ids[1]] }); ok(await settle());
    let v = await view(f);
    assert.deepEqual(lines(v), [shotLine(f, 1), shotLine(f, 1, 'refund'), shotLine(f, 2), joinLine(f), joinLine(f, 'refund')]);
    assert.deepEqual(v.shots.map((s: any) => [s.state, s.refunded, s.credits]), [['REFUNDED', true, f.q.shot_credits], ['STORED', false, f.q.shot_credits]]);
    assert.deepEqual([v.status, v.join.refunded, v.can_cancel, v.can_redo], ['failed', true, false, true]); await matchesLedger(f, v);
    const r = await redo(f, [1]); v = await view(r);
    assert.deepEqual(lines(v), [shotLine(r, 1), joinLine(r)]);
    assert.deepEqual(v.shots.map((s: any) => [s.reused, s.credits, s.refunded]), [[false, r.q.shot_credits, false], [true, 0, false]]);
    assert.equal(v.redo_of, f.request_id); await matchesLedger(r, v);
    await storeShots({ ...r, shot_job_ids: await ownJobs(r) }); await finishJoin(r); v = await view(r);
    assert.deepEqual([v.status, v.join.state, v.refunded_credits, v.can_cancel, v.can_redo], ['stored', 'STORED', 0, false, true]);
    await matchesLedger(f, await view(f));
  });
  it('can_cancel is what cancel does: open yes, joining no, cancelled no', async () => {
    const f = await press(); await storeShots(f);
    const source = (await one('SELECT private.music_video_join_sources($1) r', [f.assembly_job_id])).r, doc = buildMusicVideoTimeline(source, [8, 8]);
    ok(await rpc('music_video_start_join', [f.assembly_job_id, doc.document, doc.seconds]));
    assert.equal((await view(f)).can_cancel, false); assert.equal((await rpc('music_video_cancel', [f.auth, f.request_id])).code, 'NOT_CANCELLABLE');
    const g = await press(); assert.equal((await view(g)).can_cancel, true); ok(await rpc('music_video_cancel', [g.auth, g.request_id]));
    const v = await view(g); assert.deepEqual([v.status, v.can_cancel, v.can_redo, v.refunded_credits], ['cancelled', false, true, g.q.total_credits]);
    await matchesLedger(g, v);
  });
  it('subscription and free credits show once per line, whichever bucket paid', async () => {
    const f = await fixture(); ok(await rpc('subscription_grant', [f.id, 5, new Date(Date.now() + 86400000), randomUUID().replaceAll('-', '')]));
    const q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 8, '9:16', 'blue', '["a"]'])), p = { ...f, ...ok(await submit(f, q)), q };
    ok(await rpc('music_video_cancel', [f.auth, p.request_id])); const v = await view(p);
    assert.deepEqual(lines(v), [shotLine(p, 1), shotLine(p, 1, 'refund'), joinLine(p), joinLine(p, 'refund')]);
  });
  it('list is the owner only, newest first, bounded, and pages by the last id', async () => {
    const f = await press(8), ids = [f.request_id];
    for (let i = 0; i < 2; i++) { ok(await rpc('music_video_cancel', [f.auth, ids.at(-1)]));
      const q = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 8, '9:16', 'blue', '["a"]'])); ids.push(ok(await submit(f, q)).request_id); }
    for (const [i, id] of ids.entries()) await c.query("UPDATE public.music_video_requests SET created_at=now()-make_interval(mins=>$2) WHERE id=$1", [id, 10 - i]);
    const newest = [...ids].reverse(), other = await press(8);
    const one2 = ok(await list(f.auth, 2)); assert.deepEqual(one2.videos.map((v: any) => v.id), newest.slice(0, 2)); assert.equal(one2.next_before, newest[1]);
    const rest = ok(await list(f.auth, 2, one2.next_before)); assert.deepEqual(rest.videos.map((v: any) => v.id), newest.slice(2)); assert.equal(rest.next_before, null);
    assert.deepEqual(one2.videos[0], await view({ ...f, request_id: newest[0] }));
    assert.equal(ok(await list(f.auth, 3)).next_before, null); assert.equal(ok(await list(f.auth, 1000)).videos.length, 3);
    // A tie on the press time still pages every request exactly once.
    await c.query('UPDATE public.music_video_requests SET created_at=now() WHERE user_id=$1', [f.id]);
    const seen: string[] = []; let cursor: string | null = null;
    do { const page: any = ok(await list(f.auth, 1, cursor)); seen.push(...page.videos.map((v: any) => v.id)); cursor = page.next_before; } while (cursor);
    assert.deepEqual([...seen].sort(), [...ids].sort());
    assert.deepEqual(ok(await list((await user()).auth)), { ok: true, videos: [], next_before: null });
    for (const before of [other.request_id, randomUUID()]) assert.equal((await list(f.auth, 2, before)).code, 'INVALID_CURSOR');
    for (const auth of [other.auth, randomUUID()]) assert.deepEqual(await rpc('music_video_get', [auth, f.request_id]), { ok: false, code: 'NOT_FOUND' });
    assert.equal((await list(randomUUID())).code, 'NOT_FOUND');
  });
  it('redo text is the owner only, for a settled source only', async () => {
    const open = await press(); assert.equal((await rpc('music_video_redo_text', [open.auth, open.request_id])).code, 'NOT_SETTLED');
    const f = await settled(); assert.deepEqual(await rpc('music_video_redo_text', [f.auth, f.request_id]), { ok: true, look: 'blue', shots: ['shot 0', 'shot 1'] });
    for (const [auth, id] of [[open.auth, f.request_id], [f.auth, randomUUID()], [randomUUID(), f.request_id]])
      assert.deepEqual(await rpc('music_video_redo_text', [auth, id]), { ok: false, code: 'NOT_FOUND' });
    const running = await press(8), claim = await rpc('claim_music_video_dispatch'); assert.ok(claim.job_id);
    await c.query("UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", [running.request_id]);
    assert.equal((await rpc('music_video_redo_text', [running.auth, running.request_id])).code, 'SOURCE_STILL_RUNNING');
  });
  it('text screened from the source can only be blanked before the quote, never swapped', async () => {
    const f = await settled(), read = ok(await rpc('music_video_redo_text', [f.auth, f.request_id]));
    for (const change of ["look='unscreened'", `shot_prompts='["unscreened","shot 1"]'`]) {
      await c.query('SAVEPOINT swap');
      await assert.rejects(c.query(`UPDATE public.music_video_quotes SET ${change} WHERE id=$1`, [f.q.quote_id]), /MUSIC_VIDEO_QUOTE_IMMUTABLE/);
      await c.query('ROLLBACK TO swap');
    }
    ok(await redoQuote(f, [1])); ok(await rpc('delete_user_job', [f.auth, f.shot_job_ids[0]]));
    assert.equal((await redoQuote(f, [1])).code, 'LOOK_REQUIRED');
    assert.equal((await redoQuote(f, [1], { look: read.look })).code, 'PROMPT_REQUIRED');
    assert.deepEqual(await rpc('music_video_redo_text', [f.auth, f.request_id]), { ok: true, look: '', shots: ['', 'shot 1'] });
  });
  it('push: a stored video sends one job_done for the join and nothing for its shots', async () => {
    const f = await press(); await phone(f); await storeShots(f); assert.deepEqual(await pushes(f), []);
    await finishJoin(f); const row = { kind: 'job_done', job_id: f.join_job_id };
    assert.deepEqual(await pushes(f), [row]); assert.deepEqual(await pushes(f), [row]);
    const item = (await rpc('push_claim_batch', [200, 120])).find((i: any) => i.job_id === f.join_job_id);
    assert.equal(item.music_video, true); assert.equal(item.kind, 'job_done');
  });
  it('a rejected hidden finish refunds the complete visible finishing line and never exposes its assembly', async () => {
    const f = await press(); await phone(f); await storeShots(f); await finishAssembly(f);
    const claim = await rpc('claim_music_video_lip_sync'); assert.equal(claim.job_id, f.join_job_id);
    ok(await rpc('record_music_video_lip_sync', [claim.job_id, claim.attempt_token, 'REJECTED', null, 'provider_submit_failed']));
    ok(await rpc('music_video_settle_lip_sync', [100]));
    const v = await view(f);
    assert.deepEqual([v.status, v.join.state, v.join.refunded, v.refunded_credits], ['failed', 'REFUNDED', true, f.q.join_credits]);
    assert.equal((await job(f.assembly_job_id)).state, 'REFUNDED');
    assert.equal((await jobRows(f)).some((row: any) => row.job_id === f.assembly_job_id), false);
    assert.deepEqual(await pushes(f), [{ kind: 'job_failed', job_id: f.join_job_id }]);
    await matchesLedger(f, v);
  });
  it('an interrupted hidden finish never submits twice and eventually refunds the complete finishing line', async () => {
    const resolved = await press(); await storeShots(resolved); await finishAssembly(resolved);
    const late = await rpc('claim_music_video_lip_sync'); assert.equal(late.job_id, resolved.join_job_id);
    await c.query("UPDATE public.music_video_lip_sync_dispatch SET started_at=now()-interval '3 minutes' WHERE job_id=$1", [late.job_id]);
    ok(await rpc('music_video_settle_lip_sync', [100]));
    assert.equal((await one('SELECT state FROM public.music_video_lip_sync_dispatch WHERE job_id=$1', [late.job_id])).state, 'UNKNOWN');
    assert.equal(await rpc('claim_music_video_lip_sync'), null, 'an ambiguous provider boundary is never submitted twice');
    ok(await rpc('record_music_video_lip_sync', [late.job_id, late.attempt_token, 'ACCEPTED', resolved.join_job_id, null]));
    ok(await rpc('job_stored', [resolved.join_job_id, 'fal', `mv/${resolved.join_job_id}.mp4`, 'video/mp4', 100, 'b'.repeat(64)]));
    assert.equal((await request(resolved)).status, 'stored', 'late durable evidence completes the same hidden attempt');

    const refunded = await press(); await storeShots(refunded); await finishAssembly(refunded);
    const lost = await rpc('claim_music_video_lip_sync'); assert.equal(lost.job_id, refunded.join_job_id);
    await c.query("UPDATE public.music_video_lip_sync_dispatch SET started_at=now()-interval '3 minutes' WHERE job_id=$1", [lost.job_id]);
    ok(await rpc('music_video_settle_lip_sync', [100]));
    await c.query("UPDATE public.music_video_lip_sync_dispatch SET updated_at=now()-interval '31 minutes' WHERE job_id=$1", [lost.job_id]);
    ok(await rpc('music_video_settle_lip_sync', [100]));
    const v = await view(refunded);
    assert.deepEqual([v.status, v.join.state, v.refunded_credits], ['failed', 'REFUNDED', refunded.q.join_credits]);
    assert.equal((await job(refunded.assembly_job_id)).state, 'REFUNDED');
    await matchesLedger(refunded, v);
  });
  it('push: a refunded shot or a failed join sends exactly one job_failed', async () => {
    for (const how of ['shot', 'waiting join', 'deadline', 'render']) {
      const f = await press(); await phone(f);
      if (how === 'shot') { await refundShot(f, 1); assert.deepEqual(await pushes(f), []); ok(await settle()); }
      else { await storeShots(f);
        if (how === 'waiting join') { ok(await rpc('music_video_fail_waiting_join', [f.assembly_job_id, 'test_failed_join'])); ok(await rpc('music_video_settle_lip_sync', [100])); }
        else if (how === 'deadline') { await c.query("UPDATE public.music_video_requests SET created_at=now()-interval '91 minutes' WHERE id=$1", [f.request_id]); ok(await settle()); }
        else { const source = (await one('SELECT private.music_video_join_sources($1) r', [f.assembly_job_id])).r, doc = buildMusicVideoTimeline(source, [8, 8]);
          ok(await rpc('music_video_start_join', [f.assembly_job_id, doc.document, doc.seconds])); ok(await rpc('fail_server_render', [f.assembly_job_id, 'runner_failed'])); ok(await rpc('music_video_settle_lip_sync', [100])); } }
      const row = { kind: 'job_failed', job_id: f.join_job_id };
      assert.deepEqual(await pushes(f), [row], how); assert.deepEqual(await pushes(f), [row], how);
      const item = (await rpc('push_claim_batch', [200, 120])).find((i: any) => i.job_id === f.join_job_id);
      assert.deepEqual([item.music_video, item.job_state], [true, 'REFUNDED']);
      if (how === 'shot') { await storeShots({ ...f, shot_job_ids: [f.shot_job_ids[1]] }); assert.deepEqual(await pushes(f), [row]); }
    }
  });
  it('push: a user-cancelled request sends nothing', async () => {
    const f = await press(); await phone(f); ok(await rpc('music_video_cancel', [f.auth, f.request_id])); assert.deepEqual(await pushes(f), []);
  });
  it('push: a redo sends one event of its own and repeats nothing', async () => {
    const f = await settled(); await phone(f); await pushes(f); const r = await redo(f, [1]);
    await storeShots({ ...r, shot_job_ids: await ownJobs(r) }); await finishJoin(r);
    assert.deepEqual(await pushes(r), [{ kind: 'job_done', job_id: r.join_job_id }, { kind: 'job_failed', job_id: f.join_job_id }]);
  });
  it('push: a join finishing at 130 minutes still notifies; its window starts with the render', async () => {
    const f = await press(); await phone(f); await storeShots(f); await finishJoin(f);
    await c.query("UPDATE public.jobs SET created_at=now()-interval '130 minutes',editor_render_started_at=now()-interval '121 minutes' WHERE id=$1", [f.assembly_job_id]);
    await c.query("UPDATE public.jobs SET created_at=now()-interval '130 minutes' WHERE id=$1", [f.join_job_id]);
    assert.deepEqual(await pushes(f), []);
    await c.query("UPDATE public.jobs SET editor_render_started_at=now()-interval '41 minutes' WHERE id=$1", [f.assembly_job_id]);
    assert.deepEqual(await pushes(f), [{ kind: 'job_done', job_id: f.join_job_id }]);
  });
  it('push: ordinary jobs are unchanged, and shots never take a LIMIT slot', async () => {
    const f = await press(30); await phone(f); await storeShots(f);
    const plain = ok(await rpc('ledger_debit', [f.id, randomUUID(), 1, 'debit:generation', 'veo-3.1-lite-kie', {}])).job_id;
    ok(await rpc('job_submitted', [plain, 'crun', plain])); ok(await rpc('job_stored', [plain, 'crun', `mv/${plain}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
    // Older shots must not fill the batch ahead of the job that does notify.
    await c.query("UPDATE public.jobs SET updated_at=now()-interval '5 minutes' WHERE id=ANY($1::uuid[])", [f.shot_job_ids]);
    await c.query("UPDATE public.jobs SET updated_at=now()-interval '1 hour' WHERE id=$1", [f.job]);
    await rpc('push_enqueue_job_events', [1]);
    assert.deepEqual((await c.query('SELECT kind,job_id FROM public.push_outbox WHERE user_id=$1', [f.id])).rows, [{ kind: 'job_done', job_id: plain }]);
    const item = (await rpc('push_claim_batch', [200, 120])).find((i: any) => i.job_id === plain); assert.equal(item.music_video, false);
    const g = await user(); await phone(g);
    const render = ok(await rpc('ledger_debit', [g.id, randomUUID(), 10, 'debit:editor_render', 'editor-server-render', { kind: 'editor-render' }])).job_id;
    ok(await rpc('ledger_refund', [render, g.id, 10, 'refund:test']));
    await c.query("UPDATE public.jobs SET created_at=now()-interval '130 minutes',editor_render_started_at=now() WHERE id=$1", [render]);
    assert.deepEqual(await pushes(g), [], 'an ordinary render keeps the two hour window from its creation');
    await c.query('UPDATE public.jobs SET created_at=now() WHERE id=$1', [render]);
    assert.deepEqual(await pushes(g), [{ kind: 'job_failed', job_id: render }]);
  });
  it('the shared limiter refuses the sixty-first call in a window', async () => {
    const f = await user();
    for (let i = 0; i < 60; i++) ok(await rpc('consume_upload_request', [f.auth]));
    const r = await rpc('consume_upload_request', [f.auth]); assert.equal(r.code, 'RATE_LIMITED'); assert.ok(r.retry_after_seconds >= 1);
  });
  // 0650: grouping for Library, Your Wins and the saved-export list.
  const jobRows = async (f: any) => ok(await rpc('list_user_jobs', [f.auth, 50])).jobs;
  const creations = async (f: any) => { const w = ok(await rpc('read_your_wins', [f.auth])).all; return { ...w.creations.by_type, used: w.credits_used }; };
  it('grouping: every job names the press that bought it, its part and its ordinal; other jobs name none', async () => {
    const f = await settled(), r = await redo(f, [2]), bought = await ownJobs(r), rows = await jobRows(f);
    const group = (id: string) => rows.find((row: any) => row.job_id === id)?.music_video;
    const titleOf = async (q: string) => (await one('SELECT s.title FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id JOIN public.music_song_versions v ON v.id=q.song_version_id JOIN public.music_songs s ON s.id=v.song_id WHERE r.id=$1', [q])).title;
    const song_title = await titleOf(f.request_id); assert.ok(song_title);
    f.shot_job_ids.forEach((id: string, i: number) => assert.deepEqual(group(id), { id: f.request_id, part: 'shot', ordinal: i + 1, song_title }));
    assert.equal(group(f.assembly_job_id), undefined, 'the hidden assembly never appears as a Library job');
    assert.deepEqual(group(f.join_job_id), { id: f.request_id, part: 'join', ordinal: null, song_title });
    assert.equal(bought.length, 1); assert.deepEqual(group(bought[0]), { id: r.request_id, part: 'shot', ordinal: 2, song_title });
    assert.deepEqual(group(r.join_job_id), { id: r.request_id, part: 'join', ordinal: null, song_title });
    assert.equal((await view(f)).song_title, song_title); assert.equal((await view(r)).song_title, song_title);
    await c.query("UPDATE public.music_songs SET title='Renamed' WHERE id=(SELECT v.song_id FROM public.music_video_requests r JOIN public.music_video_quotes q ON q.id=r.quote_id JOIN public.music_song_versions v ON v.id=q.song_version_id WHERE r.id=$1)", [f.request_id]);
    assert.equal((await view(f)).song_title, 'Renamed');
    assert.equal(group(f.job), null);
    assert.ok(!(await jobRows(await user())).length);
  });
  it('wins: a finished video is one creation, an unjoined one is none, and credits used is unchanged', async () => {
    const f = await press(); const start = await creations(f);
    await storeShots(f); assert.deepEqual(await creations(f), start, 'stored shots are not creations');
    ok(await rpc('music_video_fail_waiting_join', [f.assembly_job_id, 'test_failed_join']));
    ok(await rpc('music_video_settle_lip_sync', [100]));
    assert.deepEqual(await creations(f), { ...start, used: start.used - f.q.join_credits });
    const r = await redo(f); await finishJoin(r);
    assert.deepEqual(await creations(f), { ...start, video: start.video + 1 });
    const again = await redo(r, [1]); await storeShots({ ...again, shot_job_ids: await ownJobs(again) }); await finishJoin(again);
    const end = await creations(f); assert.equal(end.video, start.video + 2);
    const w = ok(await rpc('read_your_wins', [f.auth])), first = w.milestones.find((m: any) => m.key === 'first_video');
    assert.ok(first.reached_at); assert.equal(first.progress, 1);
    const plain = ok(await rpc('ledger_debit', [f.id, randomUUID(), 1, 'debit:generation', 'veo-3.1-lite-kie', {}])).job_id;
    ok(await rpc('job_submitted', [plain, 'crun', plain])); ok(await rpc('job_stored', [plain, 'crun', `mv/${plain}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
    assert.equal((await creations(f)).video, end.video + 1, 'an ordinary clip still counts');
  });
  it('saved exports: the list skips a joined video, reading it by id does not', async () => {
    const f = await settled(true);
    const { id } = await one('SELECT id FROM public.editor_library_renders WHERE source_job_id=$1', [f.assembly_job_id]);
    await c.query("SELECT set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true)", [JSON.stringify({ sub: f.auth, role: 'authenticated' }), f.auth]);
    const read = async (p: string | null) => (await rpc('read_editor_library_renders', [p])).renders.map((x: any) => x.id);
    assert.deepEqual(await read(null), []); assert.deepEqual(await read(id), [id]);
    for (const [role, yes] of [['anon', false], ['authenticated', true]] as [string, boolean][])
      assert.equal((await one("SELECT has_function_privilege($1,'private.read_editor_library_renders(uuid)','EXECUTE') yes", [role])).yes, yes);
    for (const fn of ['music_video_job_group', 'music_video_song_title']) for (const role of ['anon', 'authenticated', 'service_role'])
      assert.equal((await one(`SELECT has_function_privilege($1,'private.${fn}(uuid)','EXECUTE') yes`, [role])).yes, false);
    for (const fn of ['public.list_user_jobs(text,integer,timestamptz,uuid)', 'public.read_your_wins(text)']) for (const role of ['anon', 'authenticated', 'service_role'])
      assert.equal((await one("SELECT has_function_privilege($1,$2,'EXECUTE') yes", [role, fn])).yes, role === 'service_role', fn);
  });
  it('functions are service-only with an empty search path; the telemetry list admits the routes and nothing else new', async () => {
    for (const [fn, service] of [['public.music_video_get(text,uuid)', true], ['public.music_video_list(text,integer,uuid)', true], ['public.music_video_redo_text(text,uuid)', true],
      ['public.music_video_submit(text,uuid,text)', true], ['public.push_enqueue_job_events(integer)', true], ['public.push_claim_batch(integer,integer)', true],
      ['private.music_video_view(uuid)', false], ['public.telemetry_path_allowed(text)', false]] as [string, boolean][]) {
      for (const role of ['anon', 'authenticated', 'service_role'])
        assert.equal((await one("SELECT has_function_privilege($1,$2,'EXECUTE') yes", [role, fn])).yes, service && role === 'service_role', `${role} ${fn}`);
      assert.deepEqual((await one('SELECT proconfig FROM pg_proc WHERE oid=$1::regprocedure', [fn])).proconfig, ['search_path=""'], fn);
    }
    const allowed = async (path: string) => (await one('SELECT public.telemetry_path_allowed($1) yes', [path])).yes;
    for (const path of ['', '/song', '/quote', '/redo-quote', '/submit', '/:id', '/:id/cancel']) assert.equal(await allowed(`/api/v1/music/videos${path}`), true);
    for (const path of ['', '/new', '/:id']) assert.equal(await allowed(`/app/music/videos${path}`), true);
    assert.equal(await allowed('/api/v1/music/videos/other'), false); assert.equal(await allowed('/api/v1/music/songs'), true);
  });
});
