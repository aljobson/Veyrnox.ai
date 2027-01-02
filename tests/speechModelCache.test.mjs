import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const directory = new URL('../.github/workflows/', import.meta.url);
const KEY = "key: local-speech-${{ hashFiles('scripts/local-speech-assets.json') }}";
const CACHE_STEP = /uses: actions\/cache(\/restore)?@[a-f0-9]{40}[^]*?path: public\/editor-speech\n/;
// Only a step's own command counts: a comment or step name may mention the build too.
const BUILD_STEP = /^ +(?:- )?run: .*npm run build(:worker)?(\s|$)/m;

// Every job that builds the app downloads the pinned speech model unless a copy is restored first.
const buildJobs = readdirSync(directory).filter(name => name.endsWith('.yml')).flatMap(name => {
  const jobs = readFileSync(new URL(name, directory), 'utf8').split(/\njobs:\n/)[1] ?? '';
  return jobs.split(/\n(?=  [\w-]+:\n)/)
    .map(text => ({ id: `${name}:${text.match(/^\s*([\w-]+):/)?.[1]}`, text }))
    .filter(job => /npm run build(:worker)?(\s|$)/m.test(job.text));
});

test('the jobs that build the application are the ones this file knows about', () => {
  assert.deepEqual(buildJobs.map(job => job.id).sort(), [
    'authenticated-feature-qa.yml:authenticated-feature-build',
    'ci.yml:application-build',
    'ci.yml:worker-smoke',
    'deploy-production.yml:deploy',
    'deploy-staging.yml:deploy',
  ]);
});

test('each build job restores the speech model, keyed by its inventory, before building', () => {
  for (const { id, text } of buildJobs) {
    const cache = text.search(CACHE_STEP), build = text.search(BUILD_STEP);
    assert.notEqual(cache, -1, `${id} has no pinned speech model cache`);
    assert.ok(text.includes(KEY), `${id} must key the cache by the asset inventory`);
    assert.notEqual(build, -1, `${id} has no build step`);
    assert.ok(cache < build, `${id} must restore before it builds`);
  }
  // A partial match would restore another model version, whose files the build then ships or rejects.
  assert.ok(buildJobs.every(job => !job.text.includes('restore-keys')));
});

test('the deploys read the cache and never write it', () => {
  for (const id of ['deploy-production.yml:deploy', 'deploy-staging.yml:deploy']) {
    const deploy = buildJobs.find(job => job.id === id).text;
    assert.match(deploy, /uses: actions\/cache\/restore@/, id);
    assert.doesNotMatch(deploy, /uses: actions\/cache(\/save)?@/, id);
  }
});
