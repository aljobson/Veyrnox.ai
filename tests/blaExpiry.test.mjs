import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Runs the workflow's own `run:` block against a fake `gh`, so the warning is tested as written.
const workflow = readFileSync(new URL('../.github/workflows/bla-expiry.yml', import.meta.url), 'utf8');
const script = workflow.slice(workflow.indexOf('run: |\n') + 'run: |\n'.length)
  .split('\n').map((line) => line.replace(/^ {10}/, '')).join('\n');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const inFuture = (ms) => new Date(Date.now() + ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const listOf = (...dates) => JSON.stringify({ reviewedFindings: dates.map((expiresAt) => ({ path: 'lib/a.js', expiresAt })) });

function run({ scope, open = '', apiExit = 0 }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'bla-expiry-'));
  writeFileSync(path.join(dir, 'list.json'), scope);
  writeFileSync(path.join(dir, 'gh'), `#!/bin/sh
case "$1 $2" in
  api*) cat "${dir}/list.json"; exit ${apiExit} ;;
  "issue list") case "$*" in *"--label bla-expiry --state open"*) echo "${open}" ;; *) echo 7 ;; esac ;;
  "label create") exit 1 ;;
  *) echo "$@" >> "${dir}/calls" ;;
esac
`);
  chmodSync(path.join(dir, 'gh'), 0o755);
  const result = spawnSync('bash', ['-c', script], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_REPO: 'o/r', GITHUB_REPOSITORY_OWNER: 'the-owner' },
  });
  const read = (name) => (existsSync(path.join(dir, name)) ? readFileSync(path.join(dir, name), 'utf8') : '');
  return { ...result, calls: read('calls'), body: read('body.md') };
}

test('says nothing while more than a week is left', () => {
  const r = run({ scope: listOf(inFuture(8 * DAY + HOUR)) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.calls, '');
});

test('opens one issue a week before the earliest date, with the steps to renew', () => {
  const earliest = inFuture(7 * DAY + HOUR);
  const r = run({ scope: listOf(inFuture(20 * DAY), earliest) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^issue create [^\n]*--label bla-expiry --assignee the-owner [^\n]*\n$/);
  assert.doesNotMatch(r.calls, /ready-for-agent/, 'that label would hand the decision to an agent');
  assert.ok(r.calls.includes(earliest.slice(0, 10)), r.calls);
  assert.ok(r.body.includes(`expires on ${earliest} (days left: 7)`), r.body);
  for (const file of ['tools/bla/scope.json', '.github/workflows/ci.yml', 'tools/bla/check.mjs', 'tools/bla/check.test.mjs']) {
    assert.ok(r.body.includes(file), `the steps do not name ${file}`);
  }
});

test('reminds on the open issue instead of opening a second one', () => {
  const r = run({ scope: listOf(inFuture(3 * DAY + HOUR)), open: '41' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^issue comment 41 [^\n]*days left: 3[^\n]*\n$/);
});

test('says the list has expired once the date has passed', () => {
  const date = inFuture(-HOUR);
  assert.ok(run({ scope: listOf(date) }).body.includes(`expired on ${date}`));
  assert.ok(run({ scope: listOf(date), open: '41' }).calls.includes(`expired on ${date}`));
});

test('closes the issue once the list is renewed', () => {
  const r = run({ scope: listOf(inFuture(29 * DAY)), open: '41' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.calls, /^issue close 41 [^\n]*\n$/);
});

test('fails instead of staying silent when the date cannot be read', () => {
  const soon = inFuture(3 * DAY);
  for (const broken of [{ scope: listOf() }, { scope: listOf('soon') }, { scope: listOf(undefined) }, { scope: listOf(soon, 'soon') }, { scope: '<html>' }, { scope: listOf(soon), apiExit: 1 }]) {
    const r = run(broken);
    assert.notEqual(r.status, 0, `passed on ${JSON.stringify(broken)}`);
    assert.equal(r.calls, '');
  }
});
