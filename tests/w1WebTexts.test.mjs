import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as React from 'react';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import { ENGLISH, translator } from '../lib/i18n/translate.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const STUDIO = ['prompt-writer', 'model-picker', 'fix-my-photo', 'edit-with-words', 'bring-to-life', 'add-sound', 'storyboard', 'oddling-continuity', 'fix-my-prompt'];
const LANGUAGES = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];

// UAT ISSUE-02: the card shows on public pages too, where the in-app texts are not supplied.
test('every text of the ready card is supplied on public pages in all languages', () => {
  const keys = new Set([...read('app/veyrnox/_components/ReadyCelebration.jsx').matchAll(/'((?:app|public|wins)\.[\w.]+)'/g)].map((match) => match[1]));
  assert.ok(keys.size >= 9);
  for (const language of LANGUAGES) for (const key of keys) {
    assert.equal(typeof (language === 'en' ? ENGLISH : CATALOGS[language])[key], 'string', `${language} ${key}`);
  }
});

test('the ready card names no raw code on a public page', () => {
  for (const language of LANGUAGES) {
    const page = fixture(language, '/pricing', { signedIn: true, expose: { 'app/veyrnox/_components/ReadyCelebration.jsx': ['ReadyCard'] } });
    const { ReadyCard } = page.load('app/veyrnox/_components/ReadyCelebration.jsx');
    const html = page.render(React.createElement(ReadyCard, { item: { id: 'j', count: 1, more: 2, credits: 5, kind: 'image', target: '/app/library' }, balance: 10, motion: false, locale: language, pathname: '/pricing', t: translator(language, language === 'en' ? ENGLISH : CATALOGS[language]), onDismiss() {}, onAction() {} }));
    assert.doesNotMatch(html, /(?:app|public|wins)\.[a-z]+\./i, language);
  }
});

// UAT ISSUE-06: these skills shared one group text, so each said the same.
test('every Studio skill has its own "best for" and "output" in all languages', async () => {
  for (const language of LANGUAGES) {
    const { default: texts } = await import(`../lib/i18n/messages/app/${language}/chat.mjs`);
    for (const part of ['bestFor', 'output']) {
      const found = STUDIO.map((id) => [id, texts[`app.chat.skill.${id}.${part}`]]);
      for (const [id, text] of found) assert.ok(text?.trim(), `${language} ${id} ${part}`);
      assert.equal(new Set(found.map(([, text]) => text)).size, STUDIO.length, `${language} ${part}`);
    }
  }
});

// The project page had no way into the editor although the project holds a timeline.
test('a project with a timeline links to the editor; a brief alone does not', () => {
  const file = 'app/veyrnox/app/projects/[id]/page.js';
  const render = (timeline) => {
    const document = { schema_version: 2, brief: 'b', canvas: { aspect_ratio: '16:9', frame_rate: 30 }, timeline };
    const page = fixture('en', '/app/projects/p1', { signedIn: true, messages: { 'app.projects.openEditor': 'Open in editor' },
      states: { [file]: [{ id: 'p 1', name: 'My film' }, document, document, 1, [], null, false, false] },
      expose: { [file]: ['DocumentEditor'] } });
    return page.render(React.createElement(page.load(file).DocumentEditor, { id: 'p 1' }));
  };
  assert.match(render({ video: [] }), /href="\/app\/editor\?project=p%201"[^>]*>Open in editor</);
  assert.match(render(null), /My film/);
  assert.doesNotMatch(render(null), /\/app\/editor/);
});
