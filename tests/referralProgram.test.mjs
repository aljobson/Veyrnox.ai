import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseJsonc } from '../scripts/check-migration-ledger.mjs';
import * as lib from '../lib/referralProgram.js';
import { isUnknownStaticPage } from '../lib/unknownStaticPage.js';
import { publicProductInventory } from '../lib/productKnowledge.js';
import { referralProgramText } from '../lib/referralProgramText.js';
import { translator } from '../lib/i18n/translate.mjs';
import { rich } from '../lib/i18n/rich.js';
import account from '../lib/i18n/messages/app/en/account.mjs';

const ON = { REFERRALS_ENABLED: 'true', APP_RUNTIME_FLAGS: '{"referralProgram":true}' };
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the page opens only with both switches on', () => {
  assert.equal(lib.referralProgramOpen(ON), true);
  for (const env of [{}, { REFERRALS_ENABLED: 'true' }, { ...ON, REFERRALS_ENABLED: 'false' }, { ...ON, APP_RUNTIME_FLAGS: '{"referralProgram":"true"}' }, { ...ON, APP_RUNTIME_FLAGS: '{' }]) {
    assert.equal(lib.referralProgramOpen(env), false, JSON.stringify(env));
  }
});

test('the page is open in production and closed on staging', () => {
  const config = parseJsonc(read('wrangler.jsonc'));
  assert.equal(lib.referralProgramOpen(config.vars), true);
  assert.equal(lib.referralProgramOpen({ ...config.env.staging.vars, REFERRALS_ENABLED: 'true' }), false);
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
  const climb = read('packages/db/schema/supabase/0782_referral_climb.sql');
  const { steps, months, holdDays, friends, monthlyCredits } = lib.REFERRAL_PROGRAM_TERMS;
  assert.deepEqual(JSON.parse(climb.match(/SET DEFAULT '(\[.*\])'::jsonb;/)[1]), steps);
  assert.ok(sql.includes(`window_months INTEGER     NOT NULL DEFAULT ${months} `));
  assert.ok(sql.includes(`p.paid_at + interval '${holdDays} days'`));
  assert.ok(sql.includes(`+ p_credits <= ${monthlyCredits}`) && sql.includes(`count(DISTINCT x.referee_user_id) < ${friends} `));
  assert.deepEqual([[1050, 15], [2620, 5], [6, 15]].map(([credits, percent]) => lib.referralReward(credits, percent)), [157, 131, 0]);
});

function load(name, folder = 'referral-program') {
  const source = read(`app/veyrnox/${folder}/${name}.js`);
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
  const { steps: climb } = lib.REFERRAL_PROGRAM_TERMS;
  const [first, last] = [climb[0], climb.at(-1)];
  const hero = render('ReferralHero');
  for (const text of [`Your share starts at ${first.percent}% and climbs to ${last.percent}%`, 'href="/app/account#refer"', '>5%<', '>10%<', '>15%<', 'From your first paying friend', 'From 3 paying friends', 'From 10 paying friends']) assert.ok(hero.includes(text), text);
  const examples = render('ReferralExamples');
  for (const text of ['131 credits', '262 credits', '393 credits', '1,200 credits', '2,400 credits', '3,600 credits', 'These are examples, not a promise']) assert.ok(examples.includes(text), text);
  const steps = render('ReferralSteps');
  assert.ok(steps.includes('We add your share 14 days after'));
  const terms = render('ReferralTerms');
  for (const text of ['Up to 20 friends and 13,400 credits a month', 'never paid out as money', 'refunded or disputed', 'href="/legal/terms"']) assert.ok(terms.includes(text), text);
  for (const html of [hero, examples, steps, terms]) {
    assert.doesNotMatch(html, /\{[a-zA-Z]+\}|referralProgram\./);
    assert.doesNotMatch(html, /\bflat\b|account shows/i);
  }
});

test('the account panel marks the step the reader is on', () => {
  const Climb = load('ReferralClimb', '_components');
  const program = { percent: 10, months: 12, steps: lib.REFERRAL_PROGRAM_TERMS.steps, paying: 4 };
  const words = (key, vars = {}) => account[key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);
  const html = renderToStaticMarkup(React.createElement(Climb, { program, t: words, number: String }));
  assert.equal(html.match(/aria-current="step"/g).length, 1);
  assert.match(html, /aria-current="step"[^>]*><bdi[^>]*>3\+<\/bdi><span[^>]*>10%</);
  assert.ok(html.includes('Your share now: 10%. Paying friends: 4.'));
  assert.doesNotMatch(html, /undefined/);
});
