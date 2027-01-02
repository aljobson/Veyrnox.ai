// Runs single steps of our GitHub workflows the way the runner does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const workflowsDir = new URL('../../.github/workflows/', import.meta.url);
export const readWorkflow = (file) => readFileSync(new URL(file, workflowsDir), 'utf8');

// The `run: |` block of a named step, dedented, as the runner would execute it.
export function runBlock(file, name) {
    const text = readWorkflow(file);
    const start = text.indexOf(`      - name: ${name}\n`);
    assert.notEqual(start, -1, `${file} has no step named ${name}`);
    const lines = text.slice(text.indexOf('        run: |\n', start)).split('\n').slice(1);
    const end = lines.findIndex((line) => line !== '' && !line.startsWith('          '));
    return lines.slice(0, end === -1 ? undefined : end).map((line) => line.slice(10)).join('\n');
}

// The env of a whole job, with its expressions filled in.
export function jobEnv(file, job) {
    const text = readWorkflow(file);
    const lines = text.slice(text.indexOf('\n    env:\n', text.indexOf(`\n  ${job}:\n`))).split('\n').slice(2);
    return Object.fromEntries(lines.slice(0, lines.findIndex((line) => !line.startsWith('      '))).map((line) => {
        const [name, value] = line.trim().split(/: (.*)/);
        return [name, value.replace('${{ github.repository }}', 'owner/repo').replace(/\$\{\{.*\}\}/, 'filled-in')];
    }));
}

export function bash(cwd, script, env) {
    return spawnSync('bash', ['-e', '-c', script], { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
}

export function inTempDir(use) {
    const tmp = mkdtempSync(join(tmpdir(), 'workflow-step-'));
    try {
        return use(tmp);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

// Leaves Claude's answer where claude-code-action leaves it.
export function leaveAnswer(tmp, answer) {
    writeFileSync(join(tmp, 'claude-execution-output.json'), JSON.stringify([
        { type: 'system', subtype: 'init' },
        { type: 'result', subtype: 'success', is_error: false, structured_output: answer },
    ]));
}

// Stands in for gh: records each call and any body file it would send, then answers like `answers`, a bash case body.
export function fakeGh(tmp, answers = '') {
    writeFileSync(join(tmp, 'gh'), `#!/bin/bash
printf '%s\\n' "$*" >> "$CALLS"
args=("$@")
for i in "\${!args[@]}"; do [ "\${args[$i]}" = --body-file ] && cat "\${args[$((i + 1))]}" >> "$CALLS"; done
case "$1 $2" in
${answers}
*) ;;
esac
`, { mode: 0o755 });
    const calls = join(tmp, 'calls');
    writeFileSync(calls, '');
    return { env: { PATH: `${tmp}:${process.env.PATH}`, CALLS: calls }, sent: () => readFileSync(calls, 'utf8') };
}
