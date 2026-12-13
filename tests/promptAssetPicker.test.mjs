import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const picker = readFileSync(new URL('../app/veyrnox/_components/PromptAssetPicker.jsx', import.meta.url), 'utf8');

test('prompt attachments expose a persistent local-only ledger', () => {
  assert.match(picker, /Nothing uploaded/);
  assert.match(picker, /LOCAL · NOT UPLOADED/);
  assert.match(picker, /assets\.length \? `\$\{assets\.length\} local/);
  assert.match(picker, /aria-label="Attached assets"/);
});

test('prompt attachment errors stay inline without removing the existing rows', () => {
  assert.match(picker, /role="alert"/);
  assert.match(picker, /assets\.map\(\(asset\) =>/);
  assert.match(picker, /disabled=\{disabled\}/);
});
