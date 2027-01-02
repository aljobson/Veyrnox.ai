import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bash, fakeGh, inTempDir, jobEnv, leaveAnswer, readWorkflow, runBlock } from './helpers/workflowSteps.mjs';

function sweep(tmp, answers) {
    const gh = fakeGh(tmp, answers);
    const run = bash(tmp, runBlock('agent-daily.yml', 'Dispatch the fixer for waiting issues'), {
        ...jobEnv('agent-daily.yml', 'sweep'),
        ...gh.env,
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_STEP_SUMMARY: join(tmp, 'summary'),
    });
    return { run, sent: gh.sent() };
}

test('the daily sweep starts the fixer for every waiting issue', () => inTempDir((tmp) => {
    // The sweep job has no checkout, and there the real gh fails unless it is told the repository.
    const { run, sent } = sweep(tmp, `"issue list") [ -n "$GH_REPO" ] || { echo 'fatal: not a git repository' >&2; exit 1; }; printf '11\\n12\\n' ;;
"pr list"|"api "*) echo 0 ;;`);
    assert.equal(run.status, 0, run.stderr);
    assert.match(sent, /^workflow run agent-fixer\.yml -f issue=11$/m);
    assert.match(sent, /^workflow run agent-fixer\.yml -f issue=12$/m);
}));

test('the daily sweep fails when it cannot read the waiting issues', () => inTempDir((tmp) => {
    const { run } = sweep(tmp, '"issue list") exit 1 ;;');
    assert.notEqual(run.status, 0);
}));

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd, encoding: 'utf8' });

// A checkout of main with the fixer's artifact in out/, as the publish job has it.
function publish(tmp, prCreate) {
    const work = join(tmp, 'work');
    git(tmp, 'init', '-q', '--bare', '-b', 'main', 'origin.git');
    git(tmp, 'clone', '-q', 'origin.git', 'work');
    writeFileSync(join(work, '.gitignore'), readFileSync(new URL('../.gitignore', import.meta.url)));
    writeFileSync(join(work, 'page.js'), 'broken\n');
    git(work, 'checkout', '-q', '-B', 'main');
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '-m', 'base');
    git(work, 'push', '-q', 'origin', 'main');
    writeFileSync(join(work, 'page.js'), 'fixed\n');
    const patch = git(work, 'diff', '--binary');
    git(work, 'checkout', '-q', '--', 'page.js');
    mkdirSync(join(work, 'out'));
    writeFileSync(join(work, 'out/fix.patch'), patch);
    writeFileSync(join(work, 'out/result.json'), JSON.stringify({ status: 'fixed', title: 'fix: the page', summary: 'It was broken.' }));
    const gh = fakeGh(tmp, `"pr list") echo 0 ;;\n"pr create") ${prCreate} ;;`);
    const run = bash(work, runBlock('agent-fixer.yml', 'Push the branch and open the PR'), { ...gh.env, ISSUE: '11', RUNNER_TEMP: tmp });
    return { run, sent: gh.sent(), origin: join(tmp, 'origin.git') };
}

test('the fixer pushes exactly its patch and opens the pull request', () => inTempDir((tmp) => {
    const { run, sent, origin } = publish(tmp, 'echo https://example.test/pull/1');
    assert.equal(run.status, 0, run.stderr);
    assert.equal(git(origin, 'diff', '--name-only', 'main', 'fix/issue-11').trim(), 'page.js');
    assert.equal(git(origin, 'show', 'fix/issue-11:page.js'), 'fixed\n');
    assert.match(sent, /^pr create --base main --head fix\/issue-11 --title fix: the page /m);
    assert.match(sent, /^It was broken\.$[\s\S]*^Fixes #11$/m);
}));

test('the fixer names the setting when GitHub refuses its pull request', () => inTempDir((tmp) => {
    const { run } = publish(tmp, 'exit 1');
    assert.equal(run.status, 1);
    assert.match(run.stdout, /::error::.*Allow GitHub Actions to create and approve pull requests/);
}));

const risky = { title: 'Hole in the wall', body: 'How to climb through', risk: 'security' };
const plain = { title: 'Broken page', body: 'It is broken', risk: 'protected' };
for (const [file, step, answer, alsoFiled] of [
    ['agent-daily.yml', 'File issues and start fixer', { findings: [risky, plain] }, /^issue create --title \[alert\] Broken page /m],
    ['nightly-qa-bot.yml', 'File issue and start fixer', risky, /^$/],
]) {
    test(`${file} keeps a possible security cause out of the public log, and fails`, () => inTempDir((tmp) => {
        // GitHub prints every step's env in the public log, so the answer may not pass through one.
        assert.doesNotMatch(readWorkflow(file), /outputs\.structured_output/);
        leaveAnswer(tmp, answer);
        const gh = fakeGh(tmp);
        const summary = join(tmp, 'summary');
        writeFileSync(summary, '');
        const run = bash(tmp, runBlock(file, step), { ...gh.env, RUNNER_TEMP: tmp, GITHUB_STEP_SUMMARY: summary, RUN_URL: 'https://example.test/run' });
        const visible = run.stdout + run.stderr + readFileSync(summary, 'utf8') + gh.sent();
        assert.doesNotMatch(visible, /Hole in the wall|climb through/);
        assert.match(run.stdout, /possible security cause.*withheld/);
        assert.equal(run.status, 1);
        assert.match(gh.sent(), alsoFiled);
    }));
}
