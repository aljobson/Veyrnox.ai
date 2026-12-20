# Schema - the closed list of card types and fields

File names are kebab-case. One card per noun; one home per fact.

## Types

| `type` | Lives in | Template |
|---|---|---|
| `object` | `objects/<cluster>/` | `_templates/object.md` |
| `process` | `processes/` (from slice 3) | `_templates/process.md` |

## Frontmatter

| Field | Values |
|---|---|
| `type` | `object` or `process` |
| `cluster` | object cards only: `money`, `generation`, `identity` |
| `universe` | `live`, `leftover`, `ghost` |
| `status` | `stub`, `verified`, `stale` |
| `entity` | object cards only: path of the owning file, from the repository root |
| `description` | one line, shown in the generated index |
| `verified` | `YYYY-MM-DD @ <commit>`; left out of a stub, added when `status` becomes `verified` |
| `consumes`, `produces` | process cards only: lists of relative links to object cards |

## Rules

- Citations are `path:line` from the repository root.
- A new cluster is added here first, then to `AGENTS.md`.
- `_index.md` files are generated: run `python3 -I _tools/index.py objects/<cluster>` from `docs/map/`.
