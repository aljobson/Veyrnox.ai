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
- **Only for a client that shows the cards**: the models and the block are named only when the request says `studio_cards: true`, as the website does;
  any other client, such as an older phone app, gets the text that points to Create.
- **Only what is listed**: the text tells the model to use only the listed ids, names each kind that has no open model, and for those asks for no block and
  a sentence that sends the person to Create. It names "1:1" for a square picture.
- **Words only**: the listed models work from words only. When this message or an earlier one in the chat has a photo, video or sound of the person's
  own, the server's text names no model and asks for no block: it points to Create, where the file can be added. This holds in every client and app
  version. Earlier files are found in the chat's own jobs, one small read beside the model read and under the same half second; when that is not known,
  no model is named either.
- **Strict reading, only without a skill**: the website has a second line, for a reply that is known to be made without a chosen skill. Its rules are the
  next points on the person's own file, a block without its backticks and text after a block. A chat with a skill keeps what it had: a photo can become
  a video or an inspiration, the captions between and after several cards show, and a cut or broken block shows all the words that are left in it.
- **How "without a skill" is known**: the server keeps no skill per reply, and a chat's instructions can change later. So the browser looks at the
  instructions saved with the chat at the moment of sending, with the same test as the server, and keeps the id of that reply in its own storage, per
  account and chat, the newest 200. The note is still there after a reload. A reply with no note (older, made in another browser or app, or after
  sign-out, which clears the notes) is not certain, and is read as in a chat with a skill.
- **A file of the person's own**: no picture or video card in that reply or a later one. Speech keeps its card.
- **A block without its backticks**: the word `studio` at the start of a line and exactly one JSON object is read as a block, with the same checks. Other
  JSON, and the word in an ordinary sentence or code block, stays as written.
- **Text after a block is never shown**, finished or arriving, also between two blocks. All text before the first block stays as written.
- **A block with no card**: when its model is not for sale or not known, or the block is cut or broken, the finished reply shows the prompt that is in it
  as plain text and nothing else of it. With a file of the person's own in the chat the prompt is not shown. Under it, and above
  the cards of the same reply, one fixed line says that no card could be made and links to Create. The line waits while the reply arrives and while the list of models loads, and does not show when an
  Oddling chat is blocked.
- **Where the prompt ends in a block that is not valid JSON**: line breaks and quote marks may stand in it as they are. It ends at the quote mark that the
  end of the block follows, or a comma and another field of the draft (`model`, `aspect`), each of which a draft has once. With no such mark, as in a
  block that is cut, everything up to the end of the block is shown without the block's last marks. Such a block never gets a card.
- **At most six cards in a reply**, as before. A block over that limit counts as a block with no card, so its prompt shows as text.
- **The whole prompt is on the card**, wrapped over as many lines as it needs. Copy under the reply gives the words of the reply and the full prompt of every
  card, in the order of the reply, as plain text without the block's marks, model id or format.
- **On screen**: the website shows the card without the raw block, also while the reply is arriving. Decision points 2 and 3 are unchanged: the app
  checks the block again, the price is the catalog's, and nothing starts or is charged before the person confirms in Create.
