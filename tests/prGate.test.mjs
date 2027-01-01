import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// pr gate reviews a pull request only when asked, and never on a paid key (ADR-0389 amendment 1).
const wf = readFileSync(new URL('../.github/workflows/pr-gate.yml', import.meta.url), 'utf8');

// The `run: |` block of a named step, dedented, as the runner would execute it.
function runBlock(name) {
    const start = wf.indexOf(`      - name: ${name}\n`);
    assert.notEqual(start, -1, `no step named ${name}`);
    const lines = wf.slice(start).split('\n');
    const from = lines.findIndex((l) => l === '        run: |');
    const body = [];
    for (const line of lines.slice(from + 1)) {
        if (line !== '' && !line.startsWith('          ')) break;
        body.push(line.slice(10));
    }
    return body.join('\n');
}

function sandbox(t) {
    const root = mkdtempSync(join(tmpdir(), 'pr-gate-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const bin = join(root, 'bin');
    const temp = join(root, 'temp');
    const repo = join(root, 'repo');
    for (const d of [bin, temp, repo]) mkdirSync(d);
    const tool = (name, script) => {
        writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${script}\n`);
        chmodSync(join(bin, name), 0o755);
    };
    // The runner has GNU sed; BSD sed needs an explicit empty suffix after -i.
    if (process.platform === 'darwin') tool('sed', 'if [ "$1" = "-i" ]; then shift; exec /usr/bin/sed -i "" "$@"; fi\nexec /usr/bin/sed "$@"');
    const output = join(root, 'output');
    const summary = join(root, 'summary');
    writeFileSync(output, '');
    writeFileSync(summary, '');
    const env = {
        PATH: `${bin}:${process.env.PATH}`, HOME: root, RUNNER_TEMP: temp,
        GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary,
    };
    const run = (name, extra = {}) => spawnSync('bash', ['-e', '-c', runBlock(name)], {
        cwd: repo, env: { ...env, ...extra }, encoding: 'utf8',
    });
    return { root, temp, repo, output, tool, run };
}

const PASS = { verdict: 'PASS', summary: 'fine', findings: [] };
const finding = { severity: 'CRITICAL', file: 'a.js', line: 3, rule: 'r', failure: 'f' };

function post(t, env) {
    const box = sandbox(t);
    box.tool('gh', `case "$*" in *POST*|*PATCH*) cp "$RUNNER_TEMP/comment.md" '${box.root}/posted' ;; esac`);
    const done = box.run('Post result', { REPO: 'o/r', PR: '1', HEAD_SHA: 'abcdef1234567890', CLAUDE_RESULT: '', ...env });
    const posted = join(box.root, 'posted');
    return { done, comment: existsSync(posted) ? readFileSync(posted, 'utf8') : '' };
}

test('a pull request is reviewed only when someone adds the ai-review label', () => {
    assert.match(wf, /\non:\n  pull_request:\n    types: \[labeled\]\n\npermissions: \{\}\n/);
    assert.match(wf, /github\.event\.label\.name == 'ai-review' &&\n\s+github\.event\.pull_request\.head\.repo\.full_name == github\.repository\n/);
});

test('another label cannot cancel a running review', () => {
    // A workflow-level group would be taken before the label is checked.
    assert.doesNotMatch(wf, /^concurrency:/m);
    assert.match(wf, /^    concurrency:\n      group: pr-gate-/m);
});

test('no paid model key or Copilot credit reaches the reviewer', () => {
    assert.match(wf, /claude_code_oauth_token: \$\{\{ secrets\.CLAUDE_CODE_OAUTH_TOKEN \}\}/);
    const secrets = new Set([...wf.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]));
    assert.deepEqual([...secrets].sort(), ['CLAUDE_CODE_OAUTH_TOKEN', 'GITHUB_TOKEN']);
    assert.doesNotMatch(wf, /anthropic_api_key|openai|copilot/i);
});

test('the reviewer loads no settings or hooks from the checkout', () => {
    assert.match(wf, /--setting-sources user\n/);
});

test('the rules are read from the base branch, never the pull request', (t) => {
    const box = sandbox(t);
    assert.equal(box.run('Write the review instructions', { BASE: 'main' }).status, 0);
    const out = readFileSync(box.output, 'utf8');
    assert.match(out, /git show origin\/main:CLAUDE\.md/);
    assert.doesNotMatch(out, /__BASE__/);
});

test('protected paths are counted from the base branch rules', (t) => {
    const box = sandbox(t);
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: box.repo });
    git('init', '-q', '-b', 'main');
    mkdirSync(join(box.repo, '.github'));
    writeFileSync(join(box.repo, '.github/agent-protected-paths.regex'), '^\\.github/\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    // The change loosens the rules in its own copy; the base copy still counts it.
    writeFileSync(join(box.repo, '.github/agent-protected-paths.regex'), '^nothing$\n');
    writeFileSync(join(box.repo, 'page.js'), '\n');
    git('add', '-A');
    git('commit', '-qm', 'change');
    assert.equal(box.run('Find protected paths touched', { BASE: 'main' }).status, 0);
    assert.match(readFileSync(box.output, 'utf8'), /^count=1$/m);
});

test('the comment names the commit, keeps the protected notice and fails on BLOCK', (t) => {
    const ok = post(t, { CLAUDE_RESULT: JSON.stringify(PASS), PROTECTED_COUNT: '2' });
    assert.equal(ok.done.status, 0, ok.done.stderr);
    assert.match(ok.comment, /pr gate: \*\*PASS\*\*/);
    assert.match(ok.comment, /Reviewed by Claude at `abcdef1`\. Later pushes are not reviewed/);
    assert.match(ok.comment, /touches 2 protected path/);
    const block = post(t, { CLAUDE_RESULT: JSON.stringify({ verdict: 'BLOCK', summary: 's', findings: [finding] }) });
    assert.equal(block.done.status, 1);
    assert.match(block.comment, /\| CRITICAL \| `a\.js:3` \|/);
});

test('a token in the review text never reaches the public comment', (t) => {
    const token = `sk-ant-oat01-${'a1B2_-'.repeat(8)}`;
    const { comment } = post(t, { CLAUDE_RESULT: JSON.stringify({ ...PASS, summary: `see ${token} here` }) });
    assert.match(comment, /see \[removed\] here/);
    assert.ok(!comment.includes('oat01'));
});

test('why there was no review is told apart', (t) => {
    const say = {
        limit: /reached its usage limit; it resets by itself/,
        billing: /bills API credits, not a Claude plan/,
        token: /was refused or has expired/,
        '': /the review returned no result\.$/m,
    };
    const cases = [
        [{ is_error: true, num_turns: 1, result: "You've hit your session limit · resets 3pm" }, 'limit'],
        [{ is_error: true, num_turns: 23, result: "You've hit your weekly limit · resets Mon 9am" }, 'limit'],
        [{ is_error: true, num_turns: 1, result: 'Claude AI usage limit reached|1798828800' }, 'limit'],
        // What the saved token returned on this pull request.
        [{ is_error: true, num_turns: 1, api_error_status: 400, result: 'Credit balance is too low' }, 'billing'],
        [{ is_error: true, num_turns: 1, api_error_status: 401, result: 'Failed to authenticate' }, 'token'],
        [{ is_error: true, num_turns: 1, result: 'OAuth token has expired · Please run /login' }, 'token'],
        [{ is_error: true, num_turns: 1, api_error_status: 529, result: 'Overloaded' }, ''],
        // Review text about limits or tokens is not an error.
        [{ is_error: false, num_turns: 9, result: 'The OAuth token check skips the usage limit reached case' }, ''],
    ];
    for (const [result, reason] of cases) {
        const box = sandbox(t);
        writeFileSync(join(box.temp, 'claude-execution-output.json'), JSON.stringify([{ type: 'system' }, { type: 'result', subtype: 'success', ...result }]));
        const why = box.run('Why the review failed');
        assert.equal(why.status, 0, why.stderr);
        assert.equal(readFileSync(box.output, 'utf8'), reason ? `reason=${reason}\n` : '', result.result);
        const { done, comment } = post(t, { CLAUDE_REASON: reason });
        assert.equal(done.status, 1);
        assert.equal(comment, '');
        assert.match(done.stdout, say[reason]);
    }
});

test('a missing or unreadable result file still reaches the plain error', (t) => {
    const none = sandbox(t).run('Why the review failed');
    assert.equal(none.status, 0);
    assert.match(none.stdout, /no execution file/);
    const box = sandbox(t);
    writeFileSync(join(box.temp, 'claude-execution-output.json'), '[{"type":"resu');
    assert.equal(box.run('Why the review failed').status, 0);
    assert.equal(readFileSync(box.output, 'utf8'), '');
});
