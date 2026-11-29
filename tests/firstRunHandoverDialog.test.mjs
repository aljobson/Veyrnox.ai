import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import messages from '../lib/i18n/messages/app/en/create.mjs';
const keys = ['title', 'help', 'new', 'tab', 'account', 'useNew', 'keep', 'waiting'];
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
  const page = readFileSync(new URL('../app/veyrnox/app/create/page.js', import.meta.url), 'utf8');
  assert.match(page, /<DraftChoiceDialog choice=\{draftRecovery.choice\} \/>/);
  assert.doesNotMatch(page.replaceAll('useFirstRunCreate', ''), /firstRun|firstProfile/i);
});
