// deploy-staging.yml replaces what runs on staging each night. Staging is shared: sessions put temporary versions on it and set settings
// by hand, so these tests play the whole exchange against a stand-in for Cloudflare.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inTempDir } from './helpers/workflowSteps.mjs';
import { run, stagingApi } from '../scripts/staging-update.mjs';

const commit = (letter) => letter.repeat(40);
const MAIN = ['a', 'b', 'c', 'd'].map(commit); // oldest first
const [OLDER, LIVE_COMMIT, TARGET, NEWER] = MAIN;
const TOKEN = 'cf-token-test-only';
const SECRET_VALUE = 'value-nobody-may-print';
const REPO_SETTINGS = new Set(['APP_ENV', 'APP_RUNTIME_FLAGS']);
const SETTINGS = { APP_ENV: 'staging', REFERRALS_ENABLED: SECRET_VALUE };
const SECRETS = ['FAL_KEY'];

const version = (id, label, { settings = SETTINGS, secrets = SECRETS, by = 'version_upload' } = {}) => ({
    id, annotations: { 'workers/triggered_by': by, ...(label !== undefined && { 'workers/message': label }) },
    resources: { bindings: [
        ...Object.entries(settings).map(([name, text]) => ({ type: 'plain_text', name, text })),
        ...secrets.map((name) => ({ type: 'secret_text', name })),
        { type: 'queue', name: 'FAL_DISPATCH_QUEUE', queue_name: 'veyrnox-fal-dispatch-staging' },
    ] },
});
const live = (...ids) => ({ strategy: 'percentage', versions: ids.map((id) => ({ version_id: id, percentage: 100 / ids.length })) });
const beside = (main, test) => ({ strategy: 'percentage', versions: [{ version_id: main, percentage: 100 }, { version_id: test, percentage: 0 }] });

// `uploads` and `deployments` are oldest first, as they happened. `broken` answers a request instead of the stand-in.
function staging({ uploads, deployments, broken = () => undefined }) {
    const history = deployments.map((deployment, i) => ({ created_on: new Date(Date.UTC(2027, 0, 1, i)).toISOString(), ...deployment }));
    const requests = [];
    const ok = (result) => Response.json({ success: true, result });
    const fetchImpl = async (url, init) => {
        const path = String(url).replace('https://api.cloudflare.com/client/v4/accounts/acc/workers/scripts/veyrnox-ai-staging', '');
        requests.push({ method: init.method, path, body: init.body && JSON.parse(init.body), authorization: init.headers.Authorization });
        const instead = broken(path, requests.length, init.method);
        if (instead) return typeof instead === 'function' ? instead() : instead;
        if (init.method === 'POST') {
            history.push({ created_on: new Date(Date.UTC(2027, 0, 2)).toISOString(), ...JSON.parse(init.body) });
            return ok({ id: 'deployment' });
        }
        if (path === '/deployments') return ok({ deployments: [...history].reverse() });
        if (path === '/versions?deployable=true') return ok({ items: uploads.map(({ id, annotations }, i) => ({ id, annotations, number: i + 1 })) });
        const at = uploads.findIndex(({ id }) => path === `/versions/${id}`);
        return at === -1 ? Response.json({ success: false }, { status: 404 }) : ok({ ...uploads[at], number: at + 1 });
    };
    const told = [];
    const outputs = {};
    const sleeps = [];
    const play = (command, env = {}) => run(command, {
        env: { CLOUDFLARE_ACCOUNT_ID: 'acc', WORKER_NAME: 'veyrnox-ai-staging', CLOUDFLARE_API_TOKEN: TOKEN, SHA: TARGET, ...env },
        fetchImpl, sleep: async (ms) => { sleeps.push(ms); }, repoSettings: REPO_SETTINGS,
        // Like git: a commit that is not on main is an ancestor of nothing here.
        isAncestor: (older, newer) => MAIN.includes(older) && MAIN.indexOf(older) <= (newer === 'origin/main' ? MAIN.length : MAIN.indexOf(newer)),
        output: (name, value) => { outputs[name] = String(value); },
        say: (text, attention = false) => { told.push({ text, attention }); },
    });
    return { play, requests, told, outputs, sleeps, text: () => told.map((t) => t.text).join('\n'),
        posts: () => requests.filter((r) => r.method === 'POST'), upload: (added) => uploads.push(added), deploy: (deployment) => history.push({ created_on: new Date(Date.UTC(2027, 0, 1, 12 + history.length)).toISOString(), ...deployment }) };
}
const plainMain = () => staging({ uploads: [version('v1', `main-${LIVE_COMMIT}`)], deployments: [live('v1')] });

test('plain main that is behind may be updated, and the version to replace is named', async () => {
    const it = plainMain();
    await it.play('plan');
    assert.deepEqual(it.outputs, { update: 'true', live: 'v1' });
    assert.ok(it.requests.every((r) => r.method === 'GET'), 'deciding only reads');
});

test('a version somebody put on staging is never replaced, whatever it is called', async () => {
    const labels = [
        undefined, '', 'Temporary reconnect fix test', 'page-check-repair-0b006b3f55', // real labels on staging, December 2026
        `main-${LIVE_COMMIT.slice(0, 10)}`, `main-${LIVE_COMMIT} with a fix`, `test-main-${LIVE_COMMIT}`,
        `main-${commit('f')}`, // labelled main, but the commit is not on main
    ];
    for (const label of labels) {
        const it = staging({ uploads: [version('v1', label)], deployments: [live('v1')] });
        await it.play('plan');
        assert.equal(it.outputs.update, 'false', String(label));
        assert.equal(it.told.length, 1);
        assert.equal(it.told[0].attention, true, 'a skipped update is a warning, not a quiet success');
        assert.match(it.text(), /Staging was not updated/);
        assert.match(it.text(), /replace_version `v1`/, 'it says how to hand staging back');
    }
});

test('a label in a public log or summary is one short piece of code text that nothing acts on', async () => {
    const shown = async (label) => {
        const it = staging({ uploads: [version('v1', label)], deployments: [live('v1')] });
        await it.play('plan');
        return it.text();
    };
    const hostile = await shown(`x\n::error::<img src=a>\`%0A${'y'.repeat(300)}`);
    assert.doesNotMatch(hostile, /[\n<>%]|::error::.*::/);
    assert.ok(hostile.length < 400);
    // GitHub turns a bare address into a link, except in code text.
    assert.match(await shown('www.example.invalid/login'), /`www\.example\.invalid\/login`/);
    assert.match(await shown(''), /\(no label\)/);
});

test('a version that was put back after a test counts by its own label, not by the message of the restore', async () => {
    const it = staging({
        uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', 'Temporary reconnect fix test')],
        deployments: [live('v1'), live('v2'), { ...live('v1'), annotations: { 'workers/message': 'Restore after reconnect fix test' } }],
    });
    await it.play('plan');
    assert.deepEqual(it.outputs, { update: 'true', live: 'v1' });
});

test('two versions deployed side by side are somebody\'s test, even when one of them gets no traffic', async () => {
    for (const deployment of [live('v1', 'v2'), beside('v1', 'v2')]) { // a version at 0% is reached through a request header
        const it = staging({ uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', 'Temporary test')], deployments: [deployment] });
        await it.play('plan', { REPLACE_VERSION: 'v1' });
        assert.equal(it.outputs.update, 'false');
        assert.equal(it.told[0].attention, true);
        assert.match(it.text(), /side by side/);
    }
});

test('staging never moves backwards, and being up to date is not a warning', async () => {
    for (const running of [TARGET, NEWER]) {
        const it = staging({ uploads: [version('v1', `main-${running}`)], deployments: [live('v1')] });
        await it.play('plan');
        assert.equal(it.outputs.update, 'false');
        assert.deepEqual(it.told.map((t) => t.attention), [false]);
        assert.match(it.text(), /already runs/);
    }
});

// This is how a test that changed a secret ends: undo the change, then hand over the version which that made.
test('a person may hand over one exact version, and only while it is the live one', async () => {
    const test = () => staging({
        uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', 'Temporary test'), version('v3', undefined, { by: 'secret' })],
        deployments: [live('v1'), live('v2'), live('v3')],
    });
    const right = test();
    await right.play('plan', { REPLACE_VERSION: 'v3' });
    assert.deepEqual(right.outputs, { update: 'true', live: 'v3' });
    const wrong = test();
    await wrong.play('plan', { REPLACE_VERSION: 'v2' });
    assert.equal(wrong.outputs.update, 'false');
    assert.match(wrong.text(), /`v3` is live/);
});

// `--keep-vars` copies settings from the newest upload, which after "test, then put the old version back" is the test and not the live
// version (https://developers.cloudflare.com/workers/configuration/multipart-upload-metadata/).
test('an update is refused when it would copy other hand-set settings than the live version has', async () => {
    const leftovers = [
        [{ settings: { ...SETTINGS, SALES_OPEN: 'true' } }, 'SALES_OPEN'],
        [{ settings: { APP_ENV: 'staging' } }, 'REFERRALS_ENABLED'],
        [{ settings: { ...SETTINGS, REFERRALS_ENABLED: 'something else' } }, 'REFERRALS_ENABLED'],
        [{ secrets: [...SECRETS, 'STORE_SALES_ENABLED'] }, 'STORE_SALES_ENABLED'],
        [{ secrets: [] }, 'FAL_KEY'],
    ];
    for (const [leftover, name] of leftovers) {
        const it = staging({
            uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', 'Temporary test', leftover)],
            deployments: [live('v1'), live('v2'), live('v1')],
        });
        await it.play('plan');
        assert.equal(it.outputs.update, 'false', name);
        assert.match(it.text(), new RegExp(`\`${name}\``));
        assert.equal(it.text().includes(SECRET_VALUE), false, 'names only');
        assert.equal(it.told[0].attention, true);
    }
});

// Nobody can read a secret's value back, so an edit that was rolled back shows only in how that version came about.
test('an update is refused when a secret was edited after the live version was made', async () => {
    for (const by of ['secret', 'create_version_api', null]) { // `wrangler secret put`, `wrangler versions secret put`, unknown
        const it = staging({
            uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', 'Try another key', { by }), version('v3', 'Temporary test')],
            deployments: [live('v1'), live('v3'), live('v1')],
        });
        await it.play('plan');
        assert.equal(it.outputs.update, 'false', String(by));
        assert.match(it.text(), /secret/);
        assert.equal(it.told[0].attention, true);
    }
    const before = staging({ uploads: [version('v1', undefined, { by: 'secret' }), version('v2', `main-${LIVE_COMMIT}`)], deployments: [live('v1'), live('v2')] });
    await before.play('plan');
    assert.equal(before.outputs.update, 'true', 'an edit the live version already has is part of it');
});

test('a setting the repository sets itself is not compared: the deploy overwrites it', async () => {
    const it = staging({
        uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', 'Temporary test', { settings: { ...SETTINGS, APP_RUNTIME_FLAGS: '{"test":true}' } })],
        deployments: [live('v1'), live('v2'), live('v1')],
    });
    await it.play('plan');
    assert.equal(it.outputs.update, 'true');
});

// The workflow asks twice, the second time right before the deploy, because the build takes about ten minutes.
test('whatever somebody does to staging during the build stops the update', async () => {
    const during = [
        (it) => it.deploy(live('v9')),
        (it) => it.deploy(beside('v1', 'v9')),
        (it) => it.upload(version('v3', 'Try another key', { by: 'create_version_api' })), // `wrangler versions secret put`, not live yet
        (it) => it.upload(version('v3', 'Not live yet', { settings: { ...SETTINGS, SALES_OPEN: 'true' } })),
    ];
    for (const change of during) {
        const it = staging({ uploads: [version('v9', 'Temporary test'), version('v1', `main-${LIVE_COMMIT}`)], deployments: [live('v1')] });
        await it.play('plan');
        assert.deepEqual([it.outputs.update, it.told.length], ['true', 0]);
        change(it);
        await it.play('plan');
        assert.equal(it.outputs.update, 'false', String(change));
        assert.equal(it.told[0].attention, true);
    }
});

const deployed = (over = {}, before = [live('v1')]) => staging({
    uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', over.label ?? `main-${TARGET}`, over), version('v9', 'Temporary test')],
    deployments: [...before, live('v2')],
});

test('the update counts only when staging runs the new version with every hand-set setting intact', async () => {
    const good = deployed();
    await good.play('verify', { LIVE: 'v1' });
    assert.match(good.text(), new RegExp(`now runs main \`${TARGET.slice(0, 10)}\``));
    const bad = [
        [deployed({ label: 'something else' }), /does not run/],
        [plainMain(), /does not run/],
        [deployed({ settings: { APP_ENV: 'staging' } }), /REFERRALS_ENABLED/],
        [deployed({ settings: { ...SETTINGS, REFERRALS_ENABLED: 'changed' } }), /REFERRALS_ENABLED/],
        [deployed({ secrets: [] }), /FAL_KEY/],
        [deployed({}, [live('v1'), live('v9')]), /somebody put another version/i],
    ];
    for (const [it, why] of bad) {
        await assert.rejects(it.play('verify', { LIVE: 'v1' }), (error) => why.test(error.message) && !error.message.includes(SECRET_VALUE));
        assert.equal(it.told.length, 0, 'nothing is announced as done');
    }
});

test('a deployment that is not listed yet is asked for again', async () => {
    let reads = 0;
    const it = deployed();
    const late = staging({ uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', `main-${TARGET}`)], deployments: [live('v1'), live('v2')],
        broken: (path) => path === '/deployments' && ++reads < 3
            && Response.json({ success: true, result: { deployments: [{ created_on: '2027-01-01T00:00:00Z', ...live('v1') }] } }) });
    await late.play('verify', { LIVE: 'v1' });
    assert.equal(reads, 3);
    assert.deepEqual(late.sleeps, [1000, 2000]);
    await it.play('verify', { LIVE: 'v1' });
    assert.deepEqual(it.sleeps, []);
});

// It also runs when somebody cancels the run, so it may not claim that a check failed.
test('an update that failed or was cancelled puts back exactly what it replaced', async () => {
    const it = deployed();
    await it.play('restore', { LIVE: 'v1' });
    const [post, ...more] = it.posts();
    assert.equal(more.length, 0);
    assert.equal(post.path, '/deployments');
    assert.deepEqual([post.body.strategy, post.body.versions], ['percentage', [{ version_id: 'v1', percentage: 100 }]]);
    assert.equal(it.told[0].attention, true);
    assert.match(it.text(), /rolled back, because a check failed or the run was cancelled/);
    // Somebody's test went live a moment before the deploy replaced it: that test comes back, not the version recorded earlier.
    const overtaken = deployed({}, [live('v1'), live('v9')]);
    await overtaken.play('restore', { LIVE: 'v1' });
    assert.deepEqual(overtaken.posts()[0].body.versions, [{ version_id: 'v9', percentage: 100 }]);
});

test('a rollback that fails says what that means for staging', async () => {
    const refusing = staging({ uploads: [version('v1', `main-${LIVE_COMMIT}`), version('v2', `main-${TARGET}`)], deployments: [live('v1'), live('v2')],
        broken: (path, n, method) => method === 'POST' && Response.json({ success: false }, { status: 403 }) });
    await assert.rejects(refusing.play('restore', { LIVE: 'v1' }), /could not be put back, so staging may still run the new one.*403/);
});

test('nothing is put back over a version somebody made live since, or when the deploy changed nothing', async () => {
    const theirs = deployed();
    theirs.deploy(live('v9'));
    await theirs.play('restore', { LIVE: 'v1' });
    assert.equal(theirs.posts().length, 0);
    const unchanged = plainMain();
    await unchanged.play('restore', { LIVE: 'v1' });
    assert.equal(unchanged.posts().length, 0);
    assert.match(unchanged.text(), /still runs/);
    assert.doesNotMatch(theirs.text() + unchanged.text(), /failed/);
});

test('a read that may pass later is tried again; a refusal is final; neither repeats Cloudflare\'s answer', async () => {
    const answers = (...list) => {
        const sleeps = [];
        let calls = 0;
        const request = stagingApi({ accountId: 'acc', workerName: 'veyrnox-ai-staging', token: TOKEN, sleep: async (ms) => { sleeps.push(ms); },
            fetchImpl: async () => { const next = list[Math.min(calls++, list.length - 1)]; return next(); } });
        return { request, sleeps, calls: () => calls };
    };
    const ok = () => Response.json({ success: true, result: { fine: true } });
    const status = (code) => () => Response.json({ success: false, errors: [{ message: SECRET_VALUE }] }, { status: code });
    const unreachable = () => { throw new TypeError(SECRET_VALUE); };
    for (const passing of [status(404), status(429), status(504), unreachable, () => new Response('<html>')]) {
        const api = answers(passing, ok);
        assert.deepEqual(await api.request('/deployments'), { fine: true });
        assert.deepEqual(api.sleeps, [1000]);
    }
    for (const [list, tries] of [[[status(403)], 1], [[status(400)], 1], [[status(503)], 5], [[unreachable], 5]]) {
        const api = answers(...list);
        await assert.rejects(api.request('/deployments'), (error) => /\/deployments/.test(error.message)
            && !error.message.includes(SECRET_VALUE) && !error.message.includes(TOKEN));
        assert.equal(api.calls(), tries);
    }
    assert.throws(() => stagingApi({ accountId: 'acc', workerName: 'veyrnox-ai-staging', token: '' }), /token/i);
});

test('a live version without readable settings stops the update instead of passing as unchanged', async () => {
    const it = staging({ uploads: [{ id: 'v1', annotations: { 'workers/message': `main-${LIVE_COMMIT}` } }], deployments: [live('v1')] });
    await assert.rejects(it.play('plan'), /settings/);
    await assert.rejects(plainMain().play('deploy'), /plan\|verify\|restore/);
});

test('as the workflow runs it: answers go to the outputs and the summary, and a failure is loud', () => inTempDir((tmp) => {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: tmp, encoding: 'utf8', stdio: 'pipe' }).trim();
    writeFileSync(join(tmp, 'wrangler.jsonc'), '{ "env": { "staging": { "vars": { "APP_ENV": "staging" } } } }');
    git('init', '--quiet');
    git('add', 'wrangler.jsonc');
    const [older, newer] = ['older', 'newer'].map((text) => { git('commit', '--quiet', '--allow-empty', '-m', text); return git('rev-parse', 'HEAD'); });
    git('update-ref', 'refs/remotes/origin/main', newer);
    // A copy outside the checkout runs there, here behind a link, which must not turn the script into a silent no-op.
    symlinkSync(fileURLToPath(new URL('../scripts', import.meta.url)), join(tmp, 'tools'));
    const files = { GITHUB_OUTPUT: join(tmp, 'output'), GITHUB_STEP_SUMMARY: join(tmp, 'summary') };
    const play = (label, env = {}) => {
        const answers = { deployments: { deployments: [{ created_on: '2027-01-01T00:00:00Z', ...live('v1') }] }, versions: { items: [{ id: 'v1', number: 1 }] }, v1: { ...version('v1', label), number: 1 } };
        writeFileSync(join(tmp, 'cloudflare.mjs'), `const answers = ${JSON.stringify(answers)};
            globalThis.fetch = async (url) => Response.json({ success: true, result: answers[new URL(url).pathname.split('/').at(-1)] });`);
        for (const file of Object.values(files)) rmSync(file, { force: true });
        const result = spawnSync(process.execPath, ['--import', join(tmp, 'cloudflare.mjs'), join(tmp, 'tools', 'staging-update.mjs'), 'plan'], {
            cwd: tmp, encoding: 'utf8', env: { PATH: process.env.PATH, CLOUDFLARE_ACCOUNT_ID: 'acc', WORKER_NAME: 'veyrnox-ai-staging', CLOUDFLARE_API_TOKEN: TOKEN, SHA: newer, ...files, ...env },
        });
        const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
        return { ...result, output: read(files.GITHUB_OUTPUT), summary: read(files.GITHUB_STEP_SUMMARY) };
    };
    const behind = play(`main-${older}`);
    assert.deepEqual([behind.status, behind.output, behind.summary], [0, 'update=true\nlive=v1\n', ''], behind.stderr);
    const taken = play('Temporary test');
    assert.deepEqual([taken.status, taken.output], [0, 'update=false\nlive=v1\n']);
    assert.match(taken.stdout, /^::warning::Staging was not updated\. .*Temporary test/m);
    assert.match(taken.summary, /^\*\*Staging was not updated\.\*\* /);
    const refused = play(`main-${older}`, { CLOUDFLARE_API_TOKEN: '' });
    assert.deepEqual([refused.status, refused.output], [1, '']);
    assert.match(refused.stderr, /^::error::.*token is missing\n$/);
    assert.match(refused.summary, /token is missing/, 'the summary must not read as if all were well');
}));
