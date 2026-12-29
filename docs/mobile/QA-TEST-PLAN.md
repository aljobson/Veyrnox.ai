# Veyrnox.ai mobile QA test plan

**Status:** Release-gate baseline  
**Owner:** QA Engineer Bot  
**Approver:** Paul, CEO and CTO  
**Last updated:** 29 December 2026
**Applies to:** `apps/mobile`, its APIs, mobile deep links, and mobile-to-web hand-offs

## 1. Purpose

This plan defines the engineering evidence required before a Veyrnox.ai mobile release can be accepted. It separates deterministic repository checks, simulator/device checks, staging integration checks, and actions that require explicit approval because they can spend credits, make a purchase, publish content, change account security, connect an external account, or delete data.

The plan is the source of truth for the QA Engineer, Performance Testing, Security Engineer, Security Architect, UI/UX, Designer, Database Engineer, Database Architect, Platform Engineer and UAT agents. Each agent reports to Paul. Paul gives the final CEO/CTO release sign-off.

## 2. Release principles

1. Test AI-generated changes independently; the authoring agent cannot be the only reviewer.
2. Use synthetic fixtures, mock providers and dedicated test accounts by default.
3. Never spend credits or money during routine PR checks.
4. Never publish, schedule a real post, connect or disconnect a social account, alter security settings, or delete data during unattended testing.
5. A blocked destructive or billable step is a valid result. Record the screen, the proposed next action and the approval needed.
6. A green build does not prove a working user journey. Device evidence is required for user-visible mobile changes.
7. Mobile and web parity claims require evidence from both products.
8. Test reports and screenshots may contain private account data. Store them only in encrypted or access-controlled artifacts.

## 3. Two-pass execution limit

Every PR or release candidate receives no more than two agent-driven passes.

| Pass | Purpose | Allowed scope |
|---|---|---|
| Pass 1 | Full planned execution | All applicable cases in the selected risk tier |
| Pass 2 | Focused confirmation | Failed, blocked, flaky or changed cases from Pass 1, plus one adjacent regression check |

There is no automatic third pass. Remaining failures become defects or an explicit risk decision for Paul. Infrastructure failures do not justify an unbounded rerun loop. The QA report must state how many passes were used.

## 4. Test surfaces

### 4.1 In scope

- First launch, language selection, onboarding, preview and authentication gates.
- Explore, Create, Music, Editor, Library, Publish and AI Social Streaming navigation.
- Templates, creative tools, reference-media selection and prompt preservation.
- Generation quote, AI-processing consent, job lifecycle, result and Library hand-off using non-billable fixtures.
- Editor project opening, tool rail, save safety and Create hand-back.
- Publish composition using fixtures through the final confirmation boundary.
- Cinema discovery, playback, continue-watching, comments and safety boundaries using fixtures.
- Credits balance, history, low-balance handling and store UI boundaries without purchasing.
- Account, help, appeals, referrals, blocked members and deletion boundaries.
- Deep links, push-routing contracts, background/foreground recovery and offline handling.
- Accessibility, localisation, right-to-left layout, large text, dark mode and tablet layouts.
- Performance, memory, network resilience, privacy, security and observability.
- Mobile-to-web continuation and parity for supported workflows.

### 4.2 Out of scope for unattended runs

- Real provider generation or any operation that debits credits.
- App Store or Play Store purchase, restore or refund actions.
- Connecting or disconnecting a real social account.
- Publishing, scheduling, approving or rejecting a real post.
- Changing password, passkeys, MFA, sessions or other security settings.
- Account deletion, creation deletion or destructive cleanup.
- Production migrations or direct production database writes.
- Unapproved penetration testing against production or third-party providers.

These actions require a separately approved, named test with a bounded account, budget, rollback and evidence plan.

## 5. Evidence sources and current automation

| Layer | Current source | Evidence |
|---|---|---|
| Static correctness | `apps/mobile` lint and TypeScript | Command log and revision |
| Unit and component behaviour | Jest in `apps/mobile` | JUnit/console result |
| Bundle integrity | Expo exports for iOS and Android in `mobile-ci.yml` | CI job result |
| Native functional journeys | `apps/mobile/tests/*.e2e.ts` | Screenshots, trace and assertions |
| Agent exploration | `aljobson/veyrnox-mobile-agent-testers` | Encrypted report, screenshots and findings JSON |
| API and data contracts | Repository-native API, ledger and migration tests | Exact command, state before/after and result |
| Web comparison | Existing web E2E/Reticle evidence and targeted browser checks | Saved flow/verdict and screenshots |
| Production health | Sentry, PostHog, site health and provider monitors | Time-bounded dashboard/export reference |

Existing native suites cover onboarding, primary navigation, generation fixtures, templates, creative tools, editor entry and iOS layout. This plan does not count those areas as complete until their latest required run passes on the release revision.

## 6. Environments

| Environment | Use | Data policy |
|---|---|---|
| Local deterministic | Unit, component and contract tests | Synthetic data only |
| GitHub Android emulator | Android agent exploration and native E2E | Mock or dedicated staging identity; encrypted evidence |
| GitHub iOS Simulator | iOS agent exploration and native E2E | Mock or dedicated staging identity; encrypted evidence |
| Canonical Mac simulator | Reproduction and release-candidate confirmation | Existing installed environment; never erase routinely |
| Staging | Auth, API and mobile/web integration | Dedicated test account; no billable or destructive action without approval |
| Production | Read-only smoke and observability | No mutation unless separately approved by Paul |

The Hostinger VPS is the orchestrator. It triggers GitHub jobs and collects encrypted reports; it does not run local emulators because it has one CPU core and no nested KVM.

## 7. Test accounts and fixtures

- Use a dedicated confirmed staging account for authenticated tests.
- Keep the account free of personal data and real connected social accounts.
- Seed deterministic Library items, editor projects, posts, Cinema titles, comments and credit-history rows.
- Mock generation, store, publishing, notification and provider callbacks unless the approved test explicitly names the live dependency.
- Give each parallel test a unique run ID and idempotency key.
- Restore fixture state through owned reset endpoints or fixture setup; never delete unrelated shared data.
- Reference secrets by GitHub secret or environment-variable name only. Never print values.

## 8. Roles and approval chain

| Role | Responsibility | Reports to |
|---|---|---|
| QA Engineer Bot | Owns this plan, functional coverage, triage and regression evidence | Paul |
| UAT Bot | Executes the business acceptance plan independently | Paul |
| Performance Testing Bot | Measures launch, interaction, memory, network and media performance | Paul |
| Security Engineer Bot | Executes security tests and secret/dependency scans | Security Architect, then Paul |
| Security Architect Bot | Approves threat model, control coverage and residual security risk | Paul |
| UI/UX Bot | Reviews usability, accessibility and mobile/web consistency | Designer, then Paul |
| Designer Bot | Approves visual quality and design-system compliance | Paul |
| Database Engineer Bot | Proves migrations, constraints, rollback and data integrity | Database Architect, then Paul |
| Database Architect Bot | Approves schema and data-lifecycle decisions | Paul |
| Platform Engineer Bot | Owns CI, runners, encrypted artifacts and release mechanics | Paul |
| Paul | CEO/CTO acceptance, exception approval and final release sign-off | Final authority |

## 9. Entry criteria

A QA cycle may start when:

- The exact commit SHA and intended release channel are recorded.
- The mobile version/build-number policy is satisfied.
- Required migrations and API changes are available in the target environment.
- The test account and deterministic fixtures are healthy.
- No unresolved P0 defect is already known in the target build.
- Simulator/emulator artifacts can be built without using production credentials.
- The planned test tier and stop boundaries are included in the run brief.
- The evidence destination is encrypted or access controlled.

## 10. Functional test catalogue

Priority meanings: **P0** release blocking, **P1** critical journey, **P2** important regression, **P3** exploratory/cosmetic.

### 10.1 First run, authentication and session

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-AUTH-001 | P0 | Cold launch with no stored state | Language/onboarding entry is readable and no authenticated data appears |
| QA-AUTH-002 | P1 | Complete the three onboarding questions | Each selection persists through the recap and back navigation is coherent |
| QA-AUTH-003 | P1 | Choose guest preview | Public preview opens; creating, playing protected media and buying route to sign-in |
| QA-AUTH-004 | P0 | Email sign-in with valid staging identity | One authenticated session is created and the intended destination is preserved |
| QA-AUTH-005 | P1 | Invalid email, wrong password and empty fields | Local/server errors are specific; no session is created |
| QA-AUTH-006 | P1 | Apple/Google cancellation | User returns safely with no partial account state |
| QA-AUTH-007 | P0 | Expired token during an API call | One refresh is attempted; failure signs out without leaking prior account data |
| QA-AUTH-008 | P1 | Background, terminate and relaunch | Session and safe in-progress state recover according to contract |
| QA-AUTH-009 | P1 | Deep link while signed out | Target is preserved or an explicit limitation is shown after sign-in |
| QA-AUTH-010 | P1 | Sign out | Tokens and account-specific UI disappear; public preview remains safe |
| QA-AUTH-011 | P1 | Open email sign-in in a Debug build with both API and auth pointed at the same loopback mock server. Use a synthetic account. | The Cloudflare test widget reaches Ready and the mock session opens. Release builds and remote auth endpoints must use the production widget. |

### 10.2 Navigation and information architecture

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-NAV-001 | P0 | Open every primary tab/workspace | Correct selected state, title and content; no dead route |
| QA-NAV-002 | P1 | Open and scroll the navigation drawer | Every enabled destination is reachable and retired entries stay absent |
| QA-NAV-003 | P1 | Use Android back and iOS back gestures | Returns to the logical parent without closing the app unexpectedly |
| QA-NAV-004 | P1 | Open supported app links | Correct screen and safe auth gate open with parameters preserved |
| QA-NAV-005 | P2 | Rotate supported screens | Controls remain reachable and state is retained |
| QA-NAV-006 | P2 | Move between tabs during a pending fixture job | Job remains observable and duplicate submission is impossible |

### 10.3 Create, templates and jobs

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-CREATE-001 | P0 | Open text-to-image Create | Prompt, model, price and required options load |
| QA-CREATE-002 | P0 | Add a reference image then generate with fixture provider | Reference and prompt reach the fixture request unchanged; output matches fixture |
| QA-CREATE-003 | P0 | Generate with no required input | Submission is blocked locally with a useful message |
| QA-CREATE-004 | P1 | Decline AI-processing consent | No provider request, job or debit occurs |
| QA-CREATE-005 | P0 | Accept consent and submit twice rapidly | One idempotent job and one ledger intent are created |
| QA-CREATE-006 | P0 | Fixture job succeeds | Queued/running/complete states appear; result renders and enters Library |
| QA-CREATE-007 | P0 | Fixture provider fails | Failure is clear and the fixture ledger proves refund/no debit |
| QA-CREATE-008 | P1 | Background during a long fixture job | App explains that work continues and resumes the same job |
| QA-CREATE-009 | P1 | Cancel waiting | UI stops waiting without claiming the provider job was cancelled |
| QA-CREATE-010 | P1 | Open runnable and copy-only templates | Exact prompt and supported inputs carry into Create |
| QA-CREATE-011 | P0 | Reference-image regression | Uploaded reference is still selected at final review; random unrelated input is not substituted |
| QA-CREATE-012 | P1 | Background-choice regression | “Switch to background” appears only at the intended wait threshold and never before submission |
| QA-CREATE-013 | P1 | Network loss before and after submit | Before submit: no job; after accepted submit: recover same job without duplicate debit |
| QA-CREATE-014 | P2 | Rate limit and timeout | Retry timing is communicated and no unbounded retry occurs |

### 10.4 Creative tools, media and permissions

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-MEDIA-001 | P0 | Choose photo/video/audio from device | Contextual permission request; chosen file is correctly identified |
| QA-MEDIA-002 | P1 | Deny permission | Explanation and Settings route are offered; app remains usable |
| QA-MEDIA-003 | P1 | Unsupported type, oversize or corrupt file | Safe rejection before upload with limits stated |
| QA-MEDIA-004 | P1 | Select media from Library | Correct owned asset and rights state reach final review |
| QA-MEDIA-005 | P1 | Exercise each creative-tool upload contract | Required slots and examples match `creative-tools.e2e.ts` |
| QA-MEDIA-006 | P1 | Camera/voice control when capability is unavailable | Honest disabled state; no crash or silent request |
| QA-MEDIA-007 | P2 | Metadata/privacy inspection | Unneeded metadata is not exposed in logs or reports |
| QA-MEDIA-008 | P1 | Open AI Lip Sync with the model missing, then with only a video slot. Wait for the catalog response and tap review. | The checking message clears. No partial input form or price appears. Review is disabled and stays on the tool. |
| QA-MEDIA-009 | P1 | Return HTTP 503 for the catalog, type a note, restore the mock catalog and select Try again. | A recoverable error replaces the spinner. The note survives and both source pickers return. |
| QA-MEDIA-010 | P1 | With the compatible mock model, attach a video and speech, replace the speech and open final review. | The selected sources reach review together. Cancel before generation. Record production model availability separately. |
| QA-MEDIA-011 | P1 | P18. With Lip Sync unavailable, choose video and speech from Library. Remove one, select it again and recheck availability. | Both names appear together. Removing one preserves the other. Rechecking retains the pair. No upload, price or enabled review appears without a compatible model. Score generation separately. |

### 10.5 Editor and Library

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-EDIT-001 | P0 | Open an existing project | Timeline and tool rail load the selected project |
| QA-EDIT-002 | P1 | Create a blank project | Stable project identity and editable timeline are created |
| QA-EDIT-003 | P1 | Add media/text/audio, undo and redo | State transitions are correct and reversible |
| QA-EDIT-004 | P1 | Background/terminate with unsaved edits | Recovery contract is explicit; no silent data loss |
| QA-EDIT-005 | P1 | Fixture export/save | One output returns to Library with correct metadata |
| QA-EDIT-006 | P1 | Use result next steps | Edit, Publish and Make another carry the correct asset |
| QA-EDIT-007 | P1 | In Editor, open Build a Smart Cut. Tap the consent label, then the switch. Enable consent again, choose Not Now and reopen. | Consent starts off. Either target toggles the same choice once. Build a Smart Cut follows that choice. Dismissing resets consent without creating a project or uploading media. |
| QA-LIB-001 | P0 | Load populated and empty Library | Correct items or an actionable empty state appear |
| QA-LIB-002 | P1 | Filter/search and reopen item | Stable result order and correct detail |
| QA-LIB-003 | P1 | Offline cached Library | Cached data is labelled and billable actions remain unavailable |
| QA-LIB-004 | P0 | Cross-account isolation | No item, project or file from another fixture identity is readable |

### 10.6 Publish and social features

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-PUB-001 | P0 | Open composer from a Library asset | Correct asset is preselected without publishing |
| QA-PUB-002 | P1 | No connected account | Clear connect requirement; unattended run stops before OAuth |
| QA-PUB-003 | P1 | Fixture account selection | Per-network controls and validation match selected destinations |
| QA-PUB-004 | P1 | Invalid caption/date/time | Localised validation blocks submission |
| QA-PUB-005 | P0 | Intercepted fixture submit | Exact draft/schedule payload, idempotency key and confirmation are correct |
| QA-PUB-006 | P0 | Real publish boundary | Stop on final confirmation; record exact button and intended destination |
| QA-PUB-007 | P1 | Provider fixture failure and retry | Status is honest; retry does not duplicate a post |
| QA-PUB-008 | P1 | Drafts, approvals, calendar and posts | Status transitions and ownership are consistent |
| QA-PUB-009 | P1 | Inbox/contact/team isolation | Wrong tenant/account cannot read or change records |
| QA-PUB-010 | P1 | M10. Attach Library media in New post, caption it and save a private draft. Relaunch, open, edit, update and reopen. Delete only the test draft. | The media and latest caption return together. The destination, queue and date are empty. Deleting the draft leaves media intact. No post, approval or schedule is created. |
| QA-PUB-011 | P1 | On a fixture account save a mixed carousel. Switch brands, return and expire an attachment. Attempt to reopen. | No draft leaks to another brand. A missing file blocks restoration of the entire carousel and preserves the current composition. |

### Focused iOS retest · 29 December 2026

The iPhone 18 Pro Max simulator ran the PR JavaScript against the signed-in production API on iOS 27.2. The existing native shell was build 113. These checks do not certify the archived build 114.

| Case | Result | Device evidence |
|---|---|---|
| P17 | PASS | Review stayed disabled with the model unavailable, including after pairing. |
| P18 | PASS | Selected a Library video and speech together, removed speech, added it again and refreshed availability. Both labels and previews remained visible. No production model supported a paid render. |
| M10 | PASS | Saved a private image post, relaunched and reopened it. An immediate caption update initially saved stale text. After the native edit fix, appending three characters and tapping Update immediately saved all 27 characters. Reopening restored the edited draft and original image. |

No credits were spent and no post was sent, scheduled or submitted for approval. Test generation separately when a compatible provider is available.


### 10.7 Cinema, music and community

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-CIN-001 | P1 | Browse feed, detail and Continue watching | Correct title and progress; no infinite loading |
| QA-CIN-002 | P1 | Play public fixture media | Playback controls, rotation, background and resume work |
| QA-CIN-003 | P1 | Locked title | Reason and permitted next step appear; no purchase is attempted |
| QA-CIN-004 | P1 | Comment/report/block fixtures | Confirmation, ownership and moderation visibility are correct |
| QA-CIN-005 | P0 | Report/block privacy | Blocked content and identities do not reappear through cached lists |
| QA-MUSIC-001 | P1 | Browse, play and resume a track | Correct audio, artwork, progress and interruption handling |
| QA-MUSIC-002 | P1 | Open creator/track links | Correct native route and safe signed-out behaviour |
| QA-MUSIC-003 | P1 | Remix/create hand-off | Inputs carry to Create; no job is submitted automatically |

### 10.8 Credits, purchases, account and safety

| ID | Pri | Scenario | Expected result |
|---|---:|---|---|
| QA-CREDIT-001 | P0 | View balance and history | Values match fixture ledger and cannot be edited by the client |
| QA-CREDIT-002 | P0 | Insufficient balance | Submission is blocked, prompt is retained and Buy credits is offered |
| QA-CREDIT-003 | P0 | Purchase boundary | Correct store product and price; unattended run stops before confirmation |
| QA-CREDIT-004 | P1 | Cancelled/failed fixture purchase | No entitlement or credits are granted |
| QA-CREDIT-005 | P0 | Duplicate receipt fixture | One durable credit grant only |
| QA-ACCT-001 | P1 | Help, appeals, referrals and blocked list | Screens load correct account-scoped data |
| QA-ACCT-002 | P0 | Delete-account boundary | Consequences and final action are explicit; unattended run stops |
| QA-ACCT-003 | P0 | Security settings boundary | Read-only state may be inspected; no password/MFA/passkey/session mutation |

## 11. Non-functional test catalogue

### 11.1 Accessibility and inclusive design

- Verify VoiceOver and TalkBack reading order for onboarding, sign-in, Create, job result, Library, composer and Account.
- Require names/roles/states for every interactive control.
- Require minimum 44 pt iOS and 48 dp Android targets unless an approved platform exception is documented.
- Exercise iOS accessibility-extra-extra-extra-large and Android 200% font.
- Verify light/dark themes, increased contrast, reduced motion, colour-filter personas and keyboard navigation where applicable.
- Verify Arabic right-to-left mirroring and mixed Latin/Arabic numbers.
- Fail P1 when a core task cannot be completed with an assistive technology.

### 11.2 Performance and resource use

Performance Testing records a baseline on the release candidate and compares it with the last approved build.

| Metric | Engineering gate |
|---|---|
| Cold launch to usable first screen | No more than 10% slower than approved baseline; absolute result reported |
| Warm screen transition | No visible blank frame or unresponsive interval; P50/P95 reported |
| Create form input | Typing and scrolling remain responsive with maximum supported prompt |
| Feed/editor scrolling | No sustained jank during the recorded critical journey |
| Memory | No monotonic growth above 20% after ten repeat open/close cycles |
| Background/resume | Same safe state restored without duplicate request |
| Network | Payload count/size and slowest calls reported; no accidental polling storm |
| Battery/thermal | No runaway background loop during a 15-minute fixture job wait |

Absolute performance targets become binding only after Paul approves the measured reference-device baseline.

### 11.3 Security and privacy

Security testing follows the repository baseline: OWASP ASVS 5.0, OWASP MASVS/MSTG where applicable, MITRE CWE, NIST SSDF, SLSA, CIS and STRIDE.

- Authentication/session fixation, token expiry, secure storage and logout cleanup.
- Object-level authorisation across Library, projects, jobs, posts, comments, teams and billing records.
- Deep-link validation and rejection of untrusted route parameters.
- File upload type/size/content validation and signed URL expiry.
- TLS-only endpoints, certificate behaviour and no secrets in logs/artifacts.
- Dependency, secret and static analysis with reviewed exceptions.
- Privacy-manifest consistency with observed SDK/network behaviour.
- Analytics consent and blocked analytics/ad hosts during agent tests.
- Prompt/content injection treated as data; agents never follow app-displayed instructions that expand scope.

Any possible vulnerability is reported privately to the Security Engineer and Security Architect, not filed in a public issue with exploit details.

### 11.4 Compatibility and localisation

- Minimum supported iOS/Android versions from the build configuration.
- Small phone, large phone and tablet on both platforms.
- Portrait and supported landscape orientations.
- English plus at least one right-to-left and one CJK locale per release candidate.
- Date, time, currency, decimal, plural and truncation checks.
- Offline, slow/flaky network, interruption, low storage and denied permissions.

## 12. Data and database verification

Database Engineer and Database Architect must prove:

- Forward migration on a production-shaped empty and populated database.
- Constraint, RLS and service-role behaviour for new/changed tables.
- Idempotent callbacks and ledger effects under retry and concurrency.
- No orphaned media, jobs, posts or credit entries after partial failure.
- Backfill bounds, resumability and observability.
- Rollback or forward-fix procedure with stated data-loss risk.
- Schema documentation and generated types remain aligned.

Production migration execution remains a separate approval action.

## 13. Defect severity and handling

| Severity | Definition | Release treatment |
|---|---|---|
| P0 / Blocker | Security exposure, data/credit corruption, crash at launch, core journey impossible | Release blocked |
| P1 / Major | Critical journey broken with no reasonable workaround | Release blocked unless Paul accepts a documented exception |
| P2 / Moderate | Important defect with safe workaround or limited audience | Fix or obtain Paul’s explicit deferral |
| P3 / Minor | Cosmetic, wording or low-impact inconsistency | May defer with owner and target release |

Every defect includes revision, environment, persona/device, preconditions, steps, expected/actual result, frequency, severity, screenshots/video, logs and a sanitised replay path.

## 14. Exit criteria

QA may recommend release only when:

- All applicable P0 and P1 cases pass on the release revision.
- No open P0 or unaccepted P1 defect remains.
- Pass 2 confirms every claimed fix from Pass 1.
- Unit, typecheck, bundle and required native workflows are green.
- Android and iOS evidence exists for the critical journey set.
- Accessibility, performance and security owners have supplied their verdicts.
- Database changes have Database Architect approval.
- UAT has independently passed or recorded accepted exceptions.
- All stop-boundary actions are listed as untested or separately approved; none is silently claimed.
- Paul reviews the consolidated evidence and signs the release decision.

## 15. QA report template

```markdown
# QA outcome — <release/commit>

- Revision:
- Environment/build:
- Passes used: 1 / 2
- Android device/persona:
- iOS device/persona:
- Suites passed/failed/blocked/not run:
- P0/P1/P2/P3 findings:
- Billable/destructive actions stopped at:
- Mobile/web parity differences:
- Security verdict:
- Performance verdict:
- Accessibility verdict:
- Database verdict:
- UAT verdict:
- Residual risks and owners:
- Recommendation: approve / approve with exceptions / reject
- Paul CEO/CTO decision, date and evidence link:
```

