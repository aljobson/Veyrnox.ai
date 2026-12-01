import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const route = await readFile(new URL('../app/api/v1/music/entitlements/route.js', import.meta.url), 'utf8');
const sql = await readFile(new URL('../packages/db/schema/supabase/0652_music_plan_passes.sql', import.meta.url), 'utf8');

test('a failed or unexpected pass read never unlocks the paid offer', () => {
  assert.match(route, /rpc\('music_plan_pass_active', \{ p_auth_id: authId \}, cfg\)\.catch\(\(error\) => \{[\s\S]*?return false;/);
  assert.match(route, /planPass: planPass === true,/);
});

test('the pass writes no credits, ledger row or subscription', () => {
  const code = sql.replace(/--.*$/gm, '');
  assert.doesNotMatch(code, /(INSERT INTO|UPDATE|DELETE FROM) public\.(credit_|ledger_|jobs)/);
  assert.match(code, /FORCE ROW LEVEL SECURITY/);
});

test('no route or Worker task can grant or revoke a pass', async () => {
  const { execFileSync } = await import('node:child_process');
  let files = '';
  try { files = execFileSync('git', ['grep', '-lE', '(grant|revoke)_music_plan_pass', '--', 'app', 'lib', 'worker.js', 'workers', 'packages/db/*.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (error) { assert.equal(error.status, 1); }
  assert.equal(files, '');
});
