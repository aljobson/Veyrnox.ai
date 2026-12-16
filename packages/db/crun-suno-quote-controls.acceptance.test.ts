/** Acceptance checks for migrations 0593 and 0697. Requires a disposable migrated local DB. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const url = process.env.CRUN_SUNO_MUSIC_TEST_DATABASE_URL || process.env.DATABASE_URL;
const local = (() => {
  if (!url) return false;
  try { return ['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname); } catch { return false; }
})();

describe('Crun Suno quote controls (0593, 0697)', { skip: !local && 'disposable localhost database not set' }, () => {
  let pool: any;
  let client: any;
  const one = async (sql: string, args: unknown[] = []) => (await client.query(sql, args)).rows[0];
  let seq = 0;
  const isolated = async (fn: () => Promise<void>) => {
    const name = `c0593_${seq += 1}`;
    await client.query(`SAVEPOINT ${name}`);
    try { await fn(); } finally {
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      await client.query(`RELEASE SAVEPOINT ${name}`);
    }
  };
  const paidUser = async () => {
    const auth = randomUUID();
    const user = (await one('SELECT public.signup_grant($1,$2) id', [auth, `${auth}@0593.accept.test`])).id;
    const inserted = await client.query(`INSERT INTO public.credit_subscriptions
      (user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,current_period_end)
      SELECT $1,id,$2,price_usd_cents,credits,'acceptance-v1','active',now()+interval '1 day'
      FROM public.credit_subscription_plans WHERE active ORDER BY id LIMIT 1`,
    [user, `0593.${randomUUID()}`]);
    assert.equal(inserted.rowCount, 1, 'a migrated paid plan must exist');
    return { auth, user: user as string };
  };

  before(async () => {
    const pg = (await import('pg')).default;
    pool = new pg.Pool({ connectionString: url, max: 2 });
    client = await pool.connect();
    await client.query("SET TIME ZONE 'UTC'");
    await client.query('BEGIN');
    // 0611 unlists ACE in production; 0593's rolled-back quote fixtures opt it back in.
    await client.query("UPDATE public.model_catalog SET active=true WHERE id IN ('ace-step','ace-step-1.5')");
    // 0651 serves 1.5 from Crun; these fal-contract cases start from fal and flip it themselves.
    await client.query("UPDATE public.model_catalog SET provider='fal',provider_endpoint='fal-ai/ace-step-1.5',provider_cost_per_unit=0.036,credits_5s=12 WHERE id='ace-step-1.5'");
  });
  after(async () => {
    if (client) { await client.query('ROLLBACK'); client.release(); }
    if (pool) await pool.end();
  });

  it('freezes every contract-bound custom control on one prompt snapshot', async () => isolated(async () => {
    const { auth, user } = await paidUser();
    await client.query(`UPDATE public.model_catalog SET provider='crun',provider_endpoint='crun:suno/music-generate',
      credits_5s=18,provider_cost_per_unit=0.0583,updated_at=clock_timestamp() WHERE id='ace-step-1.5'`);
    const draft = await one(`INSERT INTO public.music_lyric_drafts
      (user_id,provider_contract,model_id,lyrics,styles,title)
      VALUES($1,'crun-suno-v1','ace-step-1.5','lyrics','tags','title') RETURNING id,revision`, [user]);
    const quoted = (await one(`SELECT public.music_create_custom_quote(
      $1,'crun-suno-v1',$2,$3,false,true,135,'v6_wild','female',75,0.625,88,repeat('x',1000)) r`,
    [auth, draft.id, draft.revision])).r;
    assert.equal(quoted.ok, true, JSON.stringify(quoted));
    assert.equal(quoted.total_credits, 18);
    assert.equal(Number(quoted.style_weight), 0.75);
    assert.equal(quoted.variety, 4);
    assert.equal(quoted.exclude_styles_applied_chars, 200);
    const frozen = await one(`SELECT p.* FROM public.music_prompt_specs p
      JOIN public.music_generation_quotes q ON q.prompt_spec_id=p.id WHERE q.id=$1`, [quoted.quote_id]);
    assert.deepEqual([
      frozen.provider_contract, frozen.suno_model, frozen.vocal_gender,
      Number(frozen.style_influence), Number(frozen.weirdness), Number(frozen.variety),
      frozen.exclude_styles.length, Number(frozen.duration_seconds),
    ], ['crun-suno-v1', 'v6_wild', 'female', 75, 0.625, 88, 1000, 135]);
  }));

  it('rejects stale contract identity without creating a quote', async () => isolated(async () => {
    const { auth, user } = await paidUser();
    const draft = await one(`INSERT INTO public.music_lyric_drafts
      (user_id,provider_contract,model_id,lyrics,styles)
      VALUES($1,'crun-suno-v1','ace-step-1.5','lyrics','tags') RETURNING id,revision`, [user]);
    const beforeCount = Number((await one('SELECT count(*) n FROM public.music_generation_quotes WHERE user_id=$1', [user])).n);
    const result = (await one(`SELECT public.music_create_custom_quote(
      $1,'crun-suno-v1',$2,$3,false,true,60,'v6','auto',NULL,NULL,NULL,NULL) r`,
    [auth, draft.id, draft.revision])).r;
    assert.equal(result.code, 'CONTRACT_STALE');
    assert.equal(Number((await one('SELECT count(*) n FROM public.music_generation_quotes WHERE user_id=$1', [user])).n), beforeCount);
  }));

  it('keeps the deployed fal custom signature callable', async () => isolated(async () => {
    const { auth, user } = await paidUser();
    await client.query(`INSERT INTO public.music_lyric_drafts
      (user_id,provider_contract,model_id,lyrics,styles)
      VALUES($1,'fal-ace-v1','ace-step-1.5','lyrics','tags')`, [user]);
    const result = (await one('SELECT public.music_create_custom_quote($1,0,false,true,60) r', [auth])).r;
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.provider_contract, 'fal-ace-v1');
  }));

  it('projects account, endpoint and Suno-model breakers and refuses matching quotes', async () => isolated(async () => {
    const { auth } = await paidUser();
    const endpoint = 'crun:suno/music-generate';
    await client.query(`UPDATE public.model_catalog SET provider='crun',provider_endpoint=$1,
      credits_5s=18,provider_cost_per_unit=0.0583,updated_at=clock_timestamp() WHERE id='ace-step-1.5'`, [endpoint]);
    await client.query("UPDATE public.provider_spend_provider_policy SET admission_open=true WHERE provider='crun'");
    await client.query("UPDATE public.model_routes SET breaker_opened_at=NULL WHERE supplier='crun' AND endpoint=$1", [endpoint]);

    const call = (model: string) => one(`SELECT public.music_create_quote(
      $1,'breaker fixture',NULL,'ace-step-1.5',NULL,NULL,NULL,60,
      'crun-suno-v1',false,$2,'auto',NULL) r`, [auth, model]);
    const trip = (await one("SELECT public.trip_crun_suno_model_breaker($1,'v6_wild','acceptance_trip',clock_timestamp()) r", [endpoint])).r;
    assert.equal(trip.ok, true);
    let availability = (await one('SELECT public.music_get_crun_availability() r')).r;
    assert.equal(availability.suno_models.v6_wild, false);
    assert.equal(availability.suno_models.v6, true);
    assert.equal((await call('v6_wild')).r.code, 'MUSIC_UNAVAILABLE');
    assert.equal((await call('v6')).r.ok, true);

    await client.query("UPDATE public.model_routes SET breaker_opened_at=clock_timestamp() WHERE supplier='crun' AND endpoint=$1", [endpoint]);
    availability = (await one('SELECT public.music_get_crun_availability() r')).r;
    assert.equal(availability.endpoint_open, false);
    assert.equal((await call('v6')).r.code, 'MUSIC_UNAVAILABLE');

    await client.query("UPDATE public.model_routes SET breaker_opened_at=NULL WHERE supplier='crun' AND endpoint=$1", [endpoint]);
    await client.query("UPDATE public.provider_spend_provider_policy SET admission_open=false WHERE provider='crun'");
    availability = (await one('SELECT public.music_get_crun_availability() r')).r;
    assert.equal(availability.admission_open, false);
    assert.equal((await call('v6')).r.code, 'MUSIC_UNAVAILABLE');
  }));
  for (const daily of [false, true]) {
    it(`keeps simple vocal titles local and admission atomic (${daily ? 'daily' : 'paid'})`, async () => isolated(async () => {
      const { auth, user } = await paidUser();
      await client.query(`UPDATE public.model_catalog SET provider='crun',provider_endpoint='crun:suno/music-generate',
        credits_5s=18,provider_cost_per_unit=0.0583 WHERE id='ace-step-1.5'`);
      await client.query("UPDATE public.provider_spend_provider_policy SET admission_open=true WHERE provider='crun'");
      await client.query("INSERT INTO public.ledger_entries(user_id,delta,free_delta,reason) VALUES($1,200,200,'grant:signup')", [user]);
      await client.query('UPDATE public.credit_balances SET balance=balance+200,free_balance=free_balance+200 WHERE user_id=$1', [user]);
      if (daily) {
        // Historical eligibility only. Savepoint restores the production paywall.
        await client.query('ALTER TABLE public.music_daily_allowance_policy DROP CONSTRAINT music_daily_allowance_policy_hard_paywall_check');
        await client.query('UPDATE public.music_daily_allowance_policy SET enabled=true,candidates_per_user_per_day=10,global_candidates_per_day=100 WHERE singleton');
      }
      const quote = async (title: string, seconds = 60, instrumental = false) => (await one(
        `SELECT public.music_create_quote${daily ? '_with_daily_allowance' : ''}(
         $1,'rain on glass',$2,'ace-step-1.5',NULL,NULL,NULL,$3,'crun-suno-v1',$4,'v6','auto',NULL) r`,
        [auth, title, seconds, instrumental])).r;
      const submit = async (id: string, key: string, owner = auth) =>
        (await one('SELECT public.music_submit_pair($1,$2,$3) r', [owner, id, key])).r;
      const balance = async () => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [user])).balance;
      assert.equal((await quote('🎵'.repeat(81))).code, 'INVALID_INPUTS');
      assert.equal((await quote('bad\x07title')).code, 'INVALID_INPUTS');
      assert.equal((await quote('name', 61)).code, 'INVALID_INPUTS');
      assert.equal((await quote('name', 60, true)).mode, 'custom');
      const { buildRequest, parseEndpoint } = await import('../adapters/crun.js');
      let previousKey = '';
      for (const raw of ['  Music draft  ', 'Music draft', '🎵'.repeat(80), '   ']) {
        const start = await balance();
        const q = await quote(raw);
        assert.equal(q.mode, 'simple', JSON.stringify(q));
        assert.equal(q.total_credits, daily ? 0 : 18);
        const key = 'vocal.' + randomUUID();
        if (previousKey) assert.equal((await submit(q.quote_id, previousKey)).code, 'IDEMPOTENCY_CONFLICT');
        previousKey = key;
        assert.equal((await submit(q.quote_id, key, (await paidUser()).auth)).ok, false);
        if (raw.trim()) await isolated(async () => {
          await client.query(`UPDATE public.music_prompt_specs SET weirdness=0.5
            WHERE id=(SELECT prompt_spec_id FROM public.music_generation_quotes WHERE id=$1)`, [q.quote_id]);
          assert.equal((await submit(q.quote_id, key)).code, 'INVALID_INPUTS');
          assert.equal(await balance(), start);
        });
        await isolated(async () => {
          await client.query(`CREATE FUNCTION pg_temp.fail_dispatch() RETURNS trigger LANGUAGE plpgsql AS
            $$ BEGIN RAISE EXCEPTION 'forced'; END $$;
            CREATE TRIGGER fail_dispatch BEFORE INSERT ON public.crun_dispatch FOR EACH ROW EXECUTE FUNCTION pg_temp.fail_dispatch()`);
          assert.equal((await submit(q.quote_id, key)).code, daily ? 'TRACK_ADMISSION_FAILED' : 'TRACK_DEBIT_FAILED');
          assert.equal(await balance(), start);
          assert.equal((await one('SELECT consumed_at FROM public.music_generation_quotes WHERE id=$1', [q.quote_id])).consumed_at, null);
          assert.equal(await one('SELECT id FROM public.music_generation_requests WHERE quote_id=$1', [q.quote_id]), undefined);
          assert.equal(await one('SELECT 1 FROM public.music_daily_allowance_claims WHERE quote_id=$1', [q.quote_id]), undefined);
        });
        const made = await submit(q.quote_id, key);
        assert.equal(made.ok, true, JSON.stringify(made));
        assert.deepEqual((await submit(q.quote_id, key)).job_ids, made.job_ids);
        assert.equal((await submit(q.quote_id, 'other.' + randomUUID())).ok, false);
        assert.equal(await balance(), start - q.total_credits);
        assert.equal(made.job_ids.length, 1);
        const job = made.job_ids[0];
        const { payload } = await one('SELECT payload FROM public.crun_dispatch WHERE job_id=$1', [job]);
        assert.deepEqual(payload, { model: 'suno/music-generate',
          input: { mode: 'simple', prompt: 'rain on glass', instrumental: false, suno_model: 'v6' } });
        assert.deepEqual(buildRequest(parseEndpoint('crun:suno/music-generate'), payload.input), {
          ok: true, body: { model: 'suno/music-generate',
            input: { mode: 'simple', prompt: 'rain on glass', instrumental: false, model: 'v6' } },
        });
        assert.equal((await one('SELECT count(*) n FROM public.ledger_entries WHERE job_id=$1 AND delta<0', [job])).n,
          daily ? '0' : '1');
        assert.equal((await one("SELECT count(*) n FROM public.music_daily_allowance_claims WHERE job_id=$1 AND state='TAKEN'", [job])).n,
          daily ? '1' : '0');
        const supplier = () => client.query(`INSERT INTO public.music_supplier_tracks(job_id,user_id,ordinal,title)
          VALUES($1,$2,1,'Supplier')`, [job, user]);
        const early = raw !== 'Music draft';
        if (early) await supplier();
        await client.query("INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes) VALUES($1,$2,'audio/mpeg',1000)", [job, randomUUID()]);
        await client.query("UPDATE public.jobs SET state='STORED' WHERE id=$1", [job]);
        const project = () => one('SELECT public.music_project_candidate($1)', [job]);
        await project();
        if (!early) await supplier();
        await project();
        const song = () => one(`SELECT s.title,s.id FROM public.music_songs s JOIN public.music_song_versions v
          ON v.song_id=s.id WHERE v.job_id=$1 AND s.user_id=$2`, [job, user]);
        assert.equal((await song()).title, raw.trim() || 'Supplier');
        if (raw.trim()) {
          await client.query("UPDATE public.music_songs SET title='Edited' WHERE id=$1", [(await song()).id]);
          await project();
          assert.equal((await song()).title, 'Edited');
        }
      }
    }));
  }
});
