import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync('app/veyrnox/_components/TemplateCatalog.js', 'utf8');

test('the ready grid mounts a batch at a time and the live index asks for small pages', () => {
  assert.match(source, /export const READY_BATCH = 12;/);
  assert.match(source, /export const REMOTE_PAGE_SIZE = 24;/);
  assert.match(source, /const shownLocal = visibleLocal\.slice\(0, readyShown\);/);
  assert.match(source, /page_size=\$\{REMOTE_PAGE_SIZE\}/);
  assert.doesNotMatch(source, /visibleLocal\.map\(/, 'every card is mounted through shownLocal');
});

test('a new tab or search starts again from the first batch', () => {
  assert.match(source, /setProvider\(item\.id\); setQuery\(''\); setReadyShown\(READY_BATCH\);/);
  assert.match(source, /setQuery\(event\.target\.value\); setReadyShown\(READY_BATCH\);/);
});

test('card images decode off the main thread and stay lazy', () => {
  for (const file of ['app/veyrnox/_components/TemplateCatalog.js', 'app/veyrnox/_components/TemplatePreview.js']) {
    for (const img of readFileSync(file, 'utf8').match(/<img [^>]*>/g)) assert.match(img, /loading="lazy" decoding="async"/, `${file}: ${img}`);
  }
});
