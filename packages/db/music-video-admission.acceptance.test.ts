import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';

const url = process.env.MUSIC_VIDEO_TEST_DATABASE_URL;
const local = (() => {
  try { return !!url && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; }
})();
const tables = ['music_video_quotes', 'music_video_requests', 'music_video_shots', 'music_video_dispatch'];
const document = { canvas: { frame_rate: 30, aspect_ratio: '16:9' }, timeline: { video: [], audio: [], media: {} } };

describe('music video admission (0634)', { skip: !local && 'MUSIC_VIDEO_TEST_DATABASE_URL must be localhost' }, () => {
  let pool: any, c: any;
  const one = async (sql: string, args: unknown[] = [], db = c) => (await db.query(sql, args)).rows[0];
  const rpc = async (name: string, args: unknown[], db = c) =>
    (await one(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) r`, args, db)).r;
  const ok = (r: any) => { assert.equal(r.ok, true, JSON.stringify(r)); return r; };
  const submit = (f: any, q: any, key = randomUUID(), db = c) => rpc('music_video_submit', [f.auth, q.quote_id, key], db);
  const quote = (f: any, seconds = 15, overrides: any[] = []) => rpc('music_video_quote',
    [f.auth, f.version, 60000, 0, seconds, '9:16', 'midnight blue', JSON.stringify(Array.from({ length: Math.ceil(seconds / 8) }, (_, i) => `private shot ${i + 1}`))]
      .map((v, i) => overrides[i] === undefined ? v : overrides[i]));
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
  const counts = (f: any) => one(`SELECT (SELECT count(*) FROM public.jobs WHERE user_id=$1)::int jobs,
    (SELECT count(*) FROM public.ledger_entries WHERE user_id=$1)::int ledger,
    (SELECT count(*) FROM public.music_video_requests WHERE user_id=$1)::int requests,
    (SELECT count(*) FROM public.music_video_shots s JOIN public.music_video_requests r ON r.id=s.request_id WHERE r.user_id=$1)::int shots,
    (SELECT count(*) FROM public.music_video_dispatch d JOIN public.jobs j ON j.id=d.job_id WHERE j.user_id=$1)::int dispatch,
    (SELECT balance FROM public.credit_balances WHERE user_id=$1) balance`, [f.id]);
  const refused = async (f: any, q: any, code: string, key = randomUUID()) => {
    const before = await counts(f); const r = await submit(f, q, key);
    assert.equal(r.ok, false); assert.equal(r.code, code, JSON.stringify(r));
    assert.deepEqual(await counts(f), before, 'a refusal leaves no partial admission or debit'); return r;
  };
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
  const library = async (f: any, count = 6) => {
    for (let i = 0; i < count; i++) {
      const id = randomUUID();
      await c.query(`INSERT INTO public.editor_library_renders(id,owner_id,label,r2_key,sha256,size_bytes,request_key)
        VALUES($1::uuid,$2,'fixture',$3,$4,26214400,($1::uuid)::text)`, [id, f.auth, `editor-renders/${f.auth}/${id}.mp4`, 'a'.repeat(64)]);
    }
  };
  const store = async (job: string, db = c) => {
    ok(await rpc('job_submitted', [job, 'crun', job], db));
    return ok(await rpc('job_stored', [job, 'crun', `mv/${job}.mp4`, 'video/mp4', 100, 'a'.repeat(64)], db));
  };
  const sweep = async (f: any) => {
    const ready = (await c.query(`SELECT d.job_id FROM public.music_video_dispatch d JOIN public.jobs j ON j.id=d.job_id
      WHERE j.user_id=$1 AND d.state='READY'`, [f.id])).rows.map((r: any) => r.job_id);
    await c.query("UPDATE public.jobs SET updated_at=now()-interval '16 minutes',created_at=now()-interval '16 minutes' WHERE user_id=$1 AND state='DEBITED'", [f.id]);
    ok(await rpc('sweep_stuck_jobs', [15, 120, 200, 60]));
    assert.equal((await one("SELECT count(*)::int n FROM public.jobs WHERE id=ANY($1::uuid[]) AND state='DEBITED'", [ready])).n, ready.length, 'READY shots survive the generic sweep');
    await c.query(`UPDATE public.music_video_dispatch d SET created_at=now()-interval '21 minutes'
      FROM public.jobs j WHERE j.id=d.job_id AND j.user_id=$1 AND d.state='READY'`, [f.id]);
    ok(await rpc('recover_music_video_dispatch', [100]));
    ok(await rpc('music_video_settle_joins', [100]));
  };
  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 3, options: '-c statement_timeout=15000 -c lock_timeout=10000' });
    c = await pool.connect();
    const migration = await readFile(new URL('./schema/supabase/0634_music_video_admission.sql', import.meta.url), 'utf8');
    await c.query(migration); await c.query(migration);
    const shots = await readFile(new URL('./schema/supabase/0635_music_video_shots.sql', import.meta.url), 'utf8');
    await c.query(shots); await c.query(shots);
    await c.query(await readFile(new URL('./schema/supabase/0636_music_video_join.sql', import.meta.url), 'utf8'));
    // Historical replay must never leave behavioural assertions on an older function body.
    for (const file of (await readdir(new URL('./schema/supabase/', import.meta.url))).sort()) {
      if (/^\d{4}_music_video_.*\.sql$/.test(file) && Number(file.slice(0, 4)) > 636)
        await c.query(await readFile(new URL(`./schema/supabase/${file}`, import.meta.url), 'utf8'));
    }
    assert.match((await c.query("SELECT pg_get_functiondef('public.music_video_submit(text,uuid,text)'::regprocedure) body")).rows[0].body, /music_video_reused_shots/);
    assert.match((await c.query("SELECT pg_get_functiondef('private.music_video_join_sources(uuid)'::regprocedure) body")).rows[0].body, /music_video_request_shots/);
    // This dedicated CI clone keeps the real guards enabled with deterministic, non-binding defaults.
    await c.query(`UPDATE public.provider_spend_policy SET admission_open=true,max_job_microusd=100000000,
      user_hour_microusd=100000000,user_day_microusd=100000000,global_hour_microusd=1000000000,global_day_microusd=1000000000`);
    await c.query('UPDATE public.provider_spend_provider_policy SET admission_open=true,hour_microusd=1000000000,day_microusd=1000000000');
  });
  beforeEach(async () => { await c.query('BEGIN'); });
  afterEach(async () => { await c.query('ROLLBACK'); });
  after(async () => { if (c) c.release(); if (pool) await pool.end(); });

  // ADR-0381 amendment 2026-12-20: Crun billed up to 72 credits for Vidu Lip Sync; the price keeps at least 1.5x of that.
  it('prices the finishing pass at 1.5 times the dearest billed Crun lip sync', async () => {
    assert.equal((await one('SELECT private.music_video_lip_sync_price() credits')).credits, 108);
  });

  it('records the dearest billed Crun charge on the lip sync route', async () => {
    const route = await one("SELECT cost_per_unit::text cost FROM public.model_routes WHERE model_id='latentsync' AND supplier='crun'");
    assert.equal(route.cost, '0.3495');
  });

  it('prices 5/8/9/15/30 seconds from the catalog and the ordinary render quote', async () => {
    const f = await fixture();
    for (const seconds of [5, 8, 9, 15, 30]) {
      const q = ok(await quote(f, seconds)); const n = Math.ceil(seconds / 8);
      const shot = (await one("SELECT credits_5s FROM public.model_catalog WHERE id='veo-3.1-lite-kie'")).credits_5s;
      const join = (await rpc('quote_server_render', [seconds, '720p'])).credits
        + (await one('SELECT private.music_video_lip_sync_price() credits')).credits;
      assert.deepEqual(q.lines, [...Array.from({ length: n }, (_, i) => ({ kind: 'shot', ordinal: i + 1, credits: shot })), { kind: 'join', credits: join }]);
      assert.equal(q.total_credits, shot * n + join); assert.equal(q.shots, n);
      assert.equal(q.affordable, q.balance >= q.total_credits);
      assert.equal(Number((await one('SELECT extract(epoch FROM expires_at-created_at)::int seconds FROM public.music_video_quotes WHERE id=$1', [q.quote_id])).seconds), 300);
    }
    for (const model of ['veo-3.1-lite-kie', 'editor-server-render']) {
      await c.query('SAVEPOINT inactive'); await c.query('UPDATE public.model_catalog SET active=false WHERE id=$1', [model]);
      assert.equal((await quote(f)).code, 'NOT_ENABLED'); await c.query('ROLLBACK TO inactive');
    }
  });
  it('rejects invalid ranges, prompt counts, types, control characters and bounds', async () => {
    const f = await fixture();
    for (const [index, value] of [[2, 4999], [3, -1], [3, 59000], [4, 4], [4, 31], [5, '1:1'], [6, ''], [6, 'x'.repeat(201)],
      [6, 'bad\tlook'], [7, '{}'], [7, '["one"]'], [7, '[null,"two"]'], [7, '["","two"]'], [7, JSON.stringify(['x'.repeat(801), 'two'])], [7, '["bad\\tshot","two"]']] as any[]) {
      const overrides: any[] = []; overrides[index] = value;
      assert.equal((await quote(f, 15, overrides)).code, 'INVALID_INPUTS', String(value));
    }
    ok(await quote(f, 15, [undefined, undefined, undefined, undefined, undefined, undefined, 'line\nbreak']));
  });
  it('rejects other users, covers, crops, mashups, loop jobs, trashed songs, deleted/unstored jobs and held audio', async () => {
    for (const operation of ['cover', 'crop', 'mashup']) {
      const f = await fixture(operation); assert.equal((await quote(f)).code, 'SONG_NOT_ELIGIBLE');
    }
    const loop = await fixture('generation', 'ace-step-loop'); assert.equal((await quote(loop)).code, 'SONG_NOT_ELIGIBLE');
    const f = await fixture(); const other = await user();
    assert.equal((await quote({ ...f, auth: other.auth })).code, 'SONG_NOT_ELIGIBLE');
    for (const sql of ["UPDATE public.music_songs SET status='trashed' WHERE id=$1", "UPDATE public.jobs SET deleted_at=now() WHERE id=$1",
      "UPDATE public.jobs SET state='SUBMITTED' WHERE id=$1", 'UPDATE public.assets SET held_at=now() WHERE id=$1']) {
      await c.query('SAVEPOINT eligibility');
      await c.query(sql, [sql.includes('music_songs') ? f.song : sql.includes('assets') ? f.asset : f.job]);
      assert.equal((await quote(f)).code, 'SONG_NOT_ELIGIBLE');
      assert.equal((await rpc('music_video_song_source', [f.auth, f.version])).code, 'SONG_NOT_ELIGIBLE');
      await c.query('ROLLBACK TO eligibility');
    }
    await c.query("UPDATE public.assets SET expires_at=now()-interval '1 day' WHERE id=$1", [f.asset]);
    const source = ok(await rpc('music_video_song_source', [f.auth, f.version]));
    assert.deepEqual(source, { ok: true, r2_key: `music/${f.job}.mp3`, mime_type: 'audio/mpeg', size_bytes: 1000, lyrics: null });
  });
  it('creates one visible finishing line backed by two private debits, pins payloads and replays once', async () => {
    const f = await fixture(); const q = ok(await quote(f)); const before = await counts(f); const key = randomUUID();
    const r = ok(await submit(f, q, key)); const after = await counts(f);
    assert.deepEqual(after, { jobs: before.jobs + 4, ledger: before.ledger + 4, requests: 1, shots: 2, dispatch: 2, balance: before.balance - q.total_credits });
    assert.equal(r.balance_after, after.balance); assert.equal(r.total_credits, q.total_credits);
    const rows = (await c.query(`SELECT j.inputs,j.credits,d.payload,d.state FROM public.music_video_shots s
      JOIN public.jobs j ON j.id=s.job_id JOIN public.music_video_dispatch d ON d.job_id=j.id WHERE s.request_id=$1 ORDER BY s.ordinal`, [r.request_id])).rows;
    rows.forEach((row: any, i: number) => {
      assert.equal(row.state, 'READY'); assert.equal(row.credits, q.shot_credits);
      assert.deepEqual(row.inputs, { prompt: `midnight blue\nprivate shot ${i + 1}`, aspect_ratio: '9:16' });
      assert.deepEqual(row.payload, { model: 'google/veo3-1-lite-t2v', input: { prompt: `midnight blue\nprivate shot ${i + 1}`, duration: 8, resolution: '720p', aspect_ratio: '9:16' } });
    });
    assert.deepEqual(await one('SELECT state,provider FROM public.jobs WHERE id=$1', [r.join_job_id]), { state: 'DEBITED', provider: null });
    const replay = ok(await submit(f, q, key)); assert.deepEqual(replay, { ...r, idempotent: true }); assert.deepEqual(await counts(f), after);
    await refused(f, ok(await quote(f)), 'IDEMPOTENCY_CONFLICT', key); await refused(f, q, 'QUOTE_USED');
    assert.equal((await rpc('delete_user_job', [f.auth, r.join_job_id])).code, 'IN_PROGRESS');
    await store(r.shot_job_ids[0]); assert.equal((await rpc('delete_user_job', [f.auth, r.shot_job_ids[0]])).code, 'USED_BY_MUSIC_VIDEO');
    await reconcile();
  });
  it('refuses expired, changed-price, frozen, ineligible and third-open presses without writes', async () => {
    const f = await fixture(); const q = ok(await quote(f));
    const expired = (await one(`INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,
      shot_model_id,shot_credits,join_credits,total_credits,created_at,expires_at)
      SELECT user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,shot_model_id,shot_credits,join_credits,total_credits,
      now()-interval '6 minutes',now()-interval '1 minute' FROM public.music_video_quotes WHERE id=$1 RETURNING id`, [q.quote_id])).id;
    await refused(f, { quote_id: expired }, 'QUOTE_EXPIRED');
    for (const model of ['veo-3.1-lite-kie', 'editor-server-render']) {
      await c.query('SAVEPOINT price');
      await c.query(model.startsWith('veo') ? 'UPDATE public.model_catalog SET credits_5s=credits_5s+1 WHERE id=$1'
        : `UPDATE public.model_catalog SET editor_render_rates=jsonb_set(editor_render_rates,'{flat_credits}','68') WHERE id=$1`, [model]);
      await refused(f, q, 'PRICE_CHANGED'); await c.query('ROLLBACK TO price');
    }
    await c.query('SAVEPOINT frozen'); await rpc('freeze_account', [f.id, 'test', null]);
    await refused(f, q, 'ACCOUNT_FROZEN'); await c.query('ROLLBACK TO frozen');
    await c.query('SAVEPOINT ineligible'); await c.query("UPDATE public.music_songs SET status='trashed' WHERE id=$1", [f.song]);
    await refused(f, q, 'SONG_NOT_ELIGIBLE'); await c.query('ROLLBACK TO ineligible');
    ok(await submit(f, q)); ok(await submit(f, ok(await quote(f)))); await refused(f, ok(await quote(f)), 'TOO_MANY_OPEN');
  });
  it('rolls back insufficient balance, job-window, in-flight and provider-spend refusals', async () => {
    const f = await fixture(); const q = ok(await quote(f));
    await c.query('SAVEPOINT poor');
    const balance = (await counts(f)).balance;
    ok(await rpc('ledger_debit', [f.id, randomUUID(), balance - 1, 'debit:generation', 'veo-3.1-lite-kie', {}]));
    await refused(f, q, 'INSUFFICIENT_BALANCE'); await c.query('ROLLBACK TO poor');
    await c.query('SAVEPOINT burst');
    for (let i = 0; i < 8; i++) ok(await rpc('ledger_debit', [f.id, randomUUID(), 1, 'debit:generation', 'veo-3.1-lite-kie', {}]));
    const rate = await refused(f, q, 'RATE_LIMITED'); assert.ok(rate.retry_after_seconds > 0); await c.query('ROLLBACK TO burst');
    await c.query('SAVEPOINT inflight'); await c.query('UPDATE public.user_inflight_policy SET enabled=true,max_inflight=1');
    const inflight = await refused(f, q, 'PROVIDER_SPEND_LIMIT'); assert.equal(inflight.scope, 'user_inflight'); await c.query('ROLLBACK TO inflight');
    await c.query('UPDATE public.provider_spend_policy SET max_job_microusd=1');
    const spend = await refused(f, q, 'PROVIDER_SPEND_LIMIT'); assert.equal(spend.scope, 'single'); assert.ok(spend.retry_after_seconds > 0);
    await reconcile();
  });
  it('expired quotes inside the ten-minute window still consume all twenty slots', async () => {
    const f = await fixture(); const q = ok(await quote(f));
    await c.query(`INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,
      shot_model_id,shot_credits,join_credits,total_credits,created_at,expires_at)
      SELECT user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,shot_model_id,shot_credits,join_credits,total_credits,
      now()-interval '6 minutes',now()-interval '1 minute' FROM public.music_video_quotes CROSS JOIN generate_series(1,19) WHERE id=$1`, [q.quote_id]);
    const r = await quote(f); assert.equal(r.code, 'RATE_LIMITED'); assert.equal(r.retry_after_seconds, 240);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_quotes WHERE user_id=$1', [f.id])).n, 20);
  });
  it('waiting joins reserve the final render slot and block ordinary admission', async () => {
    const f = await fixture(); await library(f); const r = ok(await submit(f, ok(await quote(f))));
    await refused(f, ok(await quote(f)), 'RENDER_LIMIT');
    assert.equal((await rpc('admit_server_render', [f.auth, randomUUID(), document, '720p', 15, 'ordinary', 67])).code, 'RENDER_LIMIT');
    assert.equal((await one('SELECT provider FROM public.jobs WHERE id=$1', [r.join_job_id])).provider, null);
  });
  it('generic sweep holds READY shots; dispatch recovery refunds every debit, closes requests/dispatches, frees allowance and reconciles both credit buckets', async () => {
    const f = await fixture(); await seedLegacyFreeCredits(f.id);
    ok(await rpc('subscription_grant', [f.id, 5, new Date(Date.now() + 86400000), randomUUID().replaceAll('-', '')]));
    const before = await counts(f); const requests = [ok(await submit(f, ok(await quote(f)))), ok(await submit(f, ok(await quote(f))))];
    const buckets = await one(`SELECT sum(-free_delta)::int free,sum(-subscription_delta)::int sub FROM public.ledger_entries
      WHERE job_id=ANY($1::uuid[]) AND delta<0`, [requests.flatMap(r => [...r.shot_job_ids, r.join_job_id])]);
    assert.ok(buckets.free > 0); assert.equal(buckets.sub, 5); await sweep(f);
    for (const r of requests) {
      assert.equal((await one('SELECT status FROM public.music_video_requests WHERE id=$1', [r.request_id])).status, 'failed');
      for (const job of [...r.shot_job_ids, r.join_job_id]) {
        assert.equal((await one('SELECT state FROM public.jobs WHERE id=$1', [job])).state, 'REFUNDED');
        assert.equal((await one('SELECT count(*)::int n FROM public.ledger_entries WHERE job_id=$1 AND delta>0', [job])).n, 1);
        ok(await rpc('delete_user_job', [f.auth, job]));
      }
    }
    assert.equal((await counts(f)).balance, before.balance);
    assert.equal((await one(`SELECT count(*)::int n FROM public.music_video_dispatch d JOIN public.jobs j ON j.id=d.job_id
      WHERE j.user_id=$1 AND d.state<>'CLOSED'`, [f.id])).n, 0);
    await reconcile(); ok(await submit(f, ok(await quote(f))));
  });
  it('cancelled requests stay cancelled when their jobs become stored or refunded', async () => {
    for (const state of ['STORED', 'REFUNDED']) {
      const f = await fixture(); const r = ok(await submit(f, ok(await quote(f))));
      await c.query("UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", [r.request_id]);
      for (const job of [...r.shot_job_ids, r.join_job_id]) {
        if (state === 'STORED') await store(job);
        else ok((await one("SELECT public.ledger_refund(id,user_id,credits,'refund:test') r FROM public.jobs WHERE id=$1", [job])).r);
        assert.equal((await one('SELECT state FROM public.jobs WHERE id=$1', [job])).state, state);
        assert.equal((await one('SELECT status FROM public.music_video_requests WHERE id=$1', [r.request_id])).status, 'cancelled');
      }
      assert.equal((await one("SELECT count(*)::int n FROM public.music_video_dispatch WHERE job_id=ANY($1::uuid[]) AND state='CLOSED'", [r.shot_job_ids])).n, r.shot_job_ids.length);
    }
  });
  it('settled deletion scrubs all shot prompt copies and quotes otherwise stay immutable', async () => {
    const f = await fixture(); const q = ok(await quote(f)); const r = ok(await submit(f, q));
    await c.query("UPDATE public.music_video_dispatch SET state='REJECTED' WHERE job_id=$1", [r.shot_job_ids[1]]);
    const assembly = (await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [r.request_id])).join_job_id;
    for (const job of [...r.shot_job_ids, assembly, r.join_job_id]) await store(job);
    assert.equal((await one('SELECT status FROM public.music_video_requests WHERE id=$1', [r.request_id])).status, 'stored');
    assert.equal((await one('SELECT state FROM public.music_video_dispatch WHERE job_id=$1', [r.shot_job_ids[1]])).state, 'REJECTED');
    ok(await rpc('delete_user_job', [f.auth, r.shot_job_ids[0]]));
    assert.deepEqual(await one('SELECT look,shot_prompts FROM public.music_video_quotes WHERE id=$1', [q.quote_id]), { look: '', shot_prompts: ['', 'private shot 2'] });
    assert.deepEqual((await one('SELECT payload FROM public.music_video_dispatch WHERE job_id=$1', [r.shot_job_ids[0]])).payload, {});
    assert.deepEqual((await one('SELECT inputs FROM public.jobs WHERE id=$1', [r.shot_job_ids[0]])).inputs, {});
    for (const change of ["look='new'", 'total_credits=999', "shot_prompts='[\"new\",\"private shot 2\"]'", "shot_prompts='[\"\",\"\"]'"]) {
      await c.query('SAVEPOINT immutable');
      await assert.rejects(c.query(`UPDATE public.music_video_quotes SET ${change} WHERE id=$1`, [q.quote_id]), /MUSIC_VIDEO_QUOTE_IMMUTABLE/);
      await c.query('ROLLBACK TO immutable');
    }
  });
  it('rejects explicit source lineage and unreleased holds by either job or object key', async () => {
    const f = await fixture(); const other = await fixture();
    await rpc('freeze_account', [other.id, 'evidence fixture', null]);
    const action = (await one('SELECT id FROM public.account_actions WHERE user_id=$1', [other.id])).id;
    for (const byKey of [true, false]) {
      await c.query('SAVEPOINT hold');
      await c.query(`INSERT INTO public.evidence_holds(action_id,job_id,r2_key,mime_type,size_bytes)
        VALUES($1,$2,$3,'audio/mpeg',1000)`, [action, byKey ? other.job : f.job, byKey ? `music/${f.job}.mp3` : `evidence/${randomUUID()}`]);
      assert.equal((await quote(f)).code, 'SONG_NOT_ELIGIBLE'); await c.query('ROLLBACK TO hold');
    }
    const child = await fixture('generation', 'ace-step', f, f);
    assert.equal((await quote(child)).code, 'SONG_NOT_ELIGIBLE');
    await c.query('SAVEPOINT lineage');
    await c.query(`INSERT INTO public.music_version_sources(user_id,output_version_id,source_version_id,relation)
      VALUES($1,$2,$3,'inspiration_source')`, [f.id, f.version, child.version]);
    assert.equal((await quote(f)).code, 'SONG_NOT_ELIGIBLE'); await c.query('ROLLBACK TO lineage');
    await c.query(`INSERT INTO public.music_remix_sources(generation_request_id,user_id,r2_key,duration_seconds)
      VALUES($1,$2,$3,15)`, [f.generation, f.id, `music-remix-sources/${f.id}/${randomUUID()}.wav`]);
    assert.equal((await quote(f)).code, 'SONG_NOT_ELIGIBLE');
  });
  it('erases incidental admission rows through erase_account and preserves its existing Music-content blocker', async () => {
    const source = await fixture(); const u = await user(); const q = ok(await quote(source));
    // Seed incidental rows independently of owned Music content, which still blocks self-service erasure.
    const copied = (await one(`INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,
      shot_model_id,shot_credits,join_credits,total_credits) SELECT $1,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,look,shot_prompts,
      shot_model_id,shot_credits,join_credits,total_credits FROM public.music_video_quotes WHERE id=$2 RETURNING id`, [u.id, q.quote_id])).id;
    const shot = ok(await rpc('ledger_debit', [u.id, randomUUID(), 5, 'debit:generation', 'veo-3.1-lite-kie', { prompt: 'erase me' }])).job_id;
    const join = ok(await rpc('ledger_debit', [u.id, randomUUID(), 67, 'debit:editor_render', 'editor-server-render', {}])).job_id;
    const request = (await one(`INSERT INTO public.music_video_requests(user_id,quote_id,idempotency_key,join_job_id)
      VALUES($1,$2,$3,$4) RETURNING id`, [u.id, copied, randomUUID(), join])).id;
    await c.query('INSERT INTO public.music_video_shots(request_id,ordinal,job_id) VALUES($1,1,$2)', [request, shot]);
    await c.query(`INSERT INTO public.music_video_dispatch(job_id,endpoint,payload) VALUES($1,'crun:google/veo3-1-lite-t2v','{"prompt":"erase me"}')`, [shot]);
    await sweep(u);
    assert.ok((await one('SELECT private.account_deletion_blockers($1,$2) b', [source.id, source.auth])).b.includes('music_content_present'));
    const prepared = await rpc('prepare_account_deletion', [u.auth]); assert.equal(prepared.eligible, true, JSON.stringify(prepared));
    ok(await rpc('erase_account', [u.auth, prepared.confirmation_token]));
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_quotes WHERE user_id=$1', [u.id])).n, 0);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_requests WHERE user_id=$1', [u.id])).n, 0);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_shots WHERE request_id=$1', [request])).n, 0);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_dispatch WHERE job_id=$1', [shot])).n, 0);
    await reconcile();
  });
  it('denies browser roles every new table and function, including private helpers', async () => {
    for (const table of tables) {
      assert.deepEqual(await one('SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass', [`public.${table}`]),
        { relrowsecurity: true, relforcerowsecurity: true });
      for (const role of ['anon', 'authenticated']) {
        await c.query('SAVEPOINT denied'); await c.query(`SET LOCAL ROLE ${role}`);
        await assert.rejects(c.query(`SELECT * FROM public.${table}`), { code: '42501' });
        await c.query('ROLLBACK TO denied');
      }
    }
    const functions = (await c.query(`SELECT p.oid,n.nspname,p.proname,p.prosecdef,p.proconfig FROM pg_proc p
      JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.proname LIKE 'music_video_%'`)).rows;
    assert.ok(functions.length >= 8);
    for (const fn of functions) {
      assert.equal(fn.prosecdef, true); assert.ok(fn.proconfig.some((s: string) => s === 'search_path=""'));
      for (const role of ['anon', 'authenticated'])
        assert.equal((await one("SELECT has_function_privilege($1,$2::oid,'EXECUTE') allowed", [role, fn.oid])).allowed, false, fn.proname);
    }
  });

  const pair = async (first: (db: any) => Promise<any>, second: (db: any) => Promise<any>, parent?: string) => {
    await c.query('COMMIT');
    const a = await pool.connect(), b = await pool.connect();
    let pending: Promise<any[]> | undefined;
    try {
      if (parent) { await c.query('BEGIN'); await c.query('SELECT id FROM public.music_video_requests WHERE id=$1 FOR UPDATE', [parent]); }
      const pids = [Number((await one('SELECT pg_backend_pid() pid', [], a)).pid), Number((await one('SELECT pg_backend_pid() pid', [], b)).pid)];
      const run = async (db: any, fn: (db: any) => Promise<any>) => {
        await db.query('BEGIN');
        try { const r = await fn(db); await db.query('COMMIT'); return r; }
        catch (error) { await db.query('ROLLBACK'); throw error; }
      };
      pending = Promise.allSettled([run(a, first), run(b, second)]);
      if (parent) {
        const until = Date.now() + 5000; let waiting = 0;
        while (Date.now() < until) {
          waiting = (await one('SELECT count(*)::int n FROM pg_stat_activity WHERE pid=ANY($1::int[]) AND cardinality(pg_blocking_pids(pid))>0', [pids])).n;
          if (waiting === 2) break;
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.equal(waiting, 2, 'both sibling completions hold their job and wait on the parent');
        await c.query('COMMIT');
      }
      const results = await pending;
      for (const r of results) if (r.status === 'rejected') throw r.reason;
      return results.map((r: any) => r.value);
    } finally {
      await c.query('ROLLBACK'); if (pending) await pending;
      await a.query('ROLLBACK'); await b.query('ROLLBACK'); a.release(); b.release();
      await c.query('BEGIN');
    }
  };
  it('two concurrent presses of one quote debit only once', async () => {
    const f = await fixture(); const q = ok(await quote(f)); const before = await counts(f); const key = randomUUID();
    const results = await pair(db => submit(f, q, key, db), db => submit(f, q, key, db));
    results.forEach(ok); assert.equal(results[0].request_id, results[1].request_id);
    assert.deepEqual(results.map(r => r.idempotent).sort(), [false, true]);
    assert.equal((await counts(f)).ledger, before.ledger + 4); await sweep(f); await c.query('COMMIT');
  });
  it('the final two sibling completions race and still make the request terminal', async () => {
    const f = await fixture(); const r = ok(await submit(f, ok(await quote(f)))); await store(r.shot_job_ids[0]);
    const assembly = (await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [r.request_id])).join_job_id;
    const last = [r.shot_job_ids[1], assembly];
    for (const job of last) ok(await rpc('job_submitted', [job, 'crun', job]));
    const complete = (job: string, db: any) => rpc('job_stored', [job, 'crun', `mv/${job}.mp4`, 'video/mp4', 100, 'a'.repeat(64)], db);
    (await pair(db => complete(last[0], db), db => complete(last[1], db), r.request_id)).forEach(ok);
    assert.equal((await one('SELECT status FROM public.music_video_requests WHERE id=$1', [r.request_id])).status, 'debited');
    await store(r.join_job_id);
    assert.equal((await one('SELECT status FROM public.music_video_requests WHERE id=$1', [r.request_id])).status, 'stored');
    assert.equal((await one("SELECT count(*)::int n FROM public.music_video_dispatch WHERE job_id=ANY($1::uuid[]) AND state='CLOSED'", [r.shot_job_ids])).n, 2);
    await reconcile();
  });
  it('two presses competing for the last render slot admit one', async () => {
    const f = await fixture(); await library(f); const q1 = ok(await quote(f)), q2 = ok(await quote(f));
    const results = await pair(db => submit(f, q1, randomUUID(), db), db => submit(f, q2, randomUUID(), db));
    assert.equal(results.filter(r => r.ok).length, 1); assert.equal(results.find(r => !r.ok).code, 'RENDER_LIMIT');
    await sweep(f); await c.query('COMMIT');
  });
  it('a press racing ordinary render admission shares the last slot without deadlock', async () => {
    const f = await fixture(); await library(f); const q = ok(await quote(f));
    const results = await pair(db => submit(f, q, randomUUID(), db),
      db => rpc('admit_server_render', [f.auth, randomUUID(), document, '720p', 15, 'ordinary', 67], db));
    assert.equal(results.filter(r => r.ok).length, 1); assert.equal(results.find(r => !r.ok).code, 'RENDER_LIMIT');
    await c.query("UPDATE public.jobs SET updated_at=now()-interval '3 hours' WHERE user_id=$1 AND state IN ('DEBITED','SUBMITTED')", [f.id]);
    ok(await rpc('sweep_stuck_jobs', [15, 120, 200, 60])); await sweep(f); await c.query('COMMIT');
  });
  it('a press racing finalize_server_render does not deadlock or double-count the finalized job', async () => {
    const f = await fixture(); const rendered = ok(await rpc('admit_server_render', [f.auth, randomUUID(), document, '720p', 15, 'ordinary', 67]));
    ok(await rpc('server_render_upload_grant', [rendered.job_id, 1000])); const q = ok(await quote(f));
    const results = await pair(db => submit(f, q, randomUUID(), db),
      db => rpc('finalize_server_render', [rendered.job_id, 1000, 'a'.repeat(64), 1280, 720, 15, 30], db));
    results.forEach(ok);
    assert.equal((await one('SELECT count(*)::int n FROM public.editor_library_renders WHERE source_job_id=$1', [rendered.job_id])).n, 1);
    await sweep(f); await reconcile(); await c.query('COMMIT');
  });
});
