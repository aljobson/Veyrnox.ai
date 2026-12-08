import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ledgerView } from '../app/veyrnox/_lib/music/video/view.mjs';

const receipt = [
  { kind: 'shot', ordinal: 1, type: 'debit', credits: 40 },
  { kind: 'join', type: 'debit', credits: 89 },
  { kind: 'shot', ordinal: 1, type: 'refund', credits: 67 },
  { kind: 'join', type: 'refund', credits: 62 },
];

test('a refunded video itemises charges and leaves one server total refund line', () => {
  const video = { receipt, refunded_credits: 129 };
  const ledger = ledgerView(video);
  assert.deepEqual(ledger.charges.map(line => line.type), ['debit', 'debit']);
  assert.deepEqual(ledger.charges.map(line => line.credits), [40, 89]);
  assert.equal(ledger.refunded, 129);
  assert.equal(ledger.charges.some(line => line.credits === 67 || line.credits === 62), false);
  const source = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoStatus.jsx', import.meta.url), 'utf8');
  assert.match(source, /ledgerView\(video\)/);
  assert.match(source, /ledger\.charges\.map/);
  assert.equal(source.match(/app\.music\.video\.ledger\.refunded/g)?.length, 1);
});

test('a video with no refunds has no refund total to render', () => {
  const video = { receipt: receipt.slice(0, 2), refunded_credits: 0 };
  const ledger = ledgerView(video);
  assert.equal(ledger.charges.length, 2);
  assert.equal(ledger.refunded, null);
});
