import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// pr gate falls back to GitHub Copilot CLI when Claude and Codex return no verdict (ADR-0389).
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

function prRepo(box) {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: box.repo });
    git('init', '-q', '-b', 'main');
    writeFileSync(join(box.repo, 'CLAUDE.md'), 'base rules\n');
    mkdirSync(join(box.repo, '.github'));
    writeFileSync(join(box.repo, '.github/agent-protected-paths.regex'), '^\\.github/\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(join(box.repo, 'CLAUDE.md'), 'rules edited by the PR\n');
    writeFileSync(join(box.repo, '.mcp.json'), '{}\n');
    symlinkSync('/etc/hosts', join(box.repo, 'escape'));
    git('add', '-A');
    git('commit', '-qm', 'change');
}

const PASS = { verdict: 'PASS', summary: 'fine', findings: [] };
const finding = { severity: 'CRITICAL', file: 'a.js', line: 3, rule: 'r', failure: 'f' };

// One PR repo and a stand-in `copilot`; each call gives it a reply and runs the step.
function reviewer(t) {
    const box = sandbox(t);
    prRepo(box);
    box.tool('copilot', `printf '%s\\n' "$@" > '${box.root}/args'\npwd > '${box.root}/cwd'\ncat '${box.root}/stderr' >&2\ncat '${box.root}/reply'\nexit "$(cat '${box.root}/exit')"`);
    assert.equal(box.run('Write the review instructions', { BASE: 'main' }).status, 0);
    const ask = (reply, { exit = 0, stderr = '' } = {}) => {
        writeFileSync(join(box.root, 'reply'), reply);
        writeFileSync(join(box.root, 'stderr'), stderr);
        writeFileSync(join(box.root, 'exit'), String(exit));
        const done = box.run('Review (Copilot fallback)', {
            BASE: 'main', PROMPT_FILE: join(box.temp, 'review-prompt.md'), COPILOT_HOME: join(box.temp, 'copilot-home'),
        });
        const out = join(box.temp, 'copilot-result.json');
        return { done, result: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null };
    };
    return { box, ask };
}

test('Copilot runs only after Claude and Codex gave no verdict, including with no keys', (t) => {
    const cases = [
        [{ CLAUDE_RESULT: '', CODEX_RESULT: '' }, 'copilot=true\n'],
        [{ CLAUDE_RESULT: '', CODEX_RESULT: 'Quota exceeded' }, 'copilot=true\n'],
        [{ CLAUDE_RESULT: JSON.stringify(PASS), CODEX_RESULT: '' }, ''],
        [{ CLAUDE_RESULT: '', CODEX_RESULT: JSON.stringify(PASS) }, ''],
    ];
    for (const [env, expected] of cases) {
        const box = sandbox(t);
        assert.equal(box.run('Is a verdict still missing?', env).status, 0);
        assert.equal(readFileSync(box.output, 'utf8'), expected);
    }
    const none = sandbox(t);
    assert.equal(none.run('Check credentials', { ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '' }).status, 0);
    assert.doesNotMatch(wf, /outputs\.present/);
});

test('the job pins the CLI, uses its own token and stores no Copilot secret', () => {
    assert.match(wf, /^\s+copilot-requests: write$/m);
    assert.match(wf, /npm install --global --ignore-scripts --no-audit --no-fund @github\/copilot@\d+\.\d+\.\d+\n/);
    assert.match(wf, /uses: actions\/setup-node@[0-9a-f]{40} # v/);
    assert.match(wf, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
    assert.doesNotMatch(wf, /secrets\.[A-Z_]*COPILOT|COPILOT_GITHUB_TOKEN/);
});

test('Copilot gets read tools only, from a directory outside the checkout', (t) => {
    const { box, ask } = reviewer(t);
    const { done, result } = ask(JSON.stringify(PASS));
    assert.equal(done.status, 0, done.stdout + done.stderr);
    assert.deepEqual(result, PASS);
    const args = readFileSync(join(box.root, 'args'), 'utf8');
    assert.match(args, /^--model\nauto$/m);
    assert.match(args, /^--available-tools=view,grep,rg,glob$/m);
    assert.match(args, /^--deny-tool=shell$/m);
    assert.match(args, /^--deny-tool=write$/m);
    for (const flag of ['--disable-builtin-mcps', '--no-custom-instructions', '--no-ask-user', '--no-auto-update', '--disallow-temp-dir']) {
        assert.ok(args.split('\n').includes(flag), flag);
    }
    assert.doesNotMatch(args, /--allow|--yolo|--add-dir|--trust-folder/);
    // Same instructions as the other reviewers.
    assert.match(args, /Set verdict BLOCK only if at least one CRITICAL finding exists/);
    const dir = join(box.temp, 'copilot-review');
    assert.match(readFileSync(join(box.root, 'cwd'), 'utf8'), /temp\/copilot-review\n$/);
    assert.equal(readFileSync(join(dir, 'base-rules.md'), 'utf8'), 'base rules\n');
    assert.match(readFileSync(join(dir, 'change.diff'), 'utf8'), /rules edited by the PR/);
    assert.ok(existsSync(join(dir, 'head/.mcp.json')));
    assert.ok(!existsSync(join(dir, '.mcp.json')));
    assert.ok(!existsSync(join(dir, 'head/escape')), 'symlinks are removed');
});

test('a valid BLOCK and a single code fence are accepted', (t) => {
    const block = { verdict: 'BLOCK', summary: 's', findings: [finding, { ...finding, severity: 'HIGH', line: null }] };
    const { ask } = reviewer(t);
    assert.deepEqual(ask(JSON.stringify(block)).result, block);
    assert.deepEqual(ask(`\`\`\`json\n${JSON.stringify(PASS)}\n\`\`\`\n`).result, PASS);
});

test('anything that is not exactly the result schema fails closed', (t) => {
    const bad = {
        empty: '',
        prose: `Here you go:\n${JSON.stringify(PASS)}`,
        'two objects': `${JSON.stringify(PASS)}\n${JSON.stringify(PASS)}`,
        'unknown verdict': JSON.stringify({ ...PASS, verdict: 'OK' }),
        'extra key': JSON.stringify({ ...PASS, approve: true }),
        'missing summary': JSON.stringify({ verdict: 'PASS', findings: [] }),
        'findings not an array': JSON.stringify({ ...PASS, findings: {} }),
        'bad severity': JSON.stringify({ ...PASS, findings: [{ ...finding, severity: 'LOW' }] }),
        'no line key': JSON.stringify({ verdict: 'BLOCK', summary: 's', findings: [{ severity: 'CRITICAL', file: 'a.js', rule: 'r', failure: 'f' }] }),
        'line as text': JSON.stringify({ verdict: 'BLOCK', summary: 's', findings: [{ ...finding, line: '3' }] }),
        'extra finding key': JSON.stringify({ verdict: 'BLOCK', summary: 's', findings: [{ ...finding, x: 1 }] }),
        'PASS with a CRITICAL': JSON.stringify({ ...PASS, findings: [finding] }),
        'BLOCK without a CRITICAL': JSON.stringify({ ...PASS, verdict: 'BLOCK' }),
    };
    const { ask } = reviewer(t);
    // A good result first: a rejected reply must not leave it behind.
    assert.deepEqual(ask(JSON.stringify(PASS)).result, PASS);
    for (const [label, reply] of Object.entries(bad)) {
        const { done, result } = ask(reply);
        assert.equal(done.status, 1, label);
        assert.equal(result, null, label);
    }
});

test('a CLI error fails the step and its stderr cannot issue workflow commands', (t) => {
    const { done, result } = reviewer(t).ask(JSON.stringify(PASS), { exit: 1, stderr: '::add-mask::x\nno access' });
    assert.equal(done.status, 1);
    assert.equal(result, null);
    assert.doesNotMatch(done.stdout, /^::add-mask/m);
    assert.match(done.stdout, /^::warning::pr gate Copilot: no access$/m);
});

function post(t, env, file) {
    const box = sandbox(t);
    box.tool('gh', `case "$*" in *POST*|*PATCH*) cp "$RUNNER_TEMP/comment.md" '${box.root}/posted' ;; esac`);
    if (file) writeFileSync(join(box.temp, 'copilot-result.json'), JSON.stringify(file));
    const done = box.run('Post result', { REPO: 'o/r', PR: '1', CLAUDE_RESULT: '', CODEX_RESULT: '', ...env });
    const posted = join(box.root, 'posted');
    return { done, comment: existsSync(posted) ? readFileSync(posted, 'utf8') : '' };
}

test('the comment names Copilot, keeps the protected notice and fails on BLOCK', (t) => {
    const ok = post(t, { COPILOT_OUTCOME: 'success', PROTECTED_COUNT: '2' }, PASS);
    assert.equal(ok.done.status, 0, ok.done.stderr);
    assert.match(ok.comment, /pr gate: \*\*PASS\*\*/);
    assert.match(ok.comment, /Reviewed by Copilot CLI \(fallback\)\./);
    assert.match(ok.comment, /touches 2 protected path/);
    const block = post(t, { COPILOT_OUTCOME: 'success' }, { verdict: 'BLOCK', summary: 's', findings: [finding] });
    assert.equal(block.done.status, 1);
    assert.match(block.comment, /\| CRITICAL \| `a\.js:3` \|/);
});

test('no verdict from any reviewer fails, and a result file from a failed step is ignored', (t) => {
    const { done, comment } = post(t, { COPILOT_OUTCOME: 'failure' }, PASS);
    assert.equal(done.status, 1);
    assert.equal(comment, '');
    assert.match(done.stdout, /no reviewer returned a structured result\. Copilot fallback: failed/);
});

test('the protected-path and failure-reason steps still run', (t) => {
    const box = sandbox(t);
    prRepo(box);
    assert.equal(box.run('Find protected paths touched', { BASE: 'main' }).status, 0);
    assert.match(readFileSync(box.output, 'utf8'), /^count=0$/m);
    const why = box.run('Why the review failed');
    assert.equal(why.status, 0);
    assert.match(why.stdout, /no execution file/);
});
