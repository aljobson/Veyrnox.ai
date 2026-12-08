import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
const { ERROR_COPY } = fixture('en', '/app/create').load('app/veyrnox/_lib/createErrors.js');
import { shortJobLabel } from '../app/veyrnox/_lib/jobLabels.mjs';
import { jobHistoryLabels } from '../app/veyrnox/_lib/templatePromptVisibility.js';
import { hydrateFromHistory, serverRow } from '../app/veyrnox/_lib/libraryRows.js';

test('generic server prompt errors describe model requirements, with complete local errors in every locale', async () => {
  const generic = "This prompt does not meet this model's requirements. Check it and try again. Nothing was charged.";
  assert.equal(ERROR_COPY['inputs_invalid:prompt'], generic);
  for (const { code } of LOCALES) {
    const messages = (await import(`../lib/i18n/messages/app/${code}/data-errors.mjs`)).default;
    for (const suffix of ['prompt', 'prompt_missing', 'prompt_too_long']) {
      const value = messages[`app.create.error.inputs_invalid:${suffix}`];
      assert.equal(typeof value, 'string', `${code}: ${suffix}`);
      assert.doesNotMatch(value, /1000/);
      if (code !== 'en') assert.notEqual(value, ERROR_COPY[`inputs_invalid:${suffix}`]);
    }
    assert.match(messages['app.create.error.inputs_invalid:prompt_too_long'], /\{max\}/);
    if (code === 'en') assert.equal(messages['app.create.error.inputs_invalid:prompt'], generic);
  }
});

test('no message value contains a leaked Tailwind size token', () => {
  function scan(dir) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) { scan(path); continue; }
      if (!path.endsWith('.mjs')) continue;
      const tree = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
      function visit(node) {
        if (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer)) {
          assert.doesNotMatch(node.initializer.text, /\b(blur|text|bg|px|py)-(sm|md|lg|xs)\b/, path);
        }
        ts.forEachChild(node, visit);
      }
      visit(tree);
    }
  }
  scan('lib/i18n/messages');
});

test('Create and Chat prompt textareas infer direction from the entered text', () => {
  // Create's prompt is the shared PromptBox: dir="auto" comes after the props spread, so no caller can drop it.
  assert.match(readFileSync('app/veyrnox/app/create/CreateForm.js', 'utf8'), /<PromptBox data-assistant-target="create\.prompt"/);
  for (const [file, marker] of [['app/veyrnox/_components/create/PromptBox.js', '{...props} ref={textarea} dir="auto"'], ['app/veyrnox/_components/chat/ChatWorkspace.js', 'id="chat-msg"']]) {
    const source = readFileSync(file, 'utf8');
    const opening = [...source.matchAll(/<textarea\b[\s\S]*?\/>/g)].map(match => match[0]).find(tag => tag.includes(marker));
    assert.match(opening || '', /dir="auto"/, file);
  }
});

test('job labels cut at a word boundary, mark truncation, and preserve template privacy', () => {
  const prompt = `${'word '.repeat(7)}crossing remainder`;
  assert.equal(shortJobLabel(prompt, 40), `${'word '.repeat(7).trim()}…`);
  assert.equal(jobHistoryLabels(null, prompt).name, shortJobLabel(prompt, 40));
  assert.equal(shortJobLabel('x'.repeat(70), 60), `${'x'.repeat(59)}…`);
  assert.equal(shortJobLabel('a short title', 40), 'a short title');
  const template = { id: 'private', kind: 'video', name: 'Named template', prompt };
  assert.deepEqual(jobHistoryLabels(template, prompt), { labels: 2, name: 'Named template', prompt: 'Named template' });
});

test('legacy server and cached labels at their old cap render with an ellipsis', () => {
  const label = `${'word '.repeat(11)}digit`;
  assert.equal(label.length, 60);
  const row = serverRow({ job_id: 'test', label }, {});
  assert.equal(row.name, `${'word '.repeat(11).trim()}…`);
  assert.equal(row.prompt, row.name);
  const cached = hydrateFromHistory({ job_id: 'cached', name: 'x'.repeat(40), prompt: label });
  assert.ok(cached.name.endsWith('…'));
  assert.ok(cached.prompt.endsWith('…'));
});

test('versioned cache labels preserve exact 40/60-character words while server fallbacks stay legacy', () => {
  const cached = { job_id: 'current', labels: 2, name: 'n'.repeat(40), prompt: 'p'.repeat(60) };
  for (const row of [hydrateFromHistory(cached), serverRow({ job_id: 'current', label: 's'.repeat(60) }, cached)]) {
    assert.equal(row.name, cached.name);
    assert.equal(row.prompt, cached.prompt);
  }
  const fallback = serverRow({ job_id: 'fallback', label: 's'.repeat(60) }, { labels: 2 });
  assert.ok(fallback.name.endsWith('…'));
  assert.ok(fallback.prompt.endsWith('…'));
  assert.equal(jobHistoryLabels(null, 'p'.repeat(60)).labels, 2);
});
