import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewCost } from '../lib/seedCostReview.mjs';

const P = (estimate) => ({ status: 'provisional', estimate });
const F = (cost, minimum) => ({ status: 'fixed', cost, minimum });
const out = (kind, cost, minimum, limit, fit) => ({ kind, cost, minimum, limit, fit });

test('provisional estimate within and over the cap', () => {
  assert.deepEqual(reviewCost(P(50), '100'), out('provisional', 50, null, '66.66666666', 'provisional'));
  assert.deepEqual(reviewCost(P(70), '100'), out('provisional', 70, null, '66.66666666', 'over'));
});

test('fixed cost within and over the cap', () => {
  assert.deepEqual(reviewCost(F(10, 15), '30'), out('fixed', 10, 15, '20', 'within'));
  assert.deepEqual(reviewCost(F(21, 32), '30'), out('fixed', 21, 32, '20', 'over'));
});

test('missing or invalid price gives unknown fit and null limit', () => {
  assert.deepEqual(reviewCost(F(10, 15)), out('fixed', 10, 15, null, 'unknown'));
  assert.deepEqual(reviewCost(P(5), undefined), out('provisional', 5, null, null, 'unknown'));
  for (const bad of ['0', '10000001', '1.5', '-3', '1e3', '', ' ', 'abc', 30, null, {}]) {
    assert.deepEqual(reviewCost(P(5), bad), out('provisional', 5, null, null, 'unknown'), String(bad));
  }
});

test('cap truncates to 8 decimals at roundoff boundaries', () => {
  assert.equal(reviewCost(P(0.66666666), '1').fit, 'provisional');
  assert.equal(reviewCost(P(0.66666667), '1').fit, 'over');
  assert.equal(reviewCost(F(66.66666666, 100), '100').fit, 'within');
  assert.equal(reviewCost(P(66.66666667), '100').fit, 'over');
  assert.equal(reviewCost(P(0.1 + 0.2), '1'), null);
  assert.equal(reviewCost(P(1), '3').limit, '2');
  assert.equal(reviewCost(P(1), '10000000').limit, '6666666.66666666');
});

test('fixed minimum must equal ceil(1.5 * cost)', () => {
  assert.equal(reviewCost(F(0.1 + 0.2, 1), '1'), null);
  assert.equal(reviewCost(F(1.1, 2), '9').fit, 'within');
  for (const [cost, minimum] of [[10, 14], [10, 16], [1.1, 1.65], [21, 31]]) {
    assert.equal(reviewCost(F(cost, minimum), '100'), null, `${cost}/${minimum}`);
  }
});

test('malformed or confused shapes return null', () => {
  const bad = [null, undefined, 'fixed', 42, [], {}, P(0), P(-1), P(NaN), P(Infinity), P('5'),
    F(NaN, 0), F(Infinity, Infinity), F('10', 15), F(10, '15'), F(10, 15.5),
    { status: 'provisional', cost: 5 }, { status: 'fixed', estimate: 5, minimum: 8 },
    { ...P(5), minimum: null }, { ...F(10, 15), note: 'x' }, { status: 'final', cost: 10, minimum: 15 },
    { estimate: 5 }, { status: 'Provisional', estimate: 5 }];
  for (const result of bad) assert.equal(reviewCost(result, '100'), null, JSON.stringify(result));
});
