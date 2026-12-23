// 0732 (ADR-0404): saved own-voice recordings. Runs against the full migration replay; every fixture is rolled back.
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const DATABASE_URL = process.env.DATABASE_URL;
const CONSENT = 'own-voice-2026-12-23';

describe('own voices', { skip: !DATABASE_URL && 'DATABASE_URL not set', concurrency: false }, () => {
  let client: pg.Client;
  const one = async (sql: string, params: unknown[] = []) => (await client.query(sql, params)).rows[0];
  const signUp = async () => {
    const auth = randomUUID();
    await client.query('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@test.veyrnox.ai`]);
    return { auth, id: (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id as string };
  };
  const reserve = async (auth: string, key = randomUUID() as string, over: { name?: string; size?: number; consent?: string } = {}) =>
    (await one('SELECT public.own_voice_reserve($1,$2,$3,$4,$5,$6,$7) r',
      [auth, randomUUID(), over.name ?? 'Me', 'audio/wav', over.size ?? 1000, over.consent ?? CONSENT, key])).r;
  const complete = async (auth: string, id: string, seconds: number | null = 12) =>
    (await one('SELECT public.own_voice_complete($1,$2,$3) r', [auth, id, seconds])).r;
  const remove = async (auth: string, id: string) => (await one('SELECT public.own_voice_remove($1,$2) r', [auth, id])).r;
  const read = async (auth: string, id: string | null = null) => (await one('SELECT public.own_voice_read($1,$2) r', [auth, id])).r.voices;
  const queued = async (key: string) => Number((await one('SELECT count(*) n FROM public.asset_reap_queue WHERE r2_key=$1', [key])).n);

  before(async () => {
    client = new pg.Client({ connectionString: DATABASE_URL });
    await client.connect();
    const ready = await one("SELECT to_regclass('public.own_voices') IS NOT NULL AS ready");
    if (ready.ready) return;

    // The general acceptance database only replays packages/db/schema. CI keeps
    // the complete Supabase replay in rebuild_check for tests like this one.
    await client.end();
    const replayUrl = new URL(DATABASE_URL!);
    replayUrl.pathname = '/rebuild_check';
    client = new pg.Client({ connectionString: replayUrl.toString() });
    await client.connect();
  });
  after(async () => { await client?.end(); });
  beforeEach(async () => { await client.query('BEGIN'); });
  afterEach(async () => { await client.query('ROLLBACK'); });

  it('queues a reserved file for deletion until the upload is completed', async () => {
    const { auth } = await signUp();
    const reserved = await reserve(auth);
    assert.equal(await queued(reserved.r2_key), 1);
    assert.deepEqual(await read(auth), [], 'a pending voice is not listed');
    assert.equal((await complete(auth, reserved.id)).ok, true);
    assert.equal(await queued(reserved.r2_key), 0);
    assert.equal((await read(auth))[0].consent_version, CONSENT);
  });

  it('replays each step without a second row', async () => {
    const { auth, id } = await signUp();
    const key = randomUUID();
    const first = await reserve(auth, key);
    const replay = await reserve(auth, key);
    assert.deepEqual([replay.id, replay.idempotent], [first.id, true]);
    assert.equal((await reserve(auth, key, { size: 1001 })).code, 'IDEMPOTENCY_CONFLICT');
    await complete(auth, first.id);
    assert.equal((await complete(auth, first.id)).idempotent, true);
    assert.equal((await reserve(auth, key)).status, 'ready');
    assert.equal((await remove(auth, first.id)).idempotent, false);
    assert.equal((await remove(auth, first.id)).idempotent, true);
    assert.equal((await reserve(auth, key)).code, 'VOICE_UPLOAD_EXPIRED');
    assert.equal(Number((await one('SELECT count(*) n FROM public.own_voices WHERE user_id=$1', [id])).n), 1);
  });

  it('refuses a save without the current confirmation', async () => {
    const { auth } = await signUp();
    assert.equal((await reserve(auth, randomUUID(), { consent: 'own-voice-2020-01-01' })).code, 'INVALID_INPUTS');
  });

  it("never shows, completes or removes another person's voice", async () => {
    const owner = await signUp(), other = await signUp();
    const voice = await reserve(owner.auth);
    assert.deepEqual(await read(other.auth, voice.id), []);
    assert.equal((await complete(other.auth, voice.id)).code, 'VOICE_NOT_FOUND');
    assert.equal((await remove(other.auth, voice.id)).code, 'VOICE_NOT_FOUND');
  });

  it('keeps three voices at most, and deleting one frees a place', async () => {
    const { auth } = await signUp();
    const first = await reserve(auth);
    await reserve(auth); await reserve(auth);
    assert.equal((await reserve(auth)).code, 'VOICE_LIMIT');
    await remove(auth, first.id);
    assert.equal((await reserve(auth)).ok, true);
  });

  it('discards a recording of the wrong length', async () => {
    const { auth } = await signUp();
    for (const seconds of [2.9, 60.1, null]) {
      const voice = await reserve(auth);
      assert.equal((await complete(auth, voice.id, seconds)).code, 'VOICE_DURATION_INVALID');
      assert.equal(await queued(voice.r2_key), 1);
    }
  });

  it('refuses a frozen account', async () => {
    const { auth, id } = await signUp();
    await client.query('UPDATE public.users SET frozen_at=now() WHERE id=$1', [id]);
    assert.equal((await reserve(auth)).code, 'ACCOUNT_FROZEN');
  });

  it('drops the name and queues the file when a voice or the account is deleted', async () => {
    const { auth, id } = await signUp();
    const kept = await reserve(auth), dropped = await reserve(auth);
    await complete(auth, kept.id); await complete(auth, dropped.id);
    await remove(auth, dropped.id);
    await client.query('UPDATE public.users SET deleted_at=now() WHERE id=$1', [id]);
    const rows = (await client.query('SELECT name,status FROM public.own_voices WHERE user_id=$1', [id])).rows;
    assert.deepEqual(rows, [{ name: 'deleted', status: 'deleted' }, { name: 'deleted', status: 'deleted' }]);
    assert.equal(await queued(kept.r2_key), 1);
    assert.equal(await queued(dropped.r2_key), 1);
  });

  it('gives browser roles nothing', async () => {
    for (const role of ['anon', 'authenticated']) {
      for (const sql of ['SELECT * FROM public.own_voices', "SELECT public.own_voice_read('x')"]) {
        await client.query('SAVEPOINT s');
        await client.query(`SET LOCAL ROLE ${role}`);
        await assert.rejects(client.query(sql), { code: '42501' });
        await client.query('ROLLBACK TO SAVEPOINT s');
      }
    }
  });

  it('ships off, at Crun 6 credits x 1.5, above the margin floor, and reapplies cleanly', async () => {
    const sql = await readFile(new URL('./schema/supabase/0732_own_voice_cloning_staged.sql', import.meta.url), 'utf8');
    await client.query(sql.replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, ''));
    const row = await one(`SELECT c.active, c.credits_5s, r.state,
        c.provider_cost_per_unit * 1000000 <= c.credits_5s * (private.credit_unit_constants()->>'floor_microusd')::numeric AS above_floor
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id=c.id WHERE c.id='qwen3-own-voice'`);
    assert.deepEqual(row, { active: false, credits_5s: 9, state: 'standby', above_floor: true });
  });
});
