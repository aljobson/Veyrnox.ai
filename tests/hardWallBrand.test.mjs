import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SCRIPT = resolve('scripts/check-hard-wall.sh');

// Runs the wall against a scratch tree holding one message file with the given lines.
function wall(lines) {
  const root = mkdtempSync(join(tmpdir(), 'hard-wall-'));
  try {
    mkdirSync(join(root, 'lib/i18n/messages'), { recursive: true });
    writeFileSync(join(root, 'lib/i18n/messages/en.mjs'), `${lines.join('\n')}\n`);
    return spawnSync('bash', [SCRIPT], { cwd: root, encoding: 'utf8' });
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('bare "Veyrnox" in customer copy breaks the wall', () => {
  for (const line of [
    `'editors.card.audio.action': 'Open Veyrnox Music',`,
    `'mcp.tool.get_music_draft': 'edit the draft in Veyrnox.',`,
    `'ja': 'Veyrnoxがその部分から新しい曲を作成します。',`,
    `'templates': 'Browse Veyrnox-ready templates',`,
    `'creator': "Veyrnox",`,
  ]) {
    const run = wall([line]);
    assert.equal(run.status, 1, `expected a breach for ${line}`);
    assert.match(run.stdout, /bare "Veyrnox"/);
  }
});

test('Veyrnox.ai, the legal entity, identifiers, hosts and comments pass', () => {
  const run = wall([
    `'about': 'Veyrnox.ai is operated by Veyrnox Ltd.',`,
    `'end': 'Open it in Veyrnox.ai.',`,
    `import { VeyrnoxLogo } from './VeyrnoxLogo';`,
    `'header': 'X-Veyrnox-Signature',`,
    `'link': 'https://veyrnox.ai/app and ai.veyrnox.app://auth',`,
    `// Veyrnox buttons are pills.`,
    ` * Veyrnox keeps its own prices.`,
  ]);
  assert.equal(run.status, 0, run.stdout);
  assert.match(run.stdout, /HARD WALL clean/);
});
