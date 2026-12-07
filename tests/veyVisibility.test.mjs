import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldShowVeyCharacter } from '../lib/veyVisibility.js';

test('Vey stays hidden until help or active guidance needs her', () => {
  assert.equal(shouldShowVeyCharacter(), false);
  assert.equal(shouldShowVeyCharacter({ open: false }), false);
  assert.equal(shouldShowVeyCharacter({ open: true }), true);
  assert.equal(shouldShowVeyCharacter({ activeTarget: 'create.prompt' }), true);
  assert.equal(shouldShowVeyCharacter({ actionPhase: 'tapping' }), true);
});

test('the help launcher is docked in the header, not floating over the page, when Vey is hidden', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../app/veyrnox/_components/MascotAssistant.jsx', import.meta.url), 'utf8');
  const launcher = await readFile(new URL('../app/veyrnox/_components/HelpLauncher.js', import.meta.url), 'utf8');
  const nav = await readFile(new URL('../app/veyrnox/_components/NavBar.js', import.meta.url), 'utf8');
  assert.match(launcher, /data-testid="assistant-launcher"/);
  assert.doesNotMatch(launcher, /\bfixed\b/);
  assert.equal(nav.match(/<HelpLauncher \/>/g)?.length, 2);
  assert.doesNotMatch(source, /data-testid="assistant-launcher"/);
  assert.match(source, /onHelpToggleRequest\(toggleHelper\)/);
  assert.match(source, /showCharacter \? <motion\.div/);
  assert.match(source, /if \(open\) closeHelper\(\)/);
  assert.match(source, /clearTarget\(\);\s+setOpen\(false\)/);
});
