#!/usr/bin/env node
// Decides whether deploy-staging.yml may replace what runs on staging, and checks what the deploy left behind.
//
//   node scripts/staging-update.mjs plan      may staging be updated to $SHA? Outputs update, and live: the version to replace
//   node scripts/staging-update.mjs verify    does staging run $SHA in place of $LIVE, with the same hand-made settings?
//   node scripts/staging-update.mjs restore   puts back what $SHA replaced, unless staging runs something else by now
//
// Staging is shared: sessions put temporary versions on it, and settings that are not in the repository. Only a version labelled
// main-<commit> is plain main. Any other label, or none, is somebody's test. Settings are compared here and named, but their values are
// never printed: this repository's logs are public.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseJsonc } from './check-migration-ledger.mjs';

const PLAIN_MAIN = /^main-([0-9a-f]{40})$/;
const SETTING_TYPES = ['plain_text', 'json', 'secret_text', 'secret_key'];
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];
const TRY_TIMEOUT_MS = 10_000;

const short = (commit) => commit.slice(0, 10);
const label = (version) => version.annotations?.['workers/message'] ?? '';
const mainCommit = (version) => PLAIN_MAIN.exec(label(version))?.[1] ?? '';
// Free text from Cloudflare reaches the log and the run summary as plain characters in code quotes, where nothing acts on it.
const quoted = (text) => `\`${String(text).replace(/[^\w .,()/-]+/g, ' ').trim().slice(0, 80)}\``;
// Also the ones at 0%, which a tester reaches through a request header.
const deployed = (deployment) => deployment.versions.map((version) => version.version_id);

/** One request to the staging Worker, tried again while a later try could pass. An error names the request, never Cloudflare's answer. */
export function stagingApi({ accountId, workerName, token, fetchImpl, sleep }) {
    if (!accountId || !workerName || !token) throw new Error('The Cloudflare account, Worker name or token is missing');
    const base = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}`;
    const once = async (path, method, body) => {
        try {
            const response = await fetchImpl(base + path, {
                method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(TRY_TIMEOUT_MS),
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            });
            const refused = !response.ok && ![404, 408, 429].includes(response.status) && response.status < 500;
            const answer = refused ? null : await response.json();
            if (response.ok && answer?.success === true && answer.result) return { result: answer.result };
            return { why: `answered ${response.status}`, refused };
        } catch (error) {
            return { why: `gave no usable answer (${error.name})` };
        }
    };
    return async function request(path, body) {
        const method = body ? 'POST' : 'GET';
        for (let tries = 0; ; tries++) {
            const { result, why, refused } = await once(path, method, body);
            if (result) return result;
            if (refused || tries === RETRY_DELAYS_MS.length) throw new Error(`Cloudflare ${why} to ${method} ${path}`);
            await sleep(RETRY_DELAYS_MS[tries]);
        }
    };
}

async function deployments(request) {
    const list = (await request('/deployments')).deployments;
    return [...list].sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
}

/** The newest deployment and the one it replaced. One made seconds ago may not be listed yet, so wait a little for something newer than `live`. */
async function sinceDeploy(request, live, sleep) {
    for (let tries = 0; ; tries++) {
        const list = await deployments(request);
        if (deployed(list[0]).join() !== live || tries === RETRY_DELAYS_MS.length) return list;
        await sleep(RETRY_DELAYS_MS[tries]);
    }
}

/** Names of settings that are not the repository's own and differ between two versions. Cloudflare never returns a secret's value. */
function differingSettings(one, other, repoSettings) {
    const [a, b] = [one, other].map((version) => {
        const bindings = version.resources?.bindings;
        if (!Array.isArray(bindings)) throw new Error('Cloudflare did not list the settings of a staging version');
        return new Map(bindings.filter((binding) => SETTING_TYPES.includes(binding.type) && !repoSettings.has(binding.name))
            .map((binding) => [binding.name, JSON.stringify([binding.type, binding.text ?? binding.json])]));
    });
    return [...new Set([...a.keys(), ...b.keys()])].filter((name) => a.get(name) !== b.get(name)).sort();
}

/** Whether anything but a plain upload of code came after `version`. That may have changed a secret, which comparing names cannot show. */
const editedSince = (version, uploads) => uploads
    .some((upload) => upload.number > version.number && upload.annotations?.['workers/triggered_by'] !== 'version_upload');

const GUIDE = 'What to do: docs/operations/staging-deploy.md.';
const notUpdated = (why) => ({ update: false, attention: true, text: `**Staging was not updated.** ${why}` });
const nothingToDo = (text) => ({ update: false, attention: false, text });

function decide({ live, uploads, newest, target, replaceVersion, repoSettings, isAncestor }) {
    if (live.length !== 1) return notUpdated('Two versions are deployed side by side, so somebody is testing on it.');
    const [version] = live;
    if (replaceVersion && replaceVersion !== version.id) {
        return notUpdated(`Version ${quoted(replaceVersion)} was handed over, but \`${version.id}\` is live.`);
    }
    const running = mainCommit(version);
    const isMain = running !== '' && isAncestor(running, 'origin/main');
    if (!isMain && !replaceVersion) {
        return notUpdated(`Somebody put another version on it (${label(version) ? quoted(label(version)) : 'no label'}). `
            + `When that test is over and its settings are undone, run deploy-staging by hand with replace_version \`${version.id}\`.`);
    }
    if (isMain && running === target) return nothingToDo(`Staging already runs the newest green main, \`${short(target)}\`.`);
    if (isMain && !isAncestor(running, target)) {
        return nothingToDo(`Staging already runs main \`${short(running)}\`, newer than the newest green one, \`${short(target)}\`.`);
    }
    // `--keep-vars` copies from the newest upload, which after a test that was put back is the test, not the live version.
    const differing = differingSettings(version, newest, repoSettings);
    if (differing.length) {
        return notUpdated(`The newest upload has other settings made by hand than the live version: ${differing.map(quoted).join(', ')}. `
            + `An update would copy them. ${GUIDE}`);
    }
    if (editedSince(version, uploads)) {
        return notUpdated(`A secret may have been edited after the live version was made, and an update would copy that edit. ${GUIDE}`);
    }
    return { update: true };
}

async function plan({ request, env, repoSettings, isAncestor, output, say }) {
    const [deployment] = await deployments(request);
    const live = [];
    for (const id of deployed(deployment)) live.push(await request(`/versions/${id}`));
    const uploads = (await request('/versions?deployable=true')).items;
    const newest = await request(`/versions/${uploads.reduce((a, b) => (a.number > b.number ? a : b)).id}`);
    const { update, text, attention } = decide({
        live, uploads, newest, target: env.SHA, replaceVersion: env.REPLACE_VERSION, repoSettings, isAncestor,
    });
    output('update', update);
    output('live', deployed(deployment).join());
    if (text) say(text, attention);
}

async function verify({ request, env, repoSettings, sleep, say }) {
    const [now, before] = await sinceDeploy(request, env.LIVE, sleep);
    const running = deployed(now);
    const version = running.length === 1 ? await request(`/versions/${running[0]}`) : {};
    if (running.join() === env.LIVE || mainCommit(version) !== env.SHA) throw new Error(`Staging does not run main ${short(env.SHA)} after the deploy`);
    if (deployed(before).join() !== env.LIVE) throw new Error('Somebody put another version on staging just before the deploy, which replaced it');
    const differing = differingSettings(await request(`/versions/${env.LIVE}`), version, repoSettings);
    if (differing.length) throw new Error(`Settings made by hand did not come through the deploy unchanged: ${differing.map(quoted).join(', ')}`);
    say(`**Staging now runs main \`${short(env.SHA)}\`.**`);
}

async function putBack({ request, env, sleep, say }) {
    const [now, before] = await sinceDeploy(request, env.LIVE, sleep);
    const running = deployed(now);
    if (running.join() === env.LIVE) return say('The deploy did not go through, and staging still runs the version it had.', true);
    const ours = running.length === 1 && mainCommit(await request(`/versions/${running[0]}`)) === env.SHA;
    if (!ours) return say('The update did not finish, and somebody has put another version on staging since. That one was left alone.', true);
    await request('/deployments', {
        strategy: before.strategy,
        versions: before.versions.map(({ version_id, percentage }) => ({ version_id, percentage })),
        annotations: { 'workers/message': `rollback-from-main-${env.SHA}` },
    });
    return say('**The update was rolled back, because a check failed or the run was cancelled.** '
        + `Staging runs version \`${deployed(before).join()}\` again.`, true);
}

async function restore(tools) {
    try {
        await putBack(tools);
    } catch (error) {
        throw new Error(`The previous version could not be put back, so staging may still run the new one. ${error.message}`);
    }
}

const COMMANDS = { plan, verify, restore };

export async function run(command, { env, fetchImpl, sleep, ...rest }) {
    if (!Object.hasOwn(COMMANDS, command)) throw new Error(`Expected ${Object.keys(COMMANDS).join('|')}`);
    const request = stagingApi({
        accountId: env.CLOUDFLARE_ACCOUNT_ID, workerName: env.WORKER_NAME, token: env.CLOUDFLARE_API_TOKEN, fetchImpl, sleep,
    });
    await COMMANDS[command]({ request, env, sleep, ...rest });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const say = (text, attention = false) => {
        console.log(attention ? `::warning::${text.replaceAll('**', '')}` : text);
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n\n`);
    };
    try {
        await run(process.argv[2], {
            env: process.env, fetchImpl: fetch, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), say,
            output: (name, value) => appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`),
            // The chosen commit is checked out, so these are the settings its deploy will write.
            repoSettings: new Set(Object.keys(parseJsonc(readFileSync('wrangler.jsonc', 'utf8')).env.staging.vars)),
            isAncestor: (older, newer) => spawnSync('git', ['merge-base', '--is-ancestor', older, newer]).status === 0,
        });
    } catch (error) {
        console.error(`::error::${error.message}`);
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**Failed:** ${error.message}\n\n`);
        process.exitCode = 1;
    }
}
