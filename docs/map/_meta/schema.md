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
| `cluster` | `money`, `generation`, `identity` |
| `universe` | `live`, `leftover`, `ghost` |
| `status` | `stub`, `verified`, `stale` |
| `entity` | path of the owning file, from the repository root |
| `description` | one line, shown in the generated index |
| `verified` | `YYYY-MM-DD @ <commit>`; required when `status: verified` |

## Rules

- Citations are `path:line` from the repository root.
- A new cluster is added here first, then to `AGENTS.md`.
- `_index.md` files are generated: run `python3 -I _tools/index.py objects/<cluster>` from `docs/map/`.
