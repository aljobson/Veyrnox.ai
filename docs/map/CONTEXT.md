# How to walk the map

Open the cluster's `_index.md`, pick one card, follow its `See` link to source. Never load a whole cluster.

## Universes

| Universe | Meaning |
|---|---|
| **live** | In force. Implement and cite against these. |
| **leftover** | Still present, no longer the main path. Touch only if that path is in scope. |
| **ghost** | Named or filed, not wired. Do not implement against these. |

## Status

| Status | Meaning |
|---|---|
| `stub` | frontmatter only; the owning file is named, nothing else is claimed |
| `verified` | filled, with citations, a date and a commit |
| `stale` | was verified; source has moved since |

## Names that collide

Taken from `CLAUDE.md`; each is confirmed against source when its card is filled.

| Product word | In code |
|---|---|
| Creation | a `jobs` row |
| Top-up | a `top_ups` row buying a `credit_packs` row |
| Free, Subscription and Pack credits | three buckets on one `credit_balances` row, not three tables |
| Frozen account | `users.frozen_at`; its history is in `account_actions`, which also logs moderation and admin credit decisions |

## Slices

| Slice | State |
|---|---|
| 1 catalog and stubs | written 2026-12-20 at `d1424384cf` |
| 2 fill noun cards | money: 6 cards verified 2026-12-20 at `c283e0a0bc`; generation: 7 cards verified 2026-12-20 at `a015ae6ce7`; identity: 7 cards verified 2026-12-20 at `63504e308f` |
| 3 process cards | not started; `processes/` is created then |
| 4 change-impact index | not started; `effects/` is created then |
