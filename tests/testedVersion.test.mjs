// The daily page check tests whatever staging runs. Its run summary says which version of main that was (page-qa.yml).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readWorkflow } from './helpers/workflowSteps.mjs';
import { run, sentence, stagingCommit } from '../e2e/tested-version.mjs';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const page = (...commits) => new Response(commits.map((commit) => `<script src="/_next/static/x.js?dpl=${commit}"></script>`).join('') || '<p>Veyrnox</p>');
const compared = (status, ahead = 0) => ({ status, ahead_by: ahead, base_commit: { commit: { committer: { date: '2027-01-02T16:05:09Z' } } } });
const say = (over) => sentence({ shard: '1/4', start: A, finish: A, repository: 'owner/repo', compare: async () => compared('identical'), ...over });

test('the commit is read from the pages themselves, on staging only', async () => {
    const asked = [];
    const answer = (response) => async (url, init) => { asked.push([String(url), init]); return response; };
    assert.equal(await stagingCommit(answer(page(A, A))), A);
    assert.equal(asked[0][0], 'https://veyrnox-ai-staging.al-jobson.workers.dev/app');
    assert.ok(asked[0][1].signal instanceof AbortSignal, 'the read cannot hang the check');
    assert.equal(asked[0][1].headers, undefined, 'no credential is sent');
    assert.equal(await stagingCommit(answer(page())), 'unnamed', 'a build made by hand without its commit');
    assert.equal(await stagingCommit(answer(page('not-a-commit'))), 'unnamed');
    assert.equal(await stagingCommit(answer(page(A, B))), 'unnamed', 'two commits on one page name neither');
    assert.equal(await stagingCommit(answer(new Response('down', { status: 503 }))), 'unread');
    assert.equal(await stagingCommit(async () => { throw new TypeError('fetch failed'); }), 'unread');
});

test('the sentence names the version of main and what it did not cover', async () => {
    const link = `[\`${A.slice(0, 10)}\`](https://github.com/owner/repo/commit/${A})`;
    assert.equal(await say(), `**Part 1 of 4** tested main as of 2 January 2027 at 16:05 UTC (${link}). Nothing newer is on main.`);
    assert.equal(await say({ shard: '4/4', compare: async () => compared('ahead', 62) }),
        `**Part 4 of 4** tested main as of 2 January 2027 at 16:05 UTC (${link}). Main has 62 newer changes that it did not test.`);
    assert.match(await say({ compare: async () => compared('ahead', 1) }), /Main has 1 newer change that it did not test\.$/);
});

test('a version that is not plain main is never called main', async () => {
    for (const status of ['diverged', 'behind']) {
        const text = await say({ compare: async () => compared(status, 3) });
        assert.match(text, /did not test plain main/);
        assert.match(text, /is not on main/);
    }
    const unnamed = await say({ start: 'unnamed', finish: 'unnamed', compare: () => assert.fail('there is no commit to compare') });
    assert.match(unnamed, /cannot say which version it tested/);
    assert.match(await say({ start: 'unread', finish: 'unread' }), /cannot say which version it tested/);
    const unknown = await say({ compare: async () => { throw new Error('GitHub answered 502'); } });
    assert.match(unknown, /tested commit/);
    assert.doesNotMatch(unknown, /tested main/);
});

test('a version that changed during the check is reported as a mix', async () => {
    const swapped = await say({ finish: B });
    assert.match(swapped, new RegExp(`${A.slice(0, 10)}.*${B.slice(0, 10)}.*may mix`));
    for (const other of ['unread', 'unnamed']) assert.match(await say({ finish: other }), /may mix/);
});

test('the two calls hand the version over and ask GitHub how it compares with main', async () => {
    const outputs = [];
    const summary = [];
    const asked = [];
    const fetchImpl = async (url, init = {}) => {
        asked.push([String(url), init.headers?.Authorization]);
        return String(url).includes('api.github.com') ? Response.json(compared('ahead', 2)) : page(A);
    };
    const env = { GITHUB_REPOSITORY: 'owner/repo', GH_TOKEN: 'github-token-test-only', QA_SHARD: '2/4' };
    const deps = { env, fetchImpl, output: (line) => outputs.push(line), summarise: (text) => summary.push(text) };
    await run('start', deps);
    assert.deepEqual([outputs, summary], [[`commit=${A}`], []]);
    await run('finish', { ...deps, env: { ...env, START_COMMIT: A } });
    assert.match(summary.join('\n'), /^\*\*Part 2 of 4\*\* tested main .* 2 newer changes/);
    assert.deepEqual(asked.at(-1), [`https://api.github.com/repos/owner/repo/compare/${A}...main`, 'Bearer github-token-test-only']);
    assert.ok(asked.filter(([url]) => !url.includes('api.github.com')).every(([, token]) => token === undefined), 'staging never gets the token');
    // GitHub knows no commit that was never pushed, so it cannot be on main either. Any other refusal says nothing about the commit.
    for (const [status, expected] of [[404, /not on main/], [502, /GitHub answered 502/]]) {
        const refusing = async (url, init) => (String(url).includes('api.github.com') ? new Response('{}', { status }) : fetchImpl(url, init));
        await run('finish', { ...deps, fetchImpl: refusing, env: { ...env, START_COMMIT: A } });
        assert.match(summary.at(-1), expected);
    }
});

test('reporting never turns the page check red', () => {
    const script = fileURLToPath(new URL('../e2e/tested-version.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [script, 'nonsense'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /::warning::/);
});

test('every part of the staging check reads the version right before its sweeps and reports after them', () => {
    const workflow = readWorkflow('page-qa.yml');
    const staging = workflow.slice(workflow.indexOf('\n  all-pages:'), workflow.indexOf('\n  production-anonymous:'));
    const at = (text) => { const found = staging.indexOf(text); assert.notEqual(found, -1, text); return found; };
    const start = at('run: node e2e/tested-version.mjs start\n');
    const finish = at('run: node e2e/tested-version.mjs finish\n');
    assert.ok(at('run: npm run check:vey-knowledge') < start && start < staging.indexOf('npx playwright test -c'));
    assert.ok(staging.lastIndexOf('npx playwright test -c') < finish);
    const last = staging.slice(staging.lastIndexOf('      - name:', finish), finish);
    // After a failed sweep too, but not when the run broke before it looked at a page.
    assert.match(last, /if: always\(\) && steps\.tested\.outcome == 'success'\n/);
    assert.match(last, /START_COMMIT: \$\{\{ steps\.tested\.outputs\.commit \}\}\n/);
    assert.match(last, /GH_TOKEN: \$\{\{ github\.token \}\}\n/);
    assert.match(workflow, /\npermissions:\n  contents: read\n/, 'comparing two commits needs no more than this');
});
