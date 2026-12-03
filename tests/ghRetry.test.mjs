import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = new URL('../scripts/gh-retry.sh', import.meta.url).pathname;

// A stand-in `gh` that plays one prepared answer per call.
function play(answers, shell = 'gh run view 1') {
    const dir = mkdtempSync(join(tmpdir(), 'gh-retry-'));
    try {
        answers.forEach(({ code = 0, out = '', err = '' }, i) => {
            writeFileSync(join(dir, `out${i + 1}`), out);
            writeFileSync(join(dir, `err${i + 1}`), err);
            writeFileSync(join(dir, `code${i + 1}`), String(code));
        });
        writeFileSync(join(dir, 'gh'), `#!/bin/bash\nn=$(( $(cat "${dir}/n" 2>/dev/null || echo 0) + 1 ))\necho $n > "${dir}/n"\ncat "${dir}/out$n"\ncat "${dir}/err$n" >&2\nexit "$(cat "${dir}/code$n")"\n`);
        chmodSync(join(dir, 'gh'), 0o755);
        const run = spawnSync('bash', ['-e', '-c', `. "${script}"\n${shell}`],
            { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GH_RETRY_SECONDS: '0' } });
        return { status: run.status, out: run.stdout, err: run.stderr, calls: Number(readFileSync(join(dir, 'n'), 'utf8')) };
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
const bad = (code) => ({ code: 1, out: 'half an answer', err: `HTTP ${code}: Server Error` });

test('a 5xx is retried and only the good answer is passed on', () => {
    for (const code of [500, 502, 503, 504]) {
        const r = play([bad(code), bad(code), { out: '7\n' }]);
        assert.deepEqual([r.status, r.out, r.calls], [0, '7\n', 3]);
        assert.match(r.err, new RegExp(`HTTP ${code}`));
    }
});

test('four failures fail the step with nothing on stdout', () => {
    const r = play([bad(502), bad(502), bad(502), bad(502), { out: 'late' }]);
    assert.deepEqual([r.status, r.out, r.calls], [1, '', 4]);
});

test('any other failure is returned at once with its own exit code', () => {
    for (const err of ['HTTP 404: Not Found', 'HTTP 403: rate limit', 'no such run']) {
        const r = play([{ code: 4, err }, { out: 'wrong' }]);
        assert.deepEqual([r.status, r.out, r.calls], [4, '', 1]);
    }
});

test('it holds in a command substitution and in a process substitution, as the workflow uses it', () => {
    assert.equal(play([bad(502), { out: '3\n' }], 'n=$(gh run view 1); echo "n=$n"').out, 'n=3\n');
    assert.equal(play([bad(503), { out: 'a\tb\n' }], "while IFS=$'\\t' read -r x y; do echo \"$x-$y\"; done < <(gh run list)").out, 'a-b\n');
    assert.equal(play([{ out: '' }], 'n=$(gh api x); echo "[$n]"').out, '[]\n');
});

test('only the read-only retention step of the deploy uses it', () => {
    const workflow = readFileSync(new URL('../.github/workflows/deploy-production.yml', import.meta.url), 'utf8');
    assert.equal(workflow.split('. scripts/gh-retry.sh').length - 1, 1);
    const step = workflow.split('- name: Retain previous Next static assets')[1].split('\n      - name:')[0];
    assert.match(step, /\. scripts\/gh-retry\.sh/);
    const calls = [...step.matchAll(/\bgh (\w+) ?(\w*)/g)].map((m) => `${m[1]} ${m[2]}`.trim());
    assert.deepEqual([...new Set(calls)].sort(), ['api', 'run download', 'run list', 'run view']);
    assert.doesNotMatch(step, /gh api[^\n]*(-X|--method|-f |-F )/);
});
