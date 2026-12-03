import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The simple-mode quote RPC returns null for the style controls. The phone app reads "a number or nothing" and failed
// Review price with bad_response when it was sent a null, so the route leaves a null out of the body.
const route = readFileSync(new URL('../app/api/v1/music/generation-quotes/route.js', import.meta.url), 'utf8');

test('the quote body leaves out style controls the RPC returned as null', () => {
  for (const key of ['style_weight', 'weirdness', 'variety', 'exclude_styles_applied_chars']) {
    assert.match(route, new RegExp(`result\\.${key} != null`), `${key} is sent only when it has a value`);
    assert.doesNotMatch(route, new RegExp(`result\\.${key} !== undefined`), `${key} no longer passes a null through`);
  }
});
