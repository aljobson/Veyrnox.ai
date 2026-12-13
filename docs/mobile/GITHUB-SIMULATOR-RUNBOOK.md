# GitHub-hosted mobile agent testing runbook

**Status:** Initial rollout  
**Owner:** Platform Engineer Bot  
**Approver:** Paul, CEO and CTO  
**Last updated:** 13 December 2026

## Architecture

```text
OpenBot agents on Hostinger VPS
        |
        | gh workflow run (Paul-approved candidate)
        v
aljobson/veyrnox-mobile-agent-testers
        |-- Android persona -> GitHub Linux runner + Android emulator
        |-- iOS persona ----> GitHub macOS runner + iOS Simulator
        v
encrypted screenshots, reports and findings
        |
        | collect/decrypt on VPS
        v
QA Bot + UAT Bot + specialist reviews -> Paul final sign-off
```

The VPS is an orchestrator and evidence collector. It must not host a local Android emulator or iOS Simulator. The existing KVM 1 server has one CPU core, 4 GB RAM and no nested KVM; local emulation would be unreliable and would compete with the engineering agents.

## Repositories

- Product: `aljobson/Veyrnox.ai`
- Test harness: `aljobson/veyrnox-mobile-agent-testers`
- Upstream template: `pierridotite/mobile-agent-testers`

The harness stays separate so Veyrnox does not copy another native toolchain or its large transient build outputs into every worktree.

## Default run

- Source repository: `aljobson/Veyrnox.ai`
- Source ref: explicit candidate SHA; never an ambiguous moving branch for release evidence
- App directory: `apps/mobile`
- Framework: Expo
- Bundle/package ID: `ai.veyrnox.app`
- Android personas: one
- iOS personas: one
- Web personas: none (web comparison uses the existing web QA tools)
- Model: Sonnet for the two critical exploratory agents
- Video: off by default; enable only for motion/playback reproduction
- Replay/map/repair: off by default
- Maximum test passes: two

## First-rollout personas

| Platform | Persona | Why |
|---|---|---|
| Android | `malik` | Android 14, dark mode, fast/skipping behaviour |
| iOS | `clara` | Small iPhone, large text, visual quality and denied permission behaviour |

The first rollout uses the signed-out scope in `AGENT-TESTER-BRIEF.md`. Authenticated tests remain off until the dedicated staging identity and isolated fixtures are injected without exposing their values.

## Required harness secrets and keys

The harness repository requires:

- `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY`;
- `ARTIFACT_PASSPHRASE`;
- a committed `results_public.pem` whose private half remains on the VPS;
- `SOURCE_REPO_TOKEN` only if the product repository becomes private.

Credential values must never appear in chat, workflow inputs, logs, reports or screenshots. Generate and store the result private key with mode `0600` under the VPS root account’s private mobile-agent-testers directory. Back it up through the approved server-secret process; without it, encrypted evidence is unrecoverable.

## Trigger policy

The VPS agent may trigger a run only when:

1. Paul has approved the candidate for device QA, or the approved release policy automatically marks it ready.
2. The candidate commit SHA is recorded.
3. Existing deterministic mobile CI is green.
4. The run brief identifies its pass as 1 or 2.
5. No other run is already consuming the same candidate/pass.

Example trigger from the harness repository:

```bash
gh workflow run agent-testers.yml \
  -f source_repo=aljobson/Veyrnox.ai \
  -f ref=<candidate-sha> \
  -f app_dir=apps/mobile \
  -f app_id=ai.veyrnox.app \
  -f framework=expo \
  -f android_personas=malik \
  -f ios_personas=clara \
  -f web_personas=none \
  -f brief=VEYRNOX_BRIEF.md \
  -f model=sonnet \
  -f record_video=false
```

Workflow inputs are public on a public repository. Never put secrets or private test data in them.

## Collection and triage

1. Wait for the workflow terminal state; do not poll aggressively.
2. Collect and decrypt on the VPS with the harness `scripts/collect.sh <run-id>`.
3. Confirm neither agent stopped because of a usage limit.
4. QA Bot reads the summary and verifies screenshots for every blocker/major claim.
5. UAT Bot maps findings to `UAT-TEST-PLAN.md`.
6. Security findings go privately to Security Engineer/Security Architect.
7. Platform failures are separated from product failures.
8. Pass 2 contains only failed/blocked cases and one adjacent regression.
9. After Pass 2, create defects or request Paul’s risk decision; never launch Pass 3 automatically.

## Cost and capacity controls

- One Android plus one iOS persona per routine run.
- No all-persona runs on PRs.
- No automatic retries inside the workflow.
- No experimental map, replay or repair mode unless Paul approves a targeted investigation.
- Broader persona matrices are release-candidate decisions with a stated model-credit estimate.
- Cancel superseded queued runs before they start; do not interrupt evidence collection for a running accepted candidate.

## Failure handling

| Failure | Action |
|---|---|
| App build failure | Platform Engineer diagnoses; does not consume a second product pass until build infrastructure is healthy |
| Missing secret/key | Stop; repair secret plumbing without printing values |
| Agent usage limit | Mark blocked; Paul decides whether Pass 2 is worth the credit cost |
| Emulator/Simulator boot failure | One infrastructure retry; then open platform defect |
| Product blocker | Preserve evidence and stop that persona’s destructive/billable continuation |
| Decryption failure | Preserve encrypted artifact; restore the correct private key, never weaken encryption |
| Security suspicion | Do not publish details in a public issue; escalate privately |

## Completion record

Every run records:

- candidate SHA and mobile build identity;
- trigger actor and Paul approval reference;
- pass number;
- workflow/run ID and timestamps;
- personas/devices/model;
- build and agent outcomes;
- encrypted artifact location and retention;
- QA and UAT report links;
- defects and owners;
- Paul’s final decision.

