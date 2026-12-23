import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ratingPromptUrl } from '../lib/appRating.js';
import { accountRated, markAccountRated } from '../app/veyrnox/_lib/appRated.js';
import { BUSY, createRatingAsk } from '../app/veyrnox/_lib/appRatingAsk.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const env = flags => ({ APP_RUNTIME_FLAGS: JSON.stringify(flags) });
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function asking(over = {}) {
  const timers = [], shown = [];
  const state = { owner: 'me', quiet: true, won: true, rated: false, ...over };
  const ask = createRatingAsk({
    owner: () => state.owner, quiet: () => state.quiet, won: async () => state.won, rated: async () => state.rated,
    show: owner => shown.push(owner), setTimer: run => { timers.push(run); return run; }, clearTimer: run => { const at = timers.indexOf(run); if (at > -1) timers.splice(at, 1); },
  });
  const tick = async (count = 1) => { for (let i = 0; i < count; i++) { const run = timers.shift(); run?.(); await settle(); } };
  return { ask, state, shown, timers, tick };
}

test('off by default, and hidden until the store page exists', () => {
  assert.equal(ratingPromptUrl({}), null);
  assert.equal(ratingPromptUrl(env({ appStoreId: '1234567890' })), null, 'the switch is off');
  assert.equal(ratingPromptUrl(env({ appRatingPrompt: true })), null, 'there is no store page');
  for (const id of ['', '0', 'TODO', '123', '12345678x', 1234567890]) assert.equal(ratingPromptUrl(env({ appRatingPrompt: true, appStoreId: id })), null, String(id));
  for (const on of ['true', 1]) assert.equal(ratingPromptUrl(env({ appRatingPrompt: on, appStoreId: '1234567890' })), null);
  assert.equal(ratingPromptUrl(env({ appRatingPrompt: true, appStoreId: '1234567890' })), 'https://apps.apple.com/app/id1234567890?action=write-review');
  assert.doesNotMatch(read('wrangler.jsonc'), /appRatingPrompt|appStoreId/, 'no deployed setting turns it on');
  assert.match(read('app/veyrnox/app/layout.js'), /\{rateUrl && <RatingRequest url=\{rateUrl\} \/>\}/);
});

test('every Win asks again until the person has rated', async () => {
  const { ask, state, shown, tick } = asking();
  for (let win = 1; win <= 3; win++) { ask.win(); await tick(3); assert.equal(shown.length, win); }
  state.rated = true;
  ask.win(); await tick(5);
  assert.equal(shown.length, 3);
});

test('it waits for the result card and the celebration to close', async () => {
  const { ask, state, shown, tick } = asking({ quiet: false });
  ask.win(); await tick(10);
  assert.equal(shown.length, 0);
  state.quiet = true;
  await tick(1); assert.equal(shown.length, 0, 'one quiet look is not enough');
  await tick(1); assert.equal(shown.length, 1);
});

test('no Win, no account or another account means no question', async () => {
  const none = asking({ won: false }); none.ask.win(); await none.tick(5); assert.equal(none.shown.length, 0);
  const out = asking({ owner: '' }); out.ask.win(); assert.equal(out.timers.length, 0);
  const changed = asking(); changed.ask.win(); await changed.tick(1); changed.state.owner = 'other'; await changed.tick(5); assert.equal(changed.shown.length, 0);
  const left = asking(); left.ask.win(); left.ask.stop(); assert.equal(left.timers.length, 0);
});

test('"rated" is read from and saved to the account, and a fault never nags', async () => {
  const user = metadata => async () => ({ id: 'a', user_metadata: metadata });
  assert.equal(await accountRated('a', user({})), false);
  assert.equal(await accountRated('a', user({ app_store_rated: true })), true);
  assert.equal(await accountRated('b', user({})), true, 'an answer about someone else');
  assert.equal(await accountRated('a', async () => { throw new Error('offline'); }), true);
  const calls = [];
  assert.equal(await markAccountRated('a', async (...call) => { calls.push(call); if (calls.length === 1) throw new Error('offline'); }, () => 'a'), true);
  assert.deepEqual(calls.at(-1), ['/auth/v1/user', { method: 'PUT', body: { data: { app_store_rated: true } } }]);
  assert.equal(calls.length, 2);
  assert.equal(await accountRated('a', user({})), true, 'this page does not ask again after the click');
  assert.equal(await markAccountRated('c', async () => assert.fail('must not save'), () => 'someone-else'), false);
  assert.doesNotMatch(read('app/veyrnox/_lib/appRated.js'), /localStorage|sessionStorage/);
});

test('the question is its own dialog, outside the win card and the celebrations', () => {
  for (const file of ['YourWinsCard.jsx', 'YourWinsCelebration.jsx', 'ReadyCelebration.jsx']) assert.doesNotMatch(read(`app/veyrnox/_components/${file}`), /AppRating|rate\.|apps\.apple/, file);
  const prompt = read('app/veyrnox/_components/AppRatingPrompt.jsx');
  assert.match(prompt, /<Modal /);
  assert.match(prompt, /!document\.querySelector\(BUSY\)/);
  for (const part of ['[data-ready-card]', 'dialog[open]', '[role="dialog"]']) assert.ok(BUSY.includes(part), part);
});

test('the words exist in all eleven languages', async () => {
  const keys = ['rate.title', 'rate.body', 'rate.store', 'rate.later'];
  const used = [...read('app/veyrnox/_components/AppRatingPrompt.jsx').matchAll(/\bt\('([^']+)'/g)].map(match => match[1]).sort();
  assert.deepEqual(used, [...keys].sort());
  for (const key of keys) assert.match(read('app/veyrnox/app/layout.js'), new RegExp(`'${key}'`), 'the prompt sits outside the app words, so the layout hands it each one');
  for (const key of keys) {
    const seen = new Set();
    for (const { code } of LOCALES) { const value = (await appMessagesFor(code))[key]; assert.ok(value, `${code} ${key}`); seen.add(value); }
    assert.equal(seen.size, 11, key);
  }
});
