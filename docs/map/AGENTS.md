# Veyrnox.ai system map - what each part is and what moves when it changes

A walkable index of this repository's nouns. The repository stays the source of truth; every card cites it.

## Where things live

| Folder | What it holds |
|---|---|
| [CONTEXT.md](CONTEXT.md) | how to walk the map, the three universes, names that collide |
| [objects/](objects/CONTEXT.md) | one card per noun, grouped in clusters |
| `_meta/` | [schema](_meta/schema.md): the closed list of card types and fields |
| `_templates/` | blank cards: a new card is a copy |
| `_tools/` | `index.py` rebuilds each `_index.md`; `links.py` checks every link |

## Route by question

| If you are asking | Go to |
|---|---|
| credits, ledger, packs, subscriptions, refunds, frozen accounts | [objects/money](objects/money/_index.md) |
| jobs, model catalog, supplier routes, supplier adapters, provider webhooks, stored files | [objects/generation](objects/generation/_index.md) |
| sign-in, sessions, the `/api/v1` gate, admin access, account deletion | [objects/identity](objects/identity/_index.md) |
| what a product word means | [../../CONTEXT.md](../../CONTEXT.md) |
| the rules a change must keep | [../../CLAUDE.md](../../CLAUDE.md) |
| why something was built this way | `docs/adr/` |

## The one rule

A card marked `stub` is a pointer, not a fact. Trust only `verified` cards, and only as of the date and commit they name.
