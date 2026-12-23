import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildMusicVideoTimeline } from '../../lib/musicVideoTimeline.js';

const url = process.env.MUSIC_VIDEO_TEST_DATABASE_URL;
const local = (() => {
  try { return !!url && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; }
})();

describe('music video from uploaded audio (0731)', { skip: !local && 'MUSIC_VIDEO_TEST_DATABASE_URL must be localhost' }, () => {
  let pool: any, c: any;
  const one = async (sql: string, args: unknown[] = []) => (await c.query(sql, args)).rows[0];
  const rpc = async (name: string, args: unknown[]) =>
    (await one(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) r`, args)).r;
  const ok = (r: any) => { assert.equal(r.ok, true, JSON.stringify(r)); return r; };
  const user = async () => {
    const auth = randomUUID();
    await c.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@mv.accept.test`]);
    const id = (await one('SELECT public.signup_grant($1,$2) id', [auth, `${auth}@mv.accept.test`])).id;
    ok(await rpc('ledger_grant', [id, 1000, 'grant:test', randomUUID()]));
    return { auth, id };
  };
  const upload = async (ready = true) => {
    const u = await user();
    const source = ok(await rpc('music_reserve_source', [u.auth, randomUUID(), 'my song.wav', 'audio/wav', 2_000_000, randomUUID()]));
    if (ready) ok(await rpc('music_complete_source', [u.auth, source.id, 15.05]));
    return { ...u, source: source.id, key: source.r2_key };
  };
  const quote = (f: any, id = f.source) => rpc('music_video_quote',
    [f.auth, id, 15050, 0, 15, '9:16', 'midnight blue', JSON.stringify(['private shot 1', 'private shot 2'])]);
  const submit = (f: any, q: any, key = randomUUID()) => rpc('music_video_submit', [f.auth, q.quote_id, key]);
  const counts = (f: any) => one(`SELECT (SELECT count(*) FROM public.jobs WHERE user_id=$1)::int jobs,
    (SELECT count(*) FROM public.ledger_entries WHERE user_id=$1)::int ledger,
    (SELECT count(*) FROM public.music_video_requests WHERE user_id=$1)::int requests,
    (SELECT balance FROM public.credit_balances WHERE user_id=$1) balance`, [f.id]);
  const refused = async (f: any, q: any, code: string) => {
    const was = await counts(f); assert.equal((await submit(f, q)).code, code); assert.deepEqual(await counts(f), was);
  };
  const store = async (job: string) => {
    ok(await rpc('job_submitted', [job, 'crun', job]));
    ok(await rpc('job_stored', [job, 'crun', `mv/${job}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
  };
  const reconcile = async () => {
    for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_subscription_credits'])
      assert.equal((await c.query(`SELECT * FROM public.${fn}()`)).rowCount, 0, fn);
  };
  const failAll = async (f: any) => {
    await c.query(`UPDATE public.music_video_dispatch d SET created_at=now()-interval '21 minutes' FROM public.jobs j
      WHERE j.id=d.job_id AND j.user_id=$1 AND d.state='READY'`, [f.id]);
    ok(await rpc('recover_music_video_dispatch', [100])); ok(await rpc('music_video_settle_joins', [100]));
  };
  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 1, options: '-c statement_timeout=15000 -c lock_timeout=10000' });
    c = await pool.connect();
  });
  beforeEach(async () => {
    await c.query('BEGIN');
    await c.query(`UPDATE public.provider_spend_policy SET admission_open=true,max_job_microusd=100000000,
      user_hour_microusd=100000000,user_day_microusd=100000000,global_hour_microusd=1000000000,global_day_microusd=1000000000`);
    await c.query('UPDATE public.provider_spend_provider_policy SET admission_open=true,hour_microusd=1000000000,day_microusd=1000000000');
  });
  afterEach(async () => { await c.query('ROLLBACK'); });
  after(async () => { if (c) c.release(); if (pool) await pool.end(); });

  it('quotes a ready upload and records it as an owned source, never as a song version', async () => {
    const f = await upload(); const q = ok(await quote(f));
    assert.deepEqual(await one('SELECT song_version_id,owned_source_id FROM public.music_video_quotes WHERE id=$1', [q.quote_id]),
      { song_version_id: null, owned_source_id: f.source });
    assert.deepEqual(await rpc('music_video_owned_source', [f.auth, f.source]), { ok: true, r2_key: f.key, mime_type: 'audio/wav', size_bytes: 2_000_000 });
    // The song read stays closed to uploads: it is what a Worker with the switch off uses.
    assert.equal((await rpc('music_video_song_source', [f.auth, f.source])).code, 'SONG_NOT_ELIGIBLE');
    await assert.rejects(c.query('UPDATE public.music_video_quotes SET owned_source_id=gen_random_uuid() WHERE id=$1', [q.quote_id]), /MUSIC_VIDEO_QUOTE_IMMUTABLE/);
  });

  it('refuses a pending, removed, held or another person\'s upload', async () => {
    const pending = await upload(false); assert.equal((await quote(pending)).code, 'SONG_NOT_ELIGIBLE');
    const f = await upload(); const other = await user();
    assert.equal((await quote({ ...f, auth: other.auth })).code, 'SONG_NOT_ELIGIBLE');
    assert.equal((await rpc('music_video_owned_source', [other.auth, f.source])).code, 'SONG_NOT_ELIGIBLE');
    const q = ok(await quote(f));
    await c.query('SAVEPOINT held'); await rpc('freeze_account', [other.id, 'evidence fixture', null]);
    const action = (await one('SELECT id FROM public.account_actions WHERE user_id=$1', [other.id])).id;
    // A hold always names a job; an upload has none, so any job stands in here.
    const job = ok(await rpc('ledger_debit', [f.id, randomUUID(), 1, 'debit:generation', 'veo-3.1-lite-kie', {}])).job_id;
    await c.query(`INSERT INTO public.evidence_holds(action_id,job_id,r2_key,mime_type,size_bytes) VALUES($1,$2,$3,'audio/wav',1000)`, [action, job, f.key]);
    assert.equal((await quote(f)).code, 'SONG_NOT_ELIGIBLE'); await refused(f, q, 'SONG_NOT_ELIGIBLE');
    await c.query('ROLLBACK TO held');
    ok(await rpc('music_remove_source', [f.auth, f.source])); await refused(f, q, 'SONG_NOT_ELIGIBLE');
  });

  it('debits once, replays without a second charge, and refunds every debit when the shots never start', async () => {
    const f = await upload(); const was = await counts(f); const q = ok(await quote(f)); const key = randomUUID();
    const r = ok(await submit(f, q, key)); const paid = await counts(f);
    assert.equal(paid.balance, was.balance - q.total_credits);
    assert.deepEqual(ok(await submit(f, q, key)), { ...r, idempotent: true }); assert.deepEqual(await counts(f), paid);
    assert.equal((await rpc('music_video_get', [f.auth, r.request_id])).video.song_title, 'my song.wav');
    await failAll(f);
    assert.equal((await counts(f)).balance, was.balance); await failAll(f); assert.equal((await counts(f)).balance, was.balance);
    await reconcile();
  });

  it('keeps the upload while a video needs it, and hands it to the join', async () => {
    const f = await upload(); const r = ok(await submit(f, ok(await quote(f))));
    assert.equal((await rpc('music_remove_source', [f.auth, f.source])).code, 'SOURCE_IN_USE');
    for (const job of r.shot_job_ids) await store(job);
    const join = await rpc('music_video_next_join', []);
    assert.deepEqual(join.song, { job_id: f.source, r2_key: f.key, size_bytes: 2_000_000 });
    assert.equal(join.request_id, r.request_id);
    await c.query("UPDATE public.music_video_requests SET status='cancelled' WHERE id=$1", [r.request_id]);
    ok(await rpc('music_remove_source', [f.auth, f.source]));
  });

  it('joins the shots with the upload and hands it to the finishing pass', async () => {
    const f = await upload(); const r = ok(await submit(f, ok(await quote(f))));
    for (const job of r.shot_job_ids) await store(job);
    const join = await rpc('music_video_next_join', []);
    const built = buildMusicVideoTimeline(join, r.shot_job_ids.map(() => 8));
    ok(await rpc('music_video_start_join', [join.join_job_id, built.document, built.seconds]));
    ok(await rpc('server_render_upload_grant', [join.join_job_id, 1000]));
    ok(await rpc('finalize_server_render', [join.join_job_id, 1000, 'a'.repeat(64), 720, 1280, 15, 30]));
    const claim = await rpc('claim_music_video_lip_sync', []);
    assert.equal(claim.job_id, r.join_job_id);
    assert.deepEqual(claim.song, { r2_key: f.key, mime_type: 'audio/wav', size_bytes: 2_000_000, start_ms: 0, seconds: 15 });
  });

  it('a redo keeps the same upload and says it is the person\'s own audio', async () => {
    const f = await upload(); const r = ok(await submit(f, ok(await quote(f))));
    await failAll(f);
    assert.equal(ok(await rpc('music_video_redo_text', [f.auth, r.request_id])).own_audio, true);
    const q = ok(await rpc('music_video_redo_quote', [f.auth, r.request_id, [1, 2], {}]));
    assert.equal((await one('SELECT owned_source_id FROM public.music_video_quotes WHERE id=$1', [q.quote_id])).owned_source_id, f.source);
    ok(await submit(f, q)); await reconcile();
  });

  it('erases the account of a person who made a video from an upload', async () => {
    const f = await upload(); ok(await submit(f, ok(await quote(f)))); await failAll(f);
    const prepared = await rpc('prepare_account_deletion', [f.auth]); assert.equal(prepared.eligible, true, JSON.stringify(prepared));
    ok(await rpc('erase_account', [f.auth, prepared.confirmation_token]));
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_quotes WHERE user_id=$1', [f.id])).n, 0);
    assert.deepEqual(await one('SELECT status,filename FROM public.music_source_assets WHERE id=$1', [f.source]), { status: 'deleted', filename: 'erased' });
  });

  it('gives browser roles nothing, and the service role only the entry points', async () => {
    const service = ['public.music_video_owned_source(text,uuid)', 'public.music_remove_source(text,uuid)', 'public.music_video_redo_text(text,uuid)',
      'public.music_video_submit(text,uuid,text)', 'public.claim_music_video_lip_sync()'];
    for (const fn of [...service, 'private.music_video_owned_audio(uuid,uuid)', 'private.music_video_audio(uuid,uuid)']) {
      const p = await one(`SELECT has_function_privilege('anon',$1,'EXECUTE') anon,has_function_privilege('authenticated',$1,'EXECUTE') auth,
        has_function_privilege('service_role',$1,'EXECUTE') service,p.prosecdef,p.proconfig FROM pg_proc p WHERE p.oid=$1::regprocedure`, [fn]);
      assert.deepEqual(p, { anon: false, auth: false, service: service.includes(fn), prosecdef: true, proconfig: ['search_path=""'] }, fn);
    }
  });
});
