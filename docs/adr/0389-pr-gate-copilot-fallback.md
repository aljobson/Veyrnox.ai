# ADR-0389: pr gate falls back to GitHub Copilot CLI

Date: 2026-12-01.

Status: accepted.

## Context

`pr gate` reviews on Claude and falls back to OpenAI Codex. On 2026-12-01 both
were stopped by billing (#2854), so no pull request could get a verdict, and
`agent daily` merges only on a successful `pr gate`. The owner asked whether
Copilot can do the review. 0388 is held by an open pull request.

## Decision

A third reviewer, `copilot` (the npm package `@github/copilot`, version
pinned), runs only when the first two returned no structured result. It uses
the same instructions, verdict rules, protected-path notice and result comment.

- **Auth:** the job's own `GITHUB_TOKEN` with `copilot-requests: write`. No
  personal access token, no stored secret. For a repository owned by a personal
  account, GitHub bills the owner's Copilot seat
  (https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/copilot-cli-in-github-actions).
- **Cost:** AI credits, by tokens at the model's rate (1 credit = $0.01), from
  the plan's monthly allowance; further use depends on the owner's budget
  setting.
- **Model:** `auto`; Copilot picks it, and its rate applies. The first run on
  #2857 asked for `claude-sonnet-4.6` and was refused as not available.
- **Untrusted diff:** the CLI gets file-reading tools only. No shell, write,
  web or built-in MCP servers. It starts in a fresh directory outside the
  checkout with an empty `COPILOT_HOME`, so repository instructions, hooks,
  skills and MCP files are not loaded. The workflow writes the diff, the base
  branch's `CLAUDE.md` and a copy of the files without symlinks.
- **Output:** the CLI has no schema option, so the workflow checks the reply
  with `jq`: one object, exact keys and types, and `BLOCK` if and only if there
  is a `CRITICAL` finding. One surrounding code fence is allowed. Anything else
  fails the job.

## Consequences

- With neither API key set, the job used to pass with a notice. It now reviews
  on Copilot, and fails if that gives no result.
- `copilot-requests: write` applies to the whole job, so the other reviewers'
  token carries it too. The job already held `pull-requests: write`; the Copilot
  reviewer has no tool that can use either.
- The tool limits are enforced by the CLI. A version bump must keep them.
- There is no spend cap in the workflow beyond the 10-minute step timeout.

## Amendment 1: the owner's Claude plan, and one passing review per pull request (2027-01-01)

On 2027-01-01 all three reviewers stopped for lack of credit on the same
afternoon, and every pull request's `pr gate` failed. Each push to a pull request
had started a new paid review. The owner asked for reviews that do not add to the
bill.

- **Claude runs on the owner's Claude plan**, through `CLAUDE_CODE_OAUTH_TOKEN`.
  The paid `ANTHROPIC_API_KEY` is no longer passed to this workflow: when both are
  present, Claude Code uses the key. The review counts towards the plan's normal
  usage limits.
- **Reviewed until one review passes.** A push is reviewed again only while the
  last review blocked, failed or never finished. After a pass, later pushes are not
  reviewed. The comment names the commit it reviewed. To review again, set the pull
  request to draft and back to ready.
- **PR-Agent runs only when asked** with a comment such as `/review`. It still
  uses the paid API key.
- The Codex and Copilot fallbacks are unchanged. Codex spends the OpenAI API
  account, and Copilot the owner's Copilot credits.

Consequences:

- A push after a pass shows `pr gate` as skipped on its head commit. `pr gate` is
  not a required check. `agent daily` still merges only with a successful `pr gate`
  on the head commit, so it does not merge such a pull request.
- At the plan's usage limit the review fails and says so; it resets by itself. It
  costs extra only if usage credits are turned on in the Claude account.
- The token lasts one year. The job says when it has been refused or has expired.
- The token is a person's, with no API workspace spend cap behind it. The reviewer
  loads no settings or hooks from the checkout, and a token in its text is removed
  before the comment is posted.
