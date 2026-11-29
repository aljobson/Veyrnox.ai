import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SIGNED_OUT_RETURN_PATH, signedOutModel, signedOutQuote, startSignUp, usesSignedOutCreate } from '../app/veyrnox/_lib/signedOutCreate.mjs';
import { FIRST_RUN_HANDOVER_STORAGE } from '../lib/firstRunHandover.js';

// ADR-0380 phase 2: a signed-out person sees Create and the price, and signs up at Generate.
const open = search => usesSignedOutCreate({ enabled: true, account: '', search });

test('only a signed-out visitor with the switch on gets the signed-out screen', () => {
  assert.equal(open(''), true);
  assert.equal(usesSignedOutCreate({ enabled: false, account: '', search: '' }), false);
  assert.equal(usesSignedOutCreate({ enabled: true, account: 'alice', search: '' }), false);
});

test('arrivals that carry more than words keep the full studio', () => {
  assert.equal(open('?model=wan&duration=10s&auth=sign_up&utm_source=x&ref=abc'), true);
  for (const key of ['preset', 'template', 'template_id', 'swap', 'recipe', 'continue', 'passport', 'oddlingPhoto', 'anything']) {
    assert.equal(open(`?${key}=1`), false, key);
  }
});

const models = [
  { id: 'cheap-image', name: 'A', kind: 'image', credits: 2 },
  { id: 'other-image', name: 'B', kind: 'image', credits: 6 },
  { id: 'clip', name: 'C', kind: 'video', credits: 20, durations: [5, 10] },
  { id: 'long-clip', name: 'D', kind: 'video', credits: 30, durations: [8] },
  { id: 'needs-photo', name: 'E', kind: 'image', credits: 1, media: { image: { required: true } } },
  { id: 'tune', name: 'F', kind: 'audio', credits: 3 },
  { id: 'closed', name: 'G', kind: 'image', credits: 1, gated: true },
];

test('the model is the cheapest prompt-only one of the kind, or the one the link names', () => {
  assert.equal(signedOutModel(models, { kind: 'image' }).id, 'cheap-image');
  assert.equal(signedOutModel(models, { kind: 'video' }).id, 'clip');
  assert.equal(signedOutModel(models, { kind: 'image', wanted: 'long-clip' }).id, 'long-clip');
  for (const wanted of ['needs-photo', 'tune', 'closed', 'missing']) assert.equal(signedOutModel(models, { kind: 'image', wanted }), null, wanted);
});

test('the price is the catalog price for the length Create will start on', () => {
  assert.deepEqual(signedOutQuote(models[0]), { credits: 2, seconds: null });
  assert.deepEqual(signedOutQuote(models[2]), { credits: 20, seconds: 5 });
  assert.deepEqual(signedOutQuote(models[3]), { credits: 60, seconds: 8 }); // clipCredits, as the signed-in button does
});

test('Generate stores the words, then asks for sign-up with an internal return path, and submits nothing', () => {
  const values = new Map();
  const storage = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
  const events = [];
  const stored = startSignUp({ kind: 'image', modelId: 'cheap-image', prompt: 'A red kite' }, { storage, dispatch: detail => events.push([values.size, detail]) });
  assert.equal(stored, true);
  assert.deepEqual(events, [[1, { mode: 'sign_up', returnTo: SIGNED_OUT_RETURN_PATH }]]);
  assert.equal(SIGNED_OUT_RETURN_PATH, '/app/create');
  assert.equal(JSON.parse(values.get(FIRST_RUN_HANDOVER_STORAGE)).prompt, 'A red kite');
});

test('blocked storage still offers sign-up and says the words were not kept', () => {
  const events = [];
  const blocked = { setItem() { throw Error(); } };
  assert.equal(startSignUp({ kind: 'image', modelId: 'cheap-image', prompt: 'A red kite' }, { storage: blocked, dispatch: d => events.push(d) }), false);
  assert.equal(events.length, 1);
});

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the screen calls no signed-in API, submits nothing and keeps the words out of analytics and URLs', () => {
  for (const path of ['app/veyrnox/_components/SignedOutCreate.js', 'app/veyrnox/_components/SignedOutCreateGate.js', 'app/veyrnox/_lib/signedOutCreate.mjs']) {
    assert.doesNotMatch(source(path), /gatewayFetch|\/api\/v1|\/generations|idempotency|console\.|router\.push|useRouter/, path);
  }
  assert.match(source('app/veyrnox/_components/SignedOutCreate.js'), /<textarea[^>]*ph-no-capture/s);
});

test('the Create layout wraps the page in the gate, inside the switch', () => {
  assert.match(source('app/veyrnox/app/create/layout.js'), /<FirstRunFlagProvider enabled=\{appRuntimeFlag\('firstRun'\)\}><SignedOutCreateGate>\{children\}<\/SignedOutCreateGate><\/FirstRunFlagProvider>/);
});

test('the new strings are in every language', async () => {
  const english = (await import('../lib/i18n/messages/app/en/create.mjs')).default;
  for (const locale of ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const messages = (await import(`../lib/i18n/messages/app/${locale}/create.mjs`)).default;
    for (const key of ['app.create.signedOut.next', 'app.create.signedOut.storageBlocked']) {
      assert.ok(messages[key] && messages[key] !== english[key], `${locale} ${key}`);
    }
  }
});
