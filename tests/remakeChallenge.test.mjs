import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import * as lib from '../lib/remakeChallenge.js';
import { isUnknownStaticPage } from '../lib/unknownStaticPage.js';
import { publicProductInventory } from '../lib/productKnowledge.js';
import { remakeChallengeText } from '../lib/remakeChallengeText.js';
import { translator, tOr } from '../lib/i18n/translate.mjs';
import { rich } from '../lib/i18n/rich.js';
import { ENTITY } from '../app/legal/_lib/entity.js';

const SETTING = { handle: 'veyrnox.test', starts: '2027-01-05', ends: '2027-01-31' };
const env = (remakeChallenge) => ({ APP_RUNTIME_FLAGS: JSON.stringify({ remakeChallenge }) });
const challenge = lib.remakeChallenge(env(SETTING));

test('the challenge opens only when the account and both dates are valid', () => {
  assert.equal(challenge.handle, 'veyrnox.test');
  assert.equal(challenge.messageUrl, 'https://ig.me/m/veyrnox.test');
  const bad = [
    undefined, true, 'on', [], {},
    { ...SETTING, handle: undefined }, { ...SETTING, handle: '' }, { ...SETTING, handle: '@veyrnox' }, { ...SETTING, handle: 'a/b' },
    { ...SETTING, handle: 'a..b' }, { ...SETTING, handle: 'x'.repeat(31) }, { ...SETTING, starts: undefined }, { ...SETTING, ends: '2027-02-30' },
    { ...SETTING, ends: '31/01/2027' }, { ...SETTING, starts: '2027-02-01' },
  ];
  for (const value of bad) assert.equal(lib.remakeChallenge(env(value)), null, JSON.stringify(value));
  assert.equal(lib.remakeChallenge({}), null);
  assert.equal(lib.remakeChallenge({ APP_RUNTIME_FLAGS: '{' }), null);
});

test('an account of the sibling company is refused', () => {
  assert.equal(lib.remakeChallenge(env({ ...SETTING, handle: 'veyrnoxwallet' })), null);
});

test('both end days are included and each closing time belongs to the next phase', () => {
  const phase = (iso) => lib.remakeChallengePhase(challenge, Date.parse(iso));
  assert.equal(phase('2027-01-04T23:59:59.999Z'), 'upcoming');
  assert.equal(phase('2027-01-05T00:00:00.000Z'), 'open');
  assert.equal(phase('2027-01-31T23:59:59.999Z'), 'open');
  assert.equal(phase('2027-02-01T00:00:00.000Z'), 'claiming');
  assert.equal(phase('2027-02-14T23:59:59.999Z'), 'claiming');
  assert.equal(phase('2027-02-15T00:00:00.000Z'), 'over');
  assert.equal(lib.lastDay(challenge.closesAt), '31 January 2027');
  assert.equal(lib.lastDay(challenge.claimsCloseAt), '14 February 2027');
});

test('rewards rise with views', () => {
  for (const [i, step] of lib.VIEW_REWARDS.entries()) {
    if (i === 0) continue;
    assert.ok(step.views > lib.VIEW_REWARDS[i - 1].views && step.credits > lib.VIEW_REWARDS[i - 1].credits);
  }
});

test('without its setting the page is a real 404 and the help assistant does not know it', () => {
  const previous = process.env.APP_RUNTIME_FLAGS;
  const knows = (e) => publicProductInventory(e).some((entry) => entry.route === '/challenge/remake');
  try {
    delete process.env.APP_RUNTIME_FLAGS;
    for (const path of ['/challenge/remake', '/challenge/remake/', '/veyrnox/challenge/remake']) assert.equal(isUnknownStaticPage(path), true, path);
    process.env.APP_RUNTIME_FLAGS = env(SETTING).APP_RUNTIME_FLAGS;
    assert.equal(isUnknownStaticPage('/challenge/remake'), false);
  } finally {
    if (previous === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = previous;
  }
  assert.equal(knows({}), false);
  assert.equal(knows(env(SETTING)), true);
  const page = publicProductInventory(env(SETTING)).find((entry) => entry.route === '/challenge/remake');
  assert.match(page.title, /^Put yourself in the scene/);
  assert.ok(page.headings.includes('How to enter'));
});

function load(name) {
  const source = readFileSync(new URL(`../app/veyrnox/challenge/remake/${name}.js`, import.meta.url), 'utf8');
  const out = ts.transpileModule(source, { fileName: `${name}.js`, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const anchor = { __esModule: true, default: ({ element, ...props }) => React.createElement('a', props) };
  const mocks = {
    'react/jsx-runtime': jsx, 'next/link': anchor, '../../../../components/LegalLink': anchor, '../../../legal/_lib/entity': { ENTITY },
    '../../../../lib/remakeChallenge.js': lib, '../../../../lib/i18n/rich': { rich }, '../../../../lib/i18n/translate.mjs': { tOr }, '../../_components/CopyButton': { CopyButton: ({ label, value }) => React.createElement('button', { 'data-copy': value }, label) },
  };
  const mod = { exports: {} };
  new Function('require', 'exports', 'module', out)((id) => { assert.ok(mocks[id], `unexpected import ${id}`); return mocks[id]; }, mod.exports, mod);
  return mod.exports[name];
}
const render = (name, props) => renderToStaticMarkup(React.createElement(load(name), { challenge, t: translator('en'), say: remakeChallengeText(translator('en')), ...props }));

test('the main action follows the phase', () => {
  const expected = { upcoming: ['Pick a scene', 'Opens 5 January 2027'], open: ['Pick a scene', '31 January 2027'], claiming: ['Claim on Instagram', '14 February 2027'], over: ['See all templates', 'claims are closed'] };
  for (const [phase, texts] of Object.entries(expected)) {
    const html = render('ChallengeHero', { phase });
    for (const text of texts) assert.ok(html.includes(text), `${phase}: ${text}`);
  }
});

test('once entries close, the steps only say how to claim', () => {
  const claiming = render('ChallengeSteps', { phase: 'claiming' });
  assert.ok(claiming.includes('How to claim') && claiming.includes('Reel link:') && claiming.includes('https://ig.me/m/veyrnox.test'));
  for (const text of ['How to enter', 'Create your video', 'Post it as a public Reel', '#VeyrnoxRemake', '3. Claim']) assert.ok(!claiming.includes(text), text);
  const open = render('ChallengeSteps', { phase: 'open' });
  for (const text of ['How to enter', '1. Create your video', '2. Post it as a public Reel', '3. Claim on Instagram']) assert.ok(open.includes(text), text);
});

test('the site links to the challenge until claims close', () => {
  const at = (time) => lib.remakeChallengeListed(env(SETTING), time);
  assert.equal(at(challenge.opensAt - 1), true);
  assert.equal(at(challenge.claimsCloseAt - 1), true);
  assert.equal(at(challenge.claimsCloseAt), false);
  assert.equal(lib.remakeChallengeListed({}, challenge.opensAt), false);
});

test('the page shows every reward and its pictures exist', () => {
  const html = render('ChallengeHero', { phase: 'open' });
  for (const { views, credits } of lib.VIEW_REWARDS) {
    assert.ok(html.includes(views.toLocaleString('en-GB')));
    assert.ok(html.includes(credits.toLocaleString('en-GB')));
  }
  const pictures = [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(pictures.length, lib.VIEW_REWARDS.length);
  for (const src of pictures) assert.ok(existsSync(new URL(`../public${src}`, import.meta.url)), src);
});

test('claims go to Instagram and the rules carry the terms a promotion needs', () => {
  const steps = render('ChallengeSteps', { phase: 'open' });
  assert.ok(steps.includes('https://ig.me/m/veyrnox.test'));
  const [caption, claim] = [...steps.matchAll(/data-copy="([^"]*)"/g)].map((m) => m[1]);
  for (const part of [/@veyrnox\.test\b/, /#VeyrnoxRemake\b/, /#ad\b/]) assert.match(caption, part);
  for (const line of ['Reel link:', 'Email on my Veyrnox.ai account:', 'File name of my download']) assert.ok(claim.includes(line), line);
  assert.doesNotMatch(steps, /discord/i);
  const rules = render('ChallengeRules', {});
  for (const text of ['aged 18 or over', '14 February 2027', `up to ${lib.REELS_PER_PERSON} Reels`, 'not sponsored, endorsed or administered by', 'release Instagram and Meta', ENTITY.office]) assert.ok(rules.includes(text), text);
});
