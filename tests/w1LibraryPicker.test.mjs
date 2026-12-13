import assert from 'node:assert/strict';
import test from 'node:test';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';

// UAT ISSUE-04: "From library" asked for every song and showed nothing until the last answer.
const job = (id, output_kind) => ({ job_id: id, state: 'succeeded', has_asset: true, held: false, ...(output_kind ? { output_kind } : {}) });
const settle = async () => { for (let n = 0; n < 60; n += 1) await Promise.resolve(); };
const asset = (id) => Promise.resolve({ mime_type: id.startsWith('song') ? 'audio/mpeg' : 'image/png', url: `https://files.test/${id}` });
const never = () => new Promise(() => {});

function open(jobs, { assetFor = asset, actor = 'user', kind } = {}) {
  const calls = [], state = [], effects = [];
  let index = 0, run;
  const react = {
    ...React,
    useState: (value) => { const at = index++; state[at] = value; return [value, (next) => { state[at] = typeof next === 'function' ? next(state[at]) : next; }]; },
    useRef: (value) => { const ref = { current: value }; run ??= ref; return ref; },
    useEffect: (effect) => effects.push(effect),
    useSyncExternalStore: () => actor,
  };
  const page = fixture('en', '/app/chat', { signedIn: true, moduleMocks: {
    react,
    '../_lib/gateway': { gatewayFetch: (path) => { calls.push(path); return path.startsWith('/jobs?') ? Promise.resolve({ jobs, next: null }) : assetFor(path.split('/')[2]); } },
    './Modal': { Modal: () => null }, './Icon': { Icon: () => null },
    '../../../components/I18nProvider.jsx': { useI18n: () => ({ t: (key) => key }) },
  } });
  page.load('app/veyrnox/_components/LibraryPicker.js').LibraryPicker({ onPick() {}, onClose() {}, kind });
  effects.forEach((effect) => effect());
  return { calls, items: () => state[0]?.map((item) => item.id) ?? null, error: () => state[1], loading: () => state[2], more: () => state[3], load: () => run.current() };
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
  const picker = open([job('gone', 'image'), job('pic1', 'image')], { assetFor: (id) => (id === 'gone' ? Promise.reject(new Error('404')) : asset(id)) });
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
  assert.equal(picker.error(), true);
  assert.equal(picker.loading(), false);
});
