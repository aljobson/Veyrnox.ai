// The sign-in box looks like the phone app's: the mark and Vey on top, Apple first, one button shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { readFileSync } from 'node:fs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';

const FILE = 'components/AuthGate.jsx';
const en = CATALOGS.en;

function draw({ mode = 'sign_in', locale = 'en' } = {}) {
  const previous = process.env.NEXT_PUBLIC_AUTH_PROVIDERS;
  process.env.NEXT_PUBLIC_AUTH_PROVIDERS = 'apple,google';
  try {
    const f = fixture(locale, '/pricing', { states: { [FILE]: [true, mode] } });
    return f.render(React.createElement(f.load(FILE).default));
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_AUTH_PROVIDERS; else process.env.NEXT_PUBLIC_AUTH_PROVIDERS = previous;
  }
}
const buttons = (html) => [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)]
  .map(([, attributes, body]) => ({ attributes, text: body.split(/<[^>]*>/).join('').trim() }));

test('the ways in come in the phone app order: Apple, Google, passkey, then email', () => {
  const names = buttons(draw()).map((b) => b.text);
  const ways = ['authGate.continueWithApple', 'authGate.continueWithGoogle', 'authGate.signInWithAPasskey', 'authGate.signInWithPhonePasskey', 'oauth.signIn'].map((key) => en[key]);
  assert.deepEqual(names.filter((name) => ways.includes(name)), ways);
});

test('every way in is one shape and at least 44 px tall', () => {
  const html = buttons(draw());
  for (const key of ['authGate.continueWithApple', 'authGate.continueWithGoogle', 'authGate.signInWithAPasskey', 'authGate.signInWithPhonePasskey', 'oauth.signIn']) {
    const button = html.find((b) => b.text === en[key]);
    assert.match(button.attributes, /\brounded-full\b/, key);
    assert.match(button.attributes, /\bmin-h-11\b/, key);
  }
});

test('the box opens with the mark and Vey, and neither is read out', () => {
  for (const mode of ['sign_in', 'sign_up', 'magic', 'phone']) {
    const html = draw({ mode });
    const top = html.slice(0, html.indexOf('<h2'));
    assert.match(top, /<svg viewBox="0 0 120 120"[^>]*aria-hidden="true"/, `${mode}: the mark`);
    assert.match(top, /<span aria-hidden="true" data-auth-vey/, `${mode}: Vey`);
  }
});

test('close draws the shared icon and keeps its name', () => {
  const close = buttons(draw()).find((b) => b.attributes.includes(`aria-label="${en['authGate.close']}"`));
  assert.equal(close.text, '');
  assert.match(close.attributes, /\bh-11 w-11\b/);
});

test('Vey loads with the box, not with every page', () => {
  const header = readFileSync(new URL('../components/AuthGateHeader.jsx', import.meta.url), 'utf8');
  assert.match(header, /dynamic\(\(\) => import\(/);
  assert.doesNotMatch(header, /^import .*VeyCharacter/m);
});
