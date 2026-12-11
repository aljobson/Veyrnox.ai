# ADR-0388: Music video on the phone

Status: Proposed. Built, off by default (`musicVideo` absent from `APP_RUNTIME_FLAGS`). The owner approved the plan on 2026-12-01. Not approved: switching it on, a paid call, a store build.
Date: 2026-12-01
Related: ADR-0381 (music video), ADR-0374 (paid request retries), ADR-0128 (AI consent), ADR-0108 (hard paywall), ADR-0116 (deleting a creation).

## Decision

The phone gets the list, the form and the page of music video, and its Library shows one card per press. No server, web, database or native change.

**The rules about money are shared, not copied.** `apps/mobile/src/lib/music/video/shared.ts` imports the website's `press.mjs`, `storyboard.mjs`, `view.mjs` and `errors.mjs`. The phone adds only what differs: where a press is saved, and how its API errors become theirs. An answer that is not a typed answer of the route (an edge page, an unreadable body, a timeout, no connection, another account) is unknown. A test runs the phone's adapter against the real `postMusicVideoSubmit`.

**Where a press is saved.** SecureStore, one item per account, written and read back before the request leaves; a press that is not kept is not sent. Not the user documents, because sign-out wipes those and an unresolved key must outlive a session that ended. It holds random ids and times. It is readable after the first unlock, and the last good read is kept in memory: a read that fails never counts as "no press", and while the presses cannot be read nothing can be bought. Of the outcomes eight are kept, bought ones longest. Account deletion removes both items. The unsent form is in the user documents and is wiped on sign-out and when a session expires, unlike the website's. A form knows the quote it was sent with before the press leaves, and that it was bought wherever the press was settled.

**Off.** No route hands the flag to a client. `GET /music/videos/song` without a version answers before the rate limit, the database and storage: 404 `music_video_unavailable` when off, 400 when on. Anything else is unknown, and unknown offers no way to make one. When off, the Music entry, the song action, the form and redo are hidden. The video page stays, and so does the list, which the website answers with 404 (owner's choice: a second way to paid work).

**Guards.** Quote, redo quote and submit send the person's text, so the AI consent question comes first. Submit alone is a paid action for the hard paywall. A refusal by either is made before anything is sent: a first press is freed, an earlier unknown press stays unknown.

**Library and Home.** `GET /jobs` `music_video` is collapsed by the website's own function over every loaded page. A card that only a shot stands for (its join is on an older page, or was deleted) claims no state or file of the video. A card has the song's title, is a video for the filter, is Running while shots are made, and offers no delete and never shows the join's refund as the video's. Home opens the page, and neither its first-creation check nor its celebration counts a shot.

**The job page.** A notification carries only a job id, and `GET /jobs/:id` does not say that a job joins a video. For `editor-server-render` the page looks the job up in `GET /music/videos` (25 pages, 12 seconds). A finished file is shown at once and the look-up adds the way to the shots and receipt. A failed job waits for it and opens the video. If it cannot be read it says that it could not check what was refunded. Until the job record is read a failed job now says "Failed": it used to say "Your credits were refunded" by default, for every kind of job.

## Known limits

- A music video past the 500th of an account is not found by the look-up, so its job page says that it could not check.
- The look-up reads the list for every ordinary editor export that is opened by a notification or link. An account with no music videos answers on the first page.
- Consent wording does not name the text screening provider. That is the owner's item of ADR-0381 and blocks switching on.
- Pickers (Editor, Publish, Create, chat) still offer single clips, as on the website.
- A clip left on screen for over 15 minutes needs the screen reopened to play; save and share ask for a new link.
- If the press record on a phone is damaged, whole or in one entry not known to be bought, that phone can buy no music video, and the app has no way to repair it. It is chosen: a damaged record may hide a press that was charged. For support: ask the person to look in their music videos (a bought one is there) and to buy on the website. Signing out or reinstalling does not clear the record on iOS. Do not suggest deleting the account as a repair: it forfeits Credits and removes generated files (ADR-0111), and it only tries to clear the record, when done on that phone (a failed delete is ignored, and a deletion made elsewhere does not touch the phone).
- Chosen: a failed ordinary editor export that is opened by a notification or link says that it could not check what was refunded when the look-up cannot finish (no answer, 12 seconds, or 500 videos read). The job record alone cannot tell it from a music video's join, where that claim would be wrong.
- No waveform, and the part is chosen with sliders.

## Amendment: templates and render quality on the phone (2026-12-11)

The phone's More sheet gets the site's eight templates and a 720p / 1080p "Render quality" choice. Client only: no
server, database, flag or price change.

- **Templates are imported, not copied.** `shared.ts` imports `app/veyrnox/_lib/music/video/templates.mjs`. A template
  sets the mode, the look and every shot box (edited ones too) through the shared `buildStoryboard(..., templateId)`,
  as the site's `chooseTemplate` does. Its `cuts` and `captions` fields are **not used**: phones still keep even cuts
  and no captions (ADR-0381), and a phone never sends `cuts_ms`, `captions` or `caption_style`. A test pins the exact
  keys of the quote body: `version_id, start_ms, length_seconds, aspect, look, shots, resolution`; never a price.
- **Render quality.** The quote always carries `resolution` (`720p` by default). The server validates it, keeps it on
  the quote and on redo, and prices it; today both qualities cost the same (0661), and the form shows whatever the
  server quotes. A change of quality, like any other change, drops the current quote. Whether 1080p survives the
  lip-sync pass is checked on staging before release; if not, the choice is removed.
- **Drafts** keep `templateId` and `resolution` (optional; an older draft loads with no template and 720p). They join
  the form's fingerprint only when not the defaults, so a form an older app sent still matches its quote.
- **Wording** comes from the site's catalog: the template keys and `app.music.video.output.quality` are shared keys. The
  phone's English for that key said "720p"; it now means "Render quality", as on the site.

The status line above ("off by default") is out of date for production: `wrangler.jsonc` has had `musicVideo` on
since 2026-12-03. The live value was not read for this change.
