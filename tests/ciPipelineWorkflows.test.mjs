import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const readWorkflow = name => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
const job = (workflow, name) => {
  const marker = `  ${name}:\n`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `missing ${name} job`);
  const body = workflow.slice(start + marker.length);
  const next = body.search(/^  [a-zA-Z0-9_-]+:\n/m);
  return next === -1 ? body : body.slice(0, next);
};

test('the main required check aggregates parallel quality, test and build lanes', () => {
  const workflow = readWorkflow('ci.yml');
  assert.match(job(workflow, 'unit-tests'), /shard: \[1, 2\]/);
  assert.match(job(workflow, 'unit-tests'), /--test-shard=\$\{\{ matrix\.shard \}\}\/2/);
  assert.match(job(workflow, 'build-test'), /needs: \[quality, unit-tests, signed-callback-tests, application-build\]/);
  assert.match(job(workflow, 'build-test'), /if: \$\{\{ always\(\) \}\}/);
  assert.doesNotMatch(workflow, /submodules: recursive/);
});

test('mobile Jest and platform bundles run in independent matrix lanes', () => {
  const workflow = readWorkflow('mobile-ci.yml');
  assert.match(job(workflow, 'mobile-tests'), /shard: \[1, 2\]/);
  assert.match(job(workflow, 'mobile-tests'), /jest --ci --shard=\$\{\{ matrix\.shard \}\}\/2/);
  assert.match(job(workflow, 'mobile-bundle'), /platform: \[ios, android\]/);
  assert.match(job(workflow, 'mobile'), /needs: \[changes, mobile-quality, mobile-tests, mobile-bundle\]/);
  assert.match(job(workflow, 'mobile'), /if: \$\{\{ always\(\) \}\}/);
});

test('safe PR workflows cancel superseded runs without cancelling main or scheduled runs', () => {
  for (const name of [
    'hard-wall.yml',
    'ledger-tests.yml',
    'migration-ledger.yml',
    'secret-scan.yml',
    'verify.yml',
    'mobile-ci.yml',
    'authenticated-feature-qa.yml',
    'workflow-lint.yml',
  ]) {
    const workflow = readWorkflow(name);
    assert.match(workflow, /group: [^\n]*\$\{\{ github\.event\.pull_request\.number \|\| github\.run_id \}\}/, name);
    assert.match(workflow, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/, name);
  }
  const dependabot = readWorkflow('dependabot-automerge.yml');
  assert.match(dependabot, /group: dependabot-automerge-\$\{\{ github\.event\.pull_request\.number \}\}/);
  assert.match(dependabot, /cancel-in-progress: true/);
});

test('the comment command agent remains serialized and explicitly documents its dangerous trigger exception', () => {
  const workflow = readWorkflow('pr-agent.yml');
  assert.match(workflow, /issue_comment: # zizmor: ignore\[dangerous-triggers\]/);
  assert.match(job(workflow, 'pr_agent'), /cancel-in-progress: false/);
  assert.match(job(workflow, 'pr_agent'), /author_association/);
  assert.doesNotMatch(workflow, /actions\/checkout/);
});

test('diff jobs fetch enough history while security history scanning remains complete', () => {
  assert.match(job(readWorkflow('mobile-ci.yml'), 'changes'), /fetch-depth: 0/);
  const ledgerChanges = job(readWorkflow('ledger-tests.yml'), 'changes');
  assert.match(ledgerChanges, /fetch-depth: 0/);
  assert.match(ledgerChanges, /Cannot diff .* running acceptance \(fail closed\)/);
  assert.match(job(readWorkflow('secret-scan.yml'), 'history'), /fetch-depth: 0/);
});

test('small guard jobs are bounded and isolated ledger installs reuse npm downloads', () => {
  assert.match(job(readWorkflow('hard-wall.yml'), 'guard'), /timeout-minutes: 5/);
  assert.match(job(readWorkflow('verify.yml'), 'verify'), /timeout-minutes: 5/);
  const acceptance = job(readWorkflow('ledger-tests.yml'), 'acceptance');
  assert.match(acceptance, /node-version: "22"\n          cache: npm/);
  assert.match(acceptance, /pg@8\.13\.0 tsx@4\.19\.2/);
});

test('workflow linting uses checksum-verified actionlint and commit-pinned zizmor', () => {
  const workflow = readWorkflow('workflow-lint.yml');
  assert.match(workflow, /actionlint_1\.7\.11_linux_amd64\.tar\.gz/);
  assert.match(workflow, /900919a84f2229bac68ca9cd4103ea297abc35e9689ebb842c6e34a3d1b01b0a/);
  assert.match(workflow, /-shellcheck=/);
  assert.match(workflow, /-ignore 'unknown permission scope "copilot-requests"'/);
  assert.match(workflow, /zizmorcore\/zizmor-action@[a-f0-9]{40} # v0\.9\.2/);
  assert.match(workflow, /version: 1\.33\.1/);
  assert.match(workflow, /strict-collection: true/);
  assert.match(workflow, /online-audits: false/);
  assert.match(workflow, /advanced-security: false/);
});
