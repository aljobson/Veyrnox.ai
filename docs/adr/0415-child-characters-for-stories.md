# ADR-0415 — Child characters for stories, and two genders in the builder

Status: accepted (owner, 2026-12-28).
Date: 2026-12-28.

## Context

The character builder made adults only. The owner asked for child ages, so a story can have children in it, and for the
Non-binary, Trans Man and Trans Woman options to go. The Acceptable Use Policy already allows an ordinary picture of a
child and forbids a sexualised, exploitative or abusive one, real or generated, and childlike characters presented as
adults. Nothing read prompts before this, and the image scanner is off in production and cannot detect a minor (ADR-0083).

## Decision

1. **Gender offers Female and Male.** Three cast characters that used a removed option take one of the two. A saved
   character that holds a removed option opens with no gender picked. The tile labels read Female and Male, which suit any age.
2. **Three child ages**: 4 to 6, 7 to 9 and 10 to 12. No teenage option.
3. **A child age puts the character in child mode** (`app/veyrnox/_lib/characterChildren.js`). The prompt starts from a
   family-friendly base and never says adult. The picture is drawn, never photographic. Only listed options are offered:
   no body shape or proportions, make-up, facial hair, tattoos, piercings or adult clothes. A cast preset's look is not
   carried over. The rules run where every prompt and every saved character already passes, on the web and in the app, so
   they do not depend on a screen. Going back to an adult age brings the earlier choices back until the character is saved,
   except an attached photo and its note, which are removed.
4. **No photo with a child character.** The builder hides the photo upload and sends no reference picture or note. The
   generate route also refuses any request that joins a source file to the child base prompt (400 `child_photo_refused`), so
   Create, Remix and the API follow the same rule. This includes a drawn child made here: describe it again instead. A
   child takes no camera and lens wording, and the app offers no Short, because Auto Short refuses topics with children.
5. **The generate route refuses sexual wording about a child** (`lib/childSafety.js`), before any credits are taken:
   400 `child_safety_refused`. It reads every text field except the negative prompt, on the website, the app, the developer
   API and MCP. Speech in a saved voice has its own route and makes the same check.
6. **Surprise me never picks a child age**, and never changes one.

## Consequences

- The word check reads English and is one layer. Supplier filters, reports and the escalation procedure stay as they are.
  Chat, music and the Music Video shots do not go through this route and are not covered by it.
- The photo rule knows a child character by the builder's own wording. A person who types their own words about a child and
  adds a photo is not stopped by it, because ordinary edits of family photos look the same; the wording check still applies.
- Create is still an open prompt box: child mode shapes what the builder writes, not what a person types afterwards.
- Turning on `CONTENT_SCAN_ENABLED` in production is recommended and is a separate decision.
- App versions already installed keep the old options until they update, and show no picture for the three removed tiles.
- No price, ledger, job or database change.
