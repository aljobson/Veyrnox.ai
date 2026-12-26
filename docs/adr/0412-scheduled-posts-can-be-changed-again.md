# ADR-0412 — Scheduled posts can be cancelled, moved and restored again

Status: accepted; takes effect when migration 0748 is applied.
Date: 2026-12-26.

## Context

Migration 0694 removed the Worker's access to both generations of the Calendar functions. They were to stay closed until a gateway
hook was installed. The hook was never installed and `PUBLISH_CALENDAR_ENABLED` stayed `"true"`, so in production:

- nobody could cancel, move or restore a scheduled post, on the web, in the app, through the API or through the connector;
- the Calendar opened read only, and not at all for team members or for owners with more than 200 posts.

The Calendar tests replaced the database with a stub, so the missing access was not seen.

## Decision

1. The Worker (`service_role`) may call the four `_v2` functions. They keep every check 0694 added: owner, brand, role, plan and the
   version of the post. Browser roles still cannot call them.
2. The hook's receipt is no longer asked for. Each function sets its own 250 ms lock timeout and answers "busy" when it expires.
3. A post can be changed while at least one network is still waiting and none is sending or has sent. A network that already failed no
   longer stops the others from being cancelled or moved.
4. The first generation stays closed. `calendar_private` is left in place, unused.

## Consequences

- The release that is already live works as soon as 0748 is applied. No deploy is needed.
- To go back, revoke the four grants. The Calendar becomes read only again.
- `scripts/test-publish-calendar-open.mjs` runs in CI against the full migration replay, as `service_role`.
