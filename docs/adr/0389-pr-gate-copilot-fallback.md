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
