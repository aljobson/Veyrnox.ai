import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import * as recovery from '../lib/createDraftRecovery.js';
import messages from '../lib/i18n/messages/app/en/create.mjs';
const keys = ['title', 'help', 'new', 'tab', 'account', 'useNew', 'useAccount', 'keep', 'waiting', 'differs', 'notHeld', ...recovery.DRAFT_FIELDS.map(field => `field.${field}`)];
test('draft choice words are supplied in every language', async () => {
  for (const locale of ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh']) {
    const { default: copy } = await import(`../lib/i18n/messages/app/${locale}/create.mjs`);
    for (const key of keys) assert.ok(copy[`app.create.draftChoice.${key}`], `${locale}: ${key}`);
  }
});
test('dialog shows every differing copy privately and dismissal keeps the saved draft', () => {
  const h = hookHarness();
  try {
    const { default: Dialog } = h.load('app/veyrnox/_components/DraftChoiceDialog.js', {
      '../../../components/I18nProvider': { useI18n: () => ({ t: key => messages[key] }) },
      './Modal': { Modal: 'modal' },
      '../../../lib/createDraftRecovery': recovery,
    });
    const calls = [];
    const choice = { handover: { prompt: 'new', modelId: 'new-model' }, tab: { prompt: 'tab', modelId: 'tab-model' },
      account: { prompt: 'account', modelId: 'account-model' }, keep: () => calls.push('keep'), useNew: () => calls.push('new') };
    const tree = h.render(Dialog, { choice });
    assert.equal(tree.type, 'modal'); tree.props.onCancel();
    const all = nodes(tree), buttons = all.filter(n => n.type === 'button');
    assert.equal(buttons.length, 2);
    for (const button of buttons) { assert.match(button.props.className, /min-h-1[13]/); assert.match(button.props.className, /focus-visible/); button.props.onClick(); }
    assert.deepEqual(calls, ['keep', 'new', 'keep']);
    const prompts = all.filter(n => n.props?.className?.includes('ph-no-capture'));
    assert.equal(prompts.length, 3);
    assert.ok(prompts.every(n => /overflow-y-auto/.test(n.props.className)));
    assert.equal(h.render(Dialog, { choice: null }), null);
  } finally { h.dispose(); }
});
test('Create only renders the choice; first-run decisions remain in the hook', () => {
  const page = readFileSync(new URL('../app/veyrnox/app/create/page.js', import.meta.url), 'utf8') + readFileSync(new URL('../app/veyrnox/app/create/useCreateState.js', import.meta.url), 'utf8');
  assert.match(page, /<DraftChoiceDialog choice=\{draftRecovery.choice\} \/>/);
  assert.doesNotMatch(page.replaceAll('useFirstRunCreate', ''), /firstRun|firstProfile/i);
});
test('dialog shows both copies when only a setting differs, and the differing value is visible', () => {
  const h = hookHarness();
  try {
    const { default: Dialog } = h.load('app/veyrnox/_components/DraftChoiceDialog.js', {
      '../../../components/I18nProvider': { useI18n: () => ({ t: key => messages[key] }) },
      './Modal': { Modal: 'modal' },
      '../../../lib/createDraftRecovery': recovery,
    });
    const same = { prompt: 'same words', modelId: 'm' };
    const choice = { handover: null, tab: { ...same, goal: 'video', duration: '10s', aspect: '9:16', count: 3, seed: '4242', negative: 'no blur', voice: 'calm', cinemaOn: true, characterOn: true, sources: { image: { needsUpload: true } } },
      account: { ...same, goal: 'all', duration: '5s', aspect: '16:9', count: 1, seed: '' }, keep() {}, useNew() {} };
    const all = nodes(h.render(Dialog, { choice }));
    assert.equal(all.filter(n => n.props?.className?.includes('ph-no-capture')).length, 2, 'both copies shown');
    const text = JSON.stringify(all.map(n => n.props?.children));
    for (const value of ['video', '10s', '9:16', '4242', 'no blur', 'calm', 'Type', 'Length', 'Shape', 'Seed', 'Leave out', 'Voice']) assert.match(text, new RegExp(value));
    const identical = { handover: null, tab: { ...same }, account: { ...same }, keep() {}, useNew() {} };
    assert.equal(nodes(h.render(Dialog, { choice: identical })).filter(n => n.props?.className?.includes('ph-no-capture')).length, 1, 'a truly identical copy is not repeated');
  } finally { h.dispose(); }
});
test('Escape and the scrim call the keep handler, and the keep handler restores the tab draft', () => {
  const modal = readFileSync(new URL('../app/veyrnox/_components/Modal.js', import.meta.url), 'utf8');
  assert.match(modal, /onCancel=\{event => \{ event\.preventDefault\(\); if \(restoreFocusRef\) onCancel\(event\); else onCancel\(\); \}\}/);
  assert.match(modal, /event\.target === event\.currentTarget\) \{ if \(restoreFocusRef\) onCancel\(event\); else onCancel\(\); \}/);
  const dialog = readFileSync(new URL('../app/veyrnox/_components/DraftChoiceDialog.js', import.meta.url), 'utf8');
  assert.match(dialog, /<Modal onCancel=\{keep\}/);
});
