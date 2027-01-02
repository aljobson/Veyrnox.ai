// deploy-staging.yml puts the newest green main on staging before the daily page check. What it may replace is decided and tested in
// scripts/staging-update.mjs; this file covers the workflow around it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bash, fakeGh, inTempDir, readWorkflow, runBlock } from './helpers/workflowSteps.mjs';
import { buildConfig } from '../packages/security/config.js';
import { parseJsonc } from '../scripts/check-migration-ledger.mjs';

const FILE = 'deploy-staging.yml';
const workflow = readWorkflow(FILE);
const pageQa = readWorkflow('page-qa.yml');
const steps = workflow.split(/\n {4}steps:\n/)[1].split(/\n(?= {6}- )/);
const step = (name) => {
    const found = steps.find((text) => text.includes(`- name: ${name}\n`));
    assert.ok(found, `no step named ${name}`);
    return found;
};
const position = (name) => steps.indexOf(step(name));

test('staging is updated ahead of the daily page check and never during one', () => {
    const minuteOfDay = (text) => {
        const [, minute, hour] = text.match(/- cron: '(\d+) (\d+) \* \* \*'/);
        return Number(hour) * 60 + Number(minute);
    };
    const lead = minuteOfDay(pageQa) - minuteOfDay(workflow);
    const longest = Number(workflow.match(/timeout-minutes: (\d+)/)[1]);
    // Scheduled runs start up to 10 minutes late here, and 42 on a Monday morning.
    assert.ok(lead - longest >= 10 && lead <= 120, `starts ${lead} minutes before the page check and may take ${longest}`);
    assert.match(workflow, /\nconcurrency:\n(?: {2}#.*\n)*  group: staging-e2e-account\n  cancel-in-progress: false\n/);
    assert.match(pageQa, /group: .*'staging-e2e-account'/);
});

test('only main can run it, and only the steps that talk to Cloudflare hold its token', () => {
    assert.match(workflow, /\n    if: github\.ref == 'refs\/heads\/main'\n/);
    assert.match(workflow, /\n    environment: staging\n/);
    assert.match(workflow, /\npermissions: \{\}\n/);
    assert.match(workflow, /\n    permissions:\n      actions: read\n      contents: read\n/);
    const TOKEN = 'CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}';
    assert.deepEqual(steps.filter((text) => text.includes(TOKEN)).map((text) => text.match(/- name: (.*)/)[1]), [
        'May staging be updated?', 'Is staging still as it was?', 'Deploy', 'Read the live version back', 'Put the previous version back',
    ]);
    // Besides those, the secret is only compared with the empty string, and no other secret is used.
    assert.equal(workflow.split('secrets.').length - 1, 6);
    assert.match(workflow, /HAS_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN != '' \}\}/);
    assert.match(step('Skip until the deploy token is configured'), /if: env\.HAS_TOKEN != 'true'/);
    assert.match(step('Choose the newest green main'), /if: env\.HAS_TOKEN == 'true'/);
});

test('production and the database stay out of reach', () => {
    assert.match(workflow, /\n      WORKER_NAME: veyrnox-ai-staging\n/);
    const code = workflow.split('\n').filter((line) => !line.trim().startsWith('#')).join('\n');
    assert.doesNotMatch(code, /environment: production|https:\/\/veyrnox\.ai|apply-migrations|SERVICE_ROLE|DATABASE_URL/);
});

test('nothing is deployed unless staging may be replaced, the build is right and staging has not changed since', () => {
    const order = ['Choose the newest green main', 'May staging be updated?', 'Restore the pinned speech model', 'Build for staging',
        'Check the environment baked into the build', 'Is staging still as it was?', 'Deploy', 'Check that staging answers with this version',
        'Read the live version back', 'Put the previous version back', 'Check that staging answers again'].map(position);
    assert.deepEqual(order, [...order].sort((a, b) => a - b));
    for (const name of ['Restore the pinned speech model', 'Build for staging', 'Check the environment baked into the build', 'Is staging still as it was?']) {
        assert.match(step(name), /\n        if: steps\.plan\.outputs\.update == 'true'\n/, name);
    }
    for (const name of ['Deploy', 'Check that staging answers with this version', 'Read the live version back']) {
        assert.match(step(name), /\n        if: steps\.recheck\.outputs\.update == 'true'\n/, name);
    }
    // Both questions are the same one. What the second found live is what a failed update puts back.
    const asks = (name, command) => assert.match(step(name), new RegExp(`\\n        run: node "\\$RUNNER_TEMP/tools/staging-update\\.mjs" ${command}\\n`), name);
    for (const name of ['May staging be updated?', 'Is staging still as it was?']) {
        asks(name, 'plan');
        assert.match(step(name), /REPLACE_VERSION: \$\{\{ inputs\.replace_version \}\}\n/);
    }
    asks('Read the live version back', 'verify');
    asks('Put the previous version back', 'restore');
    for (const name of ['Read the live version back', 'Put the previous version back']) assert.match(step(name), /LIVE: \$\{\{ steps\.recheck\.outputs\.live \}\}\n/);
    assert.match(step('Check the environment baked into the build'), /run: npm run verify:baked-env -- staging\n/);
    assert.doesNotMatch(workflow, /continue-on-error|--strict/);
});

test('the build gets the full staging environment and the commit it is built from', () => {
    const build = step('Build for staging');
    const env = Object.fromEntries([...build.matchAll(/^ {10}([A-Z_]+): (.*)$/gm)].map(([, name, value]) => [name, value]));
    assert.deepEqual(Object.keys(env).sort(), ['APP_ENV', 'PUBLIC_HOST', 'SHA']);
    // next.config.mjs asks buildConfig, which knows the database project of an APP_ENV, so its public key needs no copy here. A copy
    // would also fail the secret scan, which knows allowed keys by commit.
    const { vars } = parseJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')).env.staging;
    assert.deepEqual({ ...buildConfig(env) }, {
        appEnv: vars.APP_ENV, supabaseUrl: vars.SUPABASE_URL, publishableKey: vars.NEXT_PUBLIC_SUPABASE_ANON_KEY, publicOrigin: vars.PUBLIC_HOST,
    });
    assert.equal(vars.NEXT_PUBLIC_SUPABASE_URL, vars.SUPABASE_URL);
    // The pages name this commit, which is how the page check knows what it tested. The run's own GITHUB_SHA may be a newer one.
    assert.match(build, /run: npm ci --legacy-peer-deps --no-audit --no-fund && GITHUB_SHA="\$SHA" npm run build:worker\n/);
});

test('the deploy keeps hand-set settings, labels plain main, and prints no setting into a public log', () => {
    const deploy = step('Deploy');
    const command = deploy.match(/run: (npx opennextjs-cloudflare deploy .*)\n/)[1];
    assert.equal(command, 'npx opennextjs-cloudflare deploy --env staging --keep-vars --message "main-$SHA"');
    // OpenNext hands these to a shell without quoting them.
    for (const argument of command.replace('"main-$SHA"', `main-${'a'.repeat(40)}`).split(' ')) assert.match(argument, /^[\w-]+$/);
    assert.match(deploy, /WRANGLER_LOG: error\n/);
});

test('a failed, cancelled or timed out update is rolled back once a deploy was tried, then checked', () => {
    assert.match(step('Put the previous version back'), /\n        if: \(failure\(\) \|\| cancelled\(\)\) && steps\.deploy\.outcome != 'skipped'\n/);
    const check = step('Check that staging answers again');
    assert.match(check, /\n        if: \(failure\(\) \|\| cancelled\(\)\) && steps\.restore\.outcome == 'success'\n/);
    assert.match(check, /check-site-health\.mjs --allow-nonimmutable-assets\n/);
});

test('a run that fails, is cancelled or times out before the deploy says in the summary that nothing was updated', () => {
    const name = 'Say that the update stopped early';
    assert.match(step(name), /\n        if: \(failure\(\) \|\| cancelled\(\)\) && steps\.deploy\.outcome == 'skipped'\n/);
    inTempDir((tmp) => {
        const summary = join(tmp, 'summary');
        assert.equal(bash(tmp, runBlock(FILE, name), { PATH: process.env.PATH, GITHUB_STEP_SUMMARY: summary }).status, 0);
        assert.match(readFileSync(summary, 'utf8'), /^\*\*Staging was not updated\.\*\* The run failed or was cancelled before the deploy\./);
    });
    assert.ok(position(name) < position('Report missing database updates'), 'the database report alone would read as if all were well');
});

test('staging passes only when it is healthy and its pages name the new commit', () => inTempDir((tmp) => {
    const SHA = 'a'.repeat(40);
    const script = (name, body) => writeFileSync(join(tmp, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
    script('sleep', ':');
    const check = ({ page, health = 0, curl = 0 }) => {
        writeFileSync(join(tmp, 'page'), page);
        script('node', `[ "$*" = scripts/check-site-health.mjs ] && exit ${health}; exit 9`);
        script('curl', `while [ $# -gt 0 ]; do [ "$1" = -o ] && cp "${tmp}/page" "$2"; shift; done; exit ${curl}`);
        return bash(tmp, runBlock(FILE, 'Check that staging answers with this version'),
            { PATH: `${tmp}:${process.env.PATH}`, RUNNER_TEMP: tmp, SITE_HEALTH_BASE_URL: 'https://staging.invalid', SHA }).status;
    };
    const page = `<script src="/a.js?dpl=${SHA}"></script>`;
    assert.equal(check({ page }), 0);
    assert.equal(check({ page: page.replace(SHA, 'b'.repeat(40)) }), 1, 'an older version still answers');
    assert.equal(check({ page: '<p>Veyrnox</p>' }), 1, 'the build did not get its commit');
    assert.notEqual(check({ page, health: 1 }), 0);
    assert.notEqual(check({ page, curl: 22 }), 0);
}));

test('a hand-over names one version, and the value never reaches a shell', () => {
    assert.match(workflow, /\n  workflow_dispatch:\n    inputs:\n      replace_version:\n/);
    assert.match(step('May staging be updated?'), /\n          REPLACE_VERSION: \$\{\{ inputs\.replace_version \}\}\n/);
    for (const text of steps) assert.doesNotMatch(text.slice(text.indexOf('        run:')), /\$\{\{/);
});

// The step, run on a real main of six commits against GitHub's list of ci runs: [commit, conclusion, event], oldest run first.
test('the newest main commit whose last ci run passed is chosen, and no green commit stops the run', () => inTempDir((tmp) => {
    const git = (cwd, args, input) => execFileSync('git', args, { cwd, input, encoding: 'utf8', stdio: 'pipe' }).trim();
    const [origin, work] = ['origin', 'work'].map((name) => join(tmp, name));
    const text = (at) => `data <<END\ncommit ${at}\nEND\n`;
    git(tmp, ['init', '--quiet', '--initial-branch=main', 'origin']);
    git(origin, ['fast-import', '--quiet'], [0, 1, 2, 3, 4, 5].map((at) => `commit refs/heads/main\ncommitter t <t@example.invalid> ${1_800_000_000 + at} +0000\n`
        + `${text(at)}M 100644 inline scripts/staging-update.mjs\n${text(at)}`).join(''));
    git(tmp, ['clone', '--quiet', 'origin', 'work']);
    const commits = git(work, ['rev-list', '--reverse', 'HEAD']).split('\n');
    const choose = (round, runs) => {
        const files = join(tmp, round);
        mkdirSync(files);
        writeFileSync(join(files, 'runs.json'), JSON.stringify({ workflow_runs: runs.map(([at, conclusion, event = 'push'], minute) => ({
            head_sha: commits[at] ?? 'f'.repeat(40), conclusion, event, run_started_at: new Date(Date.UTC(2027, 0, 1, 0, minute)).toISOString(),
        })) }));
        const gh = fakeGh(files, `api*) while [ "$1" != --jq ]; do shift; done; jq -r "$2" ${join(files, 'runs.json')} ;;`);
        const output = join(files, 'output');
        const result = bash(work, runBlock(FILE, 'Choose the newest green main'), {
            ...gh.env, GITHUB_OUTPUT: output, RUNNER_TEMP: files, GITHUB_REPOSITORY: 'owner/repo', HOME: process.env.HOME,
        });
        return { ...result, output: existsSync(output) && readFileSync(output, 'utf8'), sent: gh.sent(), files };
    };

    const green = choose('green', [
        [5, null], // the tip is still running
        [4, 'success'], [4, 'failure'], // passed, then failed: the last run counts
        [3, 'failure'], [3, 'success', 'pull_request'], // a pull request runs its own ci.yml, and a fork's branch may be called main
        [2, 'failure'], [2, 'success', 'workflow_dispatch'], // failed, then passed when started by hand: the newest green one
        [9, 'success'], // not on main
        [1, 'success'], // the latest run, but of an older commit
    ]);
    assert.equal(green.status, 0, green.stderr);
    assert.equal(commits.findIndex((sha) => green.output === `sha=${sha}\n`), 2);
    assert.equal(readFileSync(join(work, 'scripts', 'staging-update.mjs'), 'utf8'), 'commit 2\n', 'the chosen commit is checked out');
    assert.equal(readFileSync(join(green.files, 'tools', 'staging-update.mjs'), 'utf8'), 'commit 5\n', 'the checks are this run\'s own');
    assert.match(green.sent, /^api repos\/owner\/repo\/actions\/workflows\/ci\.yml\/runs\?branch=main&per_page=100 /);

    const none = choose('none', [[5, 'failure'], [9, 'success']]);
    assert.deepEqual([none.status, none.output], [1, false]);
    assert.match(none.stdout, /::error::/);
}));

// Stands in for `node scripts/check-migration-coverage.mjs staging`.
function databaseReport(exit, lines) {
    return inTempDir((tmp) => {
        writeFileSync(join(tmp, 'node'), `#!/bin/bash\nprintf '%s\\n' "$*" > "${tmp}/asked"\ncat "${tmp}/answer"\nexit ${exit}\n`, { mode: 0o755 });
        writeFileSync(join(tmp, 'answer'), lines.map((line) => `${line}\n`).join(''));
        const summary = join(tmp, 'summary');
        const result = bash(tmp, runBlock(FILE, 'Report missing database updates'), { PATH: `${tmp}:${process.env.PATH}`, GITHUB_STEP_SUMMARY: summary, RUNNER_TEMP: tmp });
        assert.equal(readFileSync(join(tmp, 'asked'), 'utf8'), 'scripts/check-migration-coverage.mjs staging\n');
        return { ...result, summary: readFileSync(summary, 'utf8') };
    });
}

test('missing database updates are named in the summary, whatever happened to the update, and never fail it', () => {
    const report = step('Report missing database updates');
    assert.match(report, /\n        if: always\(\) && steps\.choose\.outcome == 'success'\n/);
    assert.doesNotMatch(report, /secrets\.|apply/i);

    const missing = databaseReport(1, ['staging: migration coverage is incomplete', 'Missing receipt: 0222_a.sql', 'Missing receipt: 0797_b.sql', 'Unaccounted receipt: staging_only']);
    assert.equal(missing.status, 0);
    assert.match(missing.summary, /no record of 2 updates/);
    assert.match(missing.summary, /- 0222_a\.sql\n- 0797_b\.sql\n/);
    assert.doesNotMatch(missing.summary, /staging_only/);
    assert.match(missing.summary, /<details>[^]*<\/details>/);

    const complete = databaseReport(0, ['staging: every source migration has an accounted receipt.']);
    assert.match(complete.summary, /has every update/);
    // Only something extra on staging: nothing is missing.
    assert.match(databaseReport(1, ['Unaccounted receipt: staging_only']).summary, /has every update/);

    // Node also exits with 1 when the check itself breaks, which must not read as "nothing is missing".
    for (const [exit, line] of [[2, 'Migration coverage could not be checked: fetch failed'], [1, 'Error [ERR_MODULE_NOT_FOUND]: Cannot find module']]) {
        const unread = databaseReport(exit, [line]);
        assert.equal(unread.status, 0);
        assert.match(unread.summary, /could not be checked/);
        assert.doesNotMatch(unread.summary, /has every update/);
    }
});
