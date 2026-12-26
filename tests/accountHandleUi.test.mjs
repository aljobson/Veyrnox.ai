import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import * as accountHandle from '../lib/accountHandle.js';
import { translator, ENGLISH } from '../lib/i18n/translate.mjs';
import accountCopy from '../lib/i18n/messages/app/en/account.mjs';

const require = createRequire(import.meta.url);
const t = translator('en', { ...ENGLISH, ...accountCopy });
const i18n = { useI18n: () => ({ t, locale: 'en', href: path => path }) };

function load(relative, imports = {}) {
  const code = ts.transpileModule(readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => {
    if (imports[id]) return imports[id];
    if (id === 'react' || id === 'react/jsx-runtime') return require(id);
    throw new Error(`unexpected import ${id}`);
  }, loaded, loaded.exports);
  return loaded.exports;
}

const EMPTY = { consented: false, profile_handle: null };
const snapshot = (patch = {}, surfaces = {}) => ({
  state: 'active', handle: 'river_fox', ...patch,
  surfaces: { cinema: EMPTY, music_creator: EMPTY, music_collaboration: EMPTY, ...surfaces },
});
const failure = (code, status) => Object.assign(new Error(code), { code, status });

// Runs the real hooks against a scripted API, without a browser.
function hookHarness(answers) {
  const calls = [], slots = [];
  let cursor = 0, effects = [];
  const memo = (make, deps) => {
    const index = cursor++, old = slots[index];
    if (!old || deps.some((value, at) => !Object.is(value, old.deps[at]))) slots[index] = { deps, value: make() };
    return slots[index].value;
  };
  const react = {
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: initial };
      return [slots[index].value, next => { slots[index].value = typeof next === 'function' ? next(slots[index].value) : next; }];
    },
    useRef: value => memo(() => ({ current: value }), []),
    useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: (effect, deps) => memo(() => { effects.push(effect); }, deps),
  };
  const gatewayFetch = async (path, init = {}) => {
    const call = `${init.method || 'GET'} ${path}`;
    calls.push({ call, body: init.body ? JSON.parse(init.body) : undefined, promptOnAuth: init.promptOnAuth });
    const answer = answers[call]?.shift();
    if (answer === undefined) throw new Error(`unscripted ${call}`);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const hooks = load('app/veyrnox/_lib/useAccountHandle.js', {
    react, './gateway': { gatewayFetch }, '../../../lib/accountHandle.js': accountHandle,
  });
  const render = () => { cursor = 0; const value = hooks.useHandleForm('music_creator'); for (const effect of effects.splice(0)) effect(); return value; };
  return {
    calls, render,
    async start() {
      const previous = globalThis.window; const timers = [];
      globalThis.window = { setTimeout: fn => { timers.push(fn); return 1; }, clearTimeout() {} };
      render(); for (const timer of timers) await timer();
      globalThis.window = previous;
      return render();
    },
    writes: () => calls.filter(({ call }) => !call.startsWith('GET')),
  };
}

const GET = 'GET /account/handle', CLAIM = 'POST /account/handle';
const GRANT = 'POST /account/handle/consent', REVOKE = 'DELETE /account/handle/consent';
const granted = { surface: 'music_creator', handle: 'river_fox', consented_at: '2026-12-19T00:00:00Z' };

test('while handles are not open, or cannot be read, the form submits the typed handle as before', async () => {
  for (const answer of [accountHandle.notOpenHandleState(), snapshot({ state: 'paused' }), failure('network_error')]) {
    const h = hookHarness({ [GET]: [answer] });
    const form = await h.start();
    assert.equal(form.mode, 'typed');
    assert.equal(h.calls[0].promptOnAuth, false, 'a background read never opens sign-in');
    const sent = [];
    await form.submit(async handle => { sent.push(handle); });
    assert.deepEqual(sent, [null]);
    assert.deepEqual(h.writes(), []);
    assert.equal(h.render().asking, false);
  }
});

test('consent is asked first, cancel sends nothing, and allowing grants then publishes once', async () => {
  const h = hookHarness({ [GET]: [snapshot()], [GRANT]: [granted] });
  const order = [];
  const publish = async handle => { order.push(`publish ${handle}`); };
  let form = await h.start();
  await form.submit(publish);
  form = h.render();
  assert.equal(form.asking, true);
  assert.deepEqual([order, h.writes()], [[], []]);
  form.cancel(); form = h.render();
  assert.equal(form.asking, false);
  assert.deepEqual([order, h.writes()], [[], []]);
  await form.submit(publish);
  await h.render().allow();
  assert.deepEqual(h.writes().map(({ call, body }) => [call, body]), [[GRANT, { surface: 'music_creator', expected_handle: 'river_fox' }]]);
  assert.deepEqual(order, ['publish river_fox']);
  form = h.render();
  assert.deepEqual([form.asking, form.busy, form.notice], [false, false, null]);
  await form.submit(publish);
  assert.equal(h.writes().length, 1, 'permission is not asked for twice');
  assert.equal(order.length, 2);
});

test('two quick presses on Allow grant and publish once', async () => {
  const h = hookHarness({ [GET]: [snapshot()], [GRANT]: [granted] });
  let published = 0;
  await (await h.start()).submit(async () => { published += 1; });
  const form = h.render();
  await Promise.all([form.allow(), form.allow()]);
  assert.deepEqual([h.writes().length, published], [1, 1]);
});

test('a failed permission publishes nothing, is not repeated, and reloads the real state', async () => {
  for (const [error, key] of [
    [failure('handle_changed', 409), 'handle.error.changed'], [failure('handles_not_open', 409), 'handle.error.closed'],
    [failure('rate_limited', 429), 'handle.error.rate'], [failure('network_error'), 'handle.error.grant'],
    [failure('handle_unavailable', 503), 'handle.error.grant'],
  ]) {
    const h = hookHarness({ [GET]: [snapshot(), snapshot({ handle: 'river_fox_2' })], [GRANT]: [error] });
    let published = 0;
    await (await h.start()).submit(async () => { published += 1; });
    await h.render().allow();
    const form = h.render();
    assert.deepEqual([published, h.writes().length, form.handle], [0, 1, 'river_fox_2']);
    assert.deepEqual([form.notice, form.busy], [{ key, tone: 'error', canWithdraw: false }, false]);
  }
});

test('when publishing fails after permission, the person is told it is still on and can withdraw', async () => {
  for (const [error, key] of [
    [failure('handle_taken', 409), 'handle.after.refused'], [failure('rate_limited', 429), 'handle.after.refused'],
    [failure('temporarily_unavailable', 502), 'handle.after.uncertain'], [failure('network_error'), 'handle.after.uncertain'],
    [failure('account_changed', 409), 'handle.after.uncertain'],
  ]) {
    const h = hookHarness({ [GET]: [snapshot()], [GRANT]: [granted], [REVOKE]: [{ surface: 'music_creator', revoked_at: '2026-12-19T00:00:01Z' }] });
    await (await h.start()).submit(async () => error);
    await h.render().allow();
    let form = h.render();
    assert.deepEqual(form.notice, { key, tone: 'error', canWithdraw: true });
    await form.withdraw(); form = h.render();
    assert.deepEqual(h.writes().at(-1), { call: REVOKE, body: { surface: 'music_creator' }, promptOnAuth: undefined });
    assert.deepEqual(form.notice, { key: 'handle.withdrawn', tone: 'status', canWithdraw: false });
    assert.equal(form.needsConsent, true);
  }
});

test('a failed withdrawal says permission may still be on', async () => {
  const on = snapshot({}, { music_creator: { consented: true, profile_handle: null } });
  const h = hookHarness({ [GET]: [on, on], [REVOKE]: [failure('network_error')] });
  await (await h.start()).withdraw();
  assert.deepEqual(h.render().notice, { key: 'handle.withdrawFailed', tone: 'error', canWithdraw: true });
});

test('a handle refusal from the write reloads the state instead of claiming permission is on', async () => {
  const h = hookHarness({ [GET]: [snapshot({}, { music_creator: { consented: true, profile_handle: null } }), snapshot()] });
  await (await h.start()).submit(async () => failure('handle_consent_required', 409));
  const form = h.render();
  assert.deepEqual([form.notice, form.needsConsent], [null, true]);
});

test('an older profile handle is kept and never asks for permission', async () => {
  const h = hookHarness({ [GET]: [snapshot({}, { music_creator: { consented: false, profile_handle: 'old_name' } })] });
  const sent = [];
  const form = await h.start();
  await form.submit(async handle => { sent.push(handle); });
  assert.deepEqual([form.mode, sent, h.writes()], ['existing', ['old_name'], []]);
});

test('creating a handle sends an empty request and grants nothing', async () => {
  const h = hookHarness({ [GET]: [snapshot({ handle: null }), snapshot({ handle: null })], [CLAIM]: [failure('network_error'), snapshot()] });
  let form = await h.start();
  assert.equal(form.mode, 'create');
  let sent = 0;
  await form.submit(async () => { sent += 1; });
  assert.equal(sent, 0, 'nothing is submitted without a handle');
  await form.create(); form = h.render();
  assert.equal(form.notice.key, 'handle.error.create');
  await form.create(); form = h.render();
  assert.deepEqual([form.mode, form.handle, form.needsConsent, form.notice], ['assigned', 'river_fox', true, null]);
  assert.deepEqual(h.writes().map(({ call, body }) => [call, body]), [[CLAIM, {}], [CLAIM, {}]]);
});

const Modal = ({ children, onCancel: _c, initialFocusRef, ...props }) => {
  assert.ok(initialFocusRef, 'focus starts on Cancel');
  return React.createElement('dialog', props, children);
};
const dialog = load('app/veyrnox/_components/HandleConsentDialog.jsx', { './Modal': { Modal }, '../../../components/I18nProvider': i18n });
const handleField = load('app/veyrnox/_components/HandleField.jsx', { './HandleConsentDialog': dialog, '../../../components/I18nProvider': i18n });
const noop = () => {};
const form = patch => ({ surface: 'music_creator', mode: 'typed', handle: null, needsConsent: false, asking: false, busy: false, notice: null, submit: noop, allow: noop, cancel: noop, create: noop, withdraw: noop, ...patch });
const field = patch => renderToStaticMarkup(React.createElement(handleField.HandleField, { form: form(patch) }, React.createElement('input', { name: 'typed' })));

test('the consent dialog shows the exact handle, who sees it, and every plain warning, with nothing pre-ticked', () => {
  for (const surface of accountHandle.HANDLE_SURFACES) {
    const html = renderToStaticMarkup(React.createElement(dialog.HandleConsentDialog, { handle: 'river_fox', surface, onAllow: noop, onCancel: noop }));
    for (const text of ['@river_fox', t(`handle.place.${surface}`), t(`handle.who.${surface}`), t('handle.ask.name'), t('handle.ask.link'), t('handle.ask.withdraw')]) {
      assert.ok(html.includes(text.replaceAll('&', '&amp;')), text);
    }
    assert.doesNotMatch(html, /<input|checked/);
    assert.match(html, /aria-label="[^"]+"/);
  }
});

test('the handle field keeps the typed input unless handles are open', () => {
  assert.equal(field({}), '<input name="typed"/>');
  assert.match(field({ mode: 'create' }), /<button[^>]*>Create my handle<\/button>/);
  for (const mode of ['assigned', 'existing']) {
    const html = field({ mode, handle: 'river_fox' });
    assert.match(html, /@river_fox/);
    assert.doesNotMatch(html, /<input|<button/);
  }
});

test('the notice announces the outcome and offers withdrawal only when permission may be on', () => {
  const render = patch => renderToStaticMarkup(React.createElement(handleField.HandleNotice, { form: form(patch) }));
  assert.equal(render({}), '');
  const failed = render({ notice: { key: 'handle.after.refused', tone: 'error', canWithdraw: true } });
  assert.match(failed, /role="alert"/); assert.match(failed, /Withdraw permission/);
  const done = render({ notice: { key: 'handle.withdrawn', tone: 'status', canWithdraw: false } });
  assert.match(done, /role="status"/); assert.doesNotMatch(done, /<button/);
  assert.match(render({ asking: true, handle: 'river_fox' }), /<dialog/);
});

function panel(account) {
  const { AccountHandlePanel } = load('app/veyrnox/_components/AccountHandlePanel.jsx', {
    react: React, '../../../components/I18nProvider': i18n, '../../../lib/accountHandle.js': accountHandle,
    '../_lib/useAccountHandle': { useAccountHandle: () => ({ snapshot: null, error: '', ...account }) },
    './Icon': { IconTile: () => null },
  });
  return renderToStaticMarkup(React.createElement(AccountHandlePanel));
}

test('the account card appears only for an open or paused feature, or a temporary read failure', () => {
  assert.equal(panel({}), '');
  assert.equal(panel({ snapshot: accountHandle.notOpenHandleState() }), '');
  assert.equal(panel({ error: 'network_error' }), '');
  for (const error of ['handle_unavailable', 'rate_limited']) assert.match(panel({ error }), /role="alert".*Try again/);
});

test('the account card shows the handle, each place, an older handle, and withdrawal while paused', () => {
  assert.match(panel({ snapshot: snapshot({ handle: null }) }), /Create my handle/);
  const surfaces = { cinema: { consented: true, profile_handle: 'river_fox' }, music_creator: { consented: false, profile_handle: 'old_name' } };
  const open = panel({ snapshot: snapshot({}, surfaces) });
  assert.match(open, /@river_fox/); assert.match(open, /@old_name/);
  assert.equal(open.match(/<button/g).length, 1, 'only the place with permission can withdraw');
  const paused = panel({ snapshot: snapshot({ state: 'paused' }, surfaces) });
  assert.match(paused, /paused/); assert.match(paused, /Withdraw permission/);
  assert.doesNotMatch(panel({ snapshot: snapshot({ state: 'paused', handle: null }) }), /Create my handle/);
});

test('every refusal code the routes can return has its own message', () => {
  const { handleRefusalKey } = load('app/veyrnox/_lib/useAccountHandle.js', { './gateway': {}, '../../../lib/accountHandle.js': accountHandle });
  const keys = ['handle_consent_required', 'handle_not_assigned', 'handle_unavailable_for_use', 'handles_not_open'].map(handleRefusalKey);
  assert.equal(new Set(keys).size, 4);
  for (const key of keys) assert.notEqual(t(key), key);
  assert.equal(handleRefusalKey('handle_taken'), undefined);
  assert.equal(handleRefusalKey(undefined), undefined);
});

test('all three forms use the shared handle steps, and Escape closes only the consent dialog', () => {
  const read = path => readFileSync(new URL(`../app/veyrnox/${path}`, import.meta.url), 'utf8');
  for (const [path, surface] of [['_components/music/MusicPublicationDialog.jsx', 'music_creator'], ['_components/music/MusicCollaborationProfile.jsx', 'music_collaboration'], ['social-cinema/CinemaProfileForm.jsx', 'cinema']]) {
    const source = read(path);
    assert.match(source, new RegExp(`useHandleForm\\('${surface}'\\)`));
    assert.match(source, /<HandleField /); assert.match(source, /<HandleNotice /); assert.match(source, /handleRefusalKey\(/);
  }
  assert.match(read('_components/music/MusicPublicationDialog.jsx'), /if \(document\.querySelector\('dialog\[open\]'\)\) return;/);
  assert.match(read('app/account/page.js'), /<AccountHandlePanel \/>/);
});
