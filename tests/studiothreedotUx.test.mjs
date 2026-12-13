import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const search = source('app/veyrnox/_components/SiteSearch.js');
const library = source('app/veyrnox/_components/LibraryPicker.js');
const pickers = source('app/veyrnox/_components/SourcePickers.js');

test('global search offers useful starts and a recoverable no-result state', () => {
  assert.match(search, /Where do you want to go\?/);
  assert.match(search, /SEARCH_STARTERS\.map/);
  assert.match(search, /No exact match for/);
  assert.match(search, /Clear search/);
  assert.match(search, /Browse tools/);
  assert.match(search, /inputRef\.current\?\.focus\(\)/);
});

test('the Library picker distinguishes loading, empty and error recovery', () => {
  assert.match(library, /items == null/);
  assert.match(library, /items\.length === 0/);
  assert.match(library, /error &&/);
  assert.match(library, /retryLibrary/);
  assert.match(library, /loadRef\.current\?\.\(\)/);
});

test('source selection states exactly when transfer begins', () => {
  assert.match(pickers, /READY ON THIS DEVICE · UPLOAD STARTS AFTER PRICE CONFIRMATION/);
  assert.match(pickers, /READY · USING YOUR LIBRARY ASSET/);
  assert.match(pickers, /function fileSize\(bytes\)/);
  assert.match(pickers, /picked\.file\.size/);
});
