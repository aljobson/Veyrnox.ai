import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMusic, musicHookHarness } from './helpers/musicCreateHookHarness.mjs';
import { capSunoText } from '../app/veyrnox/_components/music/musicSunoForm.js';
const base = 'app/veyrnox/_components/';
const i18n = { useI18n: () => ({ t: key => key, locale: 'en' }) };
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...nodes(tree.props?.children)];
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join('');
  if (tree && typeof tree === 'object') return text(tree.props?.children);
  return typeof tree === 'string' || typeof tree === 'number' ? String(tree) : '';
}

test('R1: vocals toggle keeps a stable instrumental accessible name that includes its visible label (WCAG 2.5.3)', () => {
  const { MusicCreateControlsRow } = loadMusic(`${base}music/MusicCreateControlsRow.jsx`, {
    '../../../../components/I18nProvider': i18n, '../create/ControlChip': { ControlChip: 'chip' }, './MusicCreateSession': { useMusicCreateSession: () => ({}) },
  });
  for (const [instrumental, locked, expected] of [[false, false, false], [true, false, true], [false, true, true]]) {
    const chip = nodes(MusicCreateControlsRow({ instrumental, locked })).find(node => node.type === 'chip');
    assert.equal(chip.props.label, 'app.music.suno.instrumental');
    assert.equal(chip.props.value, expected ? undefined : 'app.music.suno.vocals');
    assert.equal(chip.props.pressed, expected);
    assert.equal(chip.props.disabled, locked);
    assert.equal(chip.props.icon, expected ? 'musicNote' : 'microphone');
  }
});

test('R3: desktop popover returns focus for Escape/close, never for Tab or outside pointer', () => {
  const previousWindow = globalThis.window, previousDocument = globalThis.document;
  const listeners = new Map();
  globalThis.window = { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  globalThis.document = { addEventListener: (name, callback) => listeners.set(name, callback), removeEventListener: name => listeners.delete(name) };
  try {
    const h = musicHookHarness();
    const { ControlPopover } = loadMusic(`${base}create/ControlPopover.jsx`, { react: h.hooks, './ControlChip': { ControlChip: 'chip' } });
    const render = () => h.render(() => ControlPopover({ label: 'Style', closeLabel: 'Close' }));
    let focused = 0;
    const initial = render();
    initial.props.ref.current = { contains: () => false };
    nodes(initial).find(node => node.type === 'chip').props.buttonRef.current = { focus: () => focused++ };
    const open = () => { nodes(render()).find(node => node.type === 'chip').props.onClick(); return render(); };
    for (const dismissal of ['blur', 'pointer', 'escape', 'close']) {
      const tree = open();
      // A null relatedTarget (e.g. an inner button disabling or unmounting on click) must not close the popover.
      if (dismissal === 'blur') {
        nodes(tree).find(node => node.props?.role === 'dialog').props.onBlur({ relatedTarget: null });
        assert.equal(nodes(render()).some(node => node.props?.role === 'dialog'), true);
        nodes(tree).find(node => node.props?.role === 'dialog').props.onBlur({ relatedTarget: {} });
      }
      if (dismissal === 'pointer') listeners.get('pointerdown')({ target: {} });
      if (dismissal === 'escape') listeners.get('keydown')({ key: 'Escape', preventDefault() {} });
      if (dismissal === 'close') nodes(tree).find(node => node.props?.['aria-label'] === 'Close').props.onClick();
      assert.equal(nodes(render()).some(node => node.props?.role === 'dialog'), false);
      assert.equal(focused, dismissal === 'escape' ? 1 : dismissal === 'close' ? 2 : 0);
    }
  } finally { globalThis.window = previousWindow; globalThis.document = previousDocument; }
});

test('R3: sheet distinguishes Escape from backdrop dismissal; other modals retain focus restoration', () => {
  const source = readFileSync(`${base}create/ControlPopover.jsx`, 'utf8');
  assert.match(source, /restoreFocus: event\?\.type === 'cancel'/);
  const modal = readFileSync(`${base}Modal.js`, 'utf8');
  assert.match(modal, /restoreFocusRef\?\.current !== false/);
  assert.match(modal, /if \(restoreFocus && previous\?\.isConnected\) previous.focus\(\)/);
  assert.match(modal, /if \(!restoreFocus && dialog.contains\(document.activeElement\)\) document.activeElement.blur\(\)/);
});

test('R7: only non-Suno prompts have the browser UTF-16 maxLength limit', () => {
  const h = musicHookHarness();
  const { MusicPromptBox } = loadMusic(`${base}music/MusicPromptBox.jsx`, { react: h.hooks, '../../../../components/I18nProvider': i18n });
  for (const limitByCodePoint of [true, false]) {
    const tree = h.render(() => MusicPromptBox({ value: '', max: 5, limitByCodePoint }));
    assert.equal(nodes(tree).find(node => node.type === 'textarea').props.maxLength, limitByCodePoint ? undefined : 5);
  }
  const astral = '\u{20000}';
  assert.equal(capSunoText(astral.repeat(6), 5), astral.repeat(5));
  assert.match(readFileSync(`${base}music/SunoSimpleFields.jsx`, 'utf8'), /<MusicPromptBox limitByCodePoint[\s\S]*?setDescription\(capSunoText\(value, (?:promptMax|editPromptMax)\)\)/);
  assert.doesNotMatch(readFileSync(`${base}music/MusicSimpleFields.jsx`, 'utf8'), /limitByCodePoint/);
});

function action(session = {}, props = {}) {
  const { MusicCreateAction } = loadMusic(`${base}music/MusicCreateAction.jsx`, {
    '../../../../components/I18nProvider': i18n,
    './MusicCreateSession': { useMusicCreateSession: () => ({ entitlements: { available: true }, signedIn: true, ...session }) },
    '../HardPaywallFlag': { usePaidPress: () => (_, send) => send },
    './useMusicAutoQuote': { useMusicAutoQuote: () => ({}) },
    './musicCreateCopy': { sunoError: () => 'draft save failed' },
    '../../../../lib/i18n/translate.mjs': { pluralKey: () => 'credits' },
  });
  return MusicCreateAction({ hasSharedSlot: true, ...props });
}
test('R4/R5: pending confirmations hide the generic banner, and only a visible autosave error offers Retry', () => {
  assert.match(readFileSync(`${base}music/MusicServerStudio.jsx`, 'utf8'), /error && !pendingConfirmation && !signedOut/);
  const custom = { status: 'error', error: 'save_failed', draft: { revision: 1 }, retry() {} };
  const retryCount = tree => nodes(tree).filter(node => node.type === 'button' && node.props.onClick === custom.retry).length;
  assert.equal(retryCount(action({}, { custom })), 1);
  for (const [session, props] of [
    [{ entitlements: { available: false } }, {}], [{ pendingConfirmation: { userId: 'original' }, accountMatches: true }, {}],
    [{ quote: { affordable: false, total_credits: 18, expires_at: new Date().toISOString() } }, {}],
    [{}, { hasSharedSlot: false }], [{}, { missing: 'Confirm lyric rights' }],
  ]) assert.equal(retryCount(action(session, { custom, ...props })), 0);
});

test('R6: manual draft save stays available while dirty, but disabled for saving/conflict and hidden pending confirmation', () => {
  const saveNow = () => {};
  const custom = { dirty: true, status: 'dirty', draft: { revision: 1 } };
  const findSave = tree => nodes(tree).find(node => node.type === 'button' && node.props.onClick === saveNow);
  assert.equal(findSave(action({}, { custom, onSaveNow: saveNow })).props.disabled, false);
  for (const patch of [{ status: 'saving' }, { conflict: {} }]) assert.equal(findSave(action({}, { custom: { ...custom, ...patch }, onSaveNow: saveNow })).props.disabled, true);
  assert.equal(findSave(action({ pendingConfirmation: {}, accountMatches: true }, { custom, onSaveNow: saveNow })), undefined);
  const source = readFileSync(`${base}music/CustomDraftFields.jsx`, 'utf8');
  assert.match(source, /onSaveNow=\{custom.saveNow\}/);
  assert.match(source, /instrumental \? <p[^>]*>\{t\('app.music.suno.instrumentalPrivateNote'\)\}/);
});

test('R2/R8: attribution and disclosures are real popover content; template removal is disabled while busy', () => {
  const imports = { '../../../../components/I18nProvider': i18n, '../create/ControlPopover': { ControlPopover: 'popover' }, '../../../../lib/i18n/translate.mjs': { tOr: (_t, _key, fallback) => fallback }, '../../../../lib/musicDiscover.js': { normalizeMusicSampleMix: value => value, isDefaultMusicSampleMix: () => false } };
  const { LicensedTemplateCard } = loadMusic(`${base}music/LicensedTemplateCard.jsx`, imports);
  const template = { title: 'Song', creator: 'Creator', license: 'CC BY', category: 'Jazz', attribution: 'Full attribution' };
  const tree = LicensedTemplateCard({ template });
  assert.ok(text(tree).includes('Creator · CC BY'));
  const details = nodes(tree).find(node => node.type === 'popover');
  assert.equal(details.props.iconOnly, true); assert.equal(details.props.label, 'app.music.suno.creditDetails');
  assert.ok(text(details).includes('Full attribution')); assert.ok(text(details).includes('musicDiscover.lic.template.note'));
  const { MusicSampleSeedCard } = loadMusic(`${base}music/MusicSampleSeedCard.jsx`, imports);
  const sample = MusicSampleSeedCard({ seed: { ...template, bpm: 90 }, mix: { tempo: 1, drums: 50, bass: 50, melody: 50 } });
  assert.ok(text(nodes(sample).find(node => node.type === 'popover')).includes('app.music.suno.seedPreviewNote'));
  for (const card of [tree, sample]) assert.equal(nodes(card).some(node => node.props?.title), false);
  for (const file of ['SunoSimpleFields', 'MusicSimpleFields']) assert.match(readFileSync(`${base}music/${file}.jsx`, 'utf8'), /<LicensedTemplateCard disabled=\{Boolean\(busy\)\}/);
});

test('R3: Modal defaults to restoring focus and the opt-in dismissal can suppress it', () => {
  const previousDocument = globalThis.document, previousObserver = globalThis.MutationObserver;
  try {
    for (const restoreFocusRef of [undefined, { current: true }, { current: false }]) {
      const effects = [], calls = [];
      const original = { isConnected: true, focus: () => calls.push('restore') };
      const field = { blur: () => { calls.push('blur'); globalThis.document.activeElement = globalThis.document.body; } };
      globalThis.document = { activeElement: original, body: {}, querySelector: () => null };
      globalThis.MutationObserver = class { observe() {} disconnect() {} };
      const { Modal } = loadMusic(`${base}Modal.js`, { react: { useRef: value => ({ current: value }), useEffect: callback => effects.push(callback) } });
      let cancelArgs;
      const tree = Modal({ restoreFocusRef, onCancel(...args) { cancelArgs = args; } });
      const event = { type: 'cancel', preventDefault() {} };
      tree.props.onCancel(event);
      assert.deepEqual(cancelArgs, restoreFocusRef ? [event] : []);
      tree.props.ref.current = {
        open: false,
        showModal() { this.open = true; globalThis.document.activeElement = field; },
        close: () => calls.push('close'), contains: element => element === field,
      };
      const cleanup = effects[0](); cleanup();
      assert.deepEqual(calls, restoreFocusRef?.current === false ? ['blur', 'close'] : ['close', 'restore']);
    }
  } finally { globalThis.document = previousDocument; globalThis.MutationObserver = previousObserver; }
});

test('Enter in a form field never presses the priced Create button', () => {
  const studio = readFileSync(new URL('../app/veyrnox/_components/music/MusicServerStudio.jsx', import.meta.url), 'utf8');
  // Implicit form submission must not confirm a held quote: credits move only on an explicit press.
  assert.match(studio, /<form onSubmit=\{event => event\.preventDefault\(\)\}/);
  assert.doesNotMatch(studio, /onSubmit=[^\n]*data-priced-create-press/);
});

test('the balance shows once (app top bar) and every Make a Song control is at least 44 px', () => {
  const read = file => readFileSync(new URL(`../app/veyrnox/_components/${file}`, import.meta.url), 'utf8');
  const studio = read('music/MusicServerStudio.jsx');
  assert.doesNotMatch(studio, /data-testid="music-credits"/, 'no second balance on the page');
  assert.match(studio, /data-testid="song-workbench" data-balance=\{entitlements\?\.balance \?\? undefined\}/);
  for (const file of ['create/ControlChip.jsx', 'create/ControlPopover.jsx', 'create/PricedCreateButton.jsx', 'music/MusicServerStudio.jsx', 'music/MusicCreateControlsRow.jsx', 'music/MusicCreateAction.jsx', 'music/MusicCreateResults.jsx', 'music/MusicPromptBox.jsx', 'music/MusicLyricsToolbar.jsx', 'music/LyricsFocusEditor.jsx', 'music/MusicCreationModeTabs.jsx', 'music/CustomDraftFields.jsx', 'music/SunoCustomDraftFields.jsx', 'music/MusicSimpleFields.jsx', 'music/SunoSimpleFields.jsx', 'music/MusicDescribeRestoredNotice.jsx']) {
    assert.doesNotMatch(read(file), /\bmin-h-(?:[0-9]|10)\b(?![.\]])|\bh-(?:[6-9]|10) w-(?:[6-9]|10)\b/, `${file} has no control under 44 px`);
  }
});

test('mode=custom initializes Custom mode on first render and Custom Instrumental hides lyric-rights checkbox', async () => {
  let challengesEnabled = true;
  const challenge = { id: 'today' };
  const createPage = loadMusic('app/veyrnox/app/music/create/page.js', {
    '../../../_components/music/MusicCreateStudio': { MusicCreateStudio: () => null },
    '../../../../../lib/i18n/server': { getT: async () => ({ t: key => key }) },
    '../../../../../lib/musicBackend.js': { musicUiEnabled: () => true, musicSourcesEnabled: () => true },
    '../../../../../lib/musicDiscover.js': { getMusicDiscoverSeed: () => null, normalizeMusicSampleMix: v => v },
    '../../../../../lib/licensedTrackTemplates.js': { licensedTemplateFor: () => null },
    '../../../../../lib/musicRuntime.js': { musicRuntimeFlag: flag => challengesEnabled && flag === 'dailyChallenge' },
    '../../../../../lib/musicDailyChallenge.js': { musicDailyChallengeForId: id => id === challenge.id ? challenge : null },
  });
  assert.equal((await createPage.default({ searchParams: { mode: 'custom' } })).props.initialMode, 'custom');
  assert.equal((await createPage.default({ searchParams: {} })).props.initialMode, 'simple');
  const searchParams = { mode: 'custom', challenge: challenge.id };
  const enabled = (await createPage.default({ searchParams })).props;
  assert.deepEqual(enabled.challengeSeed, challenge);
  assert.equal(enabled.initialMode, 'simple');
  challengesEnabled = false;
  const disabled = (await createPage.default({ searchParams })).props;
  assert.equal(disabled.challengeSeed, null);
  assert.equal(disabled.initialMode, 'custom');

  const h = musicHookHarness();
  let draftStyles = 'Dusty jazz drums, upright bass';
  const { CustomDraftFields } = loadMusic(`${base}music/CustomDraftFields.jsx`, {
    react: h.hooks,
    'next/link': { default: 'a' },
    '../../../../components/I18nProvider': i18n,
    './MusicDurationField': { MusicDurationField: 'duration' },
    './useMusicDuration': { useMusicDuration: () => [60, () => {}] },
    './MusicDescribeRestoredNotice': { MusicDescribeRestoredNotice: 'restored' },
    './musicWriting': { augmentMusicStyle: v => v },
    './MusicAdvancedDirectionFields': {
      canMergeMusicStyleDirection: () => true,
      mergeMusicStyleDirection: (s, next) => `${s}\n[Smart direction: Voice: ${next.voice}]`,
      MusicAdvancedDirectionFields: 'direction',
    },
    './musicStyleDirection': {
      replaceMusicStyleText: (s, textValue) => textValue,
      splitMusicStyleDirection: s => ({ text: s, direction: { voice: s.includes('Voice: Instrumental') ? 'Instrumental' : '' } }),
    },
    './MusicCreateControlsRow': { MusicCreateControlsRow: 'controls-row', MusicModelChoices: 'model-choices' },
    './MusicCreateAction': { MusicCreateAction: 'create-action' },
    './MusicLyricsToolbar': { MusicLyricsToolbar: 'lyrics-toolbar' },
    './useMusicLyricsAssistant': { useMusicLyricsAssistant: () => ({ proposal: null }) },
    './MusicCreateSession': { useMusicCreateSession: () => ({ pendingConfirmation: null }) },
    './musicCreateCopy': { sunoError: () => '' },
  });
  const entitlements = {
    models: [{ id: 'ace-step-1.5', name: 'ACE-Step 1.5', instrumental_only: false, generation_modes: ['simple', 'custom'], available: true, controls: {} }],
    custom_drafts: { lyrics_max: 3000, styles_max: 500, title_max: 80 },
  };
  const custom = {
    loaded: true, loadFailed: false, status: 'saved', dirty: false, conflict: null, restored: false, previousText: null,
    draft: { id: 'draft-1', model_id: 'ace-step-1.5', lyrics: '', styles: draftStyles, title: 'After Hours', revision: 8 },
    update: (field, val) => { if (field === 'styles') { draftStyles = typeof val === 'function' ? val(draftStyles) : val; custom.draft.styles = draftStyles; } },
    saveNow: async () => custom.draft, saveBeforeLeave: async () => true, retry() {}, clearDraft() {}, copyPreviousText() {}, loadNewer() {}, keepMine() {},
  };
  const renderCustom = () => h.render(() => CustomDraftFields({
    custom, entitlements, busy: '', clearQuote() {}, quoteRevisionNow: () => 0, reviewQuote: async () => null, hasSharedSlot: true,
  }));
  const before = renderCustom();
  assert.equal(nodes(before).filter(node => node.type === 'input' && node.props?.type === 'checkbox').length, 1);
  const row = nodes(before).find(node => node.type === 'controls-row');
  assert.equal(row.props.instrumental, false);
  row.props.onInstrumental(true);
  const after = renderCustom();
  assert.equal(nodes(after).find(node => node.type === 'controls-row').props.instrumental, true);
  assert.equal(nodes(after).filter(node => node.type === 'input' && node.props?.type === 'checkbox').length, 0);
});
