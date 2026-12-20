---
type: object
cluster: generation
universe: live
status: verified
verified: 2026-12-20 @ a015ae6ce7
entity: packages/adapters/README.md
description: Code that talks to one provider
---

# Supplier adapter

One file per outside provider: how to submit a job to it and, where it signs callbacks, how to check the signature. Code: a module in `packages/adapters/`.

## Why this shape

Each provider has its own request format and its own way of proving a callback is real. Keeping that in one file per provider means the rest of the app never handles a provider's raw format. The files use only Web Crypto and `fetch`, because provider SDKs break the Worker build.

## Shape

- The intended interface, `submit`, `verifyWebhook`, `parseResult`: `packages/adapters/README.md:9`
- The function names differ per file: `submitJob` in `packages/adapters/fal.js:65`, `submitTask` in `packages/adapters/kie.js:281`, `packages/adapters/crun.js:519`, `packages/adapters/grsai.js:79`, `packages/adapters/byteplus.js:118`, `packages/adapters/higgsfield.js:69`, and `submitVideo` in `packages/adapters/openrouter.js:93`
- fal signature check: `packages/adapters/fal.js:226`
- Storage is also an adapter: presigned read and write links in `packages/adapters/r2.js:404` and `packages/adapters/r2.js:457`
- The README lists fal, kie, openrouter, grsai and byteplus. It does not mention `crun.js` or `higgsfield.js`, which exist.

## Connected to

- **owns:** nothing
- **owned-by:** nothing
- **joins:** [Model route](model-route.md) by supplier name; [Webhook event](webhook-event.md) through the handlers that call the signature check
- **looks-like-but-is-not:** `packages/provider-sdk`, a separate package not read for this card

## If you change this

- **Hits:** every caller that submits to that provider; that provider's webhook handler or polling sweep; the provider's tests under `tests/`
- **Does not hit:** other providers' adapters; prices

## Surfaces

| Surface | Role |
|---|---|
| `app/api/v1/generations/route.js` and feature runtimes in `lib/` | call submit |
| `app/api/webhook/` | calls the signature checks |

Not checked: the callers of each adapter, and the billing, email and social adapters in the same folder.

## See

- Source: `packages/adapters/README.md`
