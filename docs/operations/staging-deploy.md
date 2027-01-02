# Staging deploy

Staging follows `main` by itself: a workflow updates it every night. It can still be deployed by hand, for example to test something.

## The nightly update
[`deploy-staging`](../../.github/workflows/deploy-staging.yml) runs at 04:23 UTC, ahead of the [daily page check](page-qa.md) at 05:17. It takes the newest commit on `main` whose last `ci` run passed, builds it with the full staging environment, verifies the bundle, deploys it, and checks that staging answers with that commit. If a check fails after the deploy, or somebody cancels the run, it puts the previous version back. The summary of the run says what happened, also after a failure or a cancel.

- **A version somebody is testing stays.** Only a version labelled `main-<full commit>` counts as plain main. Any other label, or none, means somebody put it there.
- **Settings made by hand stay.** It deploys with `--keep-vars` and compares everything that is not in `wrangler.jsonc` before and after. The log names a setting that differs and never shows its value.
- **The database is not touched.** The summary lists the updates of which staging's database has no record.

### When it leaves staging alone

| The summary says | What to do |
| --- | --- |
| Somebody put another version on it | Nothing while the test runs. Afterwards [end the test](#testing-something-on-staging). |
| Two versions are deployed side by side | Nothing while the test runs. Afterwards put one of them back on its own (step 5 of the deploy by hand). |
| The newest upload has other settings made by hand | Deploy `main` by hand. If a setting the summary named is wrong afterwards, correct it in the Cloudflare dashboard and hand staging over. |
| A secret may have been edited | Deploy `main` by hand. If that secret was changed for a test, give it its right value afterwards and hand staging over. |

The last two exist because `--keep-vars` copies from the newest **upload**, not from the live version. After "upload a test, then put the old version back" the newest upload is still the test.

**Hand staging over** when the live version may be replaced although it is not plain main. The summary names its id:
```bash
gh workflow run deploy-staging.yml -f replace_version=<version-id>
```
- It keeps the settings of the version it replaces, so undo a test's settings first.
- Do it while no page check or smoke test is waiting to start. They share one queue, and GitHub keeps only the newest run that waits.
- Editing a setting or secret, in the dashboard or with `wrangler secret put`, also makes a version without the label. Hand staging over after that too.

### Testing something on staging
Give the version a label of its own, never `main-…`. Use no spaces or brackets, because OpenNext passes the label through a shell without quoting it:
```bash
npx opennextjs-cloudflare deploy --env staging --keep-vars --message temporary-login-test
```
When the test is over:
- If you changed no setting and no secret, put the earlier version back (step 5 of the deploy by hand).
- If you changed one, undo the change and hand staging over. Do not put the earlier version back: the nightly update would find your change in a newer version and stop.

### One-time setup (owner)
Until this is done, the nightly run only says that it is missing.
1. Create the environment `staging`: [new environment](https://github.com/aljobson/Veyrnox.ai/settings/environments/new). If it exists already, open it in [the list](https://github.com/aljobson/Veyrnox.ai/settings/environments): GitHub creates it by itself when the workflow first runs, and then every branch may use it. Under **Deployment branches and tags** choose **Selected branches and tags** and add only `main`. Leave **Required reviewers** off, because nobody is there at night.
2. Create the token under [Account API tokens](https://dash.cloudflare.com/?to=/:account/settings/api-tokens), **Create token**, **Start from scratch**:
   - scope **Specified Workers**, only `veyrnox-ai-staging`, **Individual Workers: Editor**
   - **Add policy**, scope **Entire Account**, **Queues: Read** (the deploy checks that its queue exists)

   Such a token cannot change the production Worker.
3. Once the environment shows `main` as its only branch, save the token there as the secret `CLOUDFLARE_API_TOKEN`.
4. Hand staging over once. The version that is live before the first update does not carry the label.

## Why the guard exists
What goes wrong silently is the **build environment**. `next.config.mjs` inlines `APP_ENV`, `SUPABASE_URL` and the public Supabase settings into the bundle **at build time**. Without `APP_ENV=staging` the build targets local development and bakes in `http://127.0.0.1:54321`. Such a bundle deploys without any error, the website still loads, and then the Worker's own database calls go to a raw IP address, which Cloudflare refuses (error 1003). On 2026-10-17 this left staging's `top_up_backfill` red for about 21 hours ([#908](https://github.com/aljobson/Veyrnox.ai/issues/908)); it was found only after the failure log gained the target host.

## Deploy by hand
1. From a clean checkout of `main`:
```bash
git checkout main && git pull
```
2. Build with the **full** staging environment (the publishable key is the public one in `wrangler.jsonc` under `env.staging.vars`). `GITHUB_SHA` puts the commit in the pages, which is how the page check knows what it tested:
```bash
GITHUB_SHA=$(git rev-parse HEAD) APP_ENV=staging SUPABASE_URL=https://yrqzwqywxfesmbvhzjgj.supabase.co \
NEXT_PUBLIC_SUPABASE_URL=https://yrqzwqywxfesmbvhzjgj.supabase.co \
NEXT_PUBLIC_SUPABASE_ANON_KEY=<staging publishable key from wrangler.jsonc> \
PUBLIC_HOST=https://veyrnox-ai-staging.al-jobson.workers.dev npm run build:worker
```
3. **Verify** the bundle before deploying. Exit 0 means it matches staging; 1 means it does not (or cannot be checked), and it prints the rebuild command:
```bash
npm run verify:baked-env -- staging
```
4. Deploy. `--keep-vars` keeps the settings that only staging has. The label marks the version as plain main, so use it only for a clean checkout of `main`:
```bash
npx opennextjs-cloudflare deploy --env staging --keep-vars --message "main-$(git rev-parse HEAD)"
```
5. Put an earlier version back if needed: `npx wrangler deployments list --env staging`, then `npx wrangler rollback <version-id> --env staging`.

## Notes
- The Worker may hold at most 128 text bindings (plain vars plus secrets); `tests/wranglerBindingBudget.test.mjs` warns before that limit. Because of `--keep-vars`, a setting removed from `wrangler.jsonc` stays on staging until somebody deletes it there.
- The check looks at what the build baked in: the client code must hold only staging's project, no server file may carry the quoted local address, and the middleware's baked environment must be `staging`. It fails closed: if a future bundler change hides the middleware pattern, it refuses and says so; update `scripts/verify-baked-environment.mjs`.
- The production build sets `APP_ENV: production` in `.github/workflows/deploy-production.yml`; `npm run verify:baked-env -- production` can check a production bundle the same way. It is not wired into that workflow yet.
