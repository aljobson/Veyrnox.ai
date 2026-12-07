// One list of draft fields (lib/createDraftRecovery DRAFT_FIELDS, taken from the clean draft itself) drives the conflict
// check and the dialog. This table grows with that list: a new draft field fails here until it has a case.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as sourceSlots from '../lib/generationSourceSlots.mjs';
import * as recovery from '../lib/createDraftRecovery.js';
import * as handovers from '../lib/firstRunHandover.js';
import messages from '../lib/i18n/messages/app/en/create.mjs';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import { setup, flush, NOW } from './helpers/firstRunRecoveryHarness.mjs';

const CHANGES = {
  modelId: { modelId: 'other-model' }, goal: { goal: 'video' }, prompt: { prompt: 'Different words' }, duration: { duration: '10s' },
  aspect: { aspect: '9:16' }, count: { count: 3 }, sources: { sources: { image: { needsUpload: true, label: 'mine.png' } } },
  seed: { seed: '4242' }, negative: { negative: 'no blur' }, voice: { voice: 'calm' }, audioDurations: { audioDurations: { speech: '12s' } },
  cinemaOn: { cinemaOn: true }, cinema: { cinema: { lens: '35mm' } }, characterOn: { characterOn: true }, character: { character: { name: 'Mia' } },
};
test('every draft field has a case in this table', () => {
  assert.deepEqual([...recovery.DRAFT_FIELDS].sort(), Object.keys(CHANGES).sort());
});

function dialogText(choice) {
  const h = hookHarness();
  try {
    const { default: Dialog } = h.load('app/veyrnox/_components/DraftChoiceDialog.js', {
      '../../../components/I18nProvider': { useI18n: () => ({ t: key => messages[key] }) },
      './Modal': { Modal: 'modal' }, '../../../lib/createDraftRecovery': recovery,
      '../../../lib/generationSourceSlots.mjs': sourceSlots,
    });
    return JSON.stringify(nodes(h.render(Dialog, { choice })).map(n => n.props?.children));
  } finally { h.dispose(); }
}

// A hold without a recorded base is discarded when read (firstRunHandoverTwoTabs.test.mjs), so every hold here has one.
// The model alone is not an edit (the page swaps its default model while the catalog loads); see the two-tab test.
for (const field of recovery.DRAFT_FIELDS) if (field !== 'modelId') {
  test(`${field}: changed alone, account equal on everything else, asks and shows the difference`, async t => {
    const s = setup(t, { handover: false });
    s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
    handovers.markFirstRunHandoverApplied(s.device, 'alice', NOW - 1000, 'replaced', 'abcdefgh1234');
    const baseline = s.currentDraft();
    s.remote({ kind: 'ok', draft: null });
    s.render(); await flush();
    for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
    s.remote({ kind: 'unavailable' });
    s.draft({ ...baseline, ...CHANGES[field] }); s.render(); t.mock.timers.tick(1600); await flush();
    s.remote({ kind: 'ok', draft: recovery.toSharedDraft(baseline) });
    s.freshDocument(); s.render(); await flush();
    assert.deepEqual(s.events.filter(e => Array.isArray(e) && e[0] === 'apply'), [], 'nothing replaced before the answer');
    const choice = s.render().choice;
    assert.ok(choice, `${field} change was not offered a choice`);
    assert.match(dialogText(choice), new RegExp(messages[`app.create.draftChoice.field.${field}`]));
  });
}

// Found in the browser check: the choice listed "Type" and "Cinema settings" as things the account copy cannot hold. The
// page filled those in itself; only what differs from the form the wait started from is the person's.
test('settings the page filled in itself (the untouched form) are not reported as unheld', () => {
  const untouched = recovery.cleanCreateDraft({ modelId: 'm', goal: 'image', cinema: { camera: 'Studio Digital S35' }, prompt: null });
  const tab = { ...untouched, prompt: 'Words' };
  assert.deepEqual(recovery.compareDrafts(tab, recovery.fromSharedDraft(recovery.toSharedDraft(tab)), untouched).notHeld, []);
  assert.deepEqual(recovery.compareDrafts({ ...tab, characterOn: true }, recovery.fromSharedDraft(recovery.toSharedDraft(tab)), untouched).notHeld, ['characterOn']);
});
test('the choice for a waiting tab with typed words compares against the form the wait started from', async t => {
  const s = setup(t, { handover: false });
  s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
  handovers.markFirstRunHandoverApplied(s.device, 'alice', NOW - 1000, 'replaced', 'abcdefgh1234');
  const baseline = s.currentDraft();
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.remote({ kind: 'unavailable' });
  s.draft({ ...baseline, prompt: 'Typed while sync was down' }); s.render(); t.mock.timers.tick(1600); await flush();
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft({ ...baseline, prompt: 'Account words' }) });
  s.freshDocument(); s.render(); await flush();
  const choice = s.render().choice;
  assert.ok(choice, 'asks');
  assert.deepEqual(choice.untouched, recovery.cleanCreateDraft(baseline), 'the choice carries the form the wait started from');
  assert.deepEqual(recovery.compareDrafts(choice.tab, choice.account, choice.untouched).notHeld, [], 'nothing the page filled in is listed');
});

test('draft choice counts the asset, not its preceding empty template position', () => {
  const tab = recovery.cleanCreateDraft({ modelId: 'm', sources: { image: [{}, { assetId: 'second' }] } });
  const text = dialogText({ tab, account: recovery.cleanCreateDraft({ modelId: 'm' }), keep() {}, useNew() {} });
  assert.match(text, /"1"/);
  assert.doesNotMatch(text, /"2"/);
});
