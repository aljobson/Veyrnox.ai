// Owner product rule: text people see says "Create", never "Make".
// Reads every English catalogue, so a new Make, Makes or Making fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FORBIDDEN = /\b(?:make|makes|making)\b/i;

// Neutral uses: nothing is being created. Value = the exact words that may stay.
const ALLOWED = {
  'presets.fidelity.modelSwitch': 'makes this a custom run',
  'app.editor.filters.help': 'makes one edit for Undo',
  'app.editor.lyrics.help': 'It makes no paid request',
  'app.editor.project.restoreHelp': 'Restoring makes a new version',
  'app.editor.simple.analysis': 'before making cuts',
  'app.smartCut.explainer.speech': 'makes no new external call',
  'app.smartCut.explainer.local': 'makes no analysis upload',
};

// Legal text is changed only by legal review.
const catalogues = readdirSync('lib/i18n', { recursive: true }).map(name => `lib/i18n/${name}`)
  .filter(path => /(?:\/en\/.+|\/en|English)\.mjs$/.test(path) && !path.includes('/legal/'));

function strings(value, key = '', out = []) {
  if (typeof value === 'string') out.push([key, value]);
  else if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) strings(child, name, out);
  return out;
}

const english = (await Promise.all(catalogues.map(async path => {
  const module = await import(pathToFileURL(path));
  return Object.values(module).flatMap(value => strings(value).map(([key, text]) => ({ path, key, text })));
}))).flat();

test('the check reads the English catalogues and knows the forbidden words', () => {
  assert.ok(catalogues.length > 40 && english.length > 5000, `${catalogues.length} files, ${english.length} texts`);
  for (const text of ['Make a song', 'It makes a clip', 'Making parts…']) assert.match(text, FORBIDDEN);
  for (const text of ['Create a song', 'Makeup', 'Film-maker']) assert.doesNotMatch(text, FORBIDDEN);
});

test('English catalogue text says Create, never Make, makes or Making', () => {
  const problems = english.filter(({ key, text }) => FORBIDDEN.test(ALLOWED[key] ? text.replace(ALLOWED[key], '') : text))
    .map(({ path, key, text }) => `${path} ${key}: ${text}`);
  assert.deepEqual([...new Set(problems)], []);
});

test('every allowed use still exists', () => {
  for (const [key, words] of Object.entries(ALLOWED)) {
    assert.ok(english.some(item => item.key === key && item.text.includes(words)), `${key} no longer says "${words}"; delete it from ALLOWED`);
  }
});

test('the spare copy of the clip-length error matches the catalogue', () => {
  const text = english.find(item => item.key === 'app.create.error.duration_not_supported').text;
  assert.ok(readFileSync('app/veyrnox/_lib/createErrors.js', 'utf8').includes(text));
});
