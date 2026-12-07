import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { match, compile } = require('next/dist/compiled/path-to-regexp');

// QA 2026-12-06: /templates answered 404; the gallery lives at /presets.
test('/templates and /templates/<id> send people to the preset gallery, in every locale', async () => {
  const { default: config } = await import('../next.config.mjs');
  const rules = await config.redirects();
  for (const [from, to] of [['/templates', '/presets'], ['/templates/midnight-drive', '/presets/midnight-drive'], ['/fr/templates', '/fr/presets'], ['/fr/templates/x', '/fr/presets/x']]) {
    const rule = rules.find(r => match(r.source)(from));
    assert.ok(rule, from);
    assert.equal(compile(rule.destination)(match(rule.source)(from).params), to, from);
  }
});
