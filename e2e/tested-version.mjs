// Says in the run summary which version of main one part of the staging page check tested (page-qa.yml).
//
//   node e2e/tested-version.mjs start    before the sweeps: outputs the commit staging runs
//   node e2e/tested-version.mjs finish   after them: reads it again and writes the sentence
//
// A page names the commit it was built from in its asset links (?dpl=<commit>), so this needs no access to Cloudflare.
// It reports and never fails the check: a broken page and an unreadable version are different findings.
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STAGING_PAGE = 'https://veyrnox-ai-staging.al-jobson.workers.dev/app';
const TIMEOUT_MS = 30_000;
const UNNAMED = 'unnamed';
const UNREAD = 'unread';
const isCommit = (version) => /^[0-9a-f]{40}$/.test(version);

/** The commit that staging's pages name, `unnamed` when they name none or several, `unread` when staging gave no page. */
export async function stagingCommit(fetchImpl) {
  try {
    const response = await fetchImpl(STAGING_PAGE, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error(`staging answered ${response.status}`);
    const commits = new Set([...(await response.text()).matchAll(/[?&]dpl=([0-9a-f]{40})\b/g)].map(([, commit]) => commit));
    return commits.size === 1 ? [...commits][0] : UNNAMED;
  } catch (error) {
    console.log(`::notice::The version on staging could not be read: ${error.message}`);
    return UNREAD;
  }
}

/** GitHub's comparison of main with a commit: whether main contains it, and how many changes came after it. */
async function compareWithMain(commit, { repository, token, fetchImpl }) {
  const response = await fetchImpl(`https://api.github.com/repos/${repository}/compare/${commit}...main`, {
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) return { status: 'never pushed' };
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return response.json();
}

export async function sentence({ shard, start, finish, repository, compare }) {
  const part = `**Part ${shard.replace('/', ' of ')}**`;
  const name = (version) => {
    if (version === UNREAD) return 'a version that could not be read';
    if (version === UNNAMED) return 'a version its pages do not name';
    return `[\`${version.slice(0, 10)}\`](https://github.com/${repository}/commit/${version})`;
  };
  if (start !== finish) return `${part} began on ${name(start)} and ended on ${name(finish)}, so its result may mix versions.`;
  if (start === UNREAD) return `${part} cannot say which version it tested: staging did not answer when asked.`;
  if (start === UNNAMED) return `${part} cannot say which version it tested: staging's pages do not name one, so it was put there by hand.`;
  let comparison;
  try {
    comparison = await compare(start);
  } catch (error) {
    return `${part} tested commit ${name(start)}. How it compares with main is unknown: ${error.message}.`;
  }
  if (!['identical', 'ahead'].includes(comparison.status)) {
    return `${part} did not test plain main: staging runs ${name(start)}, which is not on main.`;
  }
  const { ahead_by: newer, base_commit: { commit: { committer } } } = comparison;
  const when = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(committer.date));
  const behind = newer ? `Main has ${newer} newer change${newer === 1 ? '' : 's'} that it did not test.` : 'Nothing newer is on main.';
  return `${part} tested main as of ${when} UTC (${name(start)}). ${behind}`;
}

export async function run(phase, { env, fetchImpl, output, summarise }) {
  if (phase === 'start') return output(`commit=${await stagingCommit(fetchImpl)}`);
  if (phase !== 'finish') throw new Error('Expected start or finish');
  const repository = env.GITHUB_REPOSITORY;
  return summarise(await sentence({
    shard: env.QA_SHARD, start: isCommit(env.START_COMMIT) || env.START_COMMIT === UNNAMED ? env.START_COMMIT : UNREAD,
    finish: await stagingCommit(fetchImpl), repository,
    compare: (commit) => compareWithMain(commit, { repository, token: env.GH_TOKEN, fetchImpl }),
  }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const append = (file) => (line) => { console.log(line); appendFileSync(file, `${line}\n`); };
  try {
    await run(process.argv[2], {
      env: process.env, fetchImpl: fetch,
      output: append(process.env.GITHUB_OUTPUT), summarise: append(process.env.GITHUB_STEP_SUMMARY),
    });
  } catch (error) {
    console.log(`::warning::The tested version could not be reported: ${error.message}`);
  }
}
