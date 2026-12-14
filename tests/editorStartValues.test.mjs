import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { englishAppImports } from './helpers/appI18nStub.mjs';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';
import * as effects from '../app/veyrnox/_lib/editorEffects.mjs';
import * as sequence from '../app/veyrnox/_lib/editorSequence.mjs';
import { ORIGINAL_AUDIO, originalAudioBlob } from '../app/veyrnox/_lib/editorOriginalAudio.mjs';

const helperCopy = { helperCopy: (t, locale, text) => text };
function effectPanel() {
  const h = hookHarness();
  const { CatalogPanel } = h.load('app/veyrnox/_components/editor/CatalogPanel.js', { ...englishAppImports,
    '../../../../lib/i18n/helperCopy.mjs': helperCopy, '../../../../lib/i18n/translate.mjs': { tOr: (t, key, fallback) => fallback },
    './EditorControls': { NumberControl: 'number-control' }, '../../_lib/editorSequence.mjs': sequence, '../../_lib/editorEffects.mjs': effects,
    '../../_lib/editorGraphics.mjs': { SHAPES: [] }, '../../_lib/editorPresets.mjs': { EDIT_TEMPLATE_CATALOG: [] } });
  let tl = sequence.addSequenceMedia(sequence.emptySequence(), { id: 'm1', kind: 'video', name: 'Clip', frames: 90, width: 1280, height: 720, hasAudio: false });
  tl = sequence.addSequenceClip(tl, 'video', 'm1');
  const tree = () => nodes(h.render(CatalogPanel, { panel: 'Effects', tl, selected: { track: 'video', id: tl.video[0].id }, frame: 0, apply: change => { tl = change(tl); assert.equal(tl.error, undefined); return tl; } }));
  return { choose(id) { tree().find(node => node.props?.kind === undefined && node.props?.onChoose || node.props?.items).props.onChoose(id); return tl.video[0].effect; },
    control: () => tree().find(node => node.type === 'number-control').props };
}

test('Negative starts at full strength, other effects start at half, and the control shows it', () => {
  const panel = effectPanel();
  assert.equal(panel.control().value, 0.5);
  assert.deepEqual(panel.choose('negative'), { type: 'negative', intensity: 1 });
  assert.equal(panel.control().value, 1);
  assert.deepEqual(panel.choose('sepia'), { type: 'sepia', intensity: 0.5 });
  assert.equal(panel.control().value, 0.5);
});

test('a strength the person chose is kept for every effect', () => {
  const panel = effectPanel();
  panel.control().onChange(0.5);
  assert.deepEqual(panel.choose('negative'), { type: 'negative', intensity: 0.5 });
  panel.control().onChange(0);
  assert.deepEqual(panel.choose('sepia'), { type: 'sepia', intensity: 0 });
});

test('a built-in sound starts at the playhead', async () => {
  const workspace = readFileSync(new URL('../app/veyrnox/_components/editor/MultitrackWorkspace.js', import.meta.url), 'utf8');
  const handler = workspace.match(/<OriginalAudioPanel disabled=\{disabled\} onIngest=\{([^}]*(?:\{[^}]*\}[^}]*)?)\} \/>/)?.[1];
  assert.ok(handler);
  const place = async frame => {
    const calls = [], ingest = (...args) => { calls.push(args); };
    const onIngest = new Function('ingest', 'frame', 'SEQUENCE_MAX', `return ${handler}`)(ingest, frame, sequence.SEQUENCE_MAX);
    const h = hookHarness();
    const { OriginalAudioPanel } = h.load('app/veyrnox/_components/editor/OriginalAudioPanel.js', { ...englishAppImports, '../Button': { Button: 'button' }, '../AudioBar': { VxAudio: 'audio' },
      '../../../../lib/i18n/translate.mjs': { tOr: (t, key, fallback) => fallback, pluralKey: (t, locale, key) => key }, '../../_lib/editorOriginalAudio.mjs': { ORIGINAL_AUDIO, originalAudioBlob },
      '../../_lib/editorStoredLabels.mjs': { originalFolder: value => value, ORIGINAL_CREDIT: 'credit', ORIGINAL_USAGE: 'usage' } });
    const buttons = nodes(h.render(OriginalAudioPanel, { disabled: false, onIngest })).filter(node => node.type === 'button');
    await buttons[1].props.onClick();
    const [file, name, , , details, options = {}] = calls[0];
    assert.equal(details.originalAudio.presetId, ORIGINAL_AUDIO[0].id);
    const frames = Math.round(ORIGINAL_AUDIO[0].seconds * 30), media = { id: 'm1', kind: 'audio', name, frames, hasAudio: true };
    let tl = sequence.addSequenceMedia(sequence.emptySequence(), media);
    tl = sequence.addSequenceClip(tl, 'audio', 'm1', { start: 0 });
    tl = sequence.addSequenceClip(tl, 'audio', 'm1', options);
    assert.equal(tl.error, undefined); assert.ok(file.size > 44);
    return tl.audio[1];
  };
  assert.equal((await place(45)).start, 45, 'also when another sound is already there');
  assert.equal((await place(0)).start, 0);
  const last = await place(sequence.SEQUENCE_MAX);
  assert.deepEqual([last.start, last.len], [sequence.SEQUENCE_MAX - 1, 1]);
});
