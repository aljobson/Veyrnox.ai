import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// pr gate falls back to OpenAI Codex when the Claude review returns no verdict.
const wf = readFileSync(new URL('../.github/workflows/pr-gate.yml', import.meta.url), 'utf8');

test('the Claude review may fail without failing the job; Codex runs only when it gave no verdict', () => {
    assert.match(wf, /id: review\n\s+if: steps\.key\.outputs\.claude == 'true'\n\s+continue-on-error: true/);
    assert.match(wf, /steps\.key\.outputs\.claude != 'true' \|\| steps\.review\.outputs\.structured_output == ''/);
});

test('Codex is pinned to a commit, read-only, and reads the same instructions file', () => {
    assert.match(wf, /uses: openai\/codex-action@[0-9a-f]{40} # v/);
    assert.match(wf, /permission-profile: ':read-only'/);
    assert.match(wf, /prompt-file: \$\{\{ steps\.prompt\.outputs\.file \}\}/);
    assert.doesNotMatch(wf, /safety-strategy: '?(unsafe|read-only)'?/);
    // drop-sudo fails on Ubuntu 26.04 (openai/codex-action#188); keep the job on 24.04.
    assert.match(wf, /runs-on: ubuntu-24\.04/);
});

test('the posted verdict says which reviewer produced it and still fails on no verdict or BLOCK', () => {
    assert.match(wf, /REVIEWER="Codex \(fallback\)"/);
    assert.match(wf, /no reviewer returned a structured result/);
    assert.match(wf, /if \[ "\$verdict" = "BLOCK" \]; then/);
});

test('the rules are still read from the base branch, never the PR', () => {
    assert.match(wf, /git show origin\/__BASE__:CLAUDE\.md/);
    assert.match(wf, /sed -i "s\|__BASE__\|\$\{BASE\}\|g"/);
});

test('a reviewer stopped by a limit is named in the error, not just "no result"', () => {
    assert.match(wf, /- name: Why the review failed\n\s+id: why\n/);
    assert.match(wf, /CLAUDE_REASON: \$\{\{ steps\.why\.outputs\.reason \}\}/);
    assert.match(wf, /CODEX_OUTCOME: \$\{\{ steps\.codex\.outcome \}\}/);
    assert.match(wf, /Quota exceeded/);
});

test('Claude reviews on the plan token and never sees the paid API key, which would win over it', () => {
    assert.match(wf, /claude_code_oauth_token: \$\{\{ secrets\.CLAUDE_CODE_OAUTH_TOKEN \}\}/);
    assert.doesNotMatch(wf, /ANTHROPIC_API_KEY|anthropic_api_key/);
});

test('a push waits for the running review, and the model job runs only when a review is due', () => {
    assert.match(wf, /cancel-in-progress: \$\{\{ github\.event\.action != 'synchronize' \}\}/);
    assert.match(wf, /\n  review:\n    name: pr gate\n    needs: due\n    if: needs\.due\.outputs\.review == 'true'\n/);
});

test('the reviewer loads no settings or hooks from the checkout', () => {
    assert.match(wf, /--setting-sources user\n/);
});

test('both reviewer actions admit the bots that open or push PRs', () => {
    assert.match(wf, /allowed_bots: 'claude,openbotgit'\n/);
    assert.match(wf, /allow-bot-users: 'claude\[bot\],openbotgit\[bot\]'\n/);
});
