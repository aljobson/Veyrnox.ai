import appEnglish from '../lib/i18n/messages/app/en.mjs';
import english from '../lib/i18n/messages/en.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('monthly launch deactivates weekly Credit plans while Cinema Pass and Publish keep their approved intervals', () => {
  const credits = read('packages/db/schema/supabase/0338_weekly_credit_subscriptions.sql');
  const monthlyOnly = read('packages/db/schema/supabase/0371_monthly_only_credit_subscriptions.sql');
  const cinema = read('packages/db/schema/supabase/0339_weekly_cinema_pass.sql');
  const publish = read('packages/db/schema/supabase/0340_weekly_social_publish_plan.sql');

  assert.match(credits, /'starter-weekly', 'week', 499, 60/);
  assert.match(credits, /'plus-weekly', 'week', 1499, 275/);
  assert.match(credits, /'ultra-weekly', 'week', 3299, 700/);
  assert.match(credits, /'billing_interval', p\.billing_interval/);
  assert.match(monthlyOnly, /'starter-weekly', 'plus-weekly', 'ultra-weekly'/);
  assert.match(monthlyOnly, /SET active = false/);
  assert.match(monthlyOnly, /billing_interval = 'week'[\s\S]*AND active/);
  assert.match(cinema, /price_usd_cents = 299/);
  assert.match(cinema, /active = true/);
  assert.match(publish, /'publish-weekly', 'Publish Plan', 'week', 499/);
});

test('Veyrnox.ai Publish offers an annual plan at exactly 30% off monthly', () => {
  const annual = read('packages/db/schema/supabase/0341_annual_social_publish_plan.sql');
  const publish = read('app/veyrnox/app/publish/plan/PublishPlanPanel.js');

  assert.match(annual, /'publish-annual', 'Publish Plan', 'year', 12600/);
  assert.equal(12600, 1500 * 12 * 0.7);
  assert.match(publish, /t\("app.publish.plan.save"\)/);
  assert.equal(appEnglish['app.publish.plan.save'], 'Save 30%');
  assert.match(publish, /t\('app.publish.plan.equivalent'/);
  assert.equal(appEnglish['app.publish.plan.equivalent'], '{price} per month equivalent');
});

test('Credit subscriptions disclose monthly-only billing while Cinema Pass and Publish retain interval-aware copy', () => {
  // The offer's words are in the English catalog (ADR-0107).
  const credits = read('app/veyrnox/_components/CreditSubscriptions.js') + read('lib/i18n/messages/en.mjs');
  const cinema = read('app/veyrnox/social-cinema/pass/PassPanel.js');
  const publish = read('app/veyrnox/app/publish/plan/PublishPlanPanel.js');

  assert.match(credits, /Credits every month/);
  assert.match(credits, /every \{intervalName\(plan\.billing_interval\)\}/);
  assert.match(cinema, /tOr\(t, `cinema.pass.\$\{p.billing_interval\}`, p.billing_interval\)/);
  for (const interval of ['week', 'month', 'year']) assert.equal(english[`cinema.pass.${interval}`], interval);
  assert.match(publish, /every \{intervalName\(selectedPlan\.billing_interval\)\}/);
  for (const source of [credits, cinema, publish]) assert.match(source, /cancel/i);
});

test('weekly store plans return on the App Store only and stay out of the website plan list', () => {
  const weekly = read('packages/db/schema/supabase/0776_weekly_store_plans.sql');
  const plans = [['lite', 399, 250, 1000, 1050], ['starter', 699, 460, 1900, 2000], ['plus', 1999, 1430, 5900, 6200]];
  for (const [family, price, credits, monthlyPrice, monthlyCredits] of plans) {
    assert.ok(weekly.includes(`('${family}-weekly', ${price}, ${credits})`), family);
    assert.ok(weekly.includes(`('ios', 'ai.veyrnox.generation.${family}.weekly', '${family}-weekly')`), family);
    assert.ok(credits * 1796 * 157 <= price * 350 * 1050, `${family} keeps the 50% store floor`);
    assert.ok(price * monthlyCredits > monthlyPrice * credits, `${family} weekly costs more per credit than monthly`);
  }
  assert.doesNotMatch(weekly, /\('android', 'ai\.veyrnox\.generation/);
  // Eight plans are active in production and the plan reader refuses more than ten.
  assert.match(weekly, /WHERE p\.active AND p\.billing_interval <> 'week'/);
  assert.match(weekly, /IF affected <> 3 THEN RAISE EXCEPTION/);
});
