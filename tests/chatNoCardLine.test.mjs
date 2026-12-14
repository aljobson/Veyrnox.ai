// A finished reply whose Studio block gives no card shows one fixed line with a link to Create, in every app language.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasBlockWithoutCard, replyText } from '../app/veyrnox/_lib/studioSkills.js';
import { renderScenario } from './helpers/appI18nRemainder.mjs';

const LANGUAGES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
const model = { id: 'm', name: 'M', kind: 'image', credits: 3, media: {} };
const block = (id, prompt = 'a fox') => `\`\`\`studio\n{"model":"${id}","prompt":"${prompt}"}\n\`\`\``;
const messagesFor = async (l) => (await import(`../lib/i18n/messages/app/${l}/chat.mjs`)).default;
const show = (locale, messages, props) => renderScenario({ area: 'drafts', name: 'StudioDraftCards', props: { models: [model], ...props } }, locale, messages);
const all = async (l) => ({ ...(await import(`../lib/i18n/messages/${l}.mjs`)).default, ...(await messagesFor(l)) });

test('a block that gives no card is found: unknown model, no prompt, broken, cut, or one too many', () => {
  const without = {
    'unknown model': block('no-such-model'), 'no prompt': '```studio\n{"model":"m"}\n```', 'not JSON': '```studio\nnot json\n```',
    cut: 'Hi.\n\n```studio\n{"model":"m","prompt":"a fo', 'on one line': '```studio {"model":"m","prompt":"a fox"}```',
    'only its opening': 'Hi.\n\n```studi', 'next to a card': `${block('m')}\n\n${block('gone')}`, 'a seventh card': Array(7).fill(block('m')).join('\n'),
  };
  for (const [why, text] of Object.entries(without)) assert.equal(hasBlockWithoutCard(text, [model]), true, why);
});

test('an ordinary reply, another code block or a block with its card has no such line', () => {
  for (const text of ['', null, undefined, 'A teapot is round.', 'Use ``` here', '```js\nlet a;\n```', '```studio-theme\nx\n```', 'Hi.\n\n```s', 'Hi.\n\n```st', block('m'), `Hi.\n${block('m')}\n${block('m')}`, Array(6).fill(block('m')).join('\n')]) {
    assert.equal(hasBlockWithoutCard(text, [model]), false, String(text));
  }
});

test('the line and its link to Create show once, in each of the eleven languages, and never the raw block', async () => {
  const lines = new Set();
  for (const locale of LANGUAGES) {
    const messages = await all(locale);
    const line = messages['app.chat.drafts.noCard'];
    assert.ok(typeof line === 'string' && line.trim(), locale);
    lines.add(line);
    const html = show(locale, messages, { text: `${block('gone')}\n${block('gone-too')}` });
    assert.equal(html.split(line).length, 2, `${locale}: once, also for two blocks`);
    assert.match(html, /<a [^>]*href="[^"]*\/app\/create"/, locale);
    assert.ok(html.includes(messages['public.vey.action.open_create']), locale);
    assert.ok(!html.includes('```') && !html.includes('gone'), locale);
  }
  assert.equal(lines.size, LANGUAGES.length);
});

test('beside a real card the card stays, with the line above it; a reply with every card has no line', async () => {
  const messages = await all('en');
  const line = messages['app.chat.drafts.noCard'];
  const both = show('en', messages, { text: `${block('m')}\n${block('gone')}` });
  assert.ok(both.includes('a fox') && both.includes(line));
  assert.ok(!show('en', messages, { text: block('m') }).includes(line));
  assert.equal(show('en', messages, { text: 'A teapot is round.' }), '');
});

test('while the list of models is loading the line waits, so a card that is coming never starts as an apology', async () => {
  const messages = await all('en');
  assert.equal(show('en', messages, { text: block('gone'), loading: true }), '');
  assert.ok(show('en', messages, { text: block('m'), loading: true }).includes('a fox'), 'a known card does not wait');
});

test('the screen asks for the line only in a finished reply of the assistant, and then does not also say "no text"', () => {
  const screen = readFileSync(new URL('../app/veyrnox/_components/chat/ChatWorkspace.js', import.meta.url), 'utf8');
  assert.match(screen, /m\.role === 'assistant' && !isLive\(m\) && !oddlingCanonBlocked && <StudioDraftCards text=\{m\.content\} models=\{studioModels\} loading=\{studioLoading\}/);
  assert.match(screen, /if \(hasNoCardLine && hasBlockWithoutCard\(m\.content, models, rules\)\) return null;\s*return <p[^>]*>\{t\('app\.chat\.workspace\.noText'\)\}/);
  assert.match(screen, /<ReplyBody m=\{m\} [^\n]*hasNoCardLine=\{!oddlingCanonBlocked\}/);
  assert.equal(replyText(block('gone'), [model], false), '', 'nothing raw shows while the reply arrives');
});
