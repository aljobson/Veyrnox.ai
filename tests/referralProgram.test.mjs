import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import * as lib from '../lib/referralProgram.js';
import { isUnknownStaticPage } from '../lib/unknownStaticPage.js';
import { publicProductInventory } from '../lib/productKnowledge.js';
import { referralProgramText } from '../lib/referralProgramText.js';
import { translator } from '../lib/i18n/translate.mjs';
import { rich } from '../lib/i18n/rich.js';

const ON = { REFERRALS_ENABLED: 'true', APP_RUNTIME_FLAGS: '{"referralProgram":true}' };
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the page opens only with both switches on', () => {
  assert.equal(lib.referralProgramOpen(ON), true);
  for (const env of [{}, { REFERRALS_ENABLED: 'true' }, { ...ON, REFERRALS_ENABLED: 'false' }, { ...ON, APP_RUNTIME_FLAGS: '{"referralProgram":"true"}' }, { ...ON, APP_RUNTIME_FLAGS: '{' }]) {
    assert.equal(lib.referralProgramOpen(env), false, JSON.stringify(env));
  }
});

test('the page is open in production and closed on staging', () => {
  const bindings = [...read('wrangler.jsonc').matchAll(/^\s*"APP_RUNTIME_FLAGS": ("(?:[^"\\]|\\.)*")/gm)].map(([, value]) => JSON.parse(value));
  assert.deepEqual(bindings.map((APP_RUNTIME_FLAGS) => lib.referralProgramOpen({ REFERRALS_ENABLED: 'true', APP_RUNTIME_FLAGS })), [true, false]);
});

test('while off, the page is a real 404 and the help assistant does not know it', () => {
  const saved = { ...process.env };
  const knows = (env) => publicProductInventory(env).some((entry) => entry.route === '/referral-program');
  try {
    delete process.env.APP_RUNTIME_FLAGS;
    for (const path of ['/referral-program', '/referral-program/', '/veyrnox/referral-program']) assert.equal(isUnknownStaticPage(path), true, path);
    Object.assign(process.env, ON);
    assert.equal(isUnknownStaticPage('/referral-program'), false);
  } finally {
    for (const key of Object.keys(ON)) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  }
  assert.equal(knows({}), false);
  assert.equal(knows(ON), true);
});

test('the page and the database state the same terms', () => {
  const sql = read('packages/db/schema/supabase/0751_referral_program_v2.sql');
  const { percent, months, holdDays, friends, monthlyCredits } = lib.REFERRAL_PROGRAM_TERMS;
  assert.ok(sql.includes(`percent       INTEGER     NOT NULL DEFAULT ${percent} `));
  assert.ok(sql.includes(`window_months INTEGER     NOT NULL DEFAULT ${months} `));
  assert.ok(sql.includes(`p.paid_at + interval '${holdDays} days'`));
  assert.ok(sql.includes(`+ p_credits <= ${monthlyCredits}`) && sql.includes(`count(DISTINCT x.referee_user_id) < ${friends} `));
  assert.deepEqual([1050, 2620, 6].map(lib.referralReward), [157, 393, 0]);
});

function load(name) {
  const source = read(`app/veyrnox/referral-program/${name}.js`);
  const out = ts.transpileModule(source, { fileName: `${name}.js`, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  const anchor = { __esModule: true, default: ({ element, ...props }) => React.createElement('a', props) };
  const mocks = { 'react/jsx-runtime': jsx, 'next/link': anchor, '../../../components/LegalLink': anchor, '../../../lib/referralProgram.js': lib, '../../../lib/i18n/rich': { rich } };
  const mod = { exports: {} };
  new Function('require', 'exports', 'module', out)((id) => { assert.ok(mocks[id], `unexpected import ${id}`); return mocks[id]; }, mod.exports, mod);
  return mod.exports[name];
}
const t = translator('en');
const render = (name) => renderToStaticMarkup(React.createElement(load(name), { t, say: referralProgramText(t) }));

test('the page shows worked examples, every rule and no unfilled slot', () => {
  const hero = render('ReferralHero');
  for (const text of ['href="/app/account#refer"', '393 credits', '24,000 credits', '3,600 credits', 'These are examples, not a promise']) assert.ok(hero.includes(text), text);
  const steps = render('ReferralSteps');
  assert.ok(steps.includes('We add your share 14 days after'));
  const terms = render('ReferralTerms');
  for (const text of ['Up to 20 friends and 13,400 credits a month', 'never paid out as money', 'refunded or disputed', 'href="/legal/terms"']) assert.ok(terms.includes(text), text);
  for (const html of [hero, steps, terms]) assert.doesNotMatch(html, /\{[a-zA-Z]+\}|referralProgram\./);
});
