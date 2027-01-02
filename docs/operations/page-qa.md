# Page coverage and performance checks

`npm run sync:vey-knowledge` inventories every `app/**/page.*` file, including legal pages, callbacks, public token pages, admin and design-system routes. Canonical URLs strip the internal `/veyrnox` prefix. `tests/productKnowledgeSync.test.mjs` fails if any source page is missing or duplicated.

The read-only browser sweep combines that inventory with every concrete URL in the live sitemap. Its JSON artifact records each template, URL, status, access boundary, viewport overflow, document size, DOM size and timing. Desktop and mobile anonymous projects always run. Supply `QA_STORAGE_STATE` to add both authenticated desktop and mobile projects using the staging session setup; keep that file outside Git because it contains credentials. Authenticated storage is always refused for production and its subdomains, even with the anonymous production opt-in.

```sh
npm install --no-save --no-audit --no-fund @playwright/test@1.63.0 @axe-core/playwright@4.10.2
npx playwright install chromium
QA_BASE_URL=http://127.0.0.1:3100 npx playwright test -c e2e/page-coverage.config.mjs
QA_BASE_URL=https://veyrnox.ai QA_ALLOW_PRODUCTION=1 npx playwright test -c e2e/page-coverage.config.mjs
```

The **page QA** Actions workflow also offers a manual `production` target for
checks on a clean CI runner. Dispatch it on `main` only after that exact revision
is deployed, supplying its full 40-character SHA as `expected_production_sha`.
The production job runs only the two anonymous projects, never prepares an
authenticated session or loads the staging E2E secrets, and blocks every non-read
browser request, including session refresh. Bounded read-only checks verify the
same deployed SHA before and after the sweep; a changed release or failed page
is a failure, not a waived result. Reports and release proofs are retained even
on failure. Its concurrency group is separate from staging. The default target
and scheduled runs remain staging, including the existing authenticated checks.

For authenticated checks add `QA_STORAGE_STATE=/absolute/private/path/session.json`. The harness blocks all non-read browser requests except same-origin `POST /api/auth/session` with `action: refresh`, which hydrates an existing HttpOnly cookie. The sweep never clicks Generate, Buy, Publish, Delete or Connect. Supply `QA_PAGE_FIXTURES` as a JSON object mapping a route template to a deterministic fixture URL, for example `{"/app/projects/[id]":"/app/projects/test-project-id"}`. Unavailable dynamic fixtures use an explicit `negative-path` result; this proves controlled rejection only. Admin routes can prove the Cloudflare Access boundary without claiming admin feature coverage. Real approval/invitation/OAuth success, third-party publishing and provider generation require separate authorized workflow tests and fixtures. Traces and screenshots are disabled to avoid putting session headers or account content in artifacts; the report contains metrics and accessibility selectors.

Authenticated projects must prove a same-origin protected `GET /api/v1/account` returns 200 and the private “Set a new password” controls and account menu are visible, with no Sign in button, both before and after the sweep. Merely loading an account shell is not authentication evidence. Context-level account/session 401 monitoring survives replacement pages and fails the run on session loss. Checks use normal locator waits for late hydration; they do not inspect tokens or response bodies. Reports retain the before/after verification flags even on failure, not account identity or session data.

Budgets are 5 seconds cold TTFB, 800 KiB uncompressed HTML, fewer than 3,000 DOM nodes, at most 2 pixels document overflow, and no critical/serious WCAG A/AA axe violations in the first-party document. Third-party player frames are outside this accessibility check. `/presets` first shows 50 cards with one image each, and at most 110 images on the whole page; Show more must reveal the next batch without losing filter access. A page stops at its first failure, so a page that is over one budget can hide another fault until that is fixed. One worker runs at a time; accessibility scans have a 20-second deadline. Failures and partial JSON are saved after each page so a stalled page does not hide the remaining results. HTML reports and JSON attachments are retained on CI/nightly runs.

### Pages behind a switch

A page that staging answers with a 404 because its switch is off belongs in `DARK_ROUTES` (`e2e/page-manifest.mjs`). The sweep then expects that 404, and checks the page as a normal one again once it answers anything else. `tests/pageManifest.test.mjs` fails when a page that can call `notFound()` is on none of its lists, so sort a new one in the pull request that adds it.

An app page has often started sending before it finds that something does not exist, so its status is 200. If the section's layout has a script of its own that is still loading, React then reports error 419 in the browser and the sweep fails the page. Let the browser give that answer instead, as `MusicPageMissing` and `EditorUnavailable` do.

### Which version the daily check tested

The daily check tests whatever staging runs. [`deploy-staging`](staging-deploy.md) puts the newest green `main` there shortly before, unless somebody is testing something on it. So each of the four parts writes one line in the summary of the run, for example:

> **Part 1 of 4** tested main as of 2 January 2027 at 16:24 UTC (`0b006b3f55`). Main has 3 newer changes that it did not test.

Read it before acting on a result: a newer change may already have repaired a failing page, or broken one that passed. The line also says when staging ran something that is not on `main`, when its pages name no commit (a build by hand without `GITHUB_SHA`), and when staging changed during the part.

`e2e/tested-version.mjs` takes the commit from the asset links in staging's pages (`?dpl=<commit>`), before and after the sweeps, and asks GitHub how it compares with `main`. It only reports, so it never changes the result of the check.

## Isolated authenticated feature journeys

`e2e/authenticated-fixtures.config.mjs` runs the `authenticated-*.spec.mjs` journeys on desktop and mobile against a local production build. This is separate from the real staging-session sweep. It refuses non-loopback origins and captured authentication state. The shared fixture intercepts authentication, product APIs, payments, publishing, media and Stream requests; unknown requests abort **and fail** the test. Only known first-party HTML/static reads reach the local server, without following redirects.

With the pinned browser tooling above installed, build normally and start one local server with the following process-only flags (never change production rollout flags to test interiors):

```sh
npm run build -- --webpack
PUBLISH_ENABLED=true PUBLISH_CALENDAR_ENABLED=true TENANT_PROJECTS_ENABLED=true EDITOR_SHARED_TOOLS_ENABLED=true EDITOR_TIMELINE_ENABLED=true EDITOR_MULTITRACK_ENABLED=true npm run start -- --hostname 127.0.0.1 --port 3100
```

In a separate terminal, set fresh artifact destinations outside the checkout and run:

```sh
QA_FIXTURE_BASE_URL=http://127.0.0.1:3100 QA_FIXTURE_OUTPUT_DIR=/absolute/private/artifacts QA_FIXTURE_REPORT=/absolute/private/report.json npx playwright test -c e2e/authenticated-fixtures.config.mjs
```

The journeys cover media configuration and submission uncertainty, audio/music/speech validation, Film Studio, chat folders, projects, browser editor recovery/import/export settings, publishing interiors and synthetic post/schedule/approval, Activity pagination, SmartLink load/brand safety, account/admin recovery and Cinema/OAuth controls. `/m` remains a design prototype, not proof of real account data. The local Enhance uploader is development-only; the production build is expected to retain that gate.

These results prove UI behavior against explicit synthetic contracts, **not** real authentication, provider output quality, paid playback, delivered social posts, security enrollment or exhaustive privileged mutations. Record actual live account/plan/feature-gate checks separately. Never turn a real gate, missing dynamic fixture, failed load, or blank authenticated shell into an interior pass. Keep failed diagnostic reports and final acceptance reports distinct; do not add retries, skip assertions or weaken safety checks to obtain a pass.

## Public HTML caching

`private, no-store` is intentional under [ADR-0060](../adr/0060-csp-rendering-decision.md): each HTML response has a fresh script nonce and a matching CSP. Shared HTML caching would reuse nonce-bearing documents and is not a safe performance fix. Static assets, public catalog data and metadata have independent cache policies. The gallery reduces initial rendering work without changing that security contract. A future public HTML cache requires a separately reviewed hash-based CSP or origin/session architecture.
