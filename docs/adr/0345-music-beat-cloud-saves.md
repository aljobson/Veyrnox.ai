# ADR-0345: Music beat cloud saves and versions

Status: Implemented behind disabled `MUSIC_RUNTIME_FLAGS.beatCloud`, pending independent review and host acceptance.

The free web beat editor saves account-bound documents after local IndexedDB saves.
Both `beatEditor` and `beatCloud` must be enabled (and the existing Music UI and tenant gateway enabled).
No new Worker binding, job, ledger or credit-balance writer is introduced.
Documents remain exact JSON text, not jsonb: byte-preserving reads and idempotency
comparisons must not reorder keys or normalise whitespace. The Worker validates the
whole beat; SQL checks identity, format, version, title, track count and byte size.

Caps: 50 projects/account, 256 KiB/document, 20 versions/project, 64 takes/project,
1,000,000,000 take bytes/account, 20 successful writes/minute and 2,000/day.
Worst-case version storage is about 256 MB/account. Autosave versions are spaced
five minutes apart; checkpoints preserve the previous revision when needed.
Keep mine checkpoints both sides; Load theirs first uploads every local take and
stashes the latest local document, then replaces under a local write barrier.
Stash keys live only as long as their retained version, so a pruned retry preserves
the document again. Restore is one undoable edit. Copies with cloud-only takes are
refused until a future phase can copy media safely.

This deliberately widens ADR-0245's user-JWT surface: owner-only column SELECT on
`music_beat_projects`, `music_beat_project_versions`, `music_beat_project_takes`, plus
five public invoker/private definer pairs: save/remove project and reserve/confirm/read
take. All tables force RLS, and service_role has no grants. Keys, owner IDs and stash
request keys have no column grants. Functions use an empty search path and per-user
advisory locks. No feature route uses service-role credentials.

Take keys are server-generated UUID paths in private R2. Upload signatures bind size,
WAV content type and If-None-Match. Their TTL is below the reserved 15-minute deadline
(with a transport margin); ready objects never receive new PUT signatures. Confirmation
uses the existing R2 signer with HEAD and checks measured size. Mismatches delete the
pending object; lost PUT/confirm responses recover by confirming first and accepting
PUT 412. GET URLs last five minutes. Delete triggers enqueue keys after the last
recorded upload expiry plus five minutes, including project and Auth-user cascades.
Postgres cascading DELETE acquires the take row lock before its AFTER DELETE trigger;
reserve updates the same row under FOR UPDATE before a signature can be returned.

All four tables are WITH_AUTH_USER, like Film Studio. ADR-0111 erases the public user
then removes Auth; no earlier users.deleted_at trigger is added. ADR-0250 and its
current drift-guard list exclude Film saves from automated privacy export. Beat tables
follow that classification; before activation, add an export section for beat documents,
versions and take metadata (or obtain an explicit revised privacy-export decision).

Activation: independently review, run unit/lint and database proofs, apply 0542 by the
normal migration workflow, observe 24 hours of clean reconciliation, satisfy the
privacy-export prerequisite, then the owner adds `"beatCloud":true` to the staging
`MUSIC_RUNTIME_FLAGS` string
in `wrangler.jsonc`, updating the matching pin in `tests/runtimeSwitches.test.mjs` if required,
and verifies two browsers, media, keyboard access and both widths. Only the owner enables
production by adding the same key to its `MUSIC_RUNTIME_FLAGS` string and updating its
test pin if required. The absent key means off; no binding is added. Turning off
beatCloud hides the UI and refuses the routes.
beatCloud is deliberately absent from wrangler.jsonc until activation (runtimeSwitches pins the bindings); absent means off.

Proof: `npm test && npm run lint`; local migration replay followed by
`scripts/test-music-beat-cloud.mjs`, default-privileges, account-deletion and privacy-export
acceptance; Worker build below 60,500 KiB; regenerated Vey inventory; host UI checks.
ADR-0345 and migration 0542 were checked free against main, open PRs and local
worktrees on 2026-11-16 (0343 is ADR-0343 on main; 0344 is taken by open PR #2314).

Security: a signed-in user can call reserve/read directly through PostgREST with their
own JWT and see their own object keys. Keys are not credentials: R2 access still
requires a Worker-signed URL. This owner-visible key surface is accepted. Gateway
responses and column grants continue to omit raw object keys.

**Amendment 1 (2026-12-25): the privacy-export prerequisite is met, and staging is on.** Cloud saving was never
switched on after 0542 shipped, so web and phone kept beats on the device and the phone said cloud saving was not
available. Migration 0742 adds the `music_beats` section (documents and take metadata) and the `music_beat_versions`
section to the ADR-0250 export. Both readers are service-role only and take every ownership, expiry, restriction and
second-factor decision from `read_privacy_export_page`. A page holds at most eight documents (about 2 MiB). Object
keys, request keys and owner ids are never projected; the recordings stay downloadable in the editor.
`"beatCloud":true` is now in the staging `MUSIC_RUNTIME_FLAGS`. Production stays off.

Order: apply 0742 to a database before its Worker has `beatCloud` on. If the switch is on and a reader is missing, the
export answers `export_unavailable` instead of leaving saved beats out. For production, after 0742 is applied and the
staging check above (two browsers, media, keyboard, both widths) has passed, first confirm that the privacy export
itself answers in production: `PRIVACY_EXPORT_ENABLED` is not in `wrangler.jsonc`, and without it the export is 404 and
the new sections reach nobody. Then the owner adds the same key to the production string. No app build is needed: the phone asks the server each time the screen opens.

**Amendment 2 (2026-12-25): production is on, at the owner's word.** `"beatCloud":true` is in the production
`MUSIC_RUNTIME_FLAGS`, and `"privacyExport":true` is in both `APP_RUNTIME_FLAGS` (ADR-0250 amendment 1), because the
export was confirmed off in production and amendment 1 above requires it first. 0742 was applied to production before
the switch. Keep `privacyExport` on while `beatCloud` is on. To roll back, set `beatCloud` to false: account saves stop,
and device copies and rows already saved stay.

The staging check that amendment 1 asks for passed on 2026-12-25 against the merged code: two browsers, both conflict
choices, restoring an earlier version, a recording uploaded and read back at full size, the full export with its beat
sections, and removal from the account (e2e run 51770685421, the six cloud saving tests); then keyboard only at phone
and desktop widths (e2e run 51771394885).
