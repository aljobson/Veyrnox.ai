import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { firstRunPaywallNote, FIRST_RUN_PAYWALL_KEYS } from '../app/veyrnox/_lib/hardPaywallFirstRun.mjs';

const handover = { kind: 'video', modelId: 'm1', prompt: 'a cat' };
const models = [{ id: 'm1', name: 'Model One', credits: 12 }, { id: 'm2', name: 'Two', credits: 0 }];
const base = { enabled: true, handover, models, live: true };

test('no kept words, or the switch off: nothing is added', () => {
  assert.deepEqual(firstRunPaywallNote({ ...base, handover: null }), { kind: 'none' });
  assert.deepEqual(firstRunPaywallNote({ ...base, handover: undefined }), { kind: 'none' });
  assert.deepEqual(firstRunPaywallNote({ ...base, enabled: false }), { kind: 'none' });
});

test('kept words and a live catalog price: saved, with the catalog credits', () => {
  assert.deepEqual(firstRunPaywallNote(base), { kind: 'savedPrice', model: 'Model One', credits: 12 });
});

test('a price that is not known is never quoted: the note only says the words are saved', () => {
  assert.deepEqual(firstRunPaywallNote({ ...base, live: false }), { kind: 'saved' });
  assert.deepEqual(firstRunPaywallNote({ ...base, handover: { ...handover, modelId: 'gone' } }), { kind: 'saved' });
  for (const credits of [0, -1, 1.5, Number.NaN, '12', null, undefined]) {
    assert.deepEqual(firstRunPaywallNote({ ...base, models: [{ id: 'm1', name: 'M', credits }] }), { kind: 'saved' }, String(credits));
  }
});

test('every locale carries both strings, with the placeholders the price one needs', () => {
  const dir = new URL('../lib/i18n/messages/app/', import.meta.url);
  const locales = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  assert.equal(locales.length, 11);
  for (const locale of locales) {
    const text = readFileSync(new URL(`${locale}/credits-hard-paywall.mjs`, dir), 'utf8');
    for (const key of FIRST_RUN_PAYWALL_KEYS) assert.ok(text.includes(`"${key}"`), `${locale}: ${key}`);
    const line = text.split('\n').find((row) => row.includes('"app.hardPaywall.firstRun.savedPrice"'));
    assert.ok(line.includes('{credits}') && line.includes('{model}'), `${locale}: placeholders`);
  }
});

test('the paywall shows the note only behind firstRun and reads the kept words by account', () => {
  const gate = readFileSync(new URL('../app/veyrnox/_components/HardPaywallGate.jsx', import.meta.url), 'utf8');
  assert.match(gate, /HardPaywallFirstRunNote/);
  const template = readFileSync(new URL('../app/veyrnox/app/template.js', import.meta.url), 'utf8');
  assert.match(template, /appRuntimeFlag\('firstRun'\)/);
  const note = readFileSync(new URL('../app/veyrnox/_components/HardPaywallFirstRunNote.jsx', import.meta.url), 'utf8');
  assert.match(note, /readFirstRunHandover\(/);
});
