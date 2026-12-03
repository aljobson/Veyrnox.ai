import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';

const load = (file) => parse(readFileSync(new URL(`../.github/workflows/${file}.yml`, import.meta.url), 'utf8'));
const route = load('route-price-watch');

function assertSecretScope(workflow, allowedStep) {
    const noKey = (env) => {
        assert.equal(Object.hasOwn(env ?? {}, 'CRUN_BALANCE_API_KEY'), false);
        assert.doesNotMatch(JSON.stringify(env ?? {}), /CRUN_BALANCE_API_KEY/);
    };
    noKey(workflow.env);
    for (const job of Object.values(workflow.jobs)) {
        noKey(job.env);
        for (const step of job.steps ?? []) {
            if (step !== allowedStep) noKey(step.env);
        }
    }
}


test('Crun watch secret is step-scoped on main; balance wiring preserves the watch boundary', () => {
    const job = route.jobs.watch;
    assert.equal(job.if, "github.ref == 'refs/heads/main'");
    const crun = job.steps.find((s) => s.id === 'crun');
    assert.ok(crun);
    assert.equal(crun.env.CRUN_BALANCE_API_KEY, '${{ secrets.CRUN_BALANCE_API_KEY }}');
    assert.equal(JSON.stringify(route).split('secrets.CRUN_BALANCE_API_KEY').length - 1, 1);
    assertSecretScope(route, crun);
    assert.equal(crun.if, "${{ !cancelled() }}");
    const balance = load('provider-balances');
    assert.deepEqual(balance.permissions, {});
    assert.deepEqual(Object.keys(balance.jobs), ['check', 'report']);
    const check = balance.jobs.check.steps.find((s) => s.id === 'check');
    assert.equal(check.env.CRUN_BALANCE_API_KEY, '${{ secrets.CRUN_BALANCE_API_KEY }}');
    assertSecretScope(balance, check);
    assert.equal(check.env.PROVIDER_BALANCE_FLOOR_CRUN_CREDITS, '${{ vars.PROVIDER_BALANCE_FLOOR_CRUN_CREDITS }}');
});

test('Crun price report and final failure still run after earlier failure, preserving OpenRouter reporting', () => {
    const steps = route.jobs.watch.steps;
    const report = steps.find((s) => s.name === 'Open issue on Crun music price drift');
    assert.equal(report.if, "${{ !cancelled() && steps.crun.outputs.exit != '0' }}");
    assert.match(report.run, /route-price-drift/);
    assert.match(report.run, /Crun/);
    assert.match(report.run, /crun-report.txt/);
    const fail = steps.find((s) => s.name === 'Fail the run on Crun music price drift');
    assert.equal(fail.if, report.if);
    assert.equal(fail.run, 'exit 1');
    const original = steps.find((s) => s.name === 'Open issue on drift');
    assert.equal(original.if, "steps.check.outputs.exit != '0'");
    assert.match(original.run, /OpenRouter price/);
});

test('Crun workflow captures all three exit codes and reports with only local stubs', () => {
    const steps = route.jobs.watch.steps;
    const crun = steps.find((s) => s.id === 'crun');
    const report = steps.find((s) => s.name === 'Open issue on Crun music price drift');
    assert.ok(crun && report);
    const dir = mkdtempSync(path.join(tmpdir(), 'crun-price-workflow-'));
    try {
        writeFileSync(path.join(dir, 'node'), '#!/bin/sh\necho "Crun stub report"\nexit "$STUB_EXIT"\n');
        writeFileSync(path.join(dir, 'gh'), '#!/bin/sh\nprintf "%s\\n" "$*" >> "$GH_LOG"\ncase "$1 $2" in\n "issue list") echo "$EXISTING" ;;\n "issue create"|"issue comment") cat crun-body.md >> "$GH_LOG" ;;\nesac\n');
        for (const name of ['node', 'gh']) chmodSync(path.join(dir, name), 0o755);
        for (const code of [0, 1, 2]) {
            const output = path.join(dir, `output-${code}`);
            const env = { PATH: `${dir}:${process.env.PATH}`, STUB_EXIT: String(code), GITHUB_OUTPUT: output, GH_LOG: path.join(dir, 'gh.log'), EXISTING: '' };
            const r = spawnSync('bash', ['-e', '-c', crun.run], { cwd: dir, env, encoding: 'utf8' });
            assert.equal(r.status, 0, r.stderr);
            assert.match(readFileSync(output, 'utf8'), new RegExp(`exit=${code}`));
            for (const existing of ['', '123']) {
                const issue = spawnSync('bash', ['-e', '-c', report.run], { cwd: dir, env: { ...env, EXISTING: existing }, encoding: 'utf8' });
                assert.equal(issue.status, 0, issue.stderr);
            }
        }
        const log = readFileSync(path.join(dir, 'gh.log'), 'utf8');
        assert.match(log, /issue create/);
        assert.match(log, /issue comment 123/);
        assert.match(log, /Crun stub report/);
        assert.match(log, /12 Crun credits/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
});


test('shared price label keeps Crun and OpenRouter issues separate in both directions', () => {
    const steps = route.jobs.watch.steps;
    const crun = steps.find((s) => s.name === 'Open issue on Crun music price drift');
    const openrouter = steps.find((s) => s.name === 'Open issue on drift');
    const crunIssue = { number: 22, title: 'Crun music price drift — 2026-11-30' };
    const openrouterIssue = { number: 11, title: 'Route price drift — 2026-11-30' };
    const dir = mkdtempSync(path.join(tmpdir(), 'price-issue-routing-'));
    try {
        const logFile = path.join(dir, 'gh.log');
        // Execute the workflow's actual jq expression against local issue fixtures.
        // The real gh executable is never invoked.
        writeFileSync(path.join(dir, 'gh'), `#!/bin/sh
printf '%s\\n' "$*" >> "$GH_LOG"
case "$1 $2" in
  "issue list")
    while [ "$#" -gt 0 ]; do
      if [ "$1" = "--jq" ]; then shift; query="$1"; fi
      shift
    done
    printf '%s' "$ISSUES" | jq -r "$query" ;;
esac
`);
        chmodSync(path.join(dir, 'gh'), 0o755);
        writeFileSync(path.join(dir, 'report.txt'), 'OpenRouter stub drift');
        writeFileSync(path.join(dir, 'crun-report.txt'), 'Crun stub failure');
        const cases = [
            [crun, [openrouterIssue], null],
            [openrouter, [crunIssue], null],
            [crun, [openrouterIssue, crunIssue], 22],
            [openrouter, [crunIssue, openrouterIssue], 11],
            [crun, [{ number: 33, title: 'Other Crun incident' }], null],
            [openrouter, [{ number: 33, title: 'Crun account incident' }], null],
        ];
        for (const [step, issues, expected] of cases) {
            writeFileSync(logFile, '');
            const result = spawnSync('bash', ['-e', '-c', step.run], {
                cwd: dir, encoding: 'utf8',
                env: { PATH: `${dir}:${process.env.PATH}`, GH_LOG: logFile, ISSUES: JSON.stringify(issues) },
            });
            assert.equal(result.status, 0, result.stderr);
            const log = readFileSync(logFile, 'utf8');
            assert.match(log, /issue list --label route-price-drift --state open/);
            if (expected === null) {
                assert.match(log, /issue create/);
                assert.doesNotMatch(log, /issue comment/);
            } else {
                assert.match(log, new RegExp(`issue comment ${expected} `));
                assert.doesNotMatch(log, /issue create/);
            }
        }
    } finally { rmSync(dir, { recursive: true, force: true }); }
});
