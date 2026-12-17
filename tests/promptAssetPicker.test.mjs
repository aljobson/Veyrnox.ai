import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STUDIO_THREEDOT_APP as messages } from '../lib/i18n/messages/app/studiothreedot.mjs';

const picker = readFileSync(new URL('../app/veyrnox/_components/PromptAssetPicker.jsx', import.meta.url), 'utf8');

test('prompt attachments expose a persistent local-only ledger', () => {
  assert.equal(messages['app.music.promptAssets.local'], 'Nothing uploaded · local · not uploaded');
  assert.equal(messages['app.music.promptAssets.attached'], 'Attached assets');
  assert.match(picker, /app\.music\.promptAssets\.local/);
  assert.match(picker, /app\.music\.promptAssets\.count/);
  assert.match(picker, /app\.music\.promptAssets\.attached/);
});

test('prompt attachment errors stay inline without removing the existing rows', () => {
  assert.match(picker, /role="alert"/);
  assert.match(picker, /assets\.map\(\(asset\) =>/);
  assert.match(picker, /disabled=\{disabled\}/);
});
