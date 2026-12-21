# ADR-0403: One Nano Banana Pro Edit on sale

Status: Accepted 2026-12-21 (owner: "Fix the prices"). Takes effect when migration 0723 is applied.

## Context

`/models` sold the same edit model twice: `nano-banana-pro-edit` (fal, 47 Credits) and
`nano-banana-pro-edit-grsai` (Crun first, 12 Credits). The second was shown as "Nano Banana Pro Edit Lite".

## Decision

Migration 0723 sets the 47-Credit row inactive. Nothing else about it changes. Tools already list both ids and
use whichever is on sale; they now match the supplier-neutral ids public pages carry, without which the public
`/tools` page would have lost its guided tools.

## Effect

- The edit and the guided tools cost 12 Credits.
- A client that sends only the old id is refused with no debit.
- The 12-Credit route accepts at most 8 input images.
- Rollback: a forward migration setting the row active again.

## Not changed

Seedance 2.0 Fast stays 101 Credits: paid probes were billed 66.86 Crun credits (migration 0387), and the 98 read
from Crun's price page used its rounded per-second figure. Seedance 2.0 Photo stays on kie at 317 until a Crun
image-to-video adapter is built and proven by a paid run.
