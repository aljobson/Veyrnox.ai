import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const page = readCreateSource();

test('an unknown ?model= says it was not found instead of silently opening another model', () => {
  assert.match(page, /if \(!preset && params\.get\('model'\)\) urlModel\.current = wanted;/);
  assert.match(page, /if \(modelId && modelId === urlModel\.current\) setMissingModel\(/);
  assert.match(page, /data-testid="create-model-not-found"[^>]*>\{t\('app\.create\.modelNotFound', \{ id: missingModel\.id, name: missingModel\.name \}\)\}/);
});

test('the not-found notice is translated with both placeholders', async () => {
  for (const locale of ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const text = (await appMessagesFor(locale))['app.create.modelNotFound'];
    assert.ok(text && text.includes('{id}') && text.includes('{name}'), locale);
  }
});

test('the prompt box follows the text direction, so Arabic starts on the right', () => {
  assert.match(readFileSync('app/veyrnox/_components/PromptBox.js', 'utf8'), /<textarea dir="auto" \{\.\.\.rest\}/);
});
