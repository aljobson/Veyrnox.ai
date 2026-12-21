import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const route = await readFile(new URL('../app/api/v1/music/entitlements/route.js', import.meta.url), 'utf8');
const sql = (await Promise.all(['0652_music_plan_passes.sql', '0667_music_standing_plan_pass.sql']
  .map((name) => readFile(new URL(`../packages/db/schema/supabase/${name}`, import.meta.url), 'utf8')))).join('\n');

test('Music Pro needs no plan: entitlements read neither the pass nor the subscription', () => {
  assert.doesNotMatch(route, /music_plan_pass_active/);
  assert.doesNotMatch(route, /read_own_credit_subscription/);
  assert.doesNotMatch(route, /planPass/);
});

test('the pass writes no credits, ledger row or subscription', () => {
  const code = sql.replace(/--.*$/gm, '');
  assert.doesNotMatch(code, /(INSERT INTO|UPDATE|DELETE FROM) public\.(credit_|ledger_|jobs)/);
  assert.match(code, /FORCE ROW LEVEL SECURITY/);
});

test('no route or Worker task can grant or revoke a pass', async () => {
  const { execFileSync } = await import('node:child_process');
  let files = '';
  try { files = execFileSync('git', ['grep', '-lE', '(grant|revoke)_(standing_)?music_plan_pass', '--', 'app', 'lib', 'worker.js', 'workers', 'packages/db/*.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (error) { assert.equal(error.status, 1); }
  assert.equal(files, '');
});

test('music entitlements open Music Pro to every account, with or without a plan', async (t) => {
  const { GET } = await import('../app/api/v1/music/entitlements/route.js');
  const authId = '12345678-1234-4123-8123-123456789abc';
  const request = new Request('https://app.test/api/v1/music/entitlements', {
    headers: { 'x-veyrnox-auth-id': authId },
  });
  const env = process.env;
  t.after(() => { process.env = env; });
  process.env = {
    SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture',
    MUSIC_RUNTIME_FLAGS: JSON.stringify({ schema: true, generation: true, dispatch: true }),
  };
  let scenario;
  const planReads = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    switch (new URL(url).pathname) {
      case '/rest/v1/model_catalog': return Response.json([{
        id: 'ace-step-1.5', name: 'Veyrnox Music Pro', modality: 'text-to-audio',
        credits_5s: 18, gated_flag: false, provider: 'crun', provider_endpoint: 'crun:suno/music-generate',
      }]);
      case '/rest/v1/rpc/read_user_credits': return Response.json({ balance: 40 });
      case '/rest/v1/rpc/music_get_crun_availability':
        return Response.json({ ok: true, admission_open: scenario.admission ?? true, endpoint_open: true });
      case '/rest/v1/rpc/read_own_credit_subscription':
      case '/rest/v1/rpc/music_plan_pass_active':
        planReads.push(new URL(url).pathname);
        return Response.json(null);
      default: throw new Error('Unexpected request');
    }
  });

  async function check(input, expected) {
    scenario = input;
    const response = await GET(request);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(planReads.splice(0), []);
    assert.equal(body.models[0].id, 'ace-step-1.5');
    assert.equal(body.models[0].requires_paid_plan, false);
    assert.equal(body.models[0].available, expected);
    assert.equal(body.custom_drafts.generation_supported, expected);
    assert.equal(body.balance, 40);
    assert.equal(Object.hasOwn(body, 'subscription'), false);
  }

  await check({}, true);
  await check({ admission: false }, false);
});
