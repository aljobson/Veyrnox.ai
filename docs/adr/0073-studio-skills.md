# ADR-0073 — Studio skills: built-in assistants in LLM Chat that prepare a job, never run it

- **Status**: **Proposed 2026-10-06.** The owner accepts it by merging. It builds the "Build (v1)" half of ADR-0072's Agents split without
  its deferred parts.
- **Related**: ADR-0072 (Agents and Trends: Personas and the deferred tool calls), ADR-0067 (chat replies are jobs), ADR-0068 (image
  attachments, amendment 2: Library images), CLAUDE.md "Money & billing"

## Context

The owner wants assistants available for making and editing content in the Studio: a visible list, ready to use, that helps with prompts,
model choice, editing a photo, animating it, and planning a sequence. ADR-0072 deferred anything that lets chat start a generation, because
a model-triggered spend is the dangerous part. Everything else an assistant does is words.

## Decision

1. **A skill is built-in instructions, started like a Persona.** Choosing one copies its instructions onto a chat that has not started
   (the existing 4,000-character Instructions) and picks a default model. No table, no migration, no flag, and it never touches a chat
   that exists. The skills are in `app/veyrnox/_lib/studioSkills.js`: Prompt writer, Model picker, Fix this photo, Edit with words, Bring it
   to life, Add sound, Storyboard, Fix my prompt, in three groups (Make, Edit, Plan).
2. **They never make anything and never spend Credits.** A skill ends with a **Studio draft**: a fenced `studio` block holding a model id and
   a prompt (and optionally an aspect ratio). The chat turns it into an **Open in Studio** card. Opening it fills the Studio's prompt through
   the existing sessionStorage hand-off (`writeStudioDraft`), and only the person's own press of Generate there starts a job, at the catalog
   price, with the usual refund. The assistant has no tool, no key and no path to `/api/v1/generations`.
3. **A draft is checked, not trusted.** `parseStudioDrafts` accepts a block only if its model is in the live Studio catalog, open (not gated)
   and not a Library-only editor or Auto Short; the prompt is non-empty and at most 30,000 characters (an over-limit draft is rejected, never cut); an aspect is kept only if that model takes it;
   at most six drafts per reply; every other field is dropped. The price on the card is the catalog's, never the text's. A hostile or confused
   reply can therefore offer nothing the Studio would not already sell.
4. **The model list is live.** The instructions end with `id|kind|Credits per generation` for each open Studio model, built from the catalog when
   the skill is chosen and cut by whole lines to stay under the Instructions limit. No skill text hard-codes a price (a test pins this).
5. **Cost.** A skill is an ordinary chat reply on GPT-6 Luna, 1 Credit, which reads images, so "Fix this photo" and "Bring it to life" can look
   at a Library image attached with ADR-0068 amendment 2. The instructions ride on every reply inside the existing worst-case costing
   (Instructions up to 4,000 characters, history capped at 24,000).
6. **Where they are.** On the empty chat, grouped, under "Studio skills"; a chip shows the skill in use and removes it; and the Studio's prompt
   box links to Prompt writer, Fix my prompt, Model picker and all skills (`/app/chat?skill=<id>`).

## Not in this ADR

- A model starting a generation by itself, or queuing several: ADR-0072's deferred v2, with its own confirm step.
- Skills that run code, make files or read the person's documents: not planned (ADR-0072).
- Video input: chat reads images only, so the video skills (Add sound) work from a description.
- Passing a Library image into the Studio from a draft: the card says to choose it with From library there.

## Consequences

- No new access path, no database change, and the money rules are untouched.
- A skill's quality is the model's: it can write a poor prompt, but not charge for it.
- Adding a skill is adding an entry and a test, and the 4,000-character test covers the catalog growing.

## Film Studio extension — 2026-10-10

Seven Film assistants now follow setup, studio-init, film-breakdown, reference-board, asset-passport, stress-test and shot-prompt. Their instructions remain ordinary priced Chat replies. A native `/app/film-studio` workspace owns structured cards, references, approval and lock decisions, versioned prompts and generation results. Chat cannot set those decisions. The workspace uses account-scoped browser storage and exports instead of the preview tenant Projects API. It opens the existing Studio draft handoff and never calls a generation API itself. See [Film Studio](../product/film-studio.md) for the gates, persistence, limits and verification.

## Amendment 1 — 2026-12-14: a chat without a skill offers a Studio card too

- **Status**: **Proposed 2026-12-14.** The owner accepts it by merging.
- **Why**: without a chosen skill the model was told nothing about the app, so it answered that it cannot make a picture, video, speech or song.
- **What the model is told**: every ordinary chat reply now carries a short platform text (`studioOfferInstruction` in `lib/chat.js`): never say it
  cannot be done here; when asked, write one line and one `studio` block. A song gets no block: the text points to Music Studio.
- **What it may name**: at most one model each for a picture, a video and speech: the cheapest that is open for sale at that moment and needs only a
  prompt (`lib/chatStudioOffer.js`). The list is read fresh for each reply, never from the public catalog's saved copy. A closed supplier route, an
  unclear answer or a supplier that is not set up counts as closed. A model id that ends in a supplier's name is left out.
- **It never hurts a paid reply**: the read has half a second, never throws, and without it the text names no model and points to Create.
- **Cost**: no price change. The text shares the 1,000 tokens already priced for the chat's instructions. When they leave no room, one short line is
  used instead, and `scripts/test-chat-prices-margin.mjs` proves that the 50% floor holds with all the platform's own text on top.
- **Where it is left out**: a chat with a chosen skill, Deep research, and the two lyric hand-offs from Music Studio, which have their own formats.
- **Words only**: the text also says that the listed models work from words only. A request to change or use the person's own photo, video or
  sound gets no block and points to Create, so no card ignores the photo.
- **A cut or broken block**: it gets no card, so a finished reply shows the words that are left in it, or one plain line when there are none.
  Only the place of a removed block is tidied; other text and code blocks stay as written.
- **A block with no card**: when its model is not for sale or is not known, the finished reply shows the block's prompt as plain text, also when the
  reply has other words. Under it, one fixed line says that no card could be made and links to Create. It shows for every block that gets no
  card, broken ones included, but not while the reply arrives, while the list of models loads, or when an Oddling chat is blocked.
- **On screen**: the website shows the card without the raw block, also while the reply is arriving. Decision points 2 and 3 are unchanged: the app
  checks the block again, the price is the catalog's, and nothing starts or is charged before the person confirms in Create.
