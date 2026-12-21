import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildMusicVideoTimeline } from '../../lib/musicVideoTimeline.js';
import { validProjectDocument } from '../../lib/projectDocument.js';
import { translateEditorRender } from '../../lib/editorServerRenderTranslate.js';

// Needs a database with every migration applied (CI: music_video_check, a copy of rebuild_check).
const url = process.env.MUSIC_VIDEO_TEST_DATABASE_URL;
const local = (() => { try { return !!url && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(new URL(url).hostname); } catch { return false; } })();
describe('music video cuts and captions (0666)', { skip: !local && 'MUSIC_VIDEO_TEST_DATABASE_URL must be localhost' }, () => {
  let pool: any, c: any;
  const one = async (sql: string, args: unknown[] = []) => (await c.query(sql, args)).rows[0];
  const rpc = async (name: string, args: unknown[] = []) =>
    (await one(`SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) r`, args)).r;
  const ok = (r: any) => { assert.equal(r?.ok, true, JSON.stringify(r)); return r; };
  const cuts = [7017, 14034];
  const captions = [{ text: 'first line', start_ms: 500, end_ms: 2500 }, { text: 'second line', start_ms: 3000, end_ms: 5000 }];
  const prompts = JSON.stringify(['shot 0', 'shot 1', 'shot 2']);
  const song = async () => {
    const auth = randomUUID();
    await c.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@mv.accept.test`]);
    const id = (await one('SELECT public.signup_grant($1,$2) id', [auth, `${auth}@mv.accept.test`])).id;
    ok(await rpc('ledger_grant', [id, 2000, 'grant:test', randomUUID()]));
    const spec = (await one(`INSERT INTO public.music_prompt_specs(user_id,mode,model_id,prompt,instrumental,schema_version,provider_contract,suno_model)
      VALUES($1,'simple','ace-step','source song',true,'music-simple-v1','crun-suno-v1','v6') RETURNING id`, [id])).id;
    const q = (await one(`INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,provider_contract,
      unit_credits,total_credits,catalog_updated_at,expires_at) VALUES($1,$2,'ace-step','crun:suno/music-generate','crun-suno-v1',1,1,now(),now()+interval '5 minutes') RETURNING id`, [id, spec])).id;
    const r = (await one(`INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote,output_count)
      VALUES($1,$2,$3,'ace-step',$4,1,1) RETURNING id`, [id, q, spec, randomUUID()])).id;
    const job = ok(await rpc('ledger_debit', [id, randomUUID(), 1, 'debit:generation', 'ace-step', {}])).job_id;
    ok(await rpc('job_submitted', [job, 'crun', job]));
    const asset = ok(await rpc('job_stored', [job, 'crun', `music/${job}.mp3`, 'audio/mpeg', 1000, 'a'.repeat(64)])).asset_id;
    const songId = (await one("INSERT INTO public.music_songs(user_id,title) VALUES($1,'Fixture') RETURNING id", [id])).id;
    const version = (await one(`INSERT INTO public.music_song_versions(user_id,song_id,generation_request_id,job_id,audio_asset_id,operation,version_number)
      VALUES($1,$2,$3,$4,$5,'generation',1) RETURNING id`, [id, songId, r, job, asset])).id;
    await c.query(`INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id,song_id,song_version_id,status)
      VALUES($1,$2,1,$3,$4,$5,'ready')`, [id, r, job, songId, version]);
    return { auth, id, version };
  };
  const quote = (f: any, extra: unknown[] = []) => rpc('music_video_quote', [f.auth, f.version, 60000, 0, 21, '9:16', '720p', 'blue', prompts, ...extra]);
  const stored = (id: string) => one('SELECT cuts_ms,captions,caption_style,total_credits FROM public.music_video_quotes WHERE id=$1', [id]);
  const storeShots = async (ids: string[]) => {
    for (const id of ids) {
      ok(await rpc('job_submitted', [id, 'crun', id]));
      ok(await rpc('job_stored', [id, 'crun', `mv/${id}.mp4`, 'video/mp4', 100, 'a'.repeat(64)]));
    }
  };

  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 2, options: '-c statement_timeout=15000 -c lock_timeout=5000' });
    c = await pool.connect();
    // CI clones this database only after replaying the complete migration chain. Reapplying
    // historical migrations here would overwrite the current schema before its drift guards run.
  });
  beforeEach(async () => {
    await c.query('BEGIN');
    await c.query(`UPDATE public.provider_spend_policy SET admission_open=true,max_job_microusd=100000000,
      user_hour_microusd=100000000,user_day_microusd=100000000,global_hour_microusd=1000000000,global_day_microusd=1000000000`);
    await c.query('UPDATE public.provider_spend_provider_policy SET admission_open=true,hour_microusd=1000000000,day_microusd=1000000000');
    await c.query("UPDATE public.model_routes SET breaker_opened_at=NULL WHERE endpoint='crun:google/veo3-1-lite-t2v'");
  });
  afterEach(async () => {
    try {
      for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_subscription_credits'])
        assert.equal((await c.query(`SELECT * FROM public.${fn}()`)).rowCount, 0, fn);
    } finally { await c.query('ROLLBACK'); }
  });
  after(async () => { if (c) c.release(); if (pool) await pool.end(); });

  it('a quote with cuts and captions costs exactly what the same quote without them costs, and stores them', async () => {
    const f = await song();
    const plain = ok(await quote(f)), shaped = ok(await quote(f, [cuts, JSON.stringify(captions), 'middle']));
    for (const key of ['shots', 'shot_credits', 'join_credits', 'total_credits', 'lines']) assert.deepEqual(shaped[key], plain[key], key);
    assert.deepEqual(await stored(shaped.quote_id), { cuts_ms: cuts, captions, caption_style: 'middle', total_credits: plain.total_credits });
    assert.deepEqual(await stored(plain.quote_id), { cuts_ms: null, captions: null, caption_style: null, total_credits: plain.total_credits });
    // The nine-argument quote a Worker built before 0666 calls still works and stores nothing new.
    const legacy = ok(await rpc('music_video_quote', [f.auth, f.version, 60000, 0, 21, '9:16', 'blue', prompts]));
    assert.equal(legacy.total_credits, plain.total_credits);
    ok(await quote(f, [null, null, null]));
  });

  it('bounds the quote refuses, and the table refuses a direct write past them', async () => {
    const f = await song();
    const before = (await one('SELECT count(*)::int n FROM public.music_video_quotes WHERE user_id=$1', [f.id])).n;
    for (const [name, extra] of [
      ['short segment', [[1999, 9000], null, null]], ['long segment', [[6000, 12999], null, null]], ['count', [[7000], null, null]],
      ['style alone', [null, null, 'top']], ['captions alone', [null, JSON.stringify(captions), null]], ['style', [null, JSON.stringify(captions), 'side']],
      ['line break', [null, JSON.stringify([{ text: 'a\nb', start_ms: 0, end_ms: 1000 }]), 'top']],
      ['emoji', [null, JSON.stringify([{ text: 'hi \u{1F600}', start_ms: 0, end_ms: 1000 }]), 'top']],
      ['121 characters', [null, JSON.stringify([{ text: 'x'.repeat(121), start_ms: 0, end_ms: 1000 }]), 'top']],
      ['overlap', [null, JSON.stringify([{ text: 'x', start_ms: 0, end_ms: 1000 }, { text: 'y', start_ms: 999, end_ms: 2000 }]), 'top']],
      ['short line', [null, JSON.stringify([{ text: 'x', start_ms: 0, end_ms: 499 }]), 'top']],
      ['past the end', [null, JSON.stringify([{ text: 'x', start_ms: 20000, end_ms: 21001 }]), 'top']],
      ['extra key', [null, JSON.stringify([{ text: 'x', start_ms: 0, end_ms: 1000, y: 1 }]), 'top']],
      ['string time', [null, JSON.stringify([{ text: 'x', start_ms: '0', end_ms: 1000 }]), 'top']],
      ['eleven', [null, JSON.stringify(Array.from({ length: 11 }, (_, i) => ({ text: 'x', start_ms: i * 1000, end_ms: i * 1000 + 600 }))), 'top']],
    ] as const) assert.equal((await quote(f, [...extra])).code, 'INVALID_INPUTS', name);
    assert.equal((await one('SELECT count(*)::int n FROM public.music_video_quotes WHERE user_id=$1', [f.id])).n, before);
    // The largest accepted caption set: ten lines of 120 characters.
    ok(await quote(f, [null, JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ text: 'W'.repeat(120), start_ms: i * 2000, end_ms: i * 2000 + 1900 }))), 'bottom']));
    const q = ok(await quote(f));
    await c.query('SAVEPOINT s');
    await assert.rejects(c.query('UPDATE public.music_video_quotes SET cuts_ms=$2 WHERE id=$1', [q.quote_id, cuts]), /MUSIC_VIDEO_QUOTE_IMMUTABLE/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    await assert.rejects(c.query(`INSERT INTO public.music_video_quotes(user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,resolution,look,shot_prompts,
      shot_model_id,shot_credits,join_credits,total_credits,contract_version,shot_seconds,supplier,shot_endpoint,clip_size,finishing,assembly_price,finish_price,cuts_ms)
      SELECT user_id,song_version_id,song_duration_ms,start_ms,length_seconds,aspect,resolution,look,shot_prompts,shot_model_id,shot_credits,join_credits,total_credits,
      contract_version,shot_seconds,supplier,shot_endpoint,clip_size,finishing,assembly_price,finish_price,ARRAY[1000,9000]
      FROM public.music_video_quotes WHERE id=$1`, [q.quote_id]), /music_video_quotes_cuts_check/);
    await c.query('ROLLBACK TO SAVEPOINT s');
  });

  it('the join reads them, the render document accepts them, and redo keeps them', async () => {
    const f = await song();
    const q = ok(await quote(f, [cuts, JSON.stringify(captions), 'top']));
    const pressed = ok(await rpc('music_video_submit', [f.auth, q.quote_id, randomUUID()]));
    const join = (await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [pressed.request_id])).join_job_id;
    await storeShots(pressed.shot_job_ids);
    const source = (await one('SELECT private.music_video_join_sources($1) r', [join])).r;
    assert.deepEqual([source.cuts_ms, source.captions, source.caption_style], [cuts, captions, 'top']);
    const built = buildMusicVideoTimeline(source, [8, 8, 8]);
    assert.deepEqual(built.document.timeline.video.map((v: any) => v.len), [211, 210, 209]);
    assert.equal(built.document.timeline.text.length, 2);
    assert.equal(validProjectDocument(built.document, source.request_id), true);
    assert.equal(translateEditorRender(built.document.timeline, { resolution: '720p', frameRate: 30 }).error, undefined);
    ok(await rpc('music_video_start_join', [join, built.document, built.seconds]));
    ok(await rpc('fail_server_render', [join, 'test_failed_join']));
    ok(await rpc('music_video_settle_joins', [100])); ok(await rpc('music_video_settle_lip_sync', [100]));
    const redo = ok(await rpc('music_video_redo_quote', [f.auth, pressed.request_id, [], '{}']));
    assert.deepEqual(await stored(redo.quote_id), { cuts_ms: cuts, captions, caption_style: 'top', total_credits: redo.total_credits });
  });

  it('deleting a shot clears the captions in its quotes and keeps the style; nothing else may change them', async () => {
    const f = await song();
    const q = ok(await quote(f, [cuts, JSON.stringify(captions), 'bottom']));
    const pressed = ok(await rpc('music_video_submit', [f.auth, q.quote_id, randomUUID()]));
    const join = (await one('SELECT join_job_id FROM public.music_video_requests WHERE id=$1', [pressed.request_id])).join_job_id;
    await storeShots(pressed.shot_job_ids);
    ok(await rpc('music_video_fail_waiting_join', [join, 'test_failed_join']));
    ok(await rpc('music_video_settle_lip_sync', [100]));
    await c.query('SAVEPOINT s');
    await assert.rejects(c.query('UPDATE public.music_video_quotes SET captions=NULL WHERE id=$1', [q.quote_id]), /MUSIC_VIDEO_QUOTE_IMMUTABLE/);
    await c.query('ROLLBACK TO SAVEPOINT s');
    ok(await rpc('delete_user_job', [f.auth, pressed.shot_job_ids[0]]));
    const after = await one('SELECT look,captions,caption_style,cuts_ms FROM public.music_video_quotes WHERE id=$1', [q.quote_id]);
    assert.deepEqual(after, { look: '', captions: null, caption_style: 'bottom', cuts_ms: cuts });
  });

  it('only the service role may call the new quote; the checks are private', async () => {
    const sig = 'public.music_video_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,integer[],jsonb,text)';
    for (const role of ['anon', 'authenticated', 'public'])
      assert.equal((await one(`SELECT has_function_privilege($1,$2,'EXECUTE') p`, [role === 'public' ? 'anon' : role, sig])).p, false, role);
    assert.equal((await one(`SELECT has_function_privilege('service_role',$1,'EXECUTE') p`, [sig])).p, true);
    for (const fn of ['private.music_video_cuts_valid(integer[],integer)', 'private.music_video_captions_valid(jsonb,integer)',
      'private.music_video_make_quote(text,uuid,bigint,bigint,integer,text,text,text,jsonb,uuid,integer[],integer[],jsonb,text)'])
      for (const role of ['anon', 'authenticated', 'service_role'])
        assert.equal((await one(`SELECT has_function_privilege($1,$2,'EXECUTE') p`, [role, fn])).p, false, `${role} ${fn}`);
  });
});
