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
import * as crunTemplateSubject from '../lib/crunTemplateSubject.js';

const t = translator('en', { ...ENGLISH, ...await appMessagesFor('en') });

function load(file, react, mocks) {
  const mod = { exports: {} };
  const output = ts.transpileModule(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', output)((id) => {
    if (id === './HardPaywallFlag') return { usePaidPress: () => (_, send) => send, useOfferBalance: () => 1000 };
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
const show = (job, provider) => {
  jobs = job ? [{ job_id: 'job-1', ...job }] : [];
  return renderToStaticMarkup(React.createElement(TemplateRunResult, { jobId: 'job-1', credits: 11, owner: 'owner', provider, onSettled() {}, onAgain() {} }));
};

test('a running Kling template says honestly how long it can take; other providers keep the generic note', () => {
  const kling = show({ state: 'running' }, 'kling');
  assert.match(kling, /4 to 8 minutes/);
  assert.match(kling, /data-testid="template-kling-wait"/);
  const vidu = show({ state: 'running' }, 'vidu');
  assert.doesNotMatch(vidu, /4 to 8 minutes/);
  assert.match(vidu, /Keeps running if you leave/);
  assert.doesNotMatch(show({ state: 'succeeded' }, 'kling'), /4 to 8 minutes/, 'a finished run has nothing left to wait for');
});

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
function dialog(runs, answer = async (n) => ({ job_id: `job-${n}` }), session = () => 'owner', overrides = {}) {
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
    '../_lib/uploadSourceFile.js': { uploadSourceFile: overrides.upload || (async () => 'source') },
    './Modal.js': { Modal },
    './TemplateRunResult.js': { TemplateRunResult: Result },
    '../../../lib/crunTemplateSubject.js': crunTemplateSubject,
  });
  const item = { catalogId: 'kling:running_man', name: 'Running Man', credits: 11, minInputCount: 0, maxInputCount: 0, inputCount: 0, ...overrides.item };
  const provider = overrides.provider || 'kling';
  const find = (node, match) => {
    if (Array.isArray(node)) { for (const child of node) { const hit = find(child, match); if (hit) return hit; } return null; }
    if (!node || typeof node !== 'object') return null;
    return match(node) ? node : find(node.props?.children, match);
  };
  const render = () => { cursor = 0; return CatalogTemplateRun({ item, provider, runs, t }); };
  const button = (label) => find(render(), (node) => node.type === 'button' && node.props.children === label);
  return {
    posts, bodies, item, history, find, render,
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

// The dialog's element tree, flattened to text and test ids, without a DOM.
const treeText = (node) => {
  if (Array.isArray(node)) return node.map(treeText).join(' ');
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node !== 'object') return String(node);
  const id = node.props?.['data-testid'] ? `[${node.props['data-testid']}] ` : '';
  return id + treeText(node.props?.children);
};

test('a pet-only template warns, above the upload, that it only makes pets from the customer\'s own pet photo', () => {
  const page = dialog(new Map(), undefined, undefined, { item: { catalogId: 'kling:1:1:wiggle_faces_pets', name: 'Wiggle Faces', minInputCount: 1, maxInputCount: 1, inputCount: 1, subjectCategory: 'pet' } });
  page.open();
  const text = treeText(page.render());
  assert.match(text, /\[template-subject-guide\] How to use this template/);
  assert.match(text, /\[template-pet-warning\]/);
  assert.match(text, /This template only generates pets/);
  assert.match(text, /photo of your own pet/);
  assert.match(text, /photo of a person, the result will turn them into an animal/);
  const input = page.find(page.render(), (node) => node.type === 'input' && node.props.type === 'file');
  assert.ok(input, 'the upload is still offered');
  assert.ok(text.indexOf('[template-pet-warning]') < text.indexOf('Choose photo'), 'the warning comes before the upload');
  assert.equal(page.unconfirmed(), false, 'the warning is a note, not an error alert');
});

test('other subjects get tailored guidance and no pet warning', () => {
  const cases = [
    ['person_and_pet', 2, 2, /two separate photos: one of the person first, then one of the pet/],
    ['couple', 1, 1, /needs two people/],
    ['person', 1, 1, /photo of a person with their face easy to see/],
    ['person', 2, 2, /uses more than one photo/],
    ['person_or_pet', 1, 1, /one person or one pet/],
    ['product', 1, 5, /one clear photo of the product or object.+One photo is enough/],
    ['product', 2, 3, /photos of the product or object/],
    ['general', 1, 1, /main subject described below/],
  ];
  for (const [subjectCategory, min, max, copy] of cases) {
    const page = dialog(new Map(), undefined, undefined, { provider: 'vidu', item: { minInputCount: min, maxInputCount: max, inputCount: max, subjectCategory } });
    page.open();
    const text = treeText(page.render());
    assert.match(text, /How to use this template/, subjectCategory);
    assert.match(text, copy, `${subjectCategory} ${min}-${max}`);
    assert.doesNotMatch(text, /template-pet-warning|only generates pets/, subjectCategory);
    assert.doesNotMatch(text, /4 to 8 minutes/, 'the Kling wait note is only for Kling');
  }
});

// The guidance must never tell the customer to do something that leaves Generate disabled.
const coupleDialog = (min, max, provider = 'kling', subjectCategory = 'couple') => {
  const page = dialog(new Map(), undefined, undefined, { provider, item: { catalogId: `${provider}:${subjectCategory}:${min}-${max}`, name: 'Two Hug', minInputCount: min, maxInputCount: max, inputCount: max, subjectCategory } });
  page.open();
  const choose = (count) => {
    page.find(page.render(), (node) => node.type === 'input' && node.props.type === 'file').props.onChange({ target: { files: Array.from({ length: count }, (_, i) => ({ name: `p${i}.jpg`, size: 10, lastModified: i })) } });
    page.find(page.render(), (node) => node.type === 'input' && node.props.type === 'checkbox').props.onChange({ target: { checked: true } });
    return !page.generate().props.disabled;
  };
  return { text: treeText(page.render()), choose };
};

test('a two-image couple template (Kling two_hug) asks for two separate photos, never one group photo', () => {
  const { text, choose } = coupleDialog(2, 2);
  assert.match(text, /Upload two separate photos, one clear photo of each person\. Do not use one group photo\./);
  assert.doesNotMatch(text, /photo (?:of|that shows) both people together|photo of two people/);
  assert.match(text, /2 images/);
  assert.equal(choose(1), false, 'one group photo cannot be submitted');
  assert.equal(choose(2), true, 'two separate photos can be submitted');
});

test('a single-image couple template asks for one photo of both people together', () => {
  const { text, choose } = coupleDialog(1, 1, 'vidu');
  assert.match(text, /Upload one photo that shows both people together, with both faces easy to see\./);
  assert.doesNotMatch(text, /separate/);
  assert.equal(choose(1), true);
});

test('a flexible one-or-two image couple template offers one photo together or two separate photos', () => {
  const { text, choose } = coupleDialog(1, 2, 'vidu');
  assert.match(text, /Upload one photo of both people together, or two separate photos, one of each person\./);
  assert.equal(choose(1), true, 'one photo together is accepted');
  assert.equal(choose(2), true, 'two separate photos are accepted');
});

test('a Kling template says how long it takes before the customer pays', () => {
  const page = dialog(new Map());
  page.open();
  const text = treeText(page.render());
  assert.match(text, /\[template-kling-wait\] Video effects can take 4 to 8 minutes/);
  assert.ok(text.indexOf('4 to 8 minutes') < text.indexOf('Generate'), 'the note precedes the paid button');
});

test('a flexible one-or-two image person template says one photo is enough and accepts one or two', () => {
  // Vidu "Single person" + "One or two images" normalises to person, 1–2.
  const { text, choose } = coupleDialog(1, 2, 'vidu', 'person');
  assert.match(text, /Upload one clear, well-lit photo of a person with their face easy to see\. One photo is enough; you can add more if you like\./);
  assert.doesNotMatch(text, /uses more than one photo/);
  assert.match(text, /Choose 1–2 image\(s\)/);
  assert.equal(choose(1), true, 'one photo with consent can be submitted');
  assert.equal(choose(2), true, 'two photos with consent can be submitted');
});

test('the numbered photos are submitted in display order and a change requires new consent', async () => {
  const page = dialog(new Map(), undefined, undefined, {
    item: { minInputCount: 2, maxInputCount: 2, inputCount: 2, subjectCategory: 'couple' },
    upload: async file => file.name,
  });
  page.open();
  const pick = name => page.find(page.render(), n => n.props.type === 'file').props.onChange({ target: { files: [{ name }] } });
  const approve = () => page.find(page.render(), n => n.props.type === 'checkbox').props.onChange({ target: { checked: true } });
  pick('first.jpg');
  approve();
  assert.ok(page.generate().props.disabled);
  pick('second.jpg');
  assert.ok(page.generate().props.disabled);
  approve();
  assert.equal(page.generate().props.disabled, false);
  page.find(page.render(), n => n.props['aria-label'] === 'Move earlier · 2').props.onClick();
  assert.ok(page.generate().props.disabled);
  approve();
  await page.generate().props.onClick();
  assert.deepEqual(page.bodies[0].source_keys.map(source => source.key), ['second.jpg', 'first.jpg']);
  assert.equal(page.bodies[0].confirmed_credits, 11);
});
