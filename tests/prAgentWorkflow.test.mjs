import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wf = readFileSync(new URL('../.github/workflows/pr-agent.yml', import.meta.url), 'utf8');

test('pr-agent runs a digest-pinned image, not a moving tag or branch', () => {
  assert.match(wf, /uses: docker:\/\/pragent\/pr-agent@sha256:[0-9a-f]{64}\n/);
  assert.doesNotMatch(wf, /pr-agent@main/);
});

test('pr-agent never runs with base-repo secrets on fork code', () => {
  assert.doesNotMatch(wf, /pull_request_target/);
  assert.doesNotMatch(wf, /actions\/checkout/);
  assert.match(wf, /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
});

test('only the owner and collaborators can trigger a paid run by comment', () => {
  assert.match(wf, /fromJSON\('\["OWNER","MEMBER","COLLABORATOR"\]'\), github\.event\.comment\.author_association/);
  assert.match(wf, /github\.event\.sender\.type != 'Bot'/);
});

test('pr-agent reviews automatically but leaves the PR description alone', () => {
  assert.match(wf, /github_action_config\.auto_review: "true"/);
  assert.match(wf, /github_action_config\.auto_describe: "false"/);
  assert.match(wf, /github_action_config\.auto_improve: "false"/);
  assert.match(wf, /ANTHROPIC\.KEY: \$\{\{ secrets\.ANTHROPIC_API_KEY \}\}/);
});

test('concurrency is held only by runs that pass the job if', () => {
  assert.doesNotMatch(wf, /^concurrency:/m);
  assert.match(wf, /\n {4}concurrency:\n {6}group: pr-agent-/);
});
