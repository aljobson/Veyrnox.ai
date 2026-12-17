import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const FILE = 'app/veyrnox/_components/SourcePickers.js';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const media = { image: { required: true, minSide: 300, maxSide: 4096 } };
async function pickers(props, locale = 'en') {
  const f = fixture(locale, '/app/create', { messages: await appMessagesFor(locale) });
  return f.render(createElement(f.load(FILE).SourcePickers, { media, sources: {}, onPick() {}, onLibrary() {}, ...props }));
}
const element = (html, inner) => html.slice(html.lastIndexOf('<', html.indexOf(inner)), html.indexOf(inner));

// Without a column rule the one phone column is as wide as its longest unbroken line, and the page with it.
test('the creative tool page gives its phone column the width of the screen', () => {
  assert.match(read('app/veyrnox/_components/CreativeFeatureStudio.js'), /<div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-\[minmax\(0,1fr\)_380px\]">/);
});

test('the upload rules wrap in full; only a picked file name is shortened', async () => {
  for (const locale of ['en', 'de', 'ru', 'ar']) {
    const hint = (await appMessagesFor(locale))['app.create.sources.image.hint'];
    assert.doesNotMatch(element(await pickers({}, locale), hint), /truncate/, locale);
  }
  const html = await pickers({ sources: { image: { file: { name: 'a-long-name.png', size: 2048 }, previewUrl: 'blob:one' } } });
  assert.match(element(html, 'a-long-name.png'), /truncate/);
});

test('the text beside a chosen picture keeps a readable width and the buttons wrap below it', async () => {
  const html = await pickers({ sources: { image: { assetId: 'one', label: 'One', previewUrl: 'https://example.test/one.png' } } });
  assert.match(html, /<\/?img[^>]*>\s*<div class="min-w-0 grow basis-\[calc\(100%-5rem\)\] sm:basis-40">/);
  assert.match(html, /class="mt-3 flex flex-wrap /);
});

test('a refused file is never called ready', async () => {
  const one = { image: { assetId: 'one', label: 'One', previewUrl: 'https://example.test/one.png' } };
  assert.match(await pickers({ sources: one }), /Ready · using your library asset/);
  const refused = await pickers({ sources: one, refused: true });
  assert.doesNotMatch(refused, /Ready/);
  assert.match(refused, /File not accepted\. Choose another one\./);
  const two = { image: [one.image, { file: { name: 'two.png', size: 2048 }, previewUrl: 'blob:two' }] };
  const several = await pickers({ media: { image: { maxFiles: 3 } }, sources: two, refused: true });
  assert.doesNotMatch(several, /Ready ·|File not accepted/, 'the server does not say which of several files it was');
});

test('a long legal heading breaks inside a word instead of leaving the screen', async () => {
  const moduleMocks = { '../../veyrnox/layout': { __esModule: true, default: ({ children }) => children } };
  for (const locale of ['de', 'ru', 'ar']) {
    const f = fixture(locale, '/legal/privacy', { moduleMocks });
    const { LegalPage } = f.load('app/legal/_lib/Legal.js');
    const html = f.render(createElement(LegalPage, { title: 'TITLE', locale, document: 'privacy', c: key => key === 'company' ? '' : key }));
    assert.match(html, /class="max-w-\[68ch\][^"]* wrap-break-word \[&amp;_h1\]:hyphens-auto \[&amp;_h2\]:hyphens-auto"/, locale);
  }
});
