# ADR-0413 — Reviews hold, and feeds can post

Status: implemented; takes effect as migrations 0758 and 0759 are applied and the Worker is deployed.
Date: 2026-12-26.

## Context

A full test of Publish on 2026-12-26 found four rules the database did not keep. The Calendar was repaired first (ADR-0412).

- A post sent for review could be approved from the draft list, so it was published without its reviewers.
- Feed posts carry words and a link, but every network call needed a picture, so no feed post was ever published.
- A person working in several brands could not tell them apart: every brand is called "My Brand".
- An owner with a boost draft, a scheduled feed post or a post in review could not delete their account.

## Decision

1. **Reviews (0758).** `approve_social_post_batch` skips a post with a pending request and answers `AWAITING_REVIEW` when nothing else
   is in the batch. The post stays in the draft list, marked, because discarding it there is how a request is withdrawn; that now
   closes the request.
2. **Feeds (0758).** Facebook, X, LinkedIn, Threads, Bluesky and Google Business accept a post with no media
   (`lib/social/textPost.js`). Only a post that never had media counts: one whose picture has gone keeps its media row and still fails.
   A feed skips networks that need a picture, shortens the title rather than the link, stops with the brand's plan, and leaves items
   that were waiting for review when automatic posting is turned on.
3. **Shared brands (0758).** A member sees the owner's email beside a brand that is not theirs. The invitation already came from
   that person.
4. **Account deletion (0759, ADR-0111 amendment 6).** Rows that point at an unsent post are released first, and a published link page
   is taken down. The review log is append-only, so a post that was in review stays as an empty row with its reviewers' emails removed.

## Consequences

- The migrations are safe in either order with the deploy. In between, a feed that posts automatically for a brand whose plan has
  ended still does so, and those text posts now go out. No feed did that in production, and no post without media was waiting,
  when this was written (2026-12-26).
- Discarding a draft that is in review withdraws the request and says so in the review log.
- Inbox messages, contacts and analytics of a deleted owner are still kept. ADR-0111 leaves that as an open legal question.
- `scripts/test-publish-reviews-feeds.mjs` runs all of this in CI as `service_role`.
