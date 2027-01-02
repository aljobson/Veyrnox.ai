import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Claude Code uses the paid key whenever it is given both, so a job that runs on the
// owner's plan must never be given the key (ADR-0389 amendment 2).
const dir = new URL('../.github/workflows/', import.meta.url);
const claudeJobs = new Map(
    readdirSync(dir)
        .filter((file) => file.endsWith('.yml'))
        .map((file) => [file, readFileSync(new URL(file, dir), 'utf8')])
        .filter(([, text]) => text.includes('uses: anthropics/claude-code-action@')),
);
const BOTS = ['agent-daily.yml', 'agent-fixer.yml', 'nightly-qa-bot.yml'];
const LOGIN = `sk-ant-oat01-${'a1B2_-'.repeat(8)}`;

// The `run: |` block of a named step, dedented, as the runner would execute it.
function runBlock(file, name) {
    const text = claudeJobs.get(file);
    const start = text.indexOf(`      - name: ${name}\n`);
    assert.notEqual(start, -1, `${file} has no step named ${name}`);
    const lines = text.slice(text.indexOf('        run: |\n', start)).split('\n').slice(1);
    const end = lines.findIndex((line) => line !== '' && !line.startsWith('          '));
    return lines.slice(0, end).map((line) => line.slice(10)).join('\n');
}

function bash(cwd, script, env) {
    return spawnSync('bash', ['-e', '-c', script], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
}

function inTempDir(use) {
    const tmp = mkdtempSync(join(tmpdir(), 'ai-jobs-'));
    try {
        return use(tmp);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

test('the daily triage, the fixer and the QA bot are all covered', () => {
    for (const file of BOTS) assert.ok(claudeJobs.has(file), `${file} does not run Claude`);
});

for (const [file, text] of claudeJobs) {
    test(`${file} gives Claude the plan login and never the paid key`, () => {
        assert.match(text, /claude_code_oauth_token: \$\{\{ secrets\.CLAUDE_CODE_OAUTH_TOKEN \}\}/);
        assert.doesNotMatch(text, /anthropic_api_key/i);
    });
}

for (const file of BOTS) {
    test(`${file} runs Claude on a saved plan login and skips it with only the paid key`, () => {
        const startsClaude = (secret) => inTempDir((tmp) => {
            const output = join(tmp, 'output');
            writeFileSync(output, '');
            const run = bash(tmp, runBlock(file, 'Check credentials'), { GITHUB_OUTPUT: output, E2E_EMAIL: 'x', E2E_PASSWORD: 'x', ...secret });
            assert.equal(run.status, 0, run.stderr);
            return /^(present|claude)=true$/m.test(readFileSync(output, 'utf8'));
        });
        assert.equal(startsClaude({ CLAUDE_CODE_OAUTH_TOKEN: 'plan' }), true);
        assert.equal(startsClaude({ ANTHROPIC_API_KEY: 'paid' }), false);
        const text = claudeJobs.get(file);
        const claude = text.indexOf('uses: anthropics/claude-code-action@');
        assert.match(text.slice(text.lastIndexOf('      - name: ', claude), claude), /\n        if: .*steps\.key\.outputs\.(present|claude) == 'true'\n/);
    });
}

const finding = { title: `Title ${LOGIN}`, body: `Body ${LOGIN}`, risk: 'protected' };
for (const [file, step, result] of [
    ['agent-daily.yml', 'File issues and start fixer', { findings: [finding] }],
    ['nightly-qa-bot.yml', 'File issue and start fixer', finding],
]) {
    test(`${file} removes a login from the issue it files`, () => inTempDir((tmp) => {
        // Stands in for gh and records what would reach GitHub.
        writeFileSync(join(tmp, 'gh'), `#!/bin/bash
printf '%s\\n' "$@" >> "$SENT"
while [ $# -gt 0 ]; do [ "$1" = --body-file ] && cat "$2" >> "$SENT"; shift; done
`, { mode: 0o755 });
        const sent = join(tmp, 'sent');
        const run = bash(tmp, runBlock(file, step), {
            PATH: `${tmp}:${process.env.PATH}`,
            SENT: sent,
            RUNNER_TEMP: tmp,
            GITHUB_STEP_SUMMARY: join(tmp, 'summary'),
            RUN_URL: 'https://example.test/run',
            RESULT: JSON.stringify(result),
        });
        assert.equal(run.status, 0, run.stderr);
        const text = readFileSync(sent, 'utf8');
        assert.match(text, /Title \[removed\]/);
        assert.match(text, /Body \[removed\]/);
        assert.doesNotMatch(text, /sk-ant-/);
    }));
}

function buildPatch(tmp, files = {}) {
    execFileSync('git', ['init', '-q'], { cwd: tmp });
    writeFileSync(join(tmp, '.gitignore'), 'out/\noutput\n');
    for (const [name, content] of Object.entries(files)) writeFileSync(join(tmp, name), content);
    return bash(tmp, runBlock('agent-fixer.yml', 'Build the patch'), {
        GITHUB_OUTPUT: join(tmp, 'output'),
        RESULT: JSON.stringify({ status: 'fixed', summary: `Summary ${LOGIN}` }),
    });
}

test('agent-fixer.yml removes a login from its summary', () => inTempDir((tmp) => {
    const run = buildPatch(tmp, { notes: 'a fix\n' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(readFileSync(join(tmp, 'out/result.json'), 'utf8')).summary, 'Summary [removed]');
    assert.match(readFileSync(join(tmp, 'out/fix.patch'), 'utf8'), /\+a fix/);
}));

// The long file fills the pipe, so a search that stops at the first match would end git early.
for (const [kind, content] of [['long text', `${LOGIN}\n${'x\n'.repeat(100_000)}`], ['binary', `\0${LOGIN}\n`]]) {
    test(`agent-fixer.yml refuses a patch with a login in a ${kind} file`, () => inTempDir((tmp) => {
        const run = buildPatch(tmp, { notes: content });
        assert.equal(run.status, 1);
        assert.match(run.stdout, /the patch contains a Claude login/);
    }));
}

test('agent-fixer.yml uploads only the summary and the patch', () => {
    assert.match(claudeJobs.get('agent-fixer.yml'), /\n          path: \|\n            out\/result\.json\n            out\/fix\.patch\n          retention-days/);
});
