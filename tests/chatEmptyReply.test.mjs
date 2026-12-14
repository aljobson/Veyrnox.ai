// A finished reply with no words and no card says so in one plain line, in every app language, on screen and in Copy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const LANGUAGES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
const screen = readFileSync(new URL('../app/veyrnox/_components/chat/ChatWorkspace.js', import.meta.url), 'utf8');

test('the line exists in all eleven languages, and each is its own', async () => {
  const lines = await Promise.all(LANGUAGES.map(async (l) => (await import(`../lib/i18n/messages/app/${l}/chat-workspace.mjs`)).default['app.chat.workspace.noText']));
  lines.forEach((line, i) => assert.ok(typeof line === 'string' && line.trim(), LANGUAGES[i]));
  assert.equal(new Set(lines).size, LANGUAGES.length);
});

test('the screen shows the line only when there are no words and no card, and Copy never clears the clipboard', () => {
  const body = screen.slice(screen.indexOf('function ReplyBody('), screen.indexOf('export function ChatWorkspace('));
  assert.match(body, /isLive\(m\)[\s\S]*parseStudioDrafts\(m\.content, models, rules\)\.length[\s\S]*app\.chat\.workspace\.noText/);
  const copy = screen.slice(screen.indexOf('const copy = async'), screen.indexOf('/* blocked */'));
  assert.match(copy, /words = \[models, \[\]\]\.map\(\(list\) => replyText\(m\.content, list, true, rules\)\)\.find\(\(part\) => part\.trim\(\)\)[\s\S]*words \|\| t\('app\.chat\.workspace\.noText'\)/);
});
