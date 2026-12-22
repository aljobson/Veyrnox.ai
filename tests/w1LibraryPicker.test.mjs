import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import { waitForStepUp } from '../app/lib/mfaStepUpWait.js';
import { fixture } from './helpers/publicSiteRender.mjs';

// UAT ISSUE-04: "From library" asked for every song and showed nothing until the last answer.
const job = (id, output_kind) => ({ job_id: id, state: 'succeeded', has_asset: true, held: false, ...(output_kind ? { output_kind } : {}) });
const settle = async () => { for (let n = 0; n < 60; n += 1) await Promise.resolve(); };
const asset = (id) => Promise.resolve({ mime_type: id.startsWith('song') ? 'audio/mpeg' : 'image/png', url: `https://files.test/${id}` });
const refuse = (status, code) => Promise.reject(Object.assign(new Error('refused'), { status, code }));
const cursor = (n) => ({ before: `2026-12-0${n}T00:00:00.000Z`, before_id: `00000000-0000-4000-8000-00000000000${n}` });
const never = () => new Promise(() => {});

function open(jobs, { assetFor = asset, actor = 'user', kind, mimeTypes, pages, session } = {}) {
  const calls = [], state = [], refs = [], effects = [], layout = [];
  let index = 0, refIndex = 0;
  const react = {
    ...React,
    useState: (value) => { const at = index++; if (!(at in state)) state[at] = typeof value === 'function' ? value() : value; return [state[at], (next) => { state[at] = typeof next === 'function' ? next(state[at]) : next; }]; },
    useRef: (value) => (refs[refIndex++] ??= { current: value }),
    useLayoutEffect: (effect) => layout.push(effect),
    useEffect: (effect) => effects.push(effect),
    useSyncExternalStore: () => actor,
  };
  const page = fixture('en', '/app/chat', { signedIn: true, moduleMocks: {
    react,
    '../_lib/gateway': { gatewayFetch: (path, init, _retried, _brand, noStepUpWait) => {
      calls.push(path);
      if (!path.startsWith('/jobs?')) return assetFor(path.split('/')[2], { init, noStepUpWait });
      const at = calls.filter((call) => call.startsWith('/jobs?')).length - 1;
      return pages ? pages(at) : Promise.resolve({ jobs, next: null });
    } },
    ...(session ? { '../../lib/mfaStepUpWait': { waitForStepUp: (options) => waitForStepUp({ ...session, ...options }) } } : {}),
    './Modal': { Modal: () => null }, './Icon': { Icon: () => null },
    '../../../components/I18nProvider.jsx': { useI18n: () => ({ t: (key) => key }) },
  } });
  const { LibraryPicker } = page.load('app/veyrnox/_components/LibraryPicker.js');
  const draw = () => { index = 0; refIndex = 0; layout.length = 0; LibraryPicker({ onPick() {}, onClose() {}, kind, mimeTypes }); layout.forEach((effect) => effect()); };
  draw();
  const close = effects.map((effect) => effect()).find(Boolean);
  return { calls, items: () => state[0]?.map((item) => item.id) ?? null, error: () => Boolean(state[2]), problem: () => state[2], skipped: () => state[5], loading: () => state[3], more: () => state[4], load: () => refs[0].current(), refs, draw, close };
}

test('a file known to be another type is never asked for; an unknown one still is', async () => {
  const jobs = [job('pic1', 'image'), job('song1', 'audio'), job('clip1', 'video'), job('old1'), job('pic2', 'image')];
  const picker = open(jobs);
  await settle();
  assert.deepEqual(picker.calls, ['/jobs?limit=48', '/jobs/pic1/asset', '/jobs/old1/asset', '/jobs/pic2/asset']);
  assert.deepEqual(picker.items(), ['pic1', 'old1', 'pic2']);
  const songs = open(jobs, { kind: 'audio' });
  await settle();
  assert.deepEqual(songs.items(), ['song1']);
});

test('a found picture shows at once, and a slow file gives Retry without losing it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let slow = true;
  const picker = open([job('pic1', 'image'), job('pic2', 'image'), job('pic3', 'image')], { assetFor: (id) => (id === 'pic2' && slow ? never() : asset(id)) });
  await settle();
  assert.deepEqual(picker.items(), ['pic1']);
  assert.equal(picker.loading(), true);
  t.mock.timers.tick(15_000);
  await settle();
  assert.equal(picker.error(), true);
  assert.equal(picker.loading(), false);
  assert.deepEqual(picker.items(), ['pic1']);
  slow = false;
  await picker.load();
  assert.equal(picker.error(), false);
  assert.deepEqual(picker.items(), ['pic1', 'pic3', 'pic2']);
  assert.equal(picker.more(), false);
});

test('one unreadable file is left out, and a library with no match ends as empty', async () => {
  const picker = open([job('gone', 'image'), job('pic1', 'image')], { assetFor: (id) => (id === 'gone' ? refuse(404) : asset(id)) });
  await settle();
  assert.deepEqual(picker.items(), ['pic1']);
  assert.equal(picker.error(), false);
  const none = open([job('song1', 'audio')]);
  await settle();
  assert.deepEqual(none.items(), []);
  assert.equal(none.loading(), false);
});

test('a lost session ends in the error, not in endless loading', async () => {
  const picker = open([job('pic1', 'image')], { actor: null });
  await settle();
  assert.deepEqual(picker.calls, []);
  assert.equal(picker.problem(), 'signIn');
  assert.equal(picker.loading(), false);
});

// PR #3216 second round: no file may vanish without a word, and no file may hold up the rest.
const pics = (...ids) => ids.map((id) => job(id, 'image'));
const assetsAsked = (picker) => picker.calls.filter((call) => call.endsWith('/asset')).map((call) => call.split('/')[2]);

for (const [name, fail] of [['too many requests', () => refuse(429, 'rate_limited')], ['no connection', () => refuse(undefined, 'network_error')]]) {
  test(`${name} after the first file keeps every other file for Retry, however often it happens`, async () => {
    let down = true;
    const picker = open(pics('pic1', 'pic2', 'pic3'), { assetFor: (id) => (id !== 'pic1' && down ? fail() : asset(id)) });
    await settle();
    for (let n = 0; n < 3; n += 1) {
      assert.deepEqual(picker.items(), ['pic1']);
      assert.equal(picker.problem(), 'files');
      assert.equal(picker.skipped(), false);
      await picker.load();
    }
    down = false;
    await picker.load();
    assert.equal(picker.error(), false);
    assert.deepEqual(picker.items(), ['pic1', 'pic2', 'pic3']);
  });
}

test('when every file request fails, the window never says the library is empty', async () => {
  for (const fail of [() => refuse(500), () => refuse(503, 'service_unavailable'), () => refuse(undefined, 'network_error')]) {
    const picker = open(pics('pic1', 'pic2'), { assetFor: fail });
    await settle();
    assert.equal(picker.error(), true);
    assert.equal(picker.items(), null);
  }
  const broken = open(pics('pic1', 'pic2'), { assetFor: () => refuse(502) });
  await settle();
  for (let n = 0; n < 4; n += 1) await broken.load();
  assert.deepEqual(assetsAsked(broken), ['pic1', 'pic2', 'pic1', 'pic2']);
  assert.equal(broken.error(), false);
  assert.equal(broken.skipped(), true);
});

for (const [name, fail] of [['never answers', never], ['always ends in a server error', () => refuse(500)]]) {
  test(`one file that ${name} is left out after its second failure, and the older page follows`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const pages = (at) => Promise.resolve(at === 0 ? { jobs: pics('pic1', 'bad'), next: cursor(1) } : { jobs: pics('old1'), next: null });
    const picker = open(null, { pages, assetFor: (id) => (id === 'bad' ? fail() : asset(id)) });
    await settle(); t.mock.timers.tick(15_000); await settle();
    assert.equal(picker.problem(), 'files');
    assert.deepEqual(picker.items(), ['pic1']);
    const again = picker.load();
    await settle(); t.mock.timers.tick(15_000); await again;
    assert.equal(picker.error(), false);
    assert.equal(picker.skipped(), true);
    assert.deepEqual(picker.items(), ['pic1', 'old1']);
    assert.equal(picker.more(), false);
  });
}

test('a file that is gone or not allowed stays quietly out', async () => {
  for (const status of [404, 403]) {
    const picker = open(pics('gone', 'pic1'), { assetFor: (id) => (id === 'gone' ? refuse(status, 'not_found') : asset(id)) });
    await settle();
    assert.deepEqual(picker.items(), ['pic1']);
    assert.equal(picker.error(), false);
    assert.equal(picker.skipped(), false);
  }
});

test('a sign-in lost while files load asks the person to sign in and drops nothing', async () => {
  const signedOutNow = { getAal: () => 'aal1', getStoredUserId: () => null };
  for (const refused of [() => refuse(401, 'unauthenticated'), () => refuse(403, 'mfa_required')]) {
    const picker = open(pics('pic1', 'pic2'), { assetFor: (id) => (id === 'pic2' ? refused() : asset(id)), session: signedOutNow });
    await settle();
    assert.equal(picker.problem(), 'signIn');
    assert.deepEqual(picker.items(), ['pic1']);
  }
});

// A two-step prompt that stays open, as the real request helper meets it.
function prompt() {
  const listeners = new Set();
  const who = { aal: 'aal1', user: 'user' };
  const session = { getAal: () => who.aal, getStoredUserId: () => who.user, onSessionChange: (tell) => { listeners.add(tell); return () => listeners.delete(tell); } };
  const change = (next) => { Object.assign(who, next); for (const tell of [...listeners]) tell(); };
  // Without the last argument the helper waits inside the request, so it does not answer.
  const guarded = (answer) => (id, { noStepUpWait }) => (who.aal === 'aal2' ? answer(id) : noStepUpWait ? refuse(403, 'mfa_required') : never());
  return { session, change, guarded, listeners };
}

test('the time in an open two-step prompt does not count against the file', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const step = prompt();
  const picker = open(pics('pic1', 'pic2'), { assetFor: step.guarded(asset), session: step.session });
  await settle(); t.mock.timers.tick(60_000); await settle();
  assert.equal(picker.error(), false);
  assert.equal(picker.loading(), true);
  step.change({ aal: 'aal2' });
  await settle();
  assert.equal(picker.error(), false);
  assert.equal(picker.skipped(), false);
  assert.deepEqual(picker.items(), ['pic1', 'pic2']);
});

test('a two-step prompt that is cancelled or runs out asks to sign in and keeps every file', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const end of [(step) => step.change({ user: null }), () => t.mock.timers.tick(120_000)]) {
    const step = prompt();
    const picker = open(pics('pic1', 'pic2'), { assetFor: step.guarded(asset), session: step.session });
    for (let n = 0; n < 2; n += 1) {
      await settle(); end(step); await settle();
      assert.equal(picker.problem(), 'signIn');
      assert.equal(picker.skipped(), false);
      step.change({ user: 'user' });
      if (n === 0) picker.load();
    }
    step.change({ aal: 'aal2' });
    await picker.load();
    assert.equal(picker.error(), false);
    assert.deepEqual(picker.items(), ['pic1', 'pic2']);
  }
});

test('after the two-step code a file still has 15 seconds, and closing the window stops the wait', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const step = prompt();
  const picker = open(pics('pic1'), { assetFor: step.guarded(never), session: step.session });
  await settle(); t.mock.timers.tick(60_000); await settle();
  step.change({ aal: 'aal2' });
  await settle(); t.mock.timers.tick(14_999); await settle();
  assert.equal(picker.error(), false);
  t.mock.timers.tick(1); await settle();
  assert.equal(picker.problem(), 'files');
  const other = prompt();
  const closing = open(pics('pic1'), { assetFor: other.guarded(asset), session: other.session });
  await settle();
  assert.equal(other.listeners.size, 1);
  closing.close();
  assert.equal(other.listeners.size, 0);
});

test('a file stored without a usable type is always left out with the note, unless it is known to be another kind', async (t) => {
  const asked = t.mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 503 }));
  for (const mime_type of ['application/octet-stream', '', undefined, null]) {
    const assetFor = () => Promise.resolve({ mime_type, url: 'https://files.test/x' });
    for (const [model_id, options, note] of [
      ['nano-banana-pro-grsai', {}, true],
      ['nano-banana-pro-grsai', { mimeTypes: ['image/png'] }, true],
      ['not-in-any-list', {}, true],
      ['nano-banana-pro-grsai', { kind: 'video' }, false],
    ]) {
      const picker = open([{ ...job('only'), model_id }], { assetFor, ...options });
      await settle();
      assert.deepEqual(picker.items(), []);
      assert.equal(picker.error(), false);
      assert.equal(picker.skipped(), note);
    }
  }
  assert.equal(asked.mock.callCount(), 0);
});

// Focus: the window has no page here, so each drawn file is a stand-in that remembers being focused.
async function lastPage(t, { first, second }) {
  const focused = [];
  const control = (name) => ({ name, focus: () => focused.push(name) });
  const pages = (at) => Promise.resolve(at === 0 ? { jobs: first, next: cursor(1) } : { jobs: second, next: null });
  const picker = open(null, { pages });
  await settle();
  const [, closeButton, moreButton, files] = picker.refs;
  closeButton.current = control('Close');
  moreButton.current = control('Load older');
  const before = globalThis.document;
  globalThis.document = { activeElement: moreButton.current };
  t.after(() => { globalThis.document = before; });
  await picker.load();
  assert.equal(picker.more(), false);
  files.current = picker.items().length ? { children: picker.items().map(control) } : null;
  picker.draw();
  picker.draw();
  return focused;
}

test('after the last page the focus goes to the first new file and not back to the top', async (t) => {
  assert.deepEqual(await lastPage(t, { first: pics('pic1', 'pic2'), second: pics('old1', 'old2') }), ['old1']);
  // Nothing new: the last file. The same file listed twice is not new.
  assert.deepEqual(await lastPage(t, { first: pics('pic1', 'pic2'), second: [job('song1', 'audio')] }), ['pic2']);
  assert.deepEqual(await lastPage(t, { first: pics('pic1', 'pic2'), second: pics('pic1') }), ['pic2']);
  assert.deepEqual(await lastPage(t, { first: [job('song1')], second: [job('song2', 'audio')] }), ['Close']);
});

test('a page with only other file types goes on by itself, up to a limit', async () => {
  const pages = (at) => Promise.resolve({ jobs: at === 2 ? pics('pic1') : [job(`song${at}`, 'audio')], next: cursor(at + 1) });
  const picker = open(null, { pages });
  await settle();
  assert.deepEqual(picker.items(), ['pic1']);
  assert.equal(picker.calls.filter((call) => call.startsWith('/jobs?')).length, 3);
  assert.equal(picker.more(), true);
  const none = open(null, { pages: (at) => Promise.resolve({ jobs: [job(`song${at}`, 'audio')], next: cursor(at + 1) }) });
  await settle();
  assert.equal(none.calls.length, 4);
  assert.equal(none.more(), true);
  assert.deepEqual(none.items(), []);
});

test('the words on the window match what happened', () => {
  const file = 'app/veyrnox/_components/LibraryPicker.js';
  // State in order: items, too-large ids, error, loading, more, left out.
  const draw = (items, error, loading, more, leftOut) => {
    const page = fixture('en', '/app/chat', { signedIn: true, states: { [file]: [items, new Set(), error, loading, more, leftOut] } });
    return page.render(React.createElement(page.load(file).LibraryPicker, { onPick() {}, onClose() {} }));
  };
  const EMPTY = /No finished images yet|No matching images/, NOTE = /Some files could not be shown/, RETRY = /Retry Library/;
  assert.match(draw([], null, false, false, false), EMPTY);
  for (const states of [[[], null, false, false, true], [[], null, false, true, true], [null, 'files', false, false, false], [[], 'files', false, true, false]]) assert.doesNotMatch(draw(...states), EMPTY);
  assert.match(draw([], null, false, false, true), NOTE);
  assert.match(draw(null, 'files', false, false, false), /Some files did not load/);
  assert.match(draw(null, 'files', false, false, false), RETRY);
  assert.match(draw(null, 'library', false, false, false), /Your library could not be loaded/);
  assert.match(draw(null, 'signIn', false, false, false), /Sign in to see your library/);
  // Retry stays in place, and keeps the focus, while it works.
  const again = draw(null, 'files', true, false, false);
  assert.match(again, /aria-disabled="true"/);
  assert.doesNotMatch(again, / disabled=""/);
  assert.match(again, /min-h-11[^>]*>Loading older/);
  // The loading line sits under the pictures, so they do not move when it goes.
  const loading = draw([{ id: 'a', url: 'https://files.test/a', label: 'Kite' }], null, true, false, false);
  assert.ok(loading.indexOf('Loading your images') > loading.indexOf('Kite'));
  // An error sits under the pictures, directly above its Retry button.
  const failed = draw([{ id: 'a', url: 'https://files.test/a', label: 'Kite' }], 'files', false, true, true);
  const order = ['Kite', 'Some files could not be shown', 'Some files did not load', 'Retry Library'].map((text) => failed.indexOf(text));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order[0] >= 0);
});
