# ADR-0398: Music video free preview (proposal)

Status: Proposed
Date: 2026-12-06

## Context

Freebeat offers up to 8 free music videos to new accounts. Our first 8 s music video cost 152 credits. A person
cannot see what they will get before paying. Nothing here is built.

## Options

1. **Animated storyboard, no paid call.** The browser plays the chosen part with the shot prompts as cards, cut on
   the beat (the cut points from ADR-0381's beat amendment) and with the lyric captions. Cost: none. Abuse risk:
   none. It shows timing and words, not pictures.
2. **One free shot.** The first shot of the first video is generated without a charge. Needs a funding bucket. It
   cannot be a Free Credit grant outside `signup_grant` (ADR-0013), so it would be a `ledger_grant` with a written
   reason, or a priced shot with an immediate compensating grant. Needs a per-account limit of one, a per-day
   spend ceiling across all accounts, and the sign-up gate (confirmed email and Turnstile) already in force.

## Decision

None yet. Recommended: option 1 now (it reuses the beat and caption work and spends nothing); option 2 only after
the owner sets the daily ceiling and the funding rule.
