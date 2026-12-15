// What keeps the Studio card's Open and Chat's Send on a narrow screen, in every language. The widths themselves are
// measured in a real browser by e2e/authenticated-chat-width.spec.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { fromFallback } from '../app/veyrnox/_lib/useCatalog.js';

const CONTROLS = 'app/veyrnox/_components/chat/ComposerControls.js';
const CARDS = 'app/veyrnox/_components/chat/StudioDraftCards.js';

test('a Studio card shows its whole prompt and is never wider than the chat', async () => {
  const model = fromFallback().find(item => item.kind === 'image');
  const prompt = `${'A quiet harbour at sunrise, '.repeat(60)}\n\n${'x'.repeat(400)}`;
  const { load, render } = fixture('en', '/app/chat', { messages: await appMessagesFor('en') });
  const html = render(React.createElement(load(CARDS).StudioDraftCards, { text: `\`\`\`studio\n${JSON.stringify({ model: model.id, prompt })}\n\`\`\``, models: [model] }));
  // A grid without columns is as wide as its longest line; one column of minmax(0, 1fr) is as wide as the chat.
  assert.match(html, /<ul class="[^"]*\bgrid grid-cols-1\b/);
  // The whole prompt wraps inside that column, also a word that is longer than the line, and keeps its own lines. Nothing is cut.
  assert.match(html, /<span class="min-w-0 [^"]*">/);
  const [, style, shown] = /class="([^"]*)">(A quiet harbour[^<]*)</.exec(html);
  assert.equal(shown, prompt);
  assert.match(style, /\bwhitespace-pre-wrap wrap-anywhere\b/);
  assert.doesNotMatch(html, /truncate|line-clamp|overflow-hidden/);
});

test('in the composer row the two labels give way; @, Send and Stop keep their size', async () => {
  for (const { code } of LOCALES) {
    const { load, render } = fixture(code, '/app/chat', { messages: await appMessagesFor(code) });
    const { AgentComposerBar } = load(CONTROLS);
    for (const busy of [false, true]) {
      const html = render(React.createElement(AgentComposerBar, { agentMode: 'auto', skillIds: [], busy, canSend: true, sendLabel: 'Send' }));
      const buttons = html.match(/<button[^>]*>/g);
      assert.equal(buttons.length, 4, code);
      for (const menu of buttons.slice(0, 2)) assert.match(menu, /\bmin-h-11 min-w-11 max-w-full\b/, code);
      assert.equal(html.match(/<div class="min-w-11 sm:relative sm:shrink-0">/g).length, 2, code);
      assert.match(buttons[2], /\bsize-11 shrink-0\b/, code);
      assert.match(buttons[3], busy ? /\bmin-h-11 min-w-11 shrink-0\b/ : /\bsize-12 shrink-0\b/, code);
    }
  }
});
