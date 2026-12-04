import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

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
    assert.match(workflow, /No retained static artifact is available from the selected production deployments; refusing an unprotected cutover/,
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
    // A failed or cancelled run of the live commit (no artifact) must not block deploys while another run of the
    // same commit saved its files. A build deployed outside this workflow may have no artifact at all; in that
    // case every captured live file must be present and byte-identical before the cutover is allowed.
    assert.match(workflow,
        /covered=false[\s\S]*\$\{selected_run_shas\[\$other_run\]\}" != "\$deployed_sha"[\s\S]*covered=true[\s\S]*another run of live build \$deployed_sha does; skipping it/,
        'same-commit runs without files are skipped when a sibling run has them');
    assert.match(workflow,
        /append_uncovered_live "\$deployed_sha"[\s\S]*GITHUB_SHA="\$uncovered_sha" npm run build:worker[\s\S]*node scripts\/verify-retained-static\.mjs previous-build-assets\.json \.open-next\/assets\/_next\/static/,
        'a live build without an artifact is allowed only after byte-for-byte retained-asset proof');
    assert.match(workflow,
        /git diff --quiet "\$GITHUB_SHA" "\$uncovered_sha" -- package\.json package-lock\.json[\s\S]*different dependency graph; refusing to reconstruct/,
        'an exact live rebuild never reuses an incompatible dependency installation');
    assert.match(workflow,
        /mv \.next "\$current_next"[\s\S]*git checkout --quiet --detach "\$uncovered_sha"[\s\S]*git checkout --quiet --detach "\$GITHUB_SHA"[\s\S]*mv "\$current_next" \.next/,
        'the current release build is restored after reconstructing the live revision');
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
    const query = command.match(/--jq '([^']+)'/)?.[1];
    assert.ok(query, 'the run list is shaped by a --jq expression');
    // What GitHub returned that day: the plain list has run 1, the status-filtered list does not.
    // Only the jq expression is run, so no workflow text reaches a shell.
    const plain = [
        { databaseId: 3, headSha: 'newest', status: 'in_progress' },
        { databaseId: 2, headSha: 'failed', status: 'completed' },
        { databaseId: 1, headSha: 'live', status: 'completed' },
    ];
    const filtered = plain.filter((run) => run.status === 'completed' && run.databaseId !== 1);
    const returned = /\s--status[\s=]/.test(command) ? filtered : plain;
    const out = execFileSync('jq', ['-r', query], { input: JSON.stringify(returned), encoding: 'utf8' });
    assert.equal(out, '2\tfailed\n1\tlive\n');
});
