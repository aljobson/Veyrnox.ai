import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSourceFiles, readCreateSource } from './helpers/createSource.mjs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('Create uses the shared one-screen shell and a single catalog-priced action', () => {
  const source = readCreateSource();
  for (const file of createSourceFiles()) assert.ok(read(file).split('\n').length <= 500, `${file} exceeds 500 lines`);
  assert.match(source, /<CreateShell/);
  assert.equal((source.match(/<PricedGenerateButton\b/g) || []).length, 1);
  assert.doesNotMatch(source, /<CreateReceipt|<CreateWorkflow|studio-model|app\.create\.totalCost/);
  assert.match(source, /price=\{[^\n]*catalogStatus === 'live'[^\n]*creditLabel\(payable\)/);
  assert.match(source, /const cost = quote\.total/);
  assert.match(source, /allocationSnapshot\(/);
  // The page and the Switch offer share one price rule, so it lives in the library and not twice in the page.
  const arithmetic = (source + read('app/veyrnox/_lib/createSwitchPrice.js')).split('\n').filter(line => /Math\.ceil|credits \*/.test(line));
  assert.equal(arithmetic.length, 2, 'only the two existing resolution-tier expressions moved');
  for (const line of arithmetic) assert.match(line, /Math.max\(model.credits, Math.ceil\(model.credits \*/);
  for (const file of createSourceFiles().filter(file => file.includes('_components/create/'))) assert.doesNotMatch(read(file), /Math\.(ceil|round)|credits \*|app\/create/, file);
  assert.match(read('app/veyrnox/_components/ChipSelect.js'), /<CreateControlMenu/);
  assert.match(source, /ariaLabel=\{!sending && offerNew \? t\("app.create.newGeneration"\) : undefined/);

  for (const target of ['models', 'aspect', 'duration', 'count', 'more']) assert.match(source, new RegExp(`assistantTarget="create\\.${target}"`));
  assert.doesNotMatch(source, /border-dashed|bg-gradient|\p{Extended_Pictographic}/u);
  const more = read('app/veyrnox/app/create/CreateChips.js');
  assert.match(more, /<CreateControlMenu[^>]*assistantTarget="create.more"[\s\S]*<CreateMorePanel/);
  assert.doesNotMatch(more, /\bopen\s*&&\s*<CreateMorePanel/);
  const chip = read('app/veyrnox/_components/create/CreateControlMenu.js');
  assert.match(chip, /hidden=\{!open\}/);
  assert.doesNotMatch(chip, /open &&/);
});

test('template arrivals never repeat the button total, in either receipt experiment state', () => {
  const source = readCreateSource();
  const handoff = source.slice(source.indexOf('<TemplateHandoffCard'), source.indexOf('onEdit={focusCreateControl}'));
  assert.ok(handoff.includes('settings={{'));
  assert.doesNotMatch(handoff, /cost:|receiptLayout/);
  assert.match(source, /<AppNav[^>]*hideBalance/);
});

test('reused footer controls use shared icons and labelled icon buttons', () => {
  for (const file of [...createSourceFiles(), 'app/veyrnox/_components/PromptTools.js', 'app/veyrnox/_components/ChipSelect.js', 'app/veyrnox/_components/CreateGoalPicker.js']) {
    const source = read(file);
    assert.doesNotMatch(source, /<svg|lucide|@phosphor/, file);
    for (const button of source.matchAll(/<button\b([^>]*(?:=>[^>]*)?)>(\s*<Icon[^>]*\/>\s*)<\/button>/g)) assert.match(button[1], /aria-label=/, file);
  }
});
