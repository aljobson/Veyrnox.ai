import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { ENGLISH, translator, tOr } from '../lib/i18n/translate.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { failedCreationCopy } from '../lib/i18n/createCopy.mjs';
import { jobStateUi } from '../app/veyrnox/_lib/studioStates.js';

const t = translator('en', { ...ENGLISH, ...await appMessagesFor('en') });

function load(file, react, mocks) {
  const mod = { exports: {} };
  const output = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', output)((id) => {
    if (id === 'react') return react;
    if (id === 'react/jsx-runtime') return jsx;
    if (Object.hasOwn(mocks, id)) return mocks[id];
    if (id === './Icon') return { Icon: () => null };
    throw Error(`missing mock ${id}`);
  }, mod, mod.exports);
  return mod.exports;
}

// createErrors imports its neighbour without an extension, which Node alone cannot resolve.
const { failedJobCopy } = load('app/veyrnox/_lib/createErrors.js', React, { './gateway': { GatewayError: class extends Error {} } });

let jobs = [];
let signedIn = 'owner';
const { TemplateRunResult } = load('app/veyrnox/_components/TemplateRunResult.js', React, {
  'next/link': { __esModule: true, default: (props) => React.createElement('a', props) },
  '../../../components/I18nProvider.jsx': { useI18n: () => ({ t, locale: 'en' }) },
  '../../../lib/i18n/translate.mjs': { tOr },
  '../../../lib/i18n/createCopy.mjs': { failedCreationCopy },
  '../_lib/createErrors.js': { failedJobCopy },
  '../_lib/studioStates.js': { jobStateUi },
  '../../lib/authClient.js': { getSession: () => ({ user: { id: signedIn } }), onSessionChange: () => () => {} },
  '../_lib/gateway.js': { gatewayFetch: async () => ({}) },
  '../_lib/useStudioJobs.js': { useStudioJobs: () => ({ jobs, startJobs() {} }) },
  '../app/create/GeneratingProgress.js': { GeneratingProgress: () => React.createElement('i', { 'data-progress': true }) },
  './JobAssetPreview.js': { JobAssetPreview: () => React.createElement('i', { 'data-preview': true }) },
});
const show = (job) => {
  jobs = job ? [{ job_id: 'job-1', ...job }] : [];
  return renderToStaticMarkup(React.createElement(TemplateRunResult, { jobId: 'job-1', credits: 11, owner: 'owner', onSettled() {}, onAgain() {} }));
};

test('a running template shows progress and keeps the Library link', () => {
  for (const job of [null, { state: 'running' }]) {
    const page = show(job);
    assert.match(page, /data-progress/);
    assert.match(page, /Your template generation has started\./);
    assert.match(page, /href="\/app\/library"/);
    assert.doesNotMatch(page, /data-preview/);
  }
});

test('a finished template shows its result in place', () => {
  const page = show({ state: 'succeeded' });
  assert.match(page, /data-preview/);
  assert.doesNotMatch(page, /data-progress|generation has started/);
  assert.match(page, /href="\/app\/library"/);
});

test('a failure only says the Credits came back once the job says so', () => {
  const pending = show({ state: 'failed', refunded: false });
  assert.match(pending, /on their way back/);
  assert.doesNotMatch(pending, /Credits refunded|FAILED · REFUNDED/);
  const refunded = show({ state: 'failed', refunded: true });
  assert.match(refunded, /Credits refunded/);
  assert.doesNotMatch(refunded, /on their way back/);
  assert.match(refunded, /Try again/);
});

test('another account, or none, is not shown the run', () => {
  signedIn = 'someone-else';
  const page = show({ state: 'succeeded' });
  signedIn = 'owner';
  assert.doesNotMatch(page, /data-preview|data-progress/);
});

// A hook runtime small enough to press the dialog's buttons without a DOM.
function dialog(runs, answer = async (n) => ({ job_id: `job-${n}` }), session = () => 'owner') {
  const slots = [];
  let cursor = 0;
  const posts = [], bodies = [];
  let keys = 0;
  const history = [];
  const hooks = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], (next) => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }]; },
    useRef(initial) { const i = cursor++; if (!(i in slots)) slots[i] = { current: initial }; return slots[i]; },
    useCallback: (fn) => fn,
  };
  const Modal = () => null, Result = () => null;
  const { CatalogTemplateRun } = load('app/veyrnox/_components/CatalogTemplateRun.js', hooks, {
    '../../lib/authClient.js': { getSession: () => (session() ? { user: { id: session() } } : null) },
    '../_lib/gateway.js': { gatewayFetch: async (path, options) => { posts.push(path); bodies.push(JSON.parse(options.body)); return answer(posts.length); }, makeIdempotencyKey: () => `key-${++keys}`, notifyBalanceChanged() {} },
    '../_lib/jobHistory.js': { pushJobHistory: (entry) => history.push(entry) }, resizeJobHistoryBatch: () => {}, writeGenerationReplay: () => true,
    '../_lib/uploadSourceFile.js': { uploadSourceFile: async () => 'source' },
    './Modal.js': { Modal },
    './TemplateRunResult.js': { TemplateRunResult: Result },
  });
  const item = { catalogId: 'kling:running_man', name: 'Running Man', credits: 11, minInputCount: 0, maxInputCount: 0, inputCount: 0 };
  const find = (node, match) => {
    if (Array.isArray(node)) { for (const child of node) { const hit = find(child, match); if (hit) return hit; } return null; }
    if (!node || typeof node !== 'object') return null;
    return match(node) ? node : find(node.props?.children, match);
  };
  const render = () => { cursor = 0; return CatalogTemplateRun({ item, provider: 'kling', runs, t }); };
  const button = (label) => find(render(), (node) => node.type === 'button' && node.props.children === label);
  return {
    posts, bodies, item, history,
    unconfirmed: () => find(render(), (node) => node.props?.role === 'alert' && node.type === 'div') !== null,
    open: () => button(t('app.templates.useTemplate')).props.onClick(),
    generate: () => button(t('app.templates.generateFor', { count: 11 })),
    close: () => find(render(), (node) => node.type === Modal).props.onCancel(),
    result: () => find(render(), (node) => node.type === Result)?.props,
  };
}

test('one paid submission per run, through a double click, a close and a reopen', async () => {
  const runs = new Map();
  const page = dialog(runs);
  page.open();
  const generate = page.generate();
  await Promise.all([generate.props.onClick(), generate.props.onClick()]);
  assert.equal(page.posts.length, 1);
  assert.equal(page.result().jobId, 'job-1');

  page.close();
  assert.equal(page.result(), undefined, 'closed: nothing is mounted to poll');
  page.open();
  assert.equal(page.result().jobId, 'job-1');
  assert.equal(page.generate(), null, 'a running job leaves nothing to submit');
  assert.equal(page.posts.length, 1);

  // Once the job has finished, closing lets it go and the next open is a new form.
  page.result().onSettled();
  assert.equal(page.result().jobId, 'job-1', 'the result stays on screen');
  page.close();
  page.open();
  assert.equal(page.result(), undefined);
  assert.ok(page.generate());
  assert.equal(page.posts.length, 1);
});

const refusal = (status) => async () => { throw Object.assign(new Error('x'), { status }); };

test('a submission with no answer is replayed with the same key after a close and reopen', async () => {
  for (const status of [undefined, 503]) {
    const runs = new Map();
    const page = dialog(runs, async (n) => (n === 1 ? refusal(status)() : { job_id: 'job-1' }));
    page.open();
    await page.generate().props.onClick();
    page.close();
    page.open();
    await page.generate().props.onClick();
    assert.deepEqual(page.bodies.map((body) => body.idempotency_key), ['key-1', 'key-1']);
  }
});

test('a session restored by the send does not change the key', async () => {
  let user = null;
  const page = dialog(new Map(), async (n) => { user = 'owner'; return n === 1 ? refusal(undefined)() : { job_id: 'job-1', idempotent: true }; }, () => user);
  page.open();
  await page.generate().props.onClick();
  await page.generate().props.onClick();
  assert.deepEqual(page.bodies.map((body) => body.idempotency_key), ['key-1', 'key-1']);
  assert.equal(page.history[0].recovering, true, 'a recovered run is still announced');
});

test('a refusal after an unanswered send keeps the key and says to check the Library', async () => {
  const page = dialog(new Map(), async (n) => refusal(n === 1 ? undefined : 400)());
  page.open();
  for (let i = 0; i < 3; i++) await page.generate().props.onClick();
  assert.deepEqual(page.bodies.map((body) => body.idempotency_key), ['key-1', 'key-1', 'key-1']);
  assert.equal(page.unconfirmed(), true);
  page.close();
  page.open();
  assert.equal(page.unconfirmed(), true, 'reopening still says the outcome is unknown');
});

// The refund reader on its own, with timers run by hand.
test('a refund that posts after the failure is picked up, then the reads stop', async () => {
  const timers = [], reads = [], state = [];
  const hooks = { useState: (v) => [state[0] ?? v, (next) => { state[0] = next; }], useEffect: (fn) => { fn(); }, useCallback: (fn) => fn };
  const realSet = globalThis.setTimeout;
  const { useRefundSettlement } = load('app/veyrnox/_components/TemplateRunResult.js', hooks, {
    'next/link': { __esModule: true, default: () => null }, '../../../components/I18nProvider.jsx': { useI18n: () => ({ t }) },
    '../../lib/authClient.js': {}, '../_lib/gateway.js': { gatewayFetch: async () => { reads.push(1); return { refunded: reads.length === 2 }; } },
    '../../../lib/i18n/translate.mjs': { tOr }, '../../../lib/i18n/createCopy.mjs': {}, '../_lib/createErrors.js': {}, '../_lib/studioStates.js': {},
    '../_lib/useStudioJobs.js': {}, '../app/create/GeneratingProgress.js': {}, './JobAssetPreview.js': {},
  });
  globalThis.setTimeout = (fn) => { timers.push(fn); return timers.length; };
  try {
    useRefundSettlement('job-1', true);
    await timers[0]();
    await timers[1]();
  } finally { globalThis.setTimeout = realSet; }
  assert.equal(state[0], true);
  assert.equal(timers.length, 2);
});

test('a clear refusal starts a fresh attempt', async () => {
  const page = dialog(new Map(), refusal(402));
  page.open();
  await page.generate().props.onClick();
  await page.generate().props.onClick();
  assert.deepEqual(page.bodies.map((body) => body.idempotency_key), ['key-1', 'key-2']);
});

test('another account never sees the last account’s run', () => {
  const runs = new Map([['kling:running_man', { jobId: 'job-9', credits: 11, owner: 'someone-else' }]]);
  const page = dialog(runs);
  page.open();
  assert.equal(page.result(), undefined);
});
