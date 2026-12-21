import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { isAbsolute, resolve } from 'node:path';

const location = new URL('../.github/workflows/authenticated-feature-qa.yml', import.meta.url);
const workflow = existsSync(location) ? readFileSync(location, 'utf8') : '';
const pageQa = readFileSync(new URL('../.github/workflows/page-qa.yml', import.meta.url), 'utf8');
const agentFixer = readFileSync(new URL('../.github/workflows/agent-fixer.yml', import.meta.url), 'utf8');
const config = readFileSync(new URL('../e2e/authenticated-fixtures.config.mjs', import.meta.url), 'utf8');
const runtimeStep = () => {
  const match = workflow.match(/      - name: Exercise all isolated authenticated features\n([^]*?)(?=\n      - name:|\n\n  [a-z]|$)/);
  assert.ok(match, 'full isolated feature suite must have its own step');
  return match[1];
};
const buildStep = () => {
  const match = workflow.match(/      - name: Build owned local application\n([^]*?)(?=\n      - name:|$)/);
  assert.ok(match, 'the owned build step exists');
  return match[1];
};
const runtimeScript = () => {
  const match = runtimeStep().match(/        run: \|\n([^]*)/);
  assert.ok(match, 'owned server and suite must share a single bounded shell');
  return match[1].split('\n').map(line => line.replace(/^          /, '')).join('\n');
};

test('isolated feature QA gates pull requests and main pushes with read-only permissions', () => {
  assert.match(workflow, /on:\n  pull_request:\n  push:\n    branches: \[main\]/);
  assert.match(workflow, /permissions:\n  contents: read\n/);
  assert.match(workflow, /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
  assert.doesNotMatch(workflow, /pull_request_target|contents: write|actions: write|id-token: write|continue-on-error/);
});

test('the required check aggregates a build and two browser shards', () => {
  assert.match(workflow, /authenticated-feature-build:\n/);
  assert.match(workflow, /authenticated-feature-shard:\n    needs: authenticated-feature-build/);
  assert.match(workflow, /matrix:\n        shard: \[1, 2\]/);
  assert.match(workflow, /isolated-feature-qa:\n    needs: \[authenticated-feature-build, authenticated-feature-shard\]\n    if: \$\{\{ always\(\) \}\}\n    runs-on: ubuntu-24\.04\n    timeout-minutes: 5/);
});

test('QA uses pinned actions, Node 22 and ordinary source checkout without persistent credentials', () => {
  for (const action of ['checkout', 'setup-node', 'upload-artifact']) {
    const revision = pageQa.match(new RegExp(`actions/${action}@([a-f0-9]{40})`))?.[1];
    assert.ok(revision);
    assert.ok(workflow.includes(`actions/${action}@${revision}`));
  }
  const downloadRevision = agentFixer.match(/actions\/download-artifact@([a-f0-9]{40})/)?.[1];
  assert.ok(downloadRevision);
  assert.ok(workflow.includes(`actions/download-artifact@${downloadRevision}`));
  assert.doesNotMatch(workflow, /submodules:/);
  assert.equal((workflow.match(/persist-credentials: false/g) || []).length, 2);
  assert.equal((workflow.match(/node-version: '22'/g) || []).length, 2);
});

test('one webpack build is shared with both browser shards', () => {
  assert.equal((workflow.match(/npm run build -- --webpack/g) || []).length, 1);
  assert.match(workflow, /tar --exclude='\.next\/cache' -czf "\$RUNNER_TEMP\/authenticated-feature-next\.tgz" \.next/);
  assert.match(workflow, /name: authenticated-feature-build\n          path: \$\{\{ runner\.temp \}\}\/authenticated-feature-next\.tgz/);
  const ordered = [
    'name: Download owned application build',
    'name: Restore owned application build',
    'name: Exercise all isolated authenticated features',
  ];
  let previous = -1;
  for (const step of ordered) {
    const index = workflow.indexOf(step);
    assert.ok(index > previous, `ordered required step: ${step}`);
    previous = index;
  }
});

test('the fixture lifecycle source and its regression tests pass lint before the shared build', () => {
  const lint = 'npx eslint e2e/fixtures/authenticated-product.mjs e2e/authenticated-privacy-choices.spec.mjs tests/authenticatedFixtureSafety.test.mjs tests/authenticatedFeatureQaWorkflow.test.mjs --max-warnings=0';
  assert.ok(workflow.includes(lint));
  assert.ok(workflow.indexOf(lint) < workflow.indexOf('npm run build -- --webpack'));
});

test('browser tooling stays pinned and avoids apt-dependent installation', () => {
  assert.match(workflow, /npm install --no-save --no-audit --no-fund @playwright\/test@1\.63\.0/);
  assert.match(workflow, /npx playwright install chromium/);
  assert.doesNotMatch(workflow, /playwright install --with-deps|apt-get/);
});

test('privacy acceptance uses an explicitly synthetic build key, never a provider secret', () => {
  assert.match(buildStep(), /        env:\n          NEXT_PUBLIC_POSTHOG_KEY: phc_synthetic_privacy_qa\n/);
  assert.equal((workflow.match(/^\s+NEXT_PUBLIC_POSTHOG_KEY:/gm) || []).length, 1);
  assert.doesNotMatch(runtimeStep(), /NEXT_PUBLIC_POSTHOG_KEY|POSTHOG_API_KEY/);
  const privacy = readFileSync(new URL('../e2e/authenticated-privacy-choices.spec.mjs', import.meta.url), 'utf8');
  assert.match(privacy, /from '@playwright\/test'/);
  for (const choice of ['Allow analytics', 'Don’t allow']) assert.ok(privacy.includes(choice));
  assert.match(config, /testMatch: 'authenticated-\*\.spec\.mjs'/);
});

test('all rollout flags are local to the synthetic runtime step', () => {
  const step = runtimeStep();
  for (const flag of ['PUBLISH_ENABLED', 'PUBLISH_CALENDAR_ENABLED', 'TENANT_PROJECTS_ENABLED', 'EDITOR_SHARED_TOOLS_ENABLED', 'EDITOR_TIMELINE_ENABLED', 'EDITOR_MULTITRACK_ENABLED']) {
    assert.match(step, new RegExp(`${flag}: 'true'`));
    assert.equal((workflow.match(new RegExp(`\\b${flag}:`, 'g')) || []).length, 1);
  }
  assert.doesNotMatch(workflow, /secrets\.|QA_STORAGE_STATE|E2E_EMAIL|E2E_PASSWORD|API_KEY|BILLING_KEY|MANAGEMENT_KEY|SERVICE_ROLE|\.env|create-qa-state|wrangler|migrat|npm run deploy/);
});

test('Music Video parity is enabled for the shared build and both owned runtimes', () => {
  const flags = [
    'APP_RUNTIME_FLAGS: \'{"musicVideo":true,"musicVideoModels":true}\'',
    'MUSIC_RUNTIME_FLAGS: \'{"ui":true,"schema":true,"library":true}\'',
  ];
  for (const flag of flags) {
    assert.equal(workflow.split(flag).length - 1, 2);
    assert.ok(buildStep().includes(flag));
    assert.ok(runtimeStep().includes(flag));
  }
});

test('each shard owns a bounded direct Next server and cleans it up', () => {
  const script = runtimeScript();
  assert.match(script, /set -euo pipefail/);
  assert.match(script, /node node_modules\/next\/dist\/bin\/next start --hostname 127\.0\.0\.1 --port 3100 .*&/);
  assert.match(script, /QA_SERVER_PID=\$!/);
  assert.match(script, /trap .*kill "\$QA_SERVER_PID".*wait "\$QA_SERVER_PID".* EXIT/);
  assert.match(script, /QA_READY_DEADLINE=\$\(\(SECONDS \+ 60\)\)/);
  assert.match(script, /curl --fail --silent --show-error --max-time 2 http:\/\/127\.0\.0\.1:3100\/app/);
  assert.match(script, /kill -0 "\$QA_SERVER_PID"/);
  assert.match(script, /SECONDS >= QA_READY_DEADLINE/);
  assert.doesNotMatch(script, /pkill|killall|kill -9|reuseExistingServer|waitForTimeout/);
  execFileSync('/bin/bash', ['-n'], { input: script, stdio: ['pipe', 'pipe', 'pipe'] });
});

test('the full fixture inventory is split once across two one-worker shards', () => {
  const script = runtimeScript();
  assert.match(script, /npx playwright test -c e2e\/authenticated-fixtures\.config\.mjs --workers=1 --retries=0 --shard=\$\{\{ matrix\.shard \}\}\/2\s*$/);
  assert.doesNotMatch(script, /--grep|--project|--repeat-each|--timeout|--global-timeout|\|\| true.*playwright|playwright.*\|\|/);
  assert.match(config, /testMatch: 'authenticated-\*\.spec\.mjs', timeout: 60_000/);
  assert.match(config, /retries: 0, workers: 1/);
});

test('each shard retains isolated reports, failure traces and its server log', () => {
  assert.match(workflow, /QA_FIXTURE_OUTPUT_DIR: \$\{\{ github\.workspace \}\}\/test-results\/authenticated-feature-\$\{\{ matrix\.shard \}\}\/browser/);
  assert.match(workflow, /QA_FIXTURE_REPORT: \$\{\{ github\.workspace \}\}\/test-results\/authenticated-feature-\$\{\{ matrix\.shard \}\}\/report\.json/);
  assert.match(runtimeScript(), /> "test-results\/authenticated-feature-\$\{\{ matrix\.shard \}\}\/server\.log" 2>&1 &/);
  assert.match(workflow, /name: authenticated-feature-qa-\$\{\{ matrix\.shard \}\}/);
  assert.match(workflow, /if: always\(\)[^]*retention-days: 7/);
});

test('config-relative Playwright paths cannot escape a shard upload root', () => {
  const workspace = '/home/runner/work/Veyrnox.ai/Veyrnox.ai';
  const artifact = resolve(workspace, 'test-results/authenticated-feature-1');
  for (const [key, suffix] of [['QA_FIXTURE_OUTPUT_DIR', 'browser'], ['QA_FIXTURE_REPORT', 'report.json']]) {
    const raw = workflow.match(new RegExp(`^          ${key}: (.+)$`, 'm'))?.[1];
    assert.ok(raw, `${key} must be explicit`);
    const configured = raw
      .replace('${{ github.workspace }}', workspace)
      .replace('${{ matrix.shard }}', '1');
    assert.ok(isAbsolute(configured));
    for (const base of [workspace, resolve(workspace, 'e2e')]) {
      assert.equal(resolve(base, configured), resolve(artifact, suffix));
    }
  }
  assert.match(config, /outputDir: process\.env\.QA_FIXTURE_OUTPUT_DIR/);
  assert.match(config, /outputFile: process\.env\.QA_FIXTURE_REPORT/);
});
