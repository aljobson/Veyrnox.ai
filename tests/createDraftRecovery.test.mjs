import { GENERATION_ASPECT_RATIOS } from '../lib/generationAspectRatios.js';
import { cleanDraftBody } from '../lib/librarySync.js';
import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CREATE_DRAFT_STORAGE, cleanCreateDraft, readCreateDraft, writeCreateDraft, reopenDraftSources, readVeyWorkspace, writeVeyWorkspace } from '../lib/createDraftRecovery.js';
import { mediaGenerationSources } from '../app/veyrnox/_lib/chatMedia.js';
import { generationSourceState } from '../lib/generationSourceSlots.mjs';
const now = 1700000000000;
const storage = () => { const values = new Map(); return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }; };
const draft = { modelId: 'kling-3.0-i2v', goal: 'video', duration: '5s', aspect: '16:9', prompt: 'Animate Max Rep with a small wave.', sources: { image: { assetId: 'saved-max-rep', label: 'Max Rep', previewUrl: 'https://private.invalid/old-signed-url' } }, consent: true, cost: 34, balance: 76, access_token: 'not-stored' };
test('reload retains the selected model, prompt, duration and exact Library identity, not ephemeral URLs or consent', () => {
  const s = storage();
  assert.equal(writeCreateDraft(s, 'alice', draft, now), true);
  const saved = readCreateDraft(s, 'alice', now + 1);
  assert.equal(saved.modelId, draft.modelId); assert.equal(saved.duration, '5s'); assert.equal(saved.prompt, draft.prompt);
  assert.deepEqual(saved.sources.image, { assetId: 'saved-max-rep', label: 'Max Rep' });
  const raw = s.getItem(`${CREATE_DRAFT_STORAGE}:alice`);
  for (const excluded of ['old-signed-url', 'consent', 'cost', 'balance', 'access_token']) assert.ok(!raw.includes(excluded));
});
test('drafts are account-scoped, tab-storage compatible, expire after 24 hours, and tolerate blocked storage', () => {
  const s = storage(); writeCreateDraft(s, 'alice', draft, now);
  assert.equal(readCreateDraft(s, 'bob', now), null);
  assert.equal(readCreateDraft(s, 'alice', now + 86400001), null);
  assert.equal(readCreateDraft(s, 'alice', now - 120000), null);
  assert.equal(readCreateDraft({ getItem() { throw Error(); } }, 'alice', now), null);
  assert.equal(writeCreateDraft({ setItem() { throw Error(); } }, 'alice', draft, now), false);
  s.setItem(`${CREATE_DRAFT_STORAGE}:alice`, '{bad'); assert.equal(readCreateDraft(s, 'alice', now), null);
});
test('recovery requests fresh owned asset links using IDs only and never generates or substitutes another source', async () => {
  const s = storage(); writeCreateDraft(s, 'alice', draft, now);
  const calls = [];
  const { restored, failed } = await reopenDraftSources(readCreateDraft(s, 'alice', now).sources, async path => {
    calls.push(path); return { url: 'https://media.invalid/new-link', mime_type: 'image/jpeg' };
  });
  assert.deepEqual(calls, ['/jobs/saved-max-rep/asset']);
  assert.equal(restored.image.assetId, 'saved-max-rep'); assert.equal(restored.image.previewUrl, 'https://media.invalid/new-link'); assert.deepEqual(failed, []);
  const denied = await reopenDraftSources(draft.sources, async () => { throw Error('forbidden'); });
  assert.equal(denied.restored.image.needsUpload, true); assert.deepEqual(denied.failed, ['image:0']);
  const wrongType = await reopenDraftSources(draft.sources, async () => ({ url: 'https://media.invalid/video', mime_type: 'video/mp4' }));
  assert.deepEqual(wrongType.failed, ['image:0']);
});
test('local upload bytes are not serialized and the restored draft marks them for reattachment', () => {
  const s = storage(); writeCreateDraft(s, 'alice', { ...draft, sources: { image: { file: { name: 'private.png' }, previewUrl: 'blob:private-data' } } }, now);
  const saved = readCreateDraft(s, 'alice', now); assert.equal(saved.needsUpload, true); assert.deepEqual(saved.sources, { image: { needsUpload: true, label: '' } });
  assert.ok(!s.getItem(`${CREATE_DRAFT_STORAGE}:alice`).includes('private'));
});
test('oversize direct and nested prompts are rejected instead of shortened during recovery', () => {
  assert.equal(cleanCreateDraft({ ...draft, prompt: 'x'.repeat(30001) }), null);
  assert.equal(cleanCreateDraft({ ...draft, cinema: { prompt: 'x'.repeat(30001) } }), null);
  assert.equal(cleanCreateDraft({ ...draft, character: { prompt: 'x'.repeat(30001) } }), null);
});
test('helper visibility and the simultaneous question/walkthrough mode survive reload without persisting messages', () => {
  const s = storage(); writeVeyWorkspace(s, 'alice', { open: true, chatting: true, messages: ['private text'] }, now);
  assert.deepEqual(readVeyWorkspace(s, 'alice', now), { open: true, chatting: true });
  assert.deepEqual(readVeyWorkspace(s, 'bob', now), { open: false, chatting: false });
  assert.deepEqual(readVeyWorkspace(s, 'alice', now + 86400001), { open: false, chatting: false });
});
test('restoration guards submission and catalog normalization and never calls onSubmit', () => {
  const page = readCreateSource();
  const hook = readFileSync(new URL('../app/veyrnox/_lib/useCreateDraftRecovery.js', import.meta.url), 'utf8');
  assert.match(page, /if \(draftRecovery.restoring \|\| draftRecovery.blocked \|\| attachConverting \|\| sourcesConverting\) return;/);
  assert.match(page, /disabled=\{videoBlocked \|\| draftRecovery.restoring \|\| draftRecovery.blocked/);
  assert.match(page, /setSources\(restoredSources\); setConsent\(true\)/);
  assert.match(page, /draftRecovery.restoring \|\| catalogLoading/);
  assert.match(page, /inert=\{draftRecovery.restoring\}/);
  assert.match(hook, /actorSnapshot\(\) !== actor/);
  assert.doesNotMatch(hook, /onSubmit|\/generations|method: 'POST'/);
});

// ADR-0340: the account copy of the draft is the words and settings both clients can restore, nothing else.
import { toSharedDraft, fromSharedDraft } from '../lib/createDraftRecovery.js';
import * as recovery from '../lib/createDraftRecovery.js';
test('the tab timestamp reader uses the stored time and rejects unavailable or invalid drafts', () => {
  const s = storage();
  writeCreateDraft(s, 'alice', draft, now);
  assert.equal(recovery.readCreateDraftAt(s, 'alice', now + 10), now);
  assert.equal(recovery.readCreateDraftAt(s, 'bob', now), null);
  assert.equal(recovery.readCreateDraftAt(s, 'alice', now + 86400000), null);
  assert.equal(recovery.readCreateDraftAt(s, 'alice', now - 120000), null);
  assert.equal(recovery.readCreateDraftAt({ getItem() { throw Error(); } }, 'alice', now), null);
  for (const raw of ['{bad', JSON.stringify({ version: 1, owner: 'alice', at: now, modelId: 'bad id!' })]) {
    s.setItem(`${CREATE_DRAFT_STORAGE}:alice`, raw);
    assert.equal(recovery.readCreateDraftAt(s, 'alice', now), null);
  }
});
test('each saved draft receives an opaque revision used only to identify that exact tab copy', t => {
  const s = storage();
  writeCreateDraft(s, 'alice', draft, now);
  const first = recovery.readCreateDraftRevision(s, 'alice', now);
  assert.match(first, /^[A-Za-z0-9_-]{8,100}$/);
  writeCreateDraft(s, 'alice', { ...draft, prompt: 'changed' }, now);
  const changed = recovery.readCreateDraftRevision(s, 'alice', now);
  assert.notEqual(changed, first, 'same-millisecond content changes receive a new identity');
  writeCreateDraft(s, 'alice', { ...draft, prompt: 'settings-only hold' }, now, { preserveRevision: true });
  assert.equal(recovery.readCreateDraftRevision(s, 'alice', now), changed, 'only an explicit stale-tab hold preserves identity');
  t.mock.method(globalThis.crypto, 'randomUUID', () => undefined);
  writeCreateDraft(s, 'alice', { ...draft, prompt: 'fallback revision' }, now + 1);
  assert.match(recovery.readCreateDraftRevision(s, 'alice', now + 1), /^[A-Za-z0-9_-]{8,100}$/);
  assert.equal(recovery.readCreateDraftRevision(s, 'bob', now + 1), null);
});
test('the shared draft carries words and settings only, as numbers the phone also reads', () => {
  const shared = toSharedDraft({ ...draft, count: 2, seed: '42', negative: 'blur', voice: 'v1', cinemaOn: true, cinema: { lens: 'x' }, sources: { image: { assetId: 'saved-max-rep' } } });
  assert.deepEqual(shared, { v: 1, modelId: 'kling-3.0-i2v', prompt: draft.prompt, duration: 5, aspect: '16:9', count: 2, seed: '42', negative: 'blur', voice: 'v1' });
  assert.equal(toSharedDraft({ ...draft, prompt: '', sources: {} }), null, 'no words, nothing to share');
  assert.equal(toSharedDraft({ modelId: 'bad id!', prompt: 'x' }), null);
});
test('a shared draft reopens as a web draft with no sources and no upload to redo', () => {
  const back = fromSharedDraft({ v: 1, modelId: 'veo-3', prompt: 'a fox', duration: 8, aspect: '9:16', count: 3, seed: '', negative: '', voice: '' });
  assert.equal(back.modelId, 'veo-3'); assert.equal(back.duration, '8s'); assert.equal(back.aspect, '9:16'); assert.equal(back.count, 3);
  assert.deepEqual(back.sources, {}); assert.equal(back.needsUpload, false);
  assert.equal(fromSharedDraft({ v: 2, modelId: 'veo-3', prompt: 'x' }), null);
  assert.equal(fromSharedDraft(null), null);
  assert.equal(fromSharedDraft({ v: 1, modelId: 'veo-3', prompt: 'x'.repeat(40000) }), null);
});

import { setup, flush } from './helpers/firstRunRecoveryHarness.mjs';
test('removing the last positional template photo rewrites the draft and reloads edited words', async t => {
  const s = setup(t, { handover: false, enabled: false });
  writeCreateDraft(s.tab, 'alice', { ...draft, prompt: 'Old template '.repeat(1500), sources: { image: [{ file: {} }] } });
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush(); await flush();
  assert.equal(s.render().blocked, true);
  const { needsUpload: _unused, ...live } = s.currentDraft();
  s.draft({ ...live, prompt: 'My edited words', sources: { image: [{}] } });
  s.render(); await flush();
  assert.equal(s.render().blocked, false);
  const saved = readCreateDraft(s.tab, 'alice');
  assert.equal(saved.needsUpload, false);
  assert.deepEqual(saved.sources, {});
  assert.deepEqual(JSON.parse(s.tab.getItem(`${CREATE_DRAFT_STORAGE}:alice`)).sources, {});
  assert.deepEqual(generationSourceState({ image: { required: true } }, saved.sources), {
    needsReattach: false, overLimit: false, hasSource: false, missingSource: true,
  });
  assert.equal(saved.prompt, 'My edited words');
  s.freshDocument(); s.render(); await flush(); await flush();
  assert.equal(s.render().blocked, false);
  assert.doesNotMatch(s.render().status, /reattachUploads/);
  assert.equal(s.currentDraft().prompt, 'My edited words');
  assert.deepEqual(s.currentDraft().sources, {});
  assert.equal(generationSourceState({ image: { required: true } }, s.currentDraft().sources).missingSource, true);
});

test('empty positional slots preserve a genuine local-upload placeholder at its index', () => {
  const s = storage();
  writeCreateDraft(s, 'alice', { ...draft, prompt: 'Edited mixed draft', sources: { image: [{}, { sourceKey: 'local-photo', label: 'portrait' }] } }, now);
  const saved = readCreateDraft(s, 'alice', now);
  assert.deepEqual(saved.sources.image, [{}, { needsUpload: true, label: 'portrait' }]);
  assert.equal(saved.needsUpload, true);
  assert.equal(recovery.draftNeedsReattach(saved), true);
  assert.equal(saved.prompt, 'Edited mixed draft');
});

test('empty positional slots alone do not count as a draft before or after reload', () => {
  const s = storage();
  const empty = { modelId: draft.modelId, prompt: '', sources: { image: [{}] } };
  assert.equal(recovery.hasCreateDraft(empty), false);
  writeCreateDraft(s, 'alice', empty, now);
  const saved = readCreateDraft(s, 'alice', now);
  assert.deepEqual(saved.sources, {});
  assert.equal(saved.needsUpload, false);
  assert.equal(recovery.hasCreateDraft(saved), false);
  for (const content of [{ prompt: 'Edited words' }, { negative: 'blur' }, { voice: 'v1' }, { seed: '42' }]) {
    assert.equal(recovery.hasCreateDraft({ ...empty, ...content }), true);
  }
});

test('the three-source cap preserves positions and real sources beyond the third position', async () => {
  const s = storage();
  const image = [{}, { assetId: 'first-photo', label: 'First' }, {}, { needsUpload: true, label: 'Local' }, {}, { assetId: 'third-photo', label: 'Third' }, {}, { assetId: 'dropped-photo' }];
  writeCreateDraft(s, 'alice', { ...draft, prompt: '', sources: { image } }, now);
  const saved = readCreateDraft(s, 'alice', now);
  assert.deepEqual(saved.sources.image, image.slice(0, 6));
  assert.equal(saved.needsUpload, true);
  assert.equal(recovery.draftNeedsReattach(saved), true);
  const { restored } = await reopenDraftSources(saved.sources, async () => ({ url: 'https://media.invalid/photo', mime_type: 'image/jpeg' }));
  assert.deepEqual(restored.image[0], {});
  assert.equal(restored.image[1].assetId, 'first-photo');
  assert.equal(restored.image[5].assetId, 'third-photo');
});

test('draft positions stop at MAX_SLOT_FILES and dropped uploads still require reattachment', () => {
  const assets = ['a', 'b', 'c'].map(assetId => ({ assetId, label: '' }));
  for (const dropped of [{ file: {} }, { sourceKey: 'local' }, { needsUpload: true }]) {
    for (const image of [[...assets, dropped], [...Array.from({ length: 9 }, () => ({})), dropped]]) {
      const saved = cleanCreateDraft({ ...draft, sources: { image } });
      assert.equal(saved.needsUpload, true);
      assert.deepEqual(saved.sources, image.length === 4 ? { image: assets } : {});
    }
  }
  const saved = cleanCreateDraft({ ...draft, sources: { image: [...Array.from({ length: 8 }, () => ({})), { assetId: 'last' }, { assetId: 'outside' }] } });
  assert.equal(saved.sources.image.length, 9);
  assert.equal(saved.sources.image[8].assetId, 'last');
  const trimmed = cleanCreateDraft({ ...draft, sources: { image: [{}, { assetId: 'a' }, {}, {}] } });
  assert.deepEqual(trimmed.sources.image, [{}, { assetId: 'a', label: '' }]);
});

test('only empty positions cannot satisfy a required image or require reattachment', () => {
  for (const image of [[{}], [{}, {}]]) {
    const empty = { modelId: draft.modelId, prompt: '', sources: { image } };
    const s = storage();
    writeCreateDraft(s, 'alice', empty, now);
    const saved = readCreateDraft(s, 'alice', now);
    assert.deepEqual(saved.sources, {});
    assert.equal(saved.needsUpload, false);
    assert.equal(recovery.hasCreateDraft(saved), false);
    assert.equal(recovery.draftNeedsReattach(saved), false);
  }
  for (const image of [[{}], [{}, {}]]) {
    assert.deepEqual(generationSourceState({ image: { required: true } }, { image }), {
      needsReattach: false, overLimit: false, hasSource: false, missingSource: true,
    });
  }
});

test('the Create upload path skips neutral positions and sends only real sources', async () => {
  const sources = { image: [{}, { assetId: 'second-photo' }] };
  const result = await mediaGenerationSources({ media: { image: { maxFiles: 1 } } }, sources,
    () => assert.fail('a restored Library asset needs no upload'));
  assert.deepEqual(result.source_assets, [{ slot: 'image', asset_id: 'second-photo' }]);
  assert.deepEqual(result.source_keys, []);
  assert.equal(result.references.length, 1);
  assert.deepEqual(sources.image, [{}, { assetId: 'second-photo' }]);
});

import { setup as recoverySession } from './helpers/firstRunRecoveryHarness.mjs';
for (const enabled of [true,false]) test('private video navigation leaves saved bytes and references untouched across resets, edits and reloads, sync '+enabled, async t=>{
  const h = recoverySession(t,{enabled,handover:false});
  location.search='?model=other&videoFit=used';
  const keys=['alice','bob','signed-out'];
  for (const id of keys) writeCreateDraft(h.tab,id,{...draft,prompt:'Older '+id},now);
  const bytes=()=>keys.map(id=>h.tab.getItem(CREATE_DRAFT_STORAGE+':'+id));
  const before=bytes();
  assert.ok(before.every(value=>value?.includes('saved-max-rep')));
  for (const actor of [...keys,'alice']) {
    h.actor(actor);
    for(const prompt of [null,'New text']) {
      h.draft({modelId:'other',prompt});
      h.render(); await flush(); h.render(); t.mock.timers.tick(5000); await flush();
      assert.deepEqual(bytes(),before);
    }
  }
  h.freshDocument(); h.render(); await flush(); h.render(); t.mock.timers.tick(5000);
  assert.deepEqual(bytes(),before);
  assert.deepEqual(h.events,[]);
});

for (const enabled of [false, true]) {
  test(`same-mounted exit from private videoFit blocks saves until ordinary restore settles (firstRun ${enabled})`, async t => {
    const h = recoverySession(t, { enabled, handover: false });
    const key = `${CREATE_DRAFT_STORAGE}:alice`;
    const prior = {
      ...draft,
      modelId: 'kling-2.6-pro-kie',
      goal: 'video',
      prompt: 'Prior Alice draft',
      sources: { image: { assetId: 'ref-A', label: 'Ref A' } },
    };
    writeCreateDraft(h.tab, 'alice', prior, now);
    const beforeRaw = h.tab.getItem(key);
    const beforeRevision = recovery.readCreateDraftRevision(h.tab, 'alice', now);
    assert.ok(beforeRaw?.includes('ref-A'));
    assert.ok(beforeRevision);

    let writes = 0;
    const realSetItem = h.tab.setItem.bind(h.tab);
    h.tab.setItem = (k, v) => { if (k === key) writes += 1; return realSetItem(k, v); };

    // Open ?model=<original>&videoFit=bad without a ticket.
    location.search = '?model=kling-2.6-pro-kie&videoFit=bad';
    h.remote({ kind: 'ok', draft: null });
    h.draft({ modelId: 'kling-2.6-pro-kie', goal: 'video', prompt: null, sources: {} });
    h.render(); await flush();
    assert.equal(h.render().restoring, false);
    assert.equal(writes, 0);
    assert.equal(h.tab.getItem(key), beforeRaw);

    // Keep mounted, clear videoFit with delayed getFreshAccessToken, and force re-renders / edits.
    let resolveToken;
    h.token(() => new Promise(resolve => { resolveToken = resolve; }));
    location.search = '';
    const exiting = h.render();
    assert.equal(exiting.restoring, true, 'exiting privateForm enters restoring immediately');
    assert.equal(writes, 0, 'zero writes during same-mounted privateForm -> ordinary commit');
    h.draft({ modelId: 'kling-2.6-pro-kie', goal: 'video', prompt: 'Transient edit before restore', sources: {} });
    assert.equal(h.render().restoring, true);
    t.mock.timers.tick(5000); await flush();
    assert.equal(writes, 0, 'zero writes while ordinary restore token is pending');
    assert.equal(h.tab.getItem(key), beforeRaw);
    assert.equal(recovery.readCreateDraft(h.tab, 'alice').prompt, 'Prior Alice draft');
    assert.deepEqual(recovery.readCreateDraft(h.tab, 'alice').sources, { image: { assetId: 'ref-A', label: 'Ref A' } });
    assert.equal(recovery.readCreateDraftRevision(h.tab, 'alice'), beforeRevision);

    // Dispose / reload before token resolves: prior text, refs, and revision remain intact.
    h.freshDocument();
    resolveToken('late-token');
    await flush();
    assert.equal(writes, 0, 'cancelled restore after dispose must not write');
    assert.equal(h.tab.getItem(key), beforeRaw);
    assert.equal(recovery.readCreateDraftRevision(h.tab, 'alice'), beforeRevision);

    // Re-enter privateForm then exit on the same mount and let restoration complete.
    location.search = '?model=kling-2.6-pro-kie&videoFit=bad';
    h.draft({ modelId: 'kling-2.6-pro-kie', goal: 'video', prompt: null, sources: {} });
    h.reopen(async sources => ({
      restored: { image: { assetId: sources.image.assetId, previewUrl: 'https://media.invalid/ref-A', label: sources.image.label } },
      failed: [],
    }));
    let resolveSecondToken;
    h.token(() => new Promise(resolve => { resolveSecondToken = resolve; }));
    h.render(); await flush();
    assert.equal(h.render().restoring, false);
    assert.equal(writes, 0);

    location.search = '';
    assert.equal(h.render().restoring, true);
    assert.equal(writes, 0, 'zero writes before restoration completes');
    assert.equal(h.tab.getItem(key), beforeRaw);

    resolveSecondToken('fresh');
    await flush(); await flush();
    const settled = h.render();
    assert.equal(settled.restoring, false);
    assert.equal(h.currentDraft().prompt, 'Prior Alice draft');
    assert.equal(h.currentDraft().sources.image.assetId, 'ref-A');
    assert.equal(recovery.readCreateDraft(h.tab, 'alice').prompt, 'Prior Alice draft');
    assert.deepEqual(recovery.readCreateDraft(h.tab, 'alice').sources, { image: { assetId: 'ref-A', label: 'Ref A' } });
    assert.equal(recovery.readCreateDraftRevision(h.tab, 'alice'), beforeRevision);

    // Normal editing after restoration completes persists locally and remotely.
    h.draft({ ...h.currentDraft(), prompt: 'Edited after ordinary restore' });
    h.render(); await flush();
    t.mock.timers.tick(2000); await flush();
    const afterEditRaw = h.tab.getItem(key);
    const afterEditRevision = recovery.readCreateDraftRevision(h.tab, 'alice');
    assert.equal(recovery.readCreateDraft(h.tab, 'alice').prompt, 'Edited after ordinary restore');
    assert.deepEqual(recovery.readCreateDraft(h.tab, 'alice').sources, { image: { assetId: 'ref-A', label: 'Ref A' } });
    assert.notEqual(afterEditRevision, beforeRevision);
    assert.ok(h.events.some(e => Array.isArray(e) && e[0] === 'PUT' && e[1] === 'Edited after ordinary restore'));

    // Round-trip ordinary -> private -> ordinary on the same mount also blocks saves until re-restored.
    const writesBeforeRoundTrip = writes;
    location.search = '?model=kling-2.6-pro-kie&videoFit=bad';
    h.draft({ modelId: 'kling-2.6-pro-kie', goal: 'video', prompt: null, sources: {} });
    h.render(); await flush();
    assert.equal(h.render().restoring, false);
    assert.equal(writes, writesBeforeRoundTrip);

    let resolveThirdToken;
    h.token(() => new Promise(resolve => { resolveThirdToken = resolve; }));
    location.search = '';
    assert.equal(h.render().restoring, true);
    assert.equal(writes, writesBeforeRoundTrip);
    assert.equal(h.tab.getItem(key), afterEditRaw);
    assert.equal(recovery.readCreateDraftRevision(h.tab, 'alice'), afterEditRevision);
    resolveThirdToken('fresh');
    await flush(); await flush();
    assert.equal(h.render().restoring, false);
    assert.equal(h.currentDraft().prompt, 'Edited after ordinary restore');
    assert.equal(recovery.readCreateDraftRevision(h.tab, 'alice'), afterEditRevision);
  });
}

test('a local reload and the shared draft round trip preserve every supported shape', () => {
  for (const aspect of GENERATION_ASPECT_RATIOS) {
    const s = storage();
    const original = { ...draft, aspect, sources: {}, duration: '15s' };
    assert.equal(writeCreateDraft(s, 'alice', original, now), true);
    const restored = readCreateDraft(s, 'alice', now + 1);
    assert.equal(restored.aspect, aspect);
    const body = cleanDraftBody({ draft: toSharedDraft(restored) });
    assert.equal(body.ok, true);
    const shared = fromSharedDraft(body.draft);
    assert.equal(shared.aspect, aspect);
    assert.equal(shared.duration, '15s');
    assert.equal(shared.modelId, original.modelId);
  }
  for (const aspect of ['2:1', '__proto__', 'AUTO', null, 42]) {
    assert.equal(cleanCreateDraft({ ...draft, aspect }).aspect, '16:9');
    assert.equal(cleanDraftBody({ draft: { ...toSharedDraft(draft), aspect } }).draft.aspect, null);
  }
});
