import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const workflow = read('.github/workflows/deploy-production.yml');
const config = read('next.config.mjs');

test('hashed Next assets receive a one-year immutable browser cache policy', () => {
    const headers = read('public/_headers');
    assert.match(headers, /\/_next\/static\/\*\n\s+Cache-Control: public, ?max-age=31536000, ?immutable/);
});

test('showcase clips get a short, non-immutable cache because their names are not fingerprinted', () => {
    const headers = read('public/_headers');
    const rule = headers.match(/\/showcase\/\*\n\s+Cache-Control: ([^\n]+)/)?.[1] ?? '';
    assert.match(rule, /public/);
    assert.match(rule, /max-age=86400\b/);
    assert.match(rule, /stale-while-revalidate=604800\b/);
    assert.doesNotMatch(rule, /immutable/);
});

test('production builds use a validated GitHub commit as the Next deployment id', () => {
    assert.match(config, /const deploymentId = .*GITHUB_SHA/);
    assert.match(config, /deploymentId,/);
    assert.match(config, /\^\[a-fA-F0-9\].*\{40\}/);
});

test('the canonical About URL routes to the internal About page', () => {
    assert.match(config, /source: '\/veyrnox\/about', destination: '\/about', permanent: true/);
    assert.match(config, /source: '\/about', destination: '\/veyrnox\/about'/);
});

test('production rolls retained static assets forward across releases', () => {
    assert.match(workflow, /permissions:\n\s+actions: read\n\s+contents: read/);
    assert.match(workflow, /gh run list --workflow deploy-production\.yml --branch main --limit 300/);
    // History follows the Deploy step, not the whole job: a build whose later checks failed or
    // rolled back may still be live, and its files must stay retained (deploy-failure #1716).
    assert.match(workflow,
        /\.jobs\[\] \| select\(\.name == "deploy"\)\s*\n\s*\| \.steps\[\] \| select\(\.name == "Deploy" and \.conclusion == "success"\)/,
        'history requires an actual successful Deploy step');
    assert.doesNotMatch(workflow, /select\(\.name == "deploy" and \.conclusion == "success"\)/,
        'a failed later check must not drop a build that reached production from retention');
    assert.match(workflow, /append_run "\$previous_run" "\$deployed_sha"/);
    assert.match(workflow, /retention_bootstrap_predecessor=12448acb867057589159f312cf0e7eabb28a3ff0/);
    assert.match(workflow, /latest successful production deployment has no retained static artifact; refusing an unprotected cutover/,
        'missing or expired baselines fail closed after the one approved bootstrap');
    assert.match(workflow, /for previous_run in "\$\{successful_deploy_runs\[@\]\}"/);
    assert.match(workflow, /max_retained_bytes=2147483648/);
    assert.match(workflow, /\[0\]\.size_in_bytes \/\/ empty/);
    assert.match(workflow, /gh run download "\$previous_run" --name production-next-static/);
    assert.match(workflow, /node scripts\/retain-next-static\.mjs "previous-next-static\/\$previous_run" \.open-next\/assets\/_next\/static/);
    assert.match(workflow, /uses: actions\/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9/);
    assert.match(workflow, /name: production-next-static/);
    assert.match(workflow, /path: \.next\/static/);
    assert.match(workflow, /retention-days: 90/);
    assert.match(workflow, /bounded 20-release history, plus every\n\s+# build the live pages still reference/);
    assert.match(workflow, /mapfile -t required_live_shas < <\(jq -r '\.deploymentIds\[\]\?' previous-build-assets\.json\)/);
    assert.match(workflow,
        /required_live_lookup\[\$deployed_sha\][\s\S]*append_run "\$previous_run" "\$deployed_sha"[\s\S]*required_live_found\["\$deployed_sha"\]=true[\s\S]*deployed=\$\(gh run view/,
        'a live-referenced build is retained even when this workflow did not deploy it');
    assert.match(workflow, /recent_deploy_count" -ge 20.*all_required_found" = true[\s\S]*break/,
        'history scanning stops once the bounded recent set and live builds are found');
    assert.match(workflow, /Live build \$deployed_sha has no retained static artifact; refusing an unprotected cutover/);
    // A failed or cancelled run of the live commit (no artifact) must not block deploys while another run of the
    // same commit saved its files; only a live commit with no artifact anywhere is refused.
    assert.match(workflow,
        /covered=false[\s\S]*\$\{selected_run_shas\[\$other_run\]\}" != "\$deployed_sha"[\s\S]*covered=true[\s\S]*another run of live build \$deployed_sha does; skipping it[\s\S]*Live build \$deployed_sha has no retained static artifact/,
        'same-commit runs without files are skipped when a sibling run has them');
});

test('production bootstraps retention once, then enforces old references on every later deploy', () => {
    const captureAt = workflow.indexOf('node scripts/check-site-health.mjs --capture-assets previous-build-assets.json --tolerate-server-errors');
    const deployAt = workflow.indexOf('- name: Deploy');
    const verifyAt = workflow.indexOf('node scripts/check-site-health.mjs --asset-manifest previous-build-assets.json');
    assert.ok(captureAt !== -1 && captureAt < deployAt, 'old asset references are captured before deploy');
    assert.match(workflow,
        /Record currently referenced production assets\n\s+id: capture\n\s+if: .*env\.FORCE_RECOVERY != 'true'/,
        'old references are captured before retained artifacts are selected');
    assert.ok(verifyAt > deployAt, 'old and current references are checked after deploy');
    assert.match(workflow,
        /Smoke test the live site with retained assets[\s\S]*steps\.retained_static\.outputs\.available == 'true'[\s\S]*--asset-manifest previous-build-assets\.json/);
    assert.match(workflow,
        /Smoke test the first retention-enabled deploy[\s\S]*steps\.retained_static\.outputs\.available != 'true'[\s\S]*node scripts\/check-site-health\.mjs\n/);
    assert.match(workflow,
        /steps\.smoke_retained\.outcome == 'failure' \|\| steps\.smoke_first\.outcome == 'failure'/,
        'either strict smoke path can trigger rollback');
    assert.match(workflow, /node scripts\/check-site-health\.mjs --allow-nonimmutable-assets/,
        'rollback accepts the previous release cache policy while still checking asset availability');
    assert.doesNotMatch(workflow, /preview_urls:\s*true|workers_dev:\s*true/);
});

// 2026-12-01 (deploy-failure #2861): GitHub's `--status completed` list left out a
// successful run that the plain list returned. That run had put the live build up,
// so every later deploy stopped at "Could not find a completed deployment run".
test('the retention scan finds a live run that GitHub omits from its status-filtered list', () => {
    const command = workflow.match(/done < <\((gh run list --workflow deploy-production\.yml[\s\S]*?@tsv')\)\n/)?.[1];
    assert.ok(command, 'the retention loop reads its runs from gh run list');
    const dir = mkdtempSync(join(tmpdir(), 'runs-'));
    const runs = join(dir, 'runs.json');
    writeFileSync(runs, JSON.stringify([
        { databaseId: 3, headSha: 'newest', status: 'in_progress' },
        { databaseId: 2, headSha: 'failed', status: 'completed' },
        { databaseId: 1, headSha: 'live', status: 'completed' },
    ]));
    // Stands in for gh: the filtered list omits run 1, the plain list has it.
    const gh = join(dir, 'gh');
    writeFileSync(gh, `#!/usr/bin/env bash
filter=.
query=.
while [ $# -gt 0 ]; do
  case "$1" in
    --status) filter='map(select(.databaseId != 1 and .status == "completed"))' ;;
    --jq) query="$2" ;;
  esac
  shift
done
jq "$filter" "${runs}" | jq -r "$query"
`);
    chmodSync(gh, 0o755);
    const out = execFileSync('bash', ['-c', command], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, encoding: 'utf8' });
    assert.equal(out, '2\tfailed\n1\tlive\n');
});
