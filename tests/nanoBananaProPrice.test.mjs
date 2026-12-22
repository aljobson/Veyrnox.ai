// L-6 (UAT 22 Dec), Security info I-2: the Nano Banana Pro fallback price and its template are 12 credits.
// The server quote stays authoritative; these are what the page shows before the live catalog loads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';
import { CREATE_TEMPLATES, createTemplateById } from '../app/veyrnox/_lib/createTemplates.js';

test('Nano Banana Pro is 12 credits in the fallback catalog and on its template', () => {
  const model = MODELS.find((m) => m.id === 'nano-banana-pro-grsai');
  assert.ok(model, 'nano-banana-pro-grsai is in the fallback catalog');
  assert.equal(model.credits, 12);
  assert.equal(createTemplateById('pastel-corridor')?.credits, 12);
  const onPro = CREATE_TEMPLATES.filter((tpl) => tpl.model === 'nano-banana-pro-grsai');
  assert.ok(onPro.length > 0);
  for (const tpl of onPro) assert.equal(tpl.credits, 12, tpl.id);
});
