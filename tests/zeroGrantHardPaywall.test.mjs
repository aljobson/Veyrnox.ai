import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the database migration provisions accounts without minting free value', () => {
  const sql = read('../packages/db/schema/supabase/0654_zero_grant_hard_paywall.sql');
  assert.match(sql, /RETURN public\.provision_user\(p_auth_id, p_email\)/);
  assert.match(sql, /'granted', 0/);
  assert.match(sql, /CHECK \(grant_on_first_subscription = false\)/);
  assert.match(sql, /CHECK \(free_allowance_per_day IS NOT DISTINCT FROM 0\)/);
  assert.match(sql, /'code', 'FEATURE_DISABLED'/);
  assert.match(sql, /'credits', 0/);
  assert.doesNotMatch(sql, /DELETE FROM public\.(credit_ledger|credit_balances)/);
});

test('the server allowance switch and compatibility endpoint are permanently off', () => {
  assert.match(read('../lib/freeJob.js'), /freeAllowanceOn = \(\) => false/);
  assert.match(read('../lib/checkin.js'), /checkinEnabled = \(\) => false/);
  const route = read('../app/api/v1/free-allowance/route.js');
  assert.match(route, /enabled: false, left: \{\}/);
  assert.doesNotMatch(route, /free_allowance_per_day|rpc\(/);
});

test('mobile authentication and the hard paywall contain no starter offer', () => {
  for (const file of ['../apps/mobile/src/app/sign-in.tsx', '../apps/mobile/src/app/email.tsx']) {
    const source = read(file);
    assert.doesNotMatch(source, /SignupOffer|SIGNUP_FREE_CREDITS|signIn\.offer/);
  }
  const gate = read('../apps/mobile/src/components/HardPaywallGate.tsx');
  assert.match(gate, /t\('credits\.hardPaywall\.paidBody'\)/);
  assert.doesNotMatch(gate, /credits\.hardPaywall\.bodyFree|HARD_PAYWALL_STARTER_CREDITS/);
  assert.doesNotMatch(read('../apps/mobile/src/app/(app)/_layout.tsx'), /CheckInModal/);
  assert.doesNotMatch(read('../apps/mobile/src/app/(app)/credits.tsx'), /CheckInEntry/);
  assert.doesNotMatch(read('../apps/mobile/src/app/(app)/(tabs)/index.tsx'), /CheckInEntry/);
});

test('daily reward surfaces are absent from the web shell and credits page', () => {
  assert.doesNotMatch(read('../app/veyrnox/app/template.js'), /CheckInHost/);
  assert.doesNotMatch(read('../app/veyrnox/app/credits/page.js'), /CheckInEntry/);
});

test('paid-only copy is explicit on web and mobile', () => {
  assert.match(read('../lib/i18n/messages/app/en/credits-hard-paywall.mjs'), /No free credits are added to new accounts/);
  assert.match(read('../apps/mobile/src/lib/i18n/messages/en/credits.ts'), /No free credits are added to new accounts/);
});
