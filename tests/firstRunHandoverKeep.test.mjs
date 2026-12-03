import test from 'node:test';
import assert from 'node:assert/strict';
import * as recovery from '../lib/createDraftRecovery.js';
import * as handovers from '../lib/firstRunHandover.js';
import { hookHarness } from './helpers/editorRoundHarness.mjs';
import { setup, flush, words, old } from './helpers/firstRunRecoveryHarness.mjs';

const writes = s => s.events.filter(e => e === 'DELETE' || (Array.isArray(e) && e[0] === 'PUT'));
const account = draft => ({ kind: 'ok', draft: recovery.toSharedDraft(draft) });

function dismiss(t, choice, action) {
  if (action === 'keep') return choice.keep();
  const h = hookHarness();
  t.after(() => h.dispose());
  const { default: Dialog } = h.load('app/veyrnox/_components/DraftChoiceDialog.js', {
    '../../../components/I18nProvider': { useI18n: () => ({ t: key => key }) },
    './Modal': { Modal: 'modal' }, '../../../lib/createDraftRecovery': recovery,
  });
  // Exercise the real modal's event handlers; mounting/focus needs a browser.
  const { Modal } = h.load('app/veyrnox/_components/Modal.js', {
    react: { useEffect() {}, useRef: current => ({ current }) },
  });
  const modal = Modal(h.render(Dialog, { choice }).props);
  if (action === 'Escape') {
    let prevented = false;
    modal.props.onCancel({ preventDefault() { prevented = true; } });
    assert.equal(prevented, true);
  } else {
    const scrim = {};
    const event = { target: scrim, currentTarget: scrim };
    modal.props.onMouseDown(event); modal.props.onClick(event);
  }
}

for (const action of ['keep', 'Escape', 'backdrop']) {
  test(`${action} preserves a different account draft until this prompt is edited`, async t => {
    const s = setup(t);
    s.render(); await flush();
    dismiss(t, s.render().choice, action);
    await flush(); s.render(); t.mock.timers.tick(1500);
    assert.equal(s.currentDraft().prompt, old.prompt);
    assert.deepEqual(writes(s), [], 'Keep must not autosave over the account words');
    assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: old.prompt });
    assert.equal(handovers.readFirstRunHandover(s.device, 'alice'), null);

    s.freshDocument(); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
    assert.equal(s.currentDraft().prompt, old.prompt);
    assert.deepEqual(writes(s), [], 'the hold survives a new module and hook instance');
    for (const change of [{ duration: '10s' }, { modelId: 'other-model' }, { seed: '42' }]) {
      s.draft({ ...s.currentDraft(), ...change }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [], 'settings do not release the hold');
    }
    s.draft({ ...s.currentDraft(), prompt: 'Edited here' }); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', 'Edited here']]);
    assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
    s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', 'Edited here'], 'DELETE']);
  });
}

test('Keep holds copies with the same prompt but different models', async t => {
  const s = setup(t); s.remote(account({ ...old, modelId: 'other-model' }));
  s.render(); await flush(); s.render().choice.keep(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.currentDraft().modelId, old.modelId);
  assert.deepEqual(writes(s), []);
});

for (const action of ['keep', 'Escape', 'backdrop', 'shortcut']) {
  for (const [field, value] of Object.entries({ seed: '42', aspect: '9:16', duration: '10s', count: 2, negative: 'No text', voice: 'voice-2' })) {
    test(`${action} holds the same words and model with different ${field}, including after reload`, async t => {
      const s = setup(t);
      const kept = action === 'shortcut' ? words : old;
      recovery.writeCreateDraft(s.tab, 'alice', kept);
      s.remote(account({ ...kept, [field]: value }));
      s.render(); await flush();
      if (action === 'shortcut') assert.equal(s.render().choice, null);
      else dismiss(t, s.render().choice, action);
      await flush(); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(recovery.toSharedDraft(s.currentDraft()), recovery.toSharedDraft(kept));
      assert.deepEqual(writes(s), [], 'unchanged words must not overwrite different account settings');
      assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: kept.prompt });

      s.freshDocument(); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [], 'reload must retain the hold');
      s.draft({ ...s.currentDraft(), [field]: value }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [], 'even matching the account settings must not release the hold');
      s.draft({ ...s.currentDraft(), prompt: 'Edited here' }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [['PUT', 'Edited here']]);
      assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
      s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [['PUT', 'Edited here'], 'DELETE']);
    });
  }

  test(`${action} allows equal shared settings regardless of key order or local-only settings`, async t => {
    const s = setup(t);
    const kept = { ...(action === 'shortcut' ? words : old), seed: '42', aspect: '9:16', duration: '10s',
      count: 2, negative: 'No text', voice: 'voice-2', cinemaOn: true, cinema: { lens: '35mm' } };
    recovery.writeCreateDraft(s.tab, 'alice', Object.fromEntries(Object.entries(kept).reverse()));
    s.remote({ kind: 'ok', draft: Object.fromEntries(Object.entries(recovery.toSharedDraft(kept)).reverse()) });
    s.render(); await flush();
    if (action === 'shortcut') assert.equal(s.render().choice, null);
    else dismiss(t, s.render().choice, action);
    await flush(); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(recovery.toSharedDraft(s.currentDraft()), recovery.toSharedDraft(kept));
    assert.deepEqual(writes(s), [['PUT', kept.prompt]]);
    assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
  });
}

test('Keep holds DELETE when only settings made the kept empty prompt shareable', async t => {
  const s = setup(t);
  const kept = { ...old, prompt: '', seed: '1' };
  recovery.writeCreateDraft(s.tab, 'alice', kept);
  s.remote(account({ ...kept, seed: '2' }));
  s.render(); await flush(); s.render().choice.keep(); await flush(); s.render();
  s.draft({ ...s.currentDraft(), seed: '' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [], 'removing a setting must not DELETE the account draft');
  s.freshDocument(); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [], 'reload must still block DELETE');
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: '' });
  s.draft({ ...s.currentDraft(), prompt: 'Edited here' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Edited here']]);
});

for (const prompt of [null, '']) {
  test(`Keep survives a model-link reload with an untouched default prompt (${JSON.stringify(prompt)})`, async t => {
    const s = setup(t);
    s.render(); await flush(); s.render().choice.keep(); await flush(); s.render();
    assert.deepEqual(writes(s), []);
    location.search = '?model=other';
    for (let reload = 0; reload < 2; reload++) {
      const applications = s.events.filter(e => Array.isArray(e) && e[0] === 'apply').length;
      s.freshDocument(); s.draft({ modelId: 'other', prompt });
      s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
      assert.equal(s.currentDraft().prompt, old.prompt);
      assert.equal(s.currentDraft().modelId, old.modelId);
      assert.equal(recovery.readCreateDraft(s.tab, 'alice').prompt, old.prompt);
      assert.equal(s.events.filter(e => Array.isArray(e) && e[0] === 'apply').length, applications + 1,
        'the held tab draft is restored on every reload');
      assert.deepEqual(writes(s), [], 'an untouched default must neither PUT nor DELETE');
      assert.ok(recovery.readDraftAccountHold(s.tab, 'alice'), 'the hold remains persisted');
      s.draft({ ...s.currentDraft(), duration: '10s', seed: '42' });
      s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [], 'settings cannot release the hold even when they make a shareable draft');
    }
    s.draft({ ...s.currentDraft(), prompt: 'Edited after reload' }); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', 'Edited after reload']]);
    assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
    s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', 'Edited after reload'], 'DELETE']);
  });
}

for (const prompt of [null, '', '   ']) {
  test(`Keep protects the account from a sources-only DELETE (${JSON.stringify(prompt)})`, async t => {
    const s = setup(t);
    const sources = { image: { assetId: 'saved-image', label: 'Image' } };
    recovery.writeCreateDraft(s.tab, 'alice', { ...old, prompt, sources });
    s.reopen(async saved => ({ restored: saved, failed: [] }));
    // With empty words, a settings-only account even matches the tab's prompt/model.
    s.remote(account({ ...old, prompt: prompt ?? 'Account words', seed: '42' }));
    s.render(); await flush(); s.render().choice.keep(); await flush(); s.render(); t.mock.timers.tick(1500);
    assert.equal(s.render().blocked, false, 'source recovery must not mask the account hold');
    assert.deepEqual(s.currentDraft().sources, sources);
    assert.deepEqual(writes(s), [], 'a kept draft with no shared words must not DELETE');
    s.freshDocument(); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), []);
    s.render().sourceEdited(); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [], 'source edits do not release the prompt hold');
    s.draft({ ...s.currentDraft(), prompt: 'Added words' }); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', 'Added words']]);
  });
}

test('no-question Keep protects an existing non-meaningful account copy', async t => {
  const s = setup(t);
  recovery.writeCreateDraft(s.tab, 'alice', words);
  s.remote({ kind: 'ok', draft: { v: 1, modelId: old.modelId, prompt: '' } });
  s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.render().choice, null);
  assert.equal(s.currentDraft().prompt, words.prompt);
  assert.deepEqual(writes(s), []);
});

test('a local Keep hold survives account switching and sign-out independently', async t => {
  const s = setup(t);
  s.render(); await flush(); s.render().choice.keep(); await flush(); s.render();
  s.actor('bob'); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Account words']], 'the other account remains writable');
  handovers.clearFirstRunHandover(s.device);
  s.actor(''); s.render(); await flush();
  s.actor('alice'); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.currentDraft().prompt, old.prompt);
  assert.deepEqual(writes(s), [['PUT', 'Account words']]);
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: old.prompt });
});

for (const kind of ['account only', 'matching copies', 'matching shortcut', 'no account', 'flag off']) {
  test(`ordinary writes remain enabled for ${kind}`, async t => {
    const s = setup(t, { enabled: kind !== 'flag off' });
    const kept = kind === 'matching shortcut' ? words : old;
    recovery.writeCreateDraft(s.tab, 'alice', kept);
    s.remote(kind === 'no account' ? { kind: 'ok', draft: null } : account(kept));
    if (kind === 'account only') s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
    s.render(); await flush();
    s.render().choice?.keep(); await flush(); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', kept.prompt]]);
    assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
  });
}
