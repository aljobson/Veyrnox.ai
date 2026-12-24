import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CRUN_CREDITS_PER_USD, SUPPLIER_CREDIT_MARKUP, PROVIDER_COST_PER_CREDIT } from '../lib/creditUnit.js';

const sql = readFileSync(new URL('../packages/db/schema/supabase/0735_voice_design_reprice.sql', import.meta.url), 'utf8');
const LISTED_CRUN_CREDITS = 52;

test('Voice Design price and cost follow from the listed Crun credits', () => {
  const [, credits, cost] = sql.match(/SET credits_5s = (\d+), provider_cost_per_unit = ([\d.]+)/);
  assert.equal(Number(credits), Math.ceil(LISTED_CRUN_CREDITS * SUPPLIER_CREDIT_MARKUP));
  assert.equal(cost, (LISTED_CRUN_CREDITS / CRUN_CREDITS_PER_USD).toFixed(4));
  assert.ok(Number(credits) * PROVIDER_COST_PER_CREDIT >= Number(cost));
  assert.match(sql, new RegExp(`SET cost_per_unit = ${cost.replace('.', '\\.')},`));
});

test('the old price does not cover the listed cost', () => {
  assert.ok(28 * PROVIDER_COST_PER_CREDIT < LISTED_CRUN_CREDITS / CRUN_CREDITS_PER_USD);
});
