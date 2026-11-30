# ADR-0385: chat replies through CRUN, with OpenRouter as fallback

- **Status**: Accepted. Built with the switch off (#2820); switched on in production on 2026-11-30 at the owner's word.
- **Date**: 2026-11-30
- **Amends**: [ADR-0067](0067-chat-replies-are-jobs.md): which supplier answers a reply. Money rules are unchanged.

## Context

The owner chose to move chat to CRUN. CRUN lists six of the ten chat models. At the worst-case reply shape of migration 0519
its cost is lower than OpenRouter's dearest endpoint: about 11-12% on Opus, Sonnet, Sol and Luna, 31% on Gemini Flash and 74%
on DeepSeek.

Two things stay open. The owner switched chat on knowing this:

- **Supplier terms.** To confirm with CRUN that its terms cover language-model use for our customers.
- **Privacy.** CRUN's chat documentation has no equivalent of the "do not store or train" routing setting we send to
  OpenRouter. The notice below is worded for the case where nothing more is confirmed.

## Decision

1. CRUN answers first for Claude Opus 5.5, Claude Sonnet 5.5, GPT-6.1 Sol, GPT-6 Luna, Gemini 3.8 Flash and DeepSeek V4.1
   Flash. The map is in `lib/chatSupplier.js`; no migration. Grok, Llama 4, Ministral and Mistral Small stay on OpenRouter.
2. Thinking, images, Deep research and the OpenRouter web plugin stay on OpenRouter. Our capped Web search is prompt text, so
   it goes with the reply. Vey help and the editor's AI edit are not changed.
3. If CRUN gives no text (a refusal, an empty reply, or nothing within 25 seconds) OpenRouter answers the same job. Once any
   text has reached the user there is no second call, and a cut-off reply is refunded as before.
4. Prices do not change. The catalog keeps the OpenRouter cost, the dearer of the two, so the margin floor covers both. The
   prices of the credit release are already above CRUN cost x 1.5.
5. One debit and one refund path, as before. Spend is counted under the `openrouter-chat` supplier budget.
6. The switch is `"chatCrun": true` in `APP_RUNTIME_FLAGS` (no new Worker binding). Absent means off. It also needs
   `CRUN_API_KEY`, which the Worker already has for video.

## Consequences

- A CRUN call that fails or times out may still be billed, so a reply that falls back can be paid for twice. The margin
  floor covers one call, not both. Reasoning does not count as text, so a model still thinking at 25 seconds is stopped.
- A CRUN stream that closes without `[DONE]` is treated as cut off and refunded.
- A fallback after the 25-second wait leaves OpenRouter the rest of the turn's time limit, not all of it.
- Chat draws on the same CRUN balance as video and music. An empty balance moves chat to OpenRouter, and the video
  and music rows have their own handling.
- The "do not store or train" setting covers only the replies OpenRouter answers.

## Checks made before the switch was turned on

1. Probe passed on 2026-11-30 (`node scripts/probe-crun-chat.mjs --paid`), all six models:
   - the ids exist, streams end with `[DONE]` and report usage, and each row's `reasoning_effort` is accepted (whether it
     changes how much a model thinks was not measured);
   - `max_tokens` is honoured with thinking included (28 to 32 tokens at a cap of 32). At that cap Opus, Sol and DeepSeek
     spent it all thinking and sent no text; the live caps are 4,096;
   - a stream cut off by us reports no usage. What CRUN bills for it, and whether charges match its price list, is read
     from the CRUN usage page and is not yet checked. Time to first text and the shape of a mid-reply error were not probed.
2. The privacy notice says chat messages go to third-party AI providers, may be processed outside the user's country, and
   that no-storage and no-training cannot be promised for every provider. It names no supplier, as decided for the legal
   pages on 2026-11-17 (#2380). Separate change: #2822, which needs a legal read.
3. Rollback: set `chatCrun` to false (or remove it) and deploy.
