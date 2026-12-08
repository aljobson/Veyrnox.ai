import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as recovery from '../lib/createDraftRecovery.js';
import * as firstProfile from '../app/veyrnox/_lib/firstProfile.js';
import { nearestOption } from '../lib/aspectShapes.mjs';
import { setup, flush, old } from './helpers/firstRunRecoveryHarness.mjs';

const EXAMPLE = 'app.create.firstGoal.example.image';
const FORM = { modelId: 'flux-schnell', prompt: null, aspect: '16:9' };

// Both real hooks share one component, as on Create, so the order they settle in is the order the test settles them.
function page(t, { tab = old, account = null, handover = false, enabled = false, destination = null, remote, ready = false, incoming = false } = {}) {
  const s = setup(t, { handover, enabled, incoming });
  if (tab) recovery.writeCreateDraft(s.tab, 'alice', tab);
  else s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
  s.remote(remote ?? { kind: 'ok', draft: account ? recovery.toSharedDraft(account) : null });
  s.draft({ ...FORM });
  const profile = { ready, role: null, destination };
  const picked = [];
  let handoff = 'image', taken = 0;
  const { useFirstRunCreate } = s.h.load('app/veyrnox/_lib/useFirstRunCreate.js', {
    '../../../lib/aspectShapes.mjs': { nearestOption }, './firstProfile': firstProfile,
    './firstProfileSync': { takeFirstRunHandoff: () => { taken++; const value = handoff; handoff = null; return value; } },
    './useFirstProfile': { useFirstProfile: () => profile },
  });
  let catalogLoading = false, state;
  const merge = change => s.draft({ ...s.currentDraft(), ...change });
  const Create = () => {
    state = s.useRecovery();
    const form = s.currentDraft();
    useFirstRunCreate({ t: key => key, blocked: false, catalogLoading, recovery: state, typed: form.prompt,
      pickGoal: goal => { picked.push(goal); merge({ goal, modelId: 'starter' }); }, setPrompt: prompt => merge({ prompt }),
      aspect: form.aspect ?? '16:9', aspectOptions: ['16:9', '9:16'], setAspect: aspect => merge({ aspect }) });
    return null;
  };
  const render = () => { s.h.render(Create); s.h.render(Create); return state; };
  return { s, render, picked, form: () => s.currentDraft(), taken: () => taken,
    ready() { profile.ready = true; }, catalog(value) { catalogLoading = value; },
    async settle() { render(); await flush(); await flush(); return render(); },
    stored: () => recovery.readCreateDraft(s.tab, 'alice')?.prompt ?? null };
}

for (const order of ['profile first', 'recovery first']) {
  for (const gate of ['profile', 'catalog']) {
    test(`a restored draft is never replaced by the example (${order}, late ${gate})`, async t => {
      const p = page(t);
      const open = () => { p.ready(); p.catalog(false); };
      if (gate === 'catalog') { p.ready(); p.catalog(true); }
      if (order === 'profile first') { open(); p.render(); }
      await p.settle();
      open(); p.render(); await flush(); p.render();
      t.mock.timers.tick(5000); await flush();
      assert.equal(p.form().prompt, old.prompt);
      assert.equal(p.form().modelId, old.modelId);
      assert.deepEqual(p.picked, []);
      assert.equal(p.stored(), old.prompt);
      assert.ok(p.s.events.every(e => !(Array.isArray(e) && e[0] === 'PUT' && e[1] === EXAMPLE)));
      assert.equal(p.taken(), 1, 'the handoff is spent, so it cannot fire later');
    });
  }

  test(`an account draft restored on a fresh tab is never replaced (${order})`, async t => {
    const p = page(t, { tab: null, account: { modelId: 'flux-schnell', prompt: 'Account words' } });
    if (order === 'profile first') { p.ready(); p.render(); }
    await p.settle(); p.ready(); p.render();
    assert.equal(p.form().prompt, 'Account words'); assert.deepEqual(p.picked, []);
  });

  test(`with nothing saved the example is still filled in (${order})`, async t => {
    const p = page(t, { tab: null });
    if (order === 'profile first') { p.ready(); p.render(); assert.deepEqual(p.picked, [], 'not before recovery settles'); }
    await p.settle(); p.ready(); p.render();
    assert.deepEqual(p.picked, ['image']); assert.equal(p.form().prompt, EXAMPLE);
  });

  test(`the destination never changes a restored draft's shape (${order})`, async t => {
    const p = page(t, { tab: { ...old, aspect: '16:9' }, destination: 'tiktok' });
    if (order === 'profile first') { p.ready(); p.render(); }
    await p.settle(); p.ready(); p.render();
    assert.equal(p.form().aspect, '16:9');
  });

  test(`the destination still sets the shape of a fresh form (${order})`, async t => {
    const p = page(t, { tab: null, destination: 'tiktok' });
    if (order === 'profile first') { p.ready(); p.render(); }
    await p.settle(); p.ready(); p.render();
    assert.equal(p.form().aspect, '9:16');
  });
}

for (const answer of ['keep', 'useNew']) {
  test(`an open draft choice holds the example back, and ${answer} is not replaced`, async t => {
    const p = page(t, { handover: true, enabled: true, ready: true });
    const state = await p.settle();
    assert.ok(state.choice); assert.deepEqual(p.picked, []); assert.equal(p.taken(), 0);
    state.choice[answer](); await flush(); await flush(); p.render();
    assert.deepEqual(p.picked, []);
    assert.equal(p.form().prompt, answer === 'keep' ? old.prompt : 'New handover words');
  });
}

test('an untouched form autosaved earlier is not a draft: the example still fills it', async t => {
  const p = page(t, { tab: { modelId: 'flux-schnell', prompt: null }, ready: true });
  await p.settle();
  assert.equal(p.form().prompt, EXAMPLE);
});

test('a saved draft a model link did not restore is kept too', async t => {
  const p = page(t, { ready: true });
  globalThis.location.search = '?model=another-model';
  await p.settle();
  assert.deepEqual(p.picked, []); assert.equal(p.form().prompt, null);
});

for (const [off, picked] of [[false, []], [true, ['image']]]) {
  test(`an account copy that could not be read holds the example back; sync switched off does not (off: ${off})`, async t => {
    const p = page(t, { tab: null, ready: true, remote: { kind: 'unavailable', ...(off ? { off } : {}) } });
    await p.settle();
    assert.deepEqual(p.picked, picked);
  });
}

for (const choice of [{ negative: 'blur' }, { seed: '7' }, { voice: 'v1' }, { cinemaOn: true }, { characterOn: true }, { count: 3 }]) {
  test(`settings saved without words keep their model and shape: ${Object.keys(choice)}`, async t => {
    const p = page(t, { tab: { modelId: 'flux-schnell', prompt: null, aspect: '16:9', ...choice }, destination: 'tiktok', ready: true });
    await p.settle();
    assert.deepEqual(p.picked, []); assert.equal(p.form().prompt, null); assert.equal(p.form().aspect, '16:9');
  });
}

test('an account draft this page cannot show holds the example back', async t => {
  const p = page(t, { tab: null, ready: true, remote: { kind: 'ok', draft: null, draftUnreadable: true } });
  await p.settle();
  assert.deepEqual(p.picked, []);
});

test('a handover that could not be settled holds the example back on an empty tab', async t => {
  const p = page(t, { tab: null, handover: true, enabled: true, ready: true, remote: { kind: 'unread' } });
  await p.settle();
  assert.deepEqual(p.picked, []); assert.equal(p.form().prompt, null);
});

test('the next account is judged by its own drafts, not the last one\'s', async t => {
  const p = page(t, {});
  await p.settle();
  assert.equal(p.render().keepsDraft, true);
  p.s.actor('bob'); p.s.draft({ ...FORM });
  assert.equal(p.render().restoring, true);
  await flush(); await flush();
  assert.deepEqual([p.render().restored, p.render().keepsDraft], [false, false]);
});

test('words typed before the profile settled are not replaced', async t => {
  const p = page(t, { tab: null });
  await p.settle();
  p.s.draft({ ...p.form(), prompt: 'Typed meanwhile' });
  p.ready(); p.render();
  assert.equal(p.form().prompt, 'Typed meanwhile'); assert.deepEqual(p.picked, []);
});

test('Create gives the hook its draft recovery and the typed words', async () => {
  const create = await readCreateSource();
  assert.match(create, /useFirstRunCreate\(\{[^\n]*recovery: draftRecovery[^\n]*typed/);
});
