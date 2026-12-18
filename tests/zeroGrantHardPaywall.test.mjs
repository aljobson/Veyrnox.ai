import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('the database migration provisions accounts without minting free value', () => {
  const sql = read('../packages/db/schema/supabase/0659_zero_grant_hard_paywall.sql');
  assert.match(sql, /RETURN public\.provision_user\(p_auth_id, p_email\)/);
  assert.match(sql, /'granted', 0/);
  assert.match(sql, /CHECK \(grant_on_first_subscription = false\)/);
  assert.match(sql, /CHECK \(free_allowance_per_day IS NOT DISTINCT FROM 0\)/);
  assert.match(sql, /UPDATE public\.music_daily_allowance_policy\s+SET enabled = false/);
  assert.match(sql, /CHECK \(enabled = false\)/);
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

test('public and music preview surfaces never present a gifted balance', () => {
  const slip = read('../app/veyrnox/_components/PriceSlip.js');
  assert.doesNotMatch(slip, /freeCreditLine|slip\.freeAfter|slip\.freeCover/);
  const music = read('../app/veyrnox/_components/music/MusicCreateStudio.jsx');
  assert.doesNotMatch(music, /Preview balance|music-credits|Balance after this request|Not enough preview credits/);
  assert.match(music, /Paid preview/);
});

test('every public locale and legal bundle removes the 50-credit signup grant', () => {
  const locales = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
  const publicKeys = [
    'home.faq.3.a',
    'home.cta.note',
    'pricing.meta.description',
    'pricing.free',
    'guide.first-generation.s1.body',
    'guide.credits.s2.body',
  ];

  for (const locale of locales) {
    const catalog = read(`../lib/i18n/messages/${locale}.mjs`);
    for (const key of publicKeys) {
      const line = catalog.split('\n').find((candidate) => candidate.includes(`'${key}'`));
      assert.ok(line, `${locale} is missing ${key}`);
      assert.doesNotMatch(line, /50/, `${locale} still promises a 50-credit grant in ${key}`);
    }

    const terms = read(`../lib/i18n/messages/legal/${locale}/terms.mjs`);
    const refund = read(`../lib/i18n/messages/legal/${locale}/refund.mjs`);
    assert.doesNotMatch(terms, /"b009":\s*"[^"]*50/, `${locale} terms still promise signup credits`);
    assert.doesNotMatch(refund, /"b007":\s*"[^"]*50/, `${locale} refund policy still describes the old grant`);

    const mobileLegal = read(`../apps/mobile/src/lib/legal/generated/${locale}.ts`);
    assert.doesNotMatch(mobileLegal, /"b009":"[^"]*50/, `${locale} mobile terms still promise signup credits`);
    assert.doesNotMatch(mobileLegal, /"b007":"[^"]*50/, `${locale} mobile refund policy still describes the old grant`);
  }
});

test('web trial policy is bounded to 3 days behind SUBSCRIPTION_TRIAL_ENABLED and mobile requires verified store terms', () => {
  const trial = read('../lib/subscriptions/trial.js');
  assert.match(trial, /SUBSCRIPTION_TRIAL_DAYS = 3/);
  assert.match(trial, /SUBSCRIPTION_TRIAL_ENABLED === 'true'/);
  assert.match(read('../wrangler.jsonc'), /"SUBSCRIPTION_TRIAL_ENABLED": "false"/);
  const mobile = read('../apps/mobile/src/components/HardPaywallGate.tsx');
  assert.match(mobile, /subscriptionDays\(pkg.product\) === null/);
  assert.match(mobile, /chosen\?\.trialDays === 3/);
  assert.doesNotMatch(mobile, /buyTrial|trialTerms|checkTrialOrIntroductoryPriceEligibility/);
});
