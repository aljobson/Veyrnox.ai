# ADR-0413 — Reviews hold, and feeds can post

Status: implemented; takes effect as migrations 0763 and 0764 are applied and the Worker is deployed.
Date: 2026-12-26.

## Context

A full test of Publish on 2026-12-26 found four rules the database did not keep. The Calendar was repaired first (ADR-0412).

- A post sent for review could be approved from the draft list, so it was published without its reviewers.
- Feed posts carry words and a link, but every network call needed a picture, so no feed post was ever published.
- A person working in several brands could not tell them apart: every brand is called "My Brand".
- An owner with a boost draft, a scheduled feed post or a post in review could not delete their account.

## Decision

1. **Reviews (0763).** `approve_social_post_batch` skips a post with a pending request and answers `AWAITING_REVIEW` when nothing else
   is in the batch. The post stays in the draft list, marked, because discarding it there is how a request is withdrawn; that now
   closes the request.
2. **Feeds (0763).** Facebook, X, LinkedIn, Threads, Bluesky and Google Business accept a post with no media
   (`lib/social/textPost.js`). Only a post that never had media counts: one whose picture has gone keeps its media row and still fails.
   A feed skips networks that need a picture, shortens the title rather than the link, stops with the brand's plan, and leaves items
   that were waiting for review when automatic posting is turned on.
3. **Shared brands (0763).** A member sees the owner's email beside a brand that is not theirs. The invitation already came from
   that person.
4. **Account deletion (0764, ADR-0111 amendment 6).** Rows that point at an unsent post are released first, and a published link page
   is taken down. The review log is append-only, so a post that was in review stays as an empty row with its reviewers' emails removed.

## Consequences

- The migrations are safe in either order with the deploy. In between, a feed that posts automatically for a brand whose plan has
  ended still does so, and those text posts now go out. No feed did that in production, and no post without media was waiting,
  when this was written (2026-12-26).
- Discarding a draft that is in review withdraws the request and says so in the review log.
- Inbox messages, contacts and analytics of a deleted owner are still kept. ADR-0111 leaves that as an open legal question.
- `scripts/test-publish-reviews-feeds.mjs` runs all of this in CI as `service_role`.

## Amendment 1 (2026-12-31): a teammate's feeds stop with their right to schedule

A security review found that a feed kept publishing as the brand after the person who set it up was removed from the team. A feed posts
what its address serves, inside its caption, and that person may control the address. Every feed was also saved as the owner's, so the
records did not show whose it was.

1. **Whose feed it is.** The database keeps who set the address (`created_by_user_id`, named on its posts) and who wrote the caption
   (`caption_by_user_id`). Only changing one of them moves it. Someone else renaming the feed, or turning it off and on, does not. For
   this to name the right person, the feeds route saves and deletes as the person asking, not as the owner. That is a separate change.
2. **What stops (0792).** A person's right to schedule ends when they are removed, given a role that cannot schedule (reviewer,
   analyst, viewer), or delete their account. Every feed whose address or caption is theirs is then paused. Feed posts still waiting
   that came from their address, or carry their caption, become drafts, which a teammate approves or discards. Each post's log entry
   records whose caption it was, so correcting or deleting the feed first does not free them. The team event for a removal or a role
   change records how many feeds and posts.
3. **What does not.** A post that a network has accepted, or is still trying, is left to finish. A draft approved since stays. So does
   a post the person scheduled by hand, because its content was fixed when it was scheduled. Any of these can be canceled in Calendar
   while it is still waiting.
4. **Changing hands.** Whoever next saves the feed of someone who has left takes over that person's part of it. When an address
   changes hands on a feed that posts automatically, items still waiting from the old one are skipped.

Consequences:

- A paused feed starts again if a teammate saves it switched on. That includes a page left open since before the removal, which still
  shows it on. The address is on that page, so read it before saving.
- A person moved to reviewer can approve the drafts this makes, their own included, because reviewers approve drafts. Removing them
  later does not hold a post they approved that way.
- The address is read outside the database. If it is replaced in the seconds that takes, the items already fetched arrive under the new
  one. Pausing the feed first avoids that.
- Feeds saved before this release are recorded as the owner's and do not stop when the teammate who set them up is removed.
  Production had one feed when this was written. It was not posting automatically, and no brand had a teammate.
- The migration and the route change are safe in either order. Until both are live, feeds are still saved as the owner's.
