import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const page = readCreateSource();

test('an unknown ?model= says it was not found instead of silently opening another model', () => {
  assert.match(page, /if \(!preset && params\.get\('model'\)\) \{ urlModel\.current = wanted; linkModel\.current = params\.get\('model'\); \}/);
  assert.match(page, /if \(modelId && modelId === urlModel\.current\) setMissingModel\(/);
  assert.match(page, /data-testid="create-model-not-found"[^>]*>\{t\('app\.create\.modelNotFound', \{ id: missingModel\.id, name: missingModel\.name \}\)\}/);
});

test('C-7: a restored draft that replaced an unlisted ?model= still gets the notice', () => {
  // The arrival records the link's model; a draft restored after it selects another one first.
  assert.match(page, /const shown = urlModel\.current && urlModel\.current !== modelId \? models\.find\(\(m\) => m\.id === modelId\) : null;/);
  assert.match(page, /if \(shown\) \{ setMissingModel\(\{ id: \(linkModel\.current \|\| urlModel\.current\)\.slice\(0, 64\), name: shown\.name, fallbackId: shown\.id \}\); urlModel\.current = ''; return; \}/);
  // A listed link model that has not reached state yet is still waited for, before this check.
  const wait = page.indexOf("if (urlModel.current && urlModel.current !== modelId && models.some((m) => m.id === urlModel.current)) return;");
  assert.ok(wait > 0 && wait < page.indexOf('const shown = urlModel.current'));
});

test('I-3: the notice names the id from the link, not the internal id it maps to', () => {
  // ?model=veo-3.1-a1 resolves to veo-3.1-kie through internalModelId; the person only knows the first.
  assert.match(page, /const linkModel = useRef\(''\);/);
  assert.match(page, /setMissingModel\(\{ id: \(linkModel\.current \|\| modelId\)\.slice\(0, 64\), name: first\.name/);
  assert.doesNotMatch(page, /setMissingModel\(\{ id: modelId\.slice/);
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
