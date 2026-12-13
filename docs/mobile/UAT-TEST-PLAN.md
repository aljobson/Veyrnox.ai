# Veyrnox.ai mobile user acceptance test plan

**Status:** Business acceptance baseline  
**Owner:** UAT Bot  
**Business and technical approver:** Paul, CEO and CTO  
**Last updated:** 13 December 2026  
**Reads with:** [QA test plan](QA-TEST-PLAN.md), [current app flow](spec/APP-FLOW.md), [mobile user journey](USER-JOURNEY-2026-10-19.md)

## 1. Purpose

This plan answers one question: can intended Veyrnox.ai users complete the product’s important mobile journeys confidently, safely and consistently with the web product?

UAT validates business outcomes and user understanding. It does not replace engineering QA, security testing or performance testing. A UAT pass requires observed behaviour on the release candidate, not a source-code assumption.

## 2. Business outcomes

The release is acceptable when a representative user can:

1. Understand Veyrnox.ai before creating an account.
2. Complete onboarding and reach a useful first action.
3. Choose a template or Create workflow without understanding provider/model internals.
4. Understand the quoted credit cost and AI-processing consent before submission.
5. Leave and return during a long-running job without believing work was lost.
6. Understand a result and its next actions: Edit, Publish, Make another and Library.
7. Find and reopen work in Library and Editor.
8. Understand Publish, Cinema, Music, Credits, Account and safety surfaces.
9. Recognise when a workflow continues on the web and why.
10. Receive consistent names, state and expectations across mobile and web.

## 3. Governance and independence

- The UAT Bot executes this plan independently of the implementation agent.
- QA supplies a technically qualified build and fixture set before UAT starts.
- UI/UX and Designer agents review confusion, hierarchy and visual defects.
- Security, Database and Platform agents provide their specialist verdicts where a journey crosses their domain.
- All agents report outcomes and exceptions to Paul.
- Paul alone gives final CEO/CTO acceptance or accepts a business risk.

## 4. Two-pass limit

UAT uses at most two passes per release candidate.

- **Pass 1:** all applicable priority journeys using the defined personas.
- **Pass 2:** failed/blocked cases, accepted fixes and one adjacent journey to detect regression.
- **After Pass 2:** unresolved cases become a release blocker or a written exception for Paul. No automatic third run.

## 5. Safety and stop boundaries

Routine UAT must not:

- spend credits or submit a real provider job;
- make, restore or refund an in-app purchase;
- connect or disconnect a social account;
- publish, schedule, approve or reject a real post;
- delete an account, creation, project, comment or other data;
- change password, passkeys, MFA, sessions or security settings;
- run a production migration or modify production data.

At any boundary above, the tester stops and records:

1. platform, build, persona and account;
2. exact screen and visible explanation;
3. the next button/action;
4. the expected external or financial effect;
5. whether the user has enough information to decide;
6. the approval or fixture required to continue.

Mock/fixture environments may complete the equivalent journey only when they provably cannot reach a live provider, store, social network or production database.

## 6. Test environment and evidence

| Item | Requirement |
|---|---|
| Release identity | Exact commit, mobile version and build number |
| Platforms | One Android emulator and one iOS Simulator for the core pass |
| Reference devices | Android 14 dark-mode phone and small iPhone with large text for the first automated pass |
| Account | Dedicated staging UAT account without real social connections or personal data |
| Fixtures | Deterministic templates, Library items, editor project, posts, Cinema title, track and credit history |
| Web comparison | Same account/fixture where safe; same release/backend revision |
| Evidence | Screenshot after each meaningful state change, short recording for motion/playback defects, sanitised notes |
| Storage | Encrypted GitHub artifact or approved private evidence location |

Confirmed behaviour, blocked behaviour and assumptions must be labelled separately. “Could not complete” is never converted into a pass.

## 7. Personas

| Persona | Device/context | Acceptance focus |
|---|---|---|
| New creator | Small iPhone, large text, first visit | Clarity, onboarding, templates and price understanding |
| Fast creator | Android dark mode, skips explanatory text | Discoverability, safe defaults and rapid path to Create |
| Accessibility user | Android 200% font or iOS accessibility text | Reachability, reading order and no clipped controls |
| Business publisher | Standard phone with seeded Library/post fixtures | Asset-to-composer hand-off and status understanding |
| Returning editor | Tablet with seeded project | Resume, Editor/Library continuity and web continuation |
| International user | Arabic RTL or Japanese locale | Layout direction, translation and local formatting |
| Safety-conscious user | Denies optional permissions | Consent, privacy, report/block/help and recovery |

The automated GitHub pass starts with one Android and one iOS persona. Broader personas run only for release candidates or a feature-specific risk, never automatically on every PR.

## 8. Entry criteria

UAT starts only when:

- QA has recommended the candidate for business acceptance.
- Required P0/P1 engineering checks are green.
- The intended release scope and known limitations are written.
- Test accounts and fixtures are available and safe.
- Mobile and web reference builds are identified.
- The evidence destination is ready.
- No planned scenario requires an unapproved billable/destructive action.

## 9. Acceptance scale

Each scenario receives one outcome:

- **Pass:** outcome completed and every mandatory acceptance criterion observed.
- **Pass with observation:** outcome completed; non-blocking usability issue recorded.
- **Fail:** outcome cannot be completed, is misleading, unsafe or materially inconsistent.
- **Blocked:** prerequisite/environment prevents observation; not a pass.
- **Not applicable:** outside this release, with reason and owner.

Confidence is recorded as **confirmed on device**, **confirmed on web**, **source-only**, or **not confirmed**.

## 10. Core UAT journeys

### UAT-01 — First launch and product understanding

**Persona:** New creator  
**Priority:** Critical

**Preconditions**

- Fresh install state or versioned first-run state reset through the approved fixture.
- No authenticated session.

**Steps**

1. Launch the app.
2. Choose a language.
3. Complete role, goal and destination questions.
4. Read the personalised recap.
5. Choose the guest/browse-first route.
6. Browse public templates and the public Cinema preview.
7. Attempt a protected action and stop when sign-in is required.

**Acceptance criteria**

- The user can describe Veyrnox.ai’s purpose without external explanation.
- Onboarding progress, selection and back behaviour are clear.
- Browse-first is genuinely usable and does not expose account data.
- The sign-in boundary explains why authentication is needed and preserves context where supported.
- No purchase, credit debit or private data is implied during preview.

**Web comparison**

- Compare product naming, template categories, Cinema naming and sign-in expectation.
- Record any content promised on one platform but absent on the other.

### UAT-02 — Sign-in and first useful destination

**Persona:** New creator  
**Priority:** Critical

**Steps**

1. From the protected-action boundary, open sign-in.
2. Use the dedicated staging identity.
3. Complete any remaining welcome/credit explanation.
4. Confirm the app lands on the preserved or clearly explained destination.
5. Sign out only when sign-out is part of the fixture reset.

**Acceptance criteria**

- Age/consent language is understandable.
- Cancellation and invalid credentials do not strand the user.
- Free-credit wording is sourced from the account and never promises an unavailable grant.
- The user sees an obvious next action after authentication.

### UAT-03 — Explore to a ready-to-submit creation

**Persona:** Fast creator  
**Priority:** Critical

**Steps**

1. Open Explore.
2. Search or choose a category/template.
3. Open the selected template in Create.
4. Confirm prompt and supported inputs carried across.
5. Add a fixture reference image when the recipe supports it.
6. Review model/options, price and AI-processing consent.
7. Stop before a live Generate action, or complete only against the non-billable fixture provider.

**Acceptance criteria**

- A user can reach a suitable starting point without choosing a provider by name.
- The selected reference image remains the selected input; it is not replaced by unrelated/random media.
- Price, required inputs and consent appear before submission.
- The final review accurately summarises prompt, reference and options.
- “Switch to background” does not appear before a job exists and appears only at the intended wait threshold.

**Web comparison**

- Compare template name, prompt, reference rules, supported options and quoted price.
- Differences must be intentional and explained, not silent omissions.

### UAT-04 — Fixture generation, wait and return

**Persona:** Fast creator and returning editor  
**Priority:** Critical  
**Environment:** Non-billable fixture only

**Steps**

1. Submit a deterministic fixture generation.
2. Observe queued/running state.
3. Background the app, wait, then return.
4. Navigate elsewhere and reopen the job.
5. Observe the completed result.

**Acceptance criteria**

- One action creates one job.
- The wait screen says the user may leave only after acceptance.
- Returning opens the same job, not a duplicate.
- Failure/refund wording is honest and distinct from success.
- Completion produces one Library item with correct source information.

### UAT-05 — Result to Edit, Publish and Make another

**Persona:** Returning editor  
**Priority:** Critical

**Steps**

1. Open a completed fixture result.
2. Inspect result and available next actions.
3. Open Edit and confirm the same asset arrives.
4. Return without destructive changes.
5. Open Publish and confirm the same asset is selected.
6. Return and choose Make another.

**Acceptance criteria**

- Every next action carries the intended asset and context.
- Back navigation does not lose the result.
- No action submits generation or publishing automatically.
- The user can distinguish Save/Share from Edit/Publish.

### UAT-06 — Library and returning work

**Persona:** Returning editor  
**Priority:** Critical

**Steps**

1. Open populated Library.
2. Find the fixture result by visual/title/status cues.
3. Open it, leave the app and return.
4. Test the empty-state fixture.
5. Test cached/offline Library if included in the candidate.

**Acceptance criteria**

- Status and item identity are unambiguous.
- Empty states always offer a relevant next action.
- Cached data is labelled and cannot trigger unsafe paid actions offline.
- No content from another account is visible.

### UAT-07 — Editor continuity

**Persona:** Returning editor on tablet  
**Priority:** High

**Steps**

1. Open the seeded project from Studio/Editor.
2. Inspect timeline and tool groups.
3. Make a reversible fixture edit.
4. Undo/redo, background and return.
5. Save/export through the fixture path.
6. Confirm the output in Library.

**Acceptance criteria**

- The project opened is visibly the selected project.
- Controls remain usable on phone and tablet.
- Unsaved/recovered state is explained; no silent loss.
- Export produces one expected item.
- Advanced web-only continuation states exactly what will open on web.

### UAT-08 — Publish composition boundary

**Persona:** Business publisher  
**Priority:** Critical

**Steps**

1. Start Publish from a fixture Library asset.
2. Confirm asset, destination, caption and schedule choices.
3. Test validation with missing/invalid inputs.
4. With no account connected, inspect the connect path and stop before OAuth.
5. With a fixture destination, proceed to final confirmation.
6. Stop before any real publish/schedule action; complete only with intercepted fixtures.

**Acceptance criteria**

- The user understands selected destinations and timing.
- Per-network differences are visible before confirmation.
- Validation preserves entered work.
- The final button accurately states the effect.
- A fixture submission produces a truthful scheduled/queued/posting state, not a false “live” claim.

**Web comparison**

- Compare destination options, caption, schedule defaults, status terms and asset identity.

### UAT-09 — Cinema and community safety

**Persona:** Safety-conscious user  
**Priority:** High

**Steps**

1. Browse Cinema and Continue watching.
2. Open and play public fixture media.
3. Rotate/background/resume.
4. Open comments and report/block fixture boundaries.
5. Open a locked title and stop before purchase.

**Acceptance criteria**

- Discovery, playback and progress are understandable.
- Controls remain reachable with large text and landscape playback.
- Report/block consequences and reversibility are clear.
- Locked content explains why it is locked and the permitted next action.

### UAT-10 — Music discovery and hand-off

**Persona:** International user  
**Priority:** High

**Steps**

1. Browse tracks and creators.
2. Play/pause/seek and handle an interruption.
3. Open a track/creator deep link.
4. Start the remix/Create hand-off and stop before generation.

**Acceptance criteria**

- Correct audio and artwork are paired.
- Playback state and interruption recovery are predictable.
- Deep links open the intended content.
- Create receives the correct source without automatic debit.

### UAT-11 — Credits and store boundary

**Persona:** New creator  
**Priority:** Critical

**Steps**

1. View balance and history.
2. Attempt a fixture job that costs more than the fixture balance.
3. Confirm the original prompt/input is retained.
4. Open Buy credits.
5. Review store products and stop before confirmation.

**Acceptance criteria**

- Balance/history agree with the approved fixture.
- Low balance is helpful rather than punitive.
- Product, quantity and store price are clear.
- The user can cancel and return with work preserved.
- No web payment steering appears in the native store journey.

### UAT-12 — Account, help and safety

**Persona:** Safety-conscious user  
**Priority:** Critical

**Steps**

1. Find Account from the primary shell.
2. Open Help, Appeals, Referrals and Blocked members.
3. Inspect Security state without changing it.
4. Open Delete account and stop before final confirmation.
5. Confirm Sign out is easy to find and clearly distinct from deletion.

**Acceptance criteria**

- Safety and help routes are reachable from one predictable place.
- Destructive consequences are explicit.
- Security controls do not appear completed when they only continue on web.
- No sensitive account detail leaks after sign-out.

### UAT-13 — Offline, slow network and interruption

**Persona:** Returning editor  
**Priority:** High

**Steps**

1. Start from a known online state.
2. Remove network before submission, during accepted fixture job and while browsing cached content.
3. Restore network.
4. Force background/foreground and one app restart.

**Acceptance criteria**

- No pre-acceptance action creates a hidden job.
- Accepted fixture job resumes by identity without duplicate effect.
- Cached/offline state is labelled.
- Recovery does not require re-entering safe local work unnecessarily.

### UAT-14 — Accessibility and inclusive use

**Persona:** Accessibility user  
**Priority:** Critical

**Steps**

1. Repeat UAT-01, UAT-03 and UAT-12 with largest text.
2. Repeat essential controls with VoiceOver or TalkBack.
3. Exercise dark mode, increased contrast and reduced motion.

**Acceptance criteria**

- Core journeys complete without clipped, hidden or overlapping controls.
- Reading/focus order matches visual order.
- Every actionable item has a meaningful name, role and state.
- Motion is reduced where requested and meaning is not colour-only.

### UAT-15 — Localisation and RTL

**Persona:** International user  
**Priority:** High

**Steps**

1. Repeat onboarding, navigation, Create review and Credits in an RTL locale.
2. Repeat selected screens in a CJK locale.
3. Inspect dates, times, prices, counts and mixed-script content.

**Acceptance criteria**

- Layout mirrors correctly without mirroring media or numeric meaning incorrectly.
- No untranslated keys, clipped labels or broken pluralisation.
- Provider/model identifiers remain understandable when intentionally untranslated.

### UAT-16 — Web continuation and parity

**Persona:** Business publisher and returning editor  
**Priority:** Critical

For every mobile journey that continues on web:

1. Record the mobile screen, reason and CTA.
2. Open the corresponding web destination with the same safe account/fixture.
3. Confirm context transfer or clearly documented lack of transfer.
4. Compare naming, state, asset identity and available actions.

**Acceptance criteria**

- The continuation is intentional, safe and understandable.
- The web destination is correct and does not require the user to rediscover the task.
- Mobile never implies it completed an action that only web can perform.
- Parity differences have an owner and product decision.

## 11. Exploratory charters

After scripted critical journeys, each persona receives one bounded 30-action charter:

- **New-user confusion:** find every place where the next action is unclear.
- **State continuity:** switch tabs, background, relaunch and use deep links without submitting live actions.
- **Small-screen stress:** keyboard, sheets, safe areas, large text and long translations.
- **Trust and cost:** inspect every price, consent, permission and irreversible-looking action.
- **Parity:** compare one end-to-end mobile journey with web and list unexplained differences.

Exploration stops after the action budget, two crashes, or four distinct attempts at one blocker.

## 12. Defect and observation format

Each finding includes:

- UAT ID and persona;
- mobile or web, platform/device/build;
- confirmed, blocked or inferred status;
- exact reproduction steps;
- expected business outcome and observed outcome;
- screenshot/video references;
- severity: blocker, major, moderate, minor or observation;
- whether the same problem exists on web;
- recommended owner and release decision.

## 13. Exit criteria

UAT recommends acceptance when:

- All applicable critical journeys pass on Android and iOS.
- No blocker or unaccepted major business defect remains.
- Mobile/web parity differences are intentional, documented and owned.
- Accessibility users can complete the critical journeys.
- Every billable/destructive boundary was stopped or separately approved; none was silently skipped and called passed.
- Pass 2 confirms all claimed UAT fixes.
- QA, Security, Performance, UI/UX, Design, Database and Platform verdicts are available.
- Paul signs the final decision.

## 14. Paul’s CEO/CTO sign-off record

```markdown
# Veyrnox.ai mobile release acceptance

- Release/build/commit:
- UAT Pass 1 run and evidence:
- UAT Pass 2 run and evidence (if used):
- Critical journeys passed:
- Failed/blocked/not-run journeys:
- Mobile/web parity exceptions:
- Billable/destructive actions not exercised:
- Open blocker/major defects:
- Accepted risks, owner and target date:
- QA recommendation:
- Security Architect recommendation:
- Performance recommendation:
- UI/UX and Designer recommendation:
- Database Architect recommendation:
- Platform recommendation:
- Paul decision: APPROVED / APPROVED WITH EXCEPTIONS / REJECTED
- Paul sign-off evidence, date and release conditions:
```

