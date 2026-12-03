import test from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDER_COST_PER_CREDIT, MARGIN_REFERENCE_PER_CREDIT, templateCostFloor } from '../lib/creditUnit.js';
import { creditsForFloor, marginAt, MARGIN_FLOOR } from '../scripts/lib/fal-price-check.mjs';
import { ledgerKind } from '../lib/ledgerKind.js';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
const { exportLedgerRow } = await import('../lib/privacyExport.js');

test('the rounded Kling supplier cost clears the owner price at the new floor', () => {
  assert.ok(0.4369 <= 135 * PROVIDER_COST_PER_CREDIT);
  assert.ok(0.4369 > 135 * 0.003236, 'the narrower proposed floor would refuse the owner price');
  assert.equal(MARGIN_REFERENCE_PER_CREDIT, 0.00649);
  assert.equal(templateCostFloor(null), 0.01796, 'code deployed before the migration retains the old guard');
  assert.equal(templateCostFloor(1.5), 0.003245);
});

test('both unit top-ups are adjustments in history and privacy exports', () => {
  for (const reason of ['grant:reprice#reprice-0637', 'grant:reprice-free#reprice-0637']) {
    assert.equal(ledgerKind(reason, 57), 'adjustment');
    assert.deepEqual(exportLedgerRow({ reason, delta: 57 }), { delta: 57, kind: 'adjustment' });
  }
});

test('the current watcher accepts the corrected 18-credit Suno price at its recorded cost', () => {
  assert.equal(creditsForFloor(0.0583), 18);
  assert.ok(marginAt(0.0583, 18) >= MARGIN_FLOOR);
  assert.ok(marginAt(0.0583, 17) < MARGIN_FLOOR);
});
