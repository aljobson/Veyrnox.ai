# ADR-0093: native editor video destinations

## Decision

Implement real video transport for Instagram Reels, Facebook Pages and TikTok inbox delivery through the existing owned Social Upload/generated-asset and explicit Publish scheduling flow. `PUBLISH_VIDEO_DESTINATIONS_ENABLED` is a separate server opt-in and stays false in production and staging until qualified; it does not enable uploads, release networks or grant provider permissions. The browser receives deployed media capabilities rather than inferring readiness from a logo. Native video is advertised only with the exact opt-in, an HTTPS public host without credentials, port or fragment, and a nonempty media-proxy secret; the secret is never returned to the browser. YouTube retains its existing independent path.

Instagram Login uses the existing `instagram_business_basic` and `instagram_business_content_publish` permissions. Create a REELS container from our signed media proxy, checkpoint its ID, poll `status_code`, and publish only after FINISHED. Persist the existing service-only submission marker before `media_publish`. An already PUBLISHED container without a saved post ID, or any lost publish response, requires reconciliation rather than another public post. A confirmed ID may survive an unavailable permalink read.

Facebook uses a selected Page token with CREATE_CONTENT/MANAGE and the existing `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` permissions. Mark before the `/videos` `file_url` request, checkpoint the returned video ID and poll the documented VideoStatus ready confirmation after an accepted `published=true` request. An unknown submission is never resent. Worker scheduling controls when the initial request occurs; provider-side scheduling, ads and paid boosts are outside this change.

TikTok uses the current approved-mode contract, `video.upload`, and `/v2/post/publish/inbox/video/init/`. Only `source_info` is sent for video inbox uploads; this endpoint does not accept our photo caption/Direct Post privacy payload. An owned HTTPS proxy URL must be verified in the developer app and remain accessible for the full one-hour fetch window (the proxy covers the bounded two-hour poll window). Completion remains `delivered`, with no invented public permalink. The creator must finish caption, AI disclosure and posting in TikTok. Scheduling means scheduling inbox delivery, not automated public posting. Migration 0287 adds only TikTok to the existing service-only submission marker allowlist, retaining claim fencing and explicit ACLs.

Provider calls use fixed API hosts, validated IDs, bounded timeouts and manual, unfollowed redirects compatible with the Worker runtime. Polls retain their initial timestamp and have a finite outer bound. Fresh video requests fail closed when the opt-in is disabled; accepted continuations can be reconciled without starting another upload. Existing format inspection, rights confirmation, actor-owned media lookup and explicit Post now/Schedule remain required. File-format inspection is not moderation approval; provider processing and content policies still apply.

## Qualification and external gaps

No code or secret presence proves app review, permission grants, verified-domain ownership or actual video acceptance. Instagram requires a Professional Business/Creator account and the appropriate access level/review for customers beyond app roles. Reels require MP4/MOV, front moov/no edit lists, H.264/HEVC progressive 4:2:0, 23–60 fps, width at most 1920, 3 seconds to 15 minutes and platform audio/bitrate bounds. Facebook requires eligible Page access and approved permissions. TikTok requires app approval/user grant for video.upload, verified owned URL prefix/domain and its pending-share quota; video bounds include 23–60 fps, both dimensions 360–4096 and at most ten minutes. Unsupported provider files fail honestly; no silent reformatting is claimed.

TikTok Ads uses a separate Marketing API app and advertiser authorization. This repository has no advertiser account selection, advertiser-scoped token lifecycle, creative-asset persistence or campaign approval model. Organic Content Posting tokens cannot be reused. Advertising is therefore unavailable; no fake advertiser controls or paid action are added. A later reviewed implementation must add those actor-scoped contracts before an upload-asset handoff or campaign creation can be live.

## Sources checked 11 October 2026

- [Instagram Login content publishing](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing/)
- [Instagram media/Reels specifications](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media/)
- [Facebook Page videos reference](https://developers.facebook.com/docs/graph-api/reference/page/videos/)
- [Meta VideoStatus reference](https://developers.facebook.com/docs/graph-api/reference/video-status/)
- [Meta Video API publishing](https://developers.facebook.com/docs/video-api/guides/publishing/)
- [TikTok Upload Video](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video)
- [TikTok media transfer](https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide)
- [TikTok Marketing advertiser authorization](https://business-api.tiktok.com/portal/docs/marketing-api-authorization/v1.3)

## Verification

On 11 October 2026, 118 focused/native and existing publishing regression tests passed. New coverage includes exact video envelopes, checkpoint/poll progression, finite polling, refused claims and ambiguous responses or lost result checkpoints without duplicate sends. A disposable local migration replay twice, in a rolled-back transaction, passed service-only ACLs, caller-owned upload selection, wrong/null/stale claim refusal, one-time marking, preserved legacy networks and distinct delivered settlement. Browser verification must stop before creating a post. Hosted qualification and the migration/24-hour rollout remain separate from implementation; no provider post, production SQL or paid action is performed during verification.

## Amendment 1 (2026-12-29): X and LinkedIn video, one switch per network, and unavailable accounts shown

**Why video was still off.** One switch covered Instagram, Facebook and TikTok, and it waited for each provider's approval to be proved. TikTok got its own switch and opened; the others stayed behind the shared one. X and LinkedIn had no video sender at all.

1. **A switch per network** in `PUBLISH_RUNTIME_FLAGS`: `instagramVideo`, `facebookVideo`, `xVideo`, `linkedinVideo`, next to `tiktokVideo`. They are absent, which is off. `videoDestinations: "true"` still opens all of them, and the separate binding `PUBLISH_VIDEO_DESTINATIONS_ENABLED`, when present, still overrides everything, so `"false"` there is the emergency stop. A carousel follows the switch of its own network.
2. **X and LinkedIn take the bytes from us** (`packages/adapters/social/videoUpload.js`); they do not need the media proxy. One sweep tick uploads the whole file in ordered parts, with one part in memory at a time (X 4 MB, LinkedIn as it instructs, at most 16 MB) and a two-minute limit, and saves the upload's id. A sweep starts new uploads only in its first two minutes; the rest wait for a later tick without using an attempt. Later ticks read the processing state. The post is created only once the file is ready, after the existing submission marker.
3. **Failure and retry.** An upload is private until its post exists, so one that stops before its id is saved starts again. Once saved it is not uploaded a second time: if processing fails, or has not finished within two hours, the post fails and says so. A busy status check counts as still waiting. After the marker nothing is sent twice: an unknown result needs reconciliation, as in the decision above. LinkedIn's upload addresses must be HTTPS on `linkedin.com` and cover the file exactly once, and the account token is not sent to them. With a switch off, a new or merely uploaded video is not posted. Because minutes pass between upload and post, X, LinkedIn, Instagram and Facebook videos are checked for a content hold before the upload and again right before the post, even while `SOCIAL_HOLD_CHECKS_ENABLED` is off, and so is a carousel with a video in it. A held file waits; a check that keeps erroring uses the post's normal attempts and then fails it unsent. A hold released more than two hours after the upload also ends as a failed post. TikTok keeps following that flag. A Publish pause stops videos that have not started; one already uploaded finishes, as other work in progress does (`lib/runtimeAdmission.js`), and its network's switch stops it.
4. **Facebook** now also counts an expired file, a failed upload and a refused post as failures, and an arriving file as still in progress.
5. **The composers** (website, New post and the approval form in the app) list every connected account except a disconnected one. One that cannot take the chosen files is disabled with a short reason. An account chosen before the files changed stays tappable, so it can be removed. The server remains the authority.

**Limits.** Ours stay at MP4 and 100 MB. Providers, checked 2026-12-29: X 0.5 seconds to 20 minutes (longer with X Premium) and 512 MB; Instagram Reels 3 seconds to 15 minutes; LinkedIn 3 seconds to 30 minutes on a page that may describe ads; Facebook states none for `file_url`. A provider can still refuse a file after upload, and the post then says so.

**Permissions.** The documented permissions for Instagram and Facebook video are the ones image posting already uses. X uses the same media endpoints as images. LinkedIn documents `w_member_social` for creating posts but does not say whether it covers reading a video's processing state, so that is proved only by a real post. No new consent is asked for, so no reconnect is expected.

**Opening a network** is an owner decision, one at a time: set its switch, post one approved video to an owned account, and check the live post before the next. Nothing was opened and nothing was posted for this change.

Sources: [X media limits](https://docs.x.com/x-api/media/introduction), [X chunked upload](https://docs.x.com/x-api/media/quickstart/media-upload-chunked), [LinkedIn Videos API](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api), [Meta Page videos](https://developers.facebook.com/docs/graph-api/reference/page/videos/), [Instagram content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/).

## Amendment 2 (2026-12-30): Instagram video opened in production

The owner turned on Instagram video for all users: `instagramVideo` is `"true"` in the production `PUBLISH_RUNTIME_FLAGS`. Instagram carousels with a video open with it. Facebook, X, LinkedIn and the shared `videoDestinations` switch stay off, and staging is unchanged. No live Instagram video had been posted when it was opened, so one approved post to an owned account is checked before any other network opens. To close it, set the key to `"false"`: a video not posted yet, even one already uploaded, then fails unsent.

## Amendment 3 (2026-12-30): Facebook video opened in production

The approved Instagram test Reel was published once and checked on its public page. The owner then turned on Facebook Page video for all users: `facebookVideo` is `"true"` in the production `PUBLISH_RUNTIME_FLAGS`. X, LinkedIn and the shared `videoDestinations` switch stay off, and staging is unchanged. No live Facebook video had been posted when it was opened, so one approved post to an owned Page is checked before any other network opens. To close it, set the key to `"false"`: a video not sent yet, scheduled ones included, then fails unsent. Unlike Instagram, one already handed to Facebook still goes out, because Facebook takes the file and the public post in one request (`facebookVideoStep`); delete it on the Page.

## Amendment 4 (2026-12-30): X video opened in production

The approved Facebook test video was published once and checked on the public Page. The owner then turned on X video for all users: `xVideo` is `"true"` in the production `PUBLISH_RUNTIME_FLAGS`. LinkedIn and the shared `videoDestinations` switch stay off, and staging is unchanged. X's sender (amendment 1) had only run against test doubles when it was opened, so one approved post to an owned account is checked before LinkedIn opens and before the public site names X for video. To close it, set the key to `"false"`: a video not posted yet, even one already uploaded, then fails unsent, because X takes the file and the post in separate steps.

## Amendment 5 (2026-12-30): LinkedIn video opened in production

The approved X test video was published once and confirmed public through X's embed lookup. The owner then turned on LinkedIn video for all users: `linkedinVideo` is `"true"` in the production `PUBLISH_RUNTIME_FLAGS`. The shared `videoDestinations` switch stays off, and staging is unchanged. LinkedIn's sender (amendment 1) had only run against test doubles when it was opened, so one approved post to an owned profile is checked before the public site names LinkedIn for video. That post was published once and checked on its public page the same day, so the site now names it. To close it, set the key to `"false"`: a video not posted yet, even one already uploaded, then fails unsent, because LinkedIn takes the file and the post in separate steps.
