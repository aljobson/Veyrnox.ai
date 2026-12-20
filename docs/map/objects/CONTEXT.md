# objects - one card per noun

One job: say what a noun is, why it has its shape, and what moves if it changes.

## Inputs
- Reference (every run): `_meta/schema.md`
- Reference (every run): `_templates/object.md`

Do NOT load: a whole cluster. Open the cluster's `_index.md`, then one card.

## Process
1. Copy `_templates/object.md` into the cluster, or open the existing stub.
2. Read the file named in `entity`; fill each section with `path:line` citations.
3. Set `status: verified` and `verified: <date> @ <commit>`.
4. Run `python3 -I _tools/index.py objects/<cluster>`.

## Outputs
- the card, and the cluster's regenerated `_index.md`

## Check
Run `python3 -I _tools/links.py`. It must print no unresolved link, and a person confirms each Hits line against source.
