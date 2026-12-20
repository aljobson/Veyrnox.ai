// Run from the repository root against a throwaway PG17 cluster only.
// PGHOST=/tmp/mv716.<suffix>, data under PGHOST/data, TCP disabled.
// mv716 is the control DB. test716 must be empty of orders, migrated through 0716.
// Main fixtures roll back. Concurrency commits only in a newly created disposable database.
const { randomUUID, createHash } = require('crypto'),
  { Client } = require('pg'),
  assert = require('node:assert/strict'),
  sha256Hex = (s) => createHash('sha256').update(s).digest('hex');
let c = new Client({ database: 'test716' });
const q = (sql, args) => c.query(sql, args),
  v = async (sql, args) => Object.values((await q('select ' + sql, args)).rows[0])[0];
async function seedUser(c) {
  const authId = randomUUID();
  await c.query('insert into auth.users(id,is_anonymous,created_at) values ($1,false,now())', [authId]);
  const email = `mv-${authId}@example.invalid`;
  const {
    rows: [u],
  } = await c.query(
    `INSERT INTO public.users (auth_id, email)
         VALUES ($1, $2)
         RETURNING id`,
    [authId, email],
  );
  const userId = u.id;
  const {
    rows: [ws],
  } = await c.query(
    `INSERT INTO public.music_workspaces (user_id, name, is_default, status)
         VALUES ($1, 'Default', true, 'active')
         RETURNING id`,
    [userId],
  );
  return { userId, authId, workspaceId: ws.id };
}

async function seedSong(c, { userId, workspaceId, held = false } = {}) {
  const modelId = 'ace-step';
  const {
    rows: [spec],
  } = await c.query(
    `INSERT INTO public.music_prompt_specs (user_id, model_id, title, prompt, provider_contract)
         VALUES ($1, $2, 'Test Song', 'Upbeat synthwave track for music video', 'crun-suno-v1')
         RETURNING id`,
    [userId, modelId],
  );
  const {
    rows: [quote],
  } = await c.query(
    `INSERT INTO public.music_generation_quotes (
            user_id, prompt_spec_id, model_id, provider_endpoint, unit_credits, output_count,
            total_credits, catalog_updated_at, expires_at
         ) VALUES ($1, $2, $3, 'fal-ai/ace-step', 5, 2, 10, now(), now() + interval '10 minutes')
         RETURNING id`,
    [userId, spec.id, modelId],
  );
  const {
    rows: [req],
  } = await c.query(
    `INSERT INTO public.music_generation_requests (
            user_id, quote_id, prompt_spec_id, model_id, idempotency_key, status, credit_quote, output_count
         ) VALUES ($1, $2, $3, $4, $5, 'succeeded', 10, 2)
         RETURNING id`,
    [userId, quote.id, spec.id, modelId, `mreq-${randomUUID()}`],
  );
  const {
    rows: [job],
  } = await c.query(
    `INSERT INTO public.jobs (user_id, idempotency_key, model_id, credits, state, inputs)
         VALUES ($1, $2, $3, 5, 'STORED'::job_state, '{}'::jsonb)
         RETURNING id`,
    [userId, randomUUID(), modelId],
  );
  const r2Key = `music/${userId}/${randomUUID()}.wav`;
  const {
    rows: [asset],
  } = await c.query(
    `INSERT INTO public.assets (job_id, r2_key, mime_type, size_bytes, sha256, held_at)
         VALUES ($1, $2, 'audio/wav', 1048576, $3, $4)
         RETURNING id, r2_key`,
    [job.id, r2Key, sha256Hex(r2Key), held ? new Date() : null],
  );
  const {
    rows: [song],
  } = await c.query(
    `INSERT INTO public.music_songs (user_id, workspace_id, title, status)
         VALUES ($1, $2, 'Test Song', 'active')
         RETURNING id`,
    [userId, workspaceId],
  );
  const {
    rows: [ver],
  } = await c.query(
    `INSERT INTO public.music_song_versions (user_id, song_id, generation_request_id, job_id, audio_asset_id, version_number)
         VALUES ($1, $2, $3, $4, $5, 1)
         RETURNING id`,
    [userId, song.id, req.id, job.id, asset.id],
  );
  await c.query(`UPDATE public.music_songs SET current_version_id = $1 WHERE id = $2`, [ver.id, song.id]);
  await c.query(
    "INSERT INTO public.music_generation_candidates(user_id,generation_request_id,ordinal,job_id,song_id,song_version_id,status) values ($1,$2,1,$3,$4,$5,'ready')",
    [userId, req.id, job.id, song.id, ver.id],
  );
  return { songId: song.id, versionId: ver.id, audioAssetId: asset.id, audioR2Key: asset.r2_key };
}

async function seed() {
  const u = await seedUser(c),
    s = await seedSong(c, u);
  await q(
    'insert into credit_balances(user_id,balance) values ($1,50000) on conflict(user_id) do update set balance=50000',
    [u.userId],
  );
  return [u.authId, s.versionId];
}
const quote = (
  a,
  m = 'magi-2',
  n = 30,
  z = 5,
  shape = '16:9',
  size = '720p',
  prompts = Array(Math.ceil(n / z)).fill('shot'),
) =>
  v("music_video_quote($1,$2,40000,0,$3,$4,$5,'look',$6::jsonb,$7)", [
    ...a,
    n,
    shape,
    size,
    JSON.stringify(prompts),
    m,
  ]);
const submit = (a, id, key = randomUUID()) => v('music_video_submit($1,$2,$3)', [a[0], id, key]);
const ok = (r) => assert.equal(r?.ok, true, JSON.stringify(r));
async function isolated(fn) {
  await q('savepoint fixture');
  await fn();
  await q('rollback to fixture; release fixture');
}
async function validate(claim, inputs) {
  const { runMusicVideoDispatch } = await import('../lib/musicVideoDispatch.js');
  const { kieInputs } = await import('../lib/musicVideoKie.js');
  const market = claim.endpoint.startsWith('market:');
  const adapter = market
    ? await import('../packages/adapters/kie.js')
    : await import('../packages/adapters/crun.js');
  assert.deepEqual(claim.payload, adapter.buildRequest(adapter.parseEndpoint(claim.endpoint), inputs).body);
  if (market) assert.deepEqual(kieInputs(claim), inputs);
  const env = {
    SUPABASE_URL: 'https://example.invalid',
    SUPABASE_SERVICE_ROLE_KEY: 'fake',
    CRUN_ENABLED: 'true',
    CRUN_API_KEY: 'fake',
    KIE_API_KEY: 'fake',
    PUBLIC_HOST: 'https://example.invalid',
  };
  for (const valid of [true, false]) {
    const sent = [],
      send = async (job) => {
        sent.push(job.inputs);
        return { ok: true, providerJobId: 'fixture' };
      };
    let next = structuredClone(claim);
    if (!valid) next.payload.input.extra = true;
    await runMusicVideoDispatch(env, {
      boundary: send,
      kie: send,
      rpc: async (name) => {
        if (!name.startsWith('claim_')) return { ok: true };
        if (name.includes('_kie_') !== market) return null;
        const item = next;
        next = null;
        return item;
      },
    });
    assert.deepEqual(sent, valid ? [inputs] : []);
  }
}
async function main() {
  assert.match(process.env.PGHOST || '', /^\/tmp\/mv716\.[a-zA-Z0-9]+$/);
  await c.connect();
  assert.equal(
    await v(
      "inet_server_addr() is null and current_database()='test716' and current_setting('server_version_num')::int/10000=17",
    ),
    true,
  );
  assert.equal(
    await v("current_setting('listen_addresses')='' and current_setting('data_directory')=$1", [
      process.env.PGHOST + '/data',
    ]),
    true,
  );
  await q('begin');
  const a = await seed();
  assert.equal(
    await v(
      "count(*)::int from pg_class where relnamespace='public'::regnamespace and starts_with(relname,'music_video_') and relkind='r' and relrowsecurity and relforcerowsecurity",
    ),
    6,
  );
  const { MUSIC_VIDEO_MODELS: models } = await import('../app/veyrnox/_lib/music/video/model.mjs');
  assert.equal(models.length, 7);
  await isolated(() => upgrade(a));
  await isolated(() => negative(a));
  await isolated(() => dispatch(a));
  await finishTests(a, models);
  for (const m of models)
    for (const shape of ['16:9', '9:16'])
      for (const size of ['720p', '1080p'])
        await isolated(async () => {
          for (let n = 5; n <= 30; n++) {
            const r = await quote(a, m.id, n, m.shotSeconds, shape, size);
            if (!m.aspects.includes(shape)) {
              assert.equal(r.ok, false);
              continue;
            }
            ok(r);
            const count = Math.ceil(n / m.shotSeconds);
            assert.equal(r.shots, count);
            const cuts =
              count === 1
                ? null
                : Array.from({ length: count - 1 }, (_, i) => Math.floor(((i + 1) * 1000 * n) / count));
            const styled = await v("music_video_quote($1,$2,40000,0,$3,$4,$5,'look',$6,$7,$8,'bottom',$9)", [
              ...a,
              n,
              shape,
              size,
              JSON.stringify(Array(count).fill('shot')),
              cuts,
              JSON.stringify([{ start_ms: 0, end_ms: 1000, text: 'music' }]),
              m.id,
            ]);
            ok(styled);
            assert.equal(styled.total_credits, r.total_credits);
            if (n !== 30) {
              await q('rollback to fixture');
              continue;
            }
            const key = randomUUID(),
              order = await submit(a, r.quote_id, key);
            ok(order);
            assert.equal((await submit(a, r.quote_id, key)).idempotent, true);
            await q('set constraints all immediate;set constraints all deferred');
            const row = (await q('select * from music_video_requests where quote_id=$1', [r.quote_id])).rows[0];
            assert.equal(!!row.lip_sync_job_id, m.id.startsWith('veo'));
            const view = await v('private.music_video_view($1)', [row.id]);
            assert.equal(view.join.job_id, order.join_job_id);
            assert.equal(view.receipt.at(-1).kind, 'join');
            assert.equal(view.charged_credits, r.total_credits);
            assert.equal(view.shots.length, Math.ceil(n / m.shotSeconds));
            assert.equal(
              await v('count(*)::int from music_video_lip_sync_dispatch'),
              Number(!!row.lip_sync_job_id),
            );
            assert.equal(
              await v("count(*)::int from provider_spend_reservations where model_id='latentsync'"),
              Number(!!row.lip_sync_job_id),
            );
            const market = m.endpoint.startsWith('market:');
            const claim = await v(market ? 'claim_music_video_kie_dispatch()' : 'claim_music_video_dispatch()');
            assert.equal(claim?.endpoint, m.endpoint, m.id);
            await validate(claim, {
              prompt: 'look\nshot',
              ...(!m.id.includes('hailuo') ? { aspect_ratio: shape } : {}),
            });
          }
          console.log(m.id, shape, size);
        });
  await q('rollback');
  await races();
}

const snapshot = () =>
  v(
    'jsonb_build_array(' +
      [
        'credit_balances',
        'ledger_entries',
        'jobs',
        'music_video_quotes',
        'music_video_requests',
        'music_video_dispatch',
        'music_video_lip_sync_dispatch',
        'provider_spend_reservations',
        'music_video_shots',
        'music_video_reused_shots',
      ]
        .map((t) => '(select jsonb_agg(to_jsonb(x) order by to_jsonb(x)) from ' + t + ' x)')
        .join(',') +
      ')',
  );
async function refusal(fn, code) {
  const before = await snapshot(),
    answer = await fn();
  assert.equal(answer.ok, false, JSON.stringify(answer));
  if (code) assert.equal(answer.code, code);
  assert.deepEqual(await snapshot(), before);
}
const redo = (a, id, positions, changes = {}) =>
  v('music_video_redo_quote($1,$2,$3,$4)', [a[0], id, positions, changes]);
async function store(order) {
  for (const id of order.shot_job_ids) {
    await q(
      "insert into assets(job_id,r2_key,mime_type,size_bytes,sha256) values ($1,$2,'video/mp4',1000,repeat('a',64))",
      [id, 'fixture/' + id + '.mp4'],
    );
    await q("update jobs set state='STORED' where id=$1", [id]);
  }
  const join = await v('music_video_next_join()');
  assert.equal(join?.request_id, order.request_id);
  return join;
}
async function duration(join, frames, overstate = false, audio = false) {
  const { buildMusicVideoTimeline } = await import('../lib/musicVideoTimeline.js');
  const { document } = buildMusicVideoTimeline(
    join,
    join.shots.map(() => join.shot_seconds || 8),
  );
  document.timeline[audio ? 'audio' : 'video'].at(-1).len -= 900 - frames;
  const args = [join.join_job_id, document, overstate ? 30 : frames / 30];
  const start = () => v('music_video_start_join($1,$2,$3)', args);
  const answer = await start();
  if (frames === 900 || (!join.shot_seconds && frames >= 870)) {
    ok(answer);
    if (join.shot_seconds) {
      ok(await v('server_render_upload_grant($1,1000)', [args[0]]));
      await isolated(async () => {
        const wins = () => v("private.read_your_wins_detail($1)#>>'{all,creations,total}'", [join.auth_id]);
        const prior = Number(await wins());
        ok(await v("finalize_server_render($1,1000,repeat('b',64),1280,720,30,30)", [args[0]]));
        assert.equal(await v('state from jobs where id=$1', [args[0]]), 'STORED');
        const finish = await v('lip_sync_job_id from music_video_requests where id=$1', [join.request_id]);
        if (finish) {
          assert.equal(Number(await wins()), prior);
          await q("update jobs set state='STORED' where id=$1", [finish]);
        }
        const final = finish || args[0];
        assert.equal(Number(await wins()), prior + 1);
        const listed = await v('music_video_list($1)', [join.auth_id]);
        assert.equal(listed.videos[0].join.job_id, final);
        const library = await v('list_user_jobs($1)', [join.auth_id]);
        assert.deepEqual(
          library.jobs.filter((x) => [finish, args[0]].includes(x.job_id)).map((x) => x.job_id),
          [final],
        );
        await q(
          "insert into push_tokens(user_id,token,platform) select id,'ExpoPushToken[fixture716]','ios' from users where auth_id=$1",
          [join.auth_id],
        );
        await v('push_enqueue_job_events()');
        assert.deepEqual(
          (
            await q('select job_id from push_outbox where job_id=any($1)', [
              [finish, args[0], ...join.shots.map((x) => x.job_id)],
            ])
          ).rows,
          [{ job_id: final }],
        );
        assert.equal(await v('count(*)::int from editor_library_renders where source_job_id=$1', [args[0]]), 1);
      });
      await v("finalize_server_render($1,1000,repeat('b',64),1280,720,29.99,30)", [args[0]]);
      assert.equal(await v('state from jobs where id=$1', [args[0]]), 'REFUNDED');
    }
  } else if (join.shot_seconds) {
    assert.deepEqual(answer, { ok: false, code: 'JOIN_TOO_SHORT', terminal: true });
    assert.equal((await start()).ok, false);
    assert.equal((await v('music_video_defer_join($1,30)', [args[0]])).code, 'JOIN_NOT_WAITING');
    assert.equal(await v('music_video_next_join()'), null);
    assert.equal(
      await v("status='failed' and join_retry_at is null from music_video_requests where id=$1", [
        join.request_id,
      ]),
      true,
    );
    assert.equal(
      await v(
        'count(*)::int from ledger_entries where delta>0 and job_id in (select unnest(array[join_job_id,lip_sync_job_id]) from music_video_requests where id=$1)',
        [join.request_id],
      ),
      await v('case when lip_sync_job_id is null then 1 else 2 end from music_video_requests where id=$1', [
        join.request_id,
      ]),
    );
    assert.equal(
      await v('not exists(select from ledger_entries where job_id=any($1) and delta>0)', [
        join.shots.map((x) => x.job_id),
      ]),
      true,
    );
    assert.equal(
      await v(
        'not exists(select from ledger_entries where job_id in (select unnest(array[join_job_id,lip_sync_job_id]) from music_video_requests where id=$1) group by job_id having sum(delta)<>0 or sum(free_delta)<>0 or sum(subscription_delta)<>0)',
        [join.request_id],
      ),
      true,
    );
    assert.equal(await v("provider is null and state='REFUNDED' from jobs where id=$1", [args[0]]), true);
  } else assert.equal(answer.code, 'INVALID_RENDER');
}
async function finishTests(a, models) {
  for (const m of models)
    await isolated(async () => {
      const r = await quote(a, m.id, 30, m.shotSeconds),
        order = await submit(a, r.quote_id);
      ok(order);
      const join = await store(order);
      assert.equal(join.shot_seconds, m.shotSeconds);
      await isolated(async () => {
        await q('update assets set held_at=now() where job_id=$1', [join.shots[0].job_id]);
        assert.equal(await v('music_video_next_join()'), null);
        ok(await v('music_video_defer_join($1,5)', [join.join_job_id]));
      });
      for (const n of [900, 899, 894, 870, 864]) await isolated(() => duration(join, n, n === 894));
      await duration(join, 899, true, true);
      await q('set constraints all immediate;set constraints all deferred');
      if (m.id === 'wan-2.5-kie')
        await refusal(() => redo(a, join.request_id, [6], { look: 'x'.repeat(200), 6: 'y'.repeat(600) }));
      if (m.id === 'magi-2') {
        await isolated(async () => {
          const id = order.shot_job_ids[5];
          await q('update assets set held_at=now() where job_id=$1', [id]);
          await refusal(() => v('delete_user_job($1,$2)', [a[0], id]));
          await q('update assets set held_at=null where job_id=$1', [id]);
          ok(await v('delete_user_job($1,$2)', [a[0], id]));
          assert.equal(
            await v("look='' and shot_prompts->>5='' from music_video_quotes where id=$1", [r.quote_id]),
            true,
          );
          assert.deepEqual(await v('payload from music_video_dispatch where job_id=$1', [id]), {});
        });
        await q("update jobs set created_at=now()-interval '2 minutes' where id=any($1)", [order.shot_job_ids]);
        for (const positions of [[], [5, 6], [1, 2, 3, 4, 5, 6]])
          await isolated(async () => {
            const again = await redo(a, join.request_id, positions, { look: 'other' });
            ok(again);
            const paid = await submit(a, again.quote_id);
            ok(paid);
            assert.equal(
              await v('count(*)::int from music_video_reused_shots where request_id=$1', [paid.request_id]),
              6 - positions.length,
            );
            await q('set constraints all immediate');
            const receipt = await v('private.music_video_view($1)', [paid.request_id]);
            assert.equal(receipt.shots.filter((x) => x.reused && x.credits === 0).length, 6 - positions.length);
            if (!positions.length) {
              ok(await v('music_video_cancel($1,$2)', [a[0], paid.request_id]));
              const third = await redo(a, paid.request_id, []);
              ok(third);
              assert.equal(third.total_credits, again.total_credits);
            }
          });
      }
      console.log('settlement', m.id);
    });
}
const migration = (file) =>
  require('node:fs')
    .readFileSync('packages/db/schema/' + file, 'utf8')
    .replace(/^BEGIN;/m, '')
    .replace(/COMMIT;\s*$/, '');
async function fails(fn, pattern) {
  await q('savepoint refused');
  await assert.rejects(fn, pattern);
  await q('rollback to refused; release refused');
}
const baseQuote = (a) =>
  v(`music_video_quote($1,$2,40000,0,30,'16:9','720p','look','["shot","shot","shot","shot"]')`, a);
// Start at 0714. Use the same 0666 captioned call on either side of the upgrade.
async function deletedCaptionRedo(a, up, version) {
  const install = async () => {
    await q('set constraints all immediate;set constraints all deferred');
    await q(up);
    await q('set local search_path=public');
  };
  if (version === 1) await install();
  const source = await v(
    `music_video_quote($1,$2,40000,0,30,'16:9','720p','old look',
      '["first","second","third","fourth"]',array[7000,15000,23000],
      '[{"start_ms":100,"end_ms":800,"text":"old line"}]','bottom')`,
    a,
  );
  ok(source);
  const order = await submit(a, source.quote_id);
  ok(order);
  const join = await store(order);
  ok(await v("music_video_fail_waiting_join($1,'music_video_shots_too_short')", [join.join_job_id]));
  await v('music_video_settle_lip_sync()');
  assert.equal(await v('status from music_video_requests where id=$1', [order.request_id]), 'failed');
  if (version === 0) await install();
  assert.equal(await v('contract_version from music_video_quotes where id=$1', [source.quote_id]), version);
  await q(
    "update jobs set created_at=now()-interval '2 minutes' where user_id=(select id from users where auth_id=$1)",
    [a[0]],
  );
  const replace = () => redo(a, order.request_id, [2], { look: 'new look', 2: 'new second' });

  // Inject independent drift in live terms only inside rollback-only fixtures.
  for (const change of [
    "caption_style='top'",
    "captions=jsonb_set(captions,'{0,text}',to_jsonb('changed'::text))",
  ])
    await isolated(async () => {
      const live = await replace();
      ok(live);
      await q(
        'set constraints all immediate;alter table music_video_quotes disable trigger music_video_quote_immutable',
      );
      await q('update music_video_quotes set ' + change + ' where id=$1', [source.quote_id]);
      await q(
        'alter table music_video_quotes enable trigger music_video_quote_immutable;set constraints all deferred',
      );
      await refusal(() => submit(a, live.quote_id), 'NOT_REUSABLE');
    });

  ok(await v('delete_user_job($1,$2)', [a[0], order.shot_job_ids[1]]));
  assert.equal(
    await v(
      `look='' and shot_prompts->>1='' and captions is null and caption_style='bottom'
     from music_video_quotes where id=$1`,
      [source.quote_id],
    ),
    true,
  );
  const next = await replace();
  ok(next);
  assert.equal(
    await v(
      `contract_version=1 and look='new look' and shot_prompts->>1='new second'
     and captions is null and caption_style is null and total_credits=shot_credits+join_credits
     from music_video_quotes where id=$1`,
      [next.quote_id],
    ),
    true,
  );
  const key = randomUUID();
  const paid = await submit(a, next.quote_id, key);
  ok(paid);
  await q('set constraints all immediate;set constraints all deferred');
  assert.notEqual(paid.shot_job_ids[1], order.shot_job_ids[1]);
  const expected = [...order.shot_job_ids];
  expected[1] = paid.shot_job_ids[1];
  assert.deepEqual(paid.shot_job_ids, expected);
  const receipt = await v('private.music_video_view($1)', [paid.request_id]);
  assert.equal(receipt.shots.filter((x) => x.reused && x.credits === 0).length, 3);
  assert.deepEqual(next.reused, [1, 3, 4]);
  assert.equal(next.balance - paid.balance_after, paid.total_credits);
  const beforeReplay = await snapshot();
  assert.deepEqual(await submit(a, next.quote_id, key), { ...paid, idempotent: true });
  assert.deepEqual(await snapshot(), beforeReplay);
  console.log('deleted caption redo and replay', version);
}
async function upgrade(a) {
  const up = migration('supabase/0716_music_video_models.sql'),
    down = migration('rollbacks/rollback-0716.sql');
  await fails(
    () => q('revoke execute on function claim_music_video_dispatch() from service_role;' + down),
    /privilege drift/,
  );
  await fails(() => q('alter function claim_music_video_dispatch() stable;' + down), /definition drift/);
  // Reverting only the CASE leaves the catalog component unchanged. The raw
  // body component must still stop both replay and rollback before any DDL.
  const staleSubmit = `do $drift$ begin
    execute replace(pg_get_functiondef('public.music_video_submit(text,uuid,text)'::regprocedure),
      'CASE WHEN original.captions IS NULL THEN NULL ELSE original.caption_style END','original.caption_style');
  end $drift$;`;
  for (const sql of [up, down]) await fails(() => q(staleSubmit + sql), /definition drift/);
  await q(down);
  await q('set local search_path=public');
  await fails(() => q(down), /drift/);
  for (const version of [0, 1]) await isolated(() => deletedCaptionRedo(a, up, version));
  const r = await baseQuote(a),
    key = randomUUID(),
    sold = await submit(a, r.quote_id, key);
  ok(sold);
  const open = await baseQuote(a),
    expired = await baseQuote(a);
  await q(
    'set constraints all immediate;alter table music_video_quotes disable trigger music_video_quote_immutable',
  );
  await q(
    "update music_video_quotes set created_at=now()-interval '6 minutes',expires_at=now() where id=any($1)",
    [[expired.quote_id, r.quote_id]],
  );
  await q(
    'set constraints all immediate;alter table music_video_quotes enable trigger music_video_quote_immutable;set constraints all deferred',
  );
  const join = await store(sold);
  assert.equal(join.shot_seconds, undefined);
  const prev = await seed(),
    prior = await submit(prev, (await baseQuote(prev)).quote_id);
  ok(prior);
  ok(await v('music_video_cancel($1,$2)', [prev[0], prior.request_id]));
  const oldRedo = await redo(prev, prior.request_id, [1, 2, 3, 4]);
  ok(oldRedo);
  const before = await snapshot();
  await q('set constraints all immediate;set constraints all deferred');
  await q(up);
  await q(up);
  await q('set local search_path=public');
  assert.deepEqual(await v('private.music_video_join_sources($1)', [join.join_job_id]), join);
  for (const n of [869, 870, 894, 900]) await isolated(() => duration(join, n));
  const verify = async () => {
    for (const [user, id] of [
      [a, open.quote_id],
      [prev, oldRedo.quote_id],
    ])
      await refusal(() => submit(user, id), 'PRICE_CHANGED');
    await refusal(() => submit(a, expired.quote_id), 'QUOTE_EXPIRED');
    await refusal(() => submit(a, r.quote_id), 'QUOTE_USED');
    await refusal(() => submit(prev, r.quote_id), 'NOT_FOUND');
    await refusal(() => submit(a, open.quote_id, key), 'IDEMPOTENCY_CONFLICT');
  };
  await verify();
  await isolated(async () => {
    const initial = await baseQuote(a);
    await q(
      "update model_catalog set editor_render_rates=jsonb_set(editor_render_rates,'{flat_credits}',to_jsonb((editor_render_rates->>'flat_credits')::integer+1)) where id='editor-server-render'",
    );
    await q("update model_catalog set credits_5s=credits_5s-1 where id='latentsync'");
    await verify();
    const fresh = await baseQuote(a);
    ok(fresh);
    assert.equal(fresh.total_credits, sold.total_credits);
    await refusal(() => submit(a, initial.quote_id), 'PRICE_CHANGED');
    await q(
      "update jobs set created_at=now()-interval '3 minutes' where user_id=(select id from users where auth_id=$1)",
      [a[0]],
    );
    ok(await submit(a, fresh.quote_id));
    await refusal(() => submit(a, fresh.quote_id), 'QUOTE_USED');
  });
  await q("update model_catalog set credits_5s=credits_5s+1 where id in ('latentsync','veo-3.1-lite-kie')");
  await verify();
  await isolated(async () => {
    await q(
      "insert into runtime_switches(key,state,reason,updated_by) select 'generation','off','fixture',id from users where auth_id=$1",
      [a[0]],
    );
    const retry = await submit(a, r.quote_id, key);
    assert.deepEqual(retry, { ...sold, idempotent: true });
    await refusal(() => submit(a, open.quote_id), 'FEATURE_PAUSED');
  });
  await isolated(async () => {
    await q('update jobs set credits=credits+1 where id=$1', [prior.join_job_id]);
    await refusal(() => redo(prev, prior.request_id, [1, 2, 3, 4]), 'NOT_ENABLED');
  });
  const re = await redo(prev, prior.request_id, [1, 2, 3, 4]);
  ok(re);
  assert.equal(re.total_credits, prior.total_credits);
  assert.equal(await v('contract_version from music_video_quotes where id=$1', [re.quote_id]), 1);
  await q(
    "update jobs set created_at=now()-interval '3 minutes' where user_id=(select id from users where auth_id=$1)",
    [prev[0]],
  );
  ok(await submit(prev, re.quote_id));
  await q('set constraints all immediate;set constraints all deferred');
  await fails(() => q(down), /rollback refused/);
  assert.deepEqual(
    (await snapshot())[1].filter((x) => before[1].some((y) => y.id === x.id)),
    before[1],
  );
  console.log('legacy upgrade and rollback');
}
async function negative(a) {
  const b = await seed();
  const names = [
    'auth_id',
    'version_id',
    'song_duration_ms',
    'start_ms',
    'length_seconds',
    'aspect',
    'resolution',
    'look',
    'shot_prompts',
    'cuts_ms',
    'captions',
    'caption_style',
    'shot_model_id',
  ];
  const invoke = (n, override = {}) => {
    const base = [
      ...a,
      40000,
      0,
      30,
      '16:9',
      '720p',
      'look',
      JSON.stringify(Array(4).fill('shot')),
      null,
      null,
      null,
      'veo-3.1-lite-kie',
    ];
    const args = names
      .map((name, i) => [name, Object.hasOwn(override, name) ? override[name] : base[i]])
      .filter(
        (_, i) =>
          i < 6 ||
          (i === 6 && n !== 8) ||
          [7, 8].includes(i) ||
          (i >= 9 && i <= 11 && n >= 12) ||
          (i === 12 && [10, 13].includes(n)),
      );
    return v(
      'music_video_quote(' + args.map(([name], i) => 'p_' + name + '=>$' + (i + 1)).join(',') + ')',
      args.map((x) => x[1]),
    );
  };
  for (const role of ['anon', 'authenticated'])
    await fails(async () => {
      await q('set local role ' + role);
      await invoke(9);
    }, /permission denied/);
  await q('set local role service_role');
  await fails(() => v('private.mv716_models()'), /permission denied/);
  for (const n of [8, 9, 10, 12, 13]) {
    const answer = await invoke(n);
    ok(answer);
    await q('reset role');
    assert.equal(await v('contract_version from music_video_quotes where id=$1', [answer.quote_id]), 1);
    await q('set local role service_role');
  }
  await q('reset role');
  for (const shot_model_id of [null, '', 'missing', 'veo-3.1-kie'])
    await refusal(() => invoke(10, { shot_model_id }));
  for (const cuts_ms of [[], [1, 2, 3], [7000, null, 23000], [7000, 15000, 24000]])
    await refusal(() => invoke(13, { cuts_ms }));
  const caption = JSON.stringify([{ start_ms: 100, end_ms: 800, text: 'hello' }]);
  ok(await invoke(13, { cuts_ms: [7000, 15000, 23000], captions: caption, caption_style: 'bottom' }));
  for (const value of ['', ' ', 'a\t', 'b\u2028', 'a'.repeat(801)])
    await refusal(() => quote(a, 'magi-2', 5, 5, '16:9', '720p', [value]));
  await refusal(() => quote(a, 'kling-2.6-pro-kie', 5, 5, '16:9', '720p', ['trim ']));
  await refusal(() => quote(a, 'magi-2', 30, 8));
  for (const [n, valid] of [
    [795, true],
    [796, false],
  ])
    assert.equal(
      (await quote(a, 'wan-2.5-kie', 5, 5, '16:9', '720p', ['🙂'.repeat(397) + 'x'.repeat(n - 794)])).ok,
      valid,
    );
  await isolated(async () => {
    const song = await seed();
    const cutQuote = await v(
      "music_video_quote($1,$2,40000,0,30,'16:9','720p','look',$3,$4,null,null,'veo-3.1-lite-kie')",
      [...song, JSON.stringify(Array(4).fill('shot')), [7000, 15000, 23000]],
    );
    const joined = await store(await submit(song, cutQuote.quote_id));
    const { buildMusicVideoTimeline } = await import('../lib/musicVideoTimeline.js');
    assert.deepEqual(
      buildMusicVideoTimeline(joined, [8, 8, 8, 8]).document.timeline.video.map((x) => x.len),
      [210, 240, 240, 210],
    );
    assert.equal(buildMusicVideoTimeline(joined, [8, 8, 8, 4.8]).error, 'music_video_shots_too_short');
    await duration(joined, 900);
  });
  const r = await quote(a);
  ok(r);
  await refusal(() => submit(b, r.quote_id), 'NOT_FOUND');
  for (const edit of ['active=false', "provider_endpoint='crun:fixture'", 'credits_5s=credits_5s+1'])
    await isolated(async () => {
      await q('update model_catalog set ' + edit + " where id='magi-2'");
      await refusal(() => submit(a, r.quote_id), 'PRICE_CHANGED');
      if (edit !== 'credits_5s=credits_5s+1') await refusal(() => quote(a), 'NOT_ENABLED');
    });
  await isolated(async () => {
    await q('update credit_balances set balance=0');
    await refusal(() => submit(a, r.quote_id), 'INSUFFICIENT_BALANCE');
  });
  await isolated(async () => {
    await q('update assets set held_at=now()');
    await refusal(() => submit(a, r.quote_id));
  });
  await q(`create function pg_temp.inject() returns trigger language plpgsql as $$begin
 if new.ordinal=3 then raise exception 'fixture injection';end if;return new;end$$;
 create trigger inject before insert on music_video_shots for each row execute function pg_temp.inject()`);
  const pre = await snapshot();
  await fails(() => submit(a, r.quote_id), /fixture injection/);
  assert.deepEqual(await snapshot(), pre);
  console.log('permissions, named calls and atomic refusals');
}
async function dispatch(a) {
  for (const m of ['wan-2.5-kie', 'magi-2'])
    await isolated(async () => {
      const order = await submit(a, (await quote(a, m)).quote_id);
      ok(order);
      const market = m.startsWith('wan'),
        provider = market ? 'kie' : 'crun';
      const claim = () => v(market ? 'claim_music_video_kie_dispatch()' : 'claim_music_video_dispatch()');
      assert.equal(await v(market ? 'claim_music_video_dispatch()' : 'claim_music_video_kie_dispatch()'), null);
      await isolated(async () => {
        await q('update provider_spend_provider_policy set admission_open=false where provider=$1', [provider]);
        assert.equal((await claim()).held, true);
      });
      await isolated(async () => {
        const d = await claim();
        await q("update music_video_dispatch set started_at=now()-interval '30 minutes' where job_id=$1", [
          d.job_id,
        ]);
        ok(await v('recover_music_video_dispatch()'));
        assert.equal(await v('state from music_video_dispatch where job_id=$1', [d.job_id]), 'UNKNOWN');
        assert.notEqual((await claim())?.job_id, d.job_id);
      });
      await isolated(async () => {
        await q('delete from provider_spend_reservations where provider=$1', [provider]);
        assert.equal((await claim()).held, true);
      });
      for (const outcome of ['READY', 'DEFERRED', 'ACCEPTED', 'REJECTED', 'UNKNOWN'])
        await isolated(async () => {
          const d = await claim(),
            pid = randomUUID();
          const record = (token, result) =>
            v('record_music_video_dispatch($1,$2,$3,$4,$5,$6)', [
              d.job_id,
              token,
              result,
              result === 'ACCEPTED' ? pid : null,
              result === 'ACCEPTED' ? null : 'provider_submit_failed',
              result === 'DEFERRED' ? 30 : null,
            ]);
          assert.equal((await record(randomUUID(), outcome)).ok, false);
          ok(await record(d.attempt_token, outcome));
          ok(await record(d.attempt_token, outcome));
          ok(await v('recover_music_video_dispatch()'));
          if (outcome === 'UNKNOWN') {
            assert.equal(await v('kind from private.unknown_submit_jobs where job_id=$1', [d.job_id]), 'video');
            assert.equal(await v('private.settle_one_unknown_submit($1,1,10)', [d.job_id]), 'skipped');
            for (const decision of ['ACCEPTED', 'REJECTED'])
              await isolated(async () => {
                if (decision === 'REJECTED')
                  await q(
                    "update music_video_dispatch set resolved_at=now()-interval '11 minutes' where job_id=$1",
                    [d.job_id],
                  );
                ok(
                  await v('reconcile_music_video_dispatch_unknown($1,$2,$3,$4)', [
                    d.job_id,
                    d.attempt_token,
                    decision,
                    decision === 'ACCEPTED' ? pid : null,
                  ]),
                );
                assert.equal(
                  await v('state from jobs where id=$1', [d.job_id]),
                  decision === 'ACCEPTED' ? 'SUBMITTED' : 'REFUNDED',
                );
              });
            ok(await record(d.attempt_token, 'ACCEPTED'));
            ok(await v('recover_music_video_dispatch()'));
          }
          if (['ACCEPTED', 'UNKNOWN'].includes(outcome))
            assert.equal(await v('provider from jobs where id=$1', [d.job_id]), provider);
          if (outcome === 'REJECTED') assert.equal(await v('state from jobs where id=$1', [d.job_id]), 'REFUNDED');
        });
      console.log('dispatch', provider);
    });
}
// These checks commit only inside a uniquely named local clone.
async function races() {
  const temp = 'mv716_' + randomUUID().replaceAll('-', '');
  const admin = new Client({ database: 'mv716' });
  await admin.connect();
  await c.end();
  await admin.query('create database ' + temp + ' template test716');
  const other = new Client({ database: temp });
  c = new Client({ database: temp });
  try {
    await c.connect();
    await other.connect();
    await q("set statement_timeout='6s'");
    await other.query("set statement_timeout='6s'");
    const second = async (sql, args) => (await other.query('select ' + sql + ' as answer', args)).rows[0].answer;
    async function waitForLock(pending) {
      for (let n = 0; n < 200; n++) {
        if (await v('pg_backend_pid()=any(pg_blocking_pids($1))', [other.processID])) {
          await q('commit');
          return pending;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      await q('rollback');
      await pending;
      assert.fail('missing lock');
    }
    const a = await seed(),
      r = await quote(a),
      key = randomUUID();
    await q('begin');
    const order = await submit(a, r.quote_id, key);
    ok(order);
    const replay = await waitForLock(second('music_video_submit($1,$2,$3)', [a[0], r.quote_id, key]));
    assert.deepEqual(replay, { ...order, idempotent: true });
    const b = await seed(),
      wan = await submit(b, (await quote(b, 'wan-2.5-kie')).quote_id);
    ok(wan);
    await q('begin');
    const first = await v('claim_music_video_dispatch()');
    const kie = await second('claim_music_video_kie_dispatch()');
    assert.ok(order.shot_job_ids.includes(first.job_id) && wan.shot_job_ids.includes(kie.job_id));
    assert.notEqual((await second('claim_music_video_dispatch()')).job_id, first.job_id);
    await q('commit');
    const handle = randomUUID();
    ok(await v("record_music_video_dispatch($1,$2,'ACCEPTED',$3)", [kie.job_id, kie.attempt_token, handle]));
    ok(await v('recover_music_video_dispatch()'));
    await q('begin');
    const completion = "job_stored($1,'kie','fixture/kie.mp4','video/mp4',1000,repeat('a',64))";
    ok(await v(completion, [handle]));
    assert.equal((await waitForLock(second(completion, [handle]))).ok, false);
    assert.equal(await v('count(*)::int from assets where job_id=$1', [kie.job_id]), 1);
    for (const [user, item] of [
      [a, order],
      [b, wan],
    ])
      ok(await v('music_video_cancel($1,$2)', [user[0], item.request_id]));
    for (const deletion of [true, false]) {
      const u = await seed(),
        pending = await quote(u);
      await q('begin');
      if (deletion) {
        await q('select pg_advisory_xact_lock(261,hashtext(id::text)) from users where auth_id=$1', [u[0]]);
        await q('update users set deleted_at=now() where auth_id=$1', [u[0]]);
      } else await q("update model_catalog set credits_5s=credits_5s+1 where id='magi-2'");
      const result = await waitForLock(
        second('music_video_submit($1,$2,$3)', [u[0], pending.quote_id, randomUUID()]),
      );
      assert.equal(result.code, deletion ? 'NOT_FOUND' : 'PRICE_CHANGED');
    }
    const canceller = await seed(),
      cancelOrder = await submit(canceller, (await quote(canceller)).quote_id);
    const cj = await store(cancelOrder);
    const timeline = await import('../lib/musicVideoTimeline.js');
    const render = timeline.buildMusicVideoTimeline(
      cj,
      cj.shots.map(() => 5),
    );
    await q('begin');
    ok(await v('music_video_cancel($1,$2)', [canceller[0], cj.request_id]));
    assert.equal(
      (await waitForLock(second('music_video_start_join($1,$2,30)', [cj.join_job_id, render.document]))).ok,
      false,
    );
    assert.equal(await v('count(*)::int from ledger_entries where job_id=$1 and delta>0', [cj.join_job_id]), 1);
    for (const locked of [false, true]) {
      const u = await seed(),
        o = await submit(u, (await baseQuote(u)).quote_id);
      const j = await store(o);
      const { buildMusicVideoTimeline } = await import('../lib/musicVideoTimeline.js');
      const { document } = buildMusicVideoTimeline(j, [8, 8, 8, 8]);
      document.timeline.video.at(-1).len--;
      if (locked) {
        await other.query('begin');
        await other.query('select id from jobs where id=$1 for update', [o.join_job_id]);
      }
      await q('begin');
      const short = await v('music_video_start_join($1,$2,30)', [j.join_job_id, document]);
      assert.equal(short.code, 'JOIN_TOO_SHORT');
      if (locked) {
        await q('commit');
        assert.equal(await v('music_video_next_join()'), null);
        await other.query('commit');
      } else
        await waitForLock(
          second("music_video_fail_waiting_join($1,'music_video_shots_too_short')", [j.join_job_id]),
        );
      for (let k = 0; k < 2; k++) await v('music_video_settle_lip_sync()');
      assert.equal(
        await v('count(*)::int from ledger_entries where job_id=any($1) and delta>0', [
          [o.join_job_id, j.join_job_id],
        ]),
        2,
      );
    }
    console.log('concurrent submit, claims, deletion, pricing, shortfall and finish contention');
  } finally {
    await c.end();
    await other.end();
    await admin.query('drop database ' + temp);
    await admin.end();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => c.end());
