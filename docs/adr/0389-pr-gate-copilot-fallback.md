# ADR-0389: pr gate falls back to GitHub Copilot CLI

Date: 2026-12-01.

Status: superseded by amendment 1. The Codex and Copilot fallbacks were removed on 2027-01-01.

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

## Amendment 1: no paid model stands between a pull request and main (2027-01-01)

On 2027-01-01 all three reviewers stopped for lack of credit on the same
afternoon, and every pull request's `pr gate` failed. The owner decided that
merging a pull request must not cost anything at a model provider.

- **`pr gate` runs only when asked**, by adding the `ai-review` label. Opening or
  pushing to a pull request starts no review, so no check goes red for lack of
  credit. The tests, which are free, decide whether a pull request can merge.
- **It uses the owner's Claude plan only**, through `CLAUDE_CODE_OAUTH_TOKEN`. The
  paid `ANTHROPIC_API_KEY` is no longer passed to it: when both are present, Claude
  Code uses the key. The Codex fallback (OpenAI API account) and the Copilot
  fallback (Copilot credits) are removed, with the `copilot-requests` permission.
- **PR-Agent runs only when asked** with a comment such as `/review`. It still uses
  the paid API key.

Consequences:

- No pull request is reviewed by a model unless someone asks. A person, or a review
  in a local session, is the review. `pr gate` was never a required check.
- The comment names the commit it reviewed. A later push is not reviewed and does
  not carry the earlier result. To review again, remove the label and add it back.
- `agent daily` still merges only with a successful `pr gate` on the head commit, so
  it merges nothing that was not reviewed. Its automatic merge is off.
- The first run on the saved token answered "Credit balance is too low": it bills
  API credits, not a plan. The label works once a token from the plan's account is
  saved. The job says so, and tells that apart from a plan limit and an expired token.
- The token is a person's and lasts one year. The reviewer loads no settings or hooks
  from the checkout, and a token in its text is removed before the comment is posted.

## Amendment 2: the scheduled Claude jobs use the plan as well (2027-01-02)

On 2027-01-02 the daily triage and the nightly QA bot failed at their first call to
Claude, as `pr gate` had the day before. `agent fixer` uses the same key. The owner
chose to run all three on the Claude plan.

- **`agent daily`, `agent fixer` and `nightly qa bot` get `CLAUDE_CODE_OAUTH_TOKEN`
  only.** They were given the paid `ANTHROPIC_API_KEY` too, and Claude Code uses the
  key when both are present. Without the token they do not call Claude, as before.
- **Only PR-Agent still uses the paid key**, and it runs only when asked.
- The repository is public, so a login is removed from the issues that these jobs file
  and from the fixer's summary, and a patch that holds one is not published. This
  stops an accident. It does not stop a login that was split or encoded on purpose.

Consequences:

- The jobs work only once a token from the plan's account is saved. The one saved now
  bills API credits (amendment 1).
- They count against the plan's usage limit, which the owner's own sessions share.
- The token lasts one year. When it expires, all four jobs stop together.
