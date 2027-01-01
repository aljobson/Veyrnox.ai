# ADR-0416 — A saved Editor project can be 128 KiB

Status: proposed.
Date: 2027-01-01.
Amends: ADR-0055 (the 32 KiB bound), ADR-0051 (the write caps of 0254). Follows ADR-0023 for the production run.

## Context

The Editor allows 150 captions in ten minutes, but a project over 32 KiB was refused. A caption with a full style is about
half a KiB, and word timing (Karaoke) adds about a third of a KiB. Phone exports grew from 30 seconds to ten minutes, so long
captioned projects are now common and the save limit is what stops them. The clients refuse before sending, so nothing is
lost today.

Measured with eight words a caption and a full style on each:

| Captions | Word timing | JSON the app sends | JSON text in Postgres | On disk |
| --- | --- | --- | --- | --- |
| 60 | no | 28.7 KB | 32.0 KB | not measured |
| 60 | yes | 51.8 KB | 58.5 KB | 5.7 KB |
| 150 | yes | 127.9 KB | 144.3 KB | 12.4 KB |
| 150 of random text, the worst case | no | not measured | 154.5 KB | 161.2 KB |

Postgres writes a space after every `:` and `,` when it turns stored JSON into text, and the database check measures that
text. The old limits were 32,768 on both sides, so a project just under the app's limit was refused by the database as
invalid.

## Decision

1. **The app limit is 131,072 bytes (128 KiB) of JSON.** The server route, the shared validator, the website and the phone
   use one shared constant. They also refuse a document whose stored text would pass the ceiling in point 2, counted with
   `jsonbTextBytes`. Postgres writes every number out in full (`1e-7` is stored as `0.0000001`, and a rounding leftover such
   as `5.5e-17` gains 13 bytes), so the JSON size alone does not promise that a document fits.
2. **The database ceiling is 163,840 bytes (160 KiB) of stored text for schema versions 1, 2 and 3.** It has to be higher
   than the app limit for the reason above. The spaces add 11 to 14% to a captioned project and about 20% when every member
   is tiny. The validator and the table's CHECK hold the same number.
3. **Oddlings (version 4) keep 32,768.** Their client already counts the spaces.
4. **A person may store 64 MiB of revisions in a rolling day.** A trigger on `project_document_versions` refuses the next
   save with `LIMIT_REACHED` (429, detail `daily_document_bytes`). The phone already shows that code as the daily limit.
   The website says "try again in a minute" for every 429, which is wrong for a daily limit, so step 3 below gives it its own
   message. The trigger covers all three functions that write a revision, and none of their bodies change.
5. **A cloud export keeps its own 40,000 byte limit.** It already takes at most 40 clips, titles and captions together.

## Storage

| | Before | Size raised, no daily ceiling | Decided |
| --- | --- | --- | --- |
| One project, 1,000 revisions | 31 MiB | 156 MiB | 156 MiB |
| One person, one day, 2,000 saves | 63 MiB | 313 MiB | 64 MiB, plus the save that crosses it |

The first two columns are JSON text at the largest size. The daily ceiling counts compressed bytes on disk, because that is
what costs money. Text that does not compress can take slightly more on disk than as text (161.2 KB for 154.5 KB above). An ordinary project with 150 captions and word
timing takes 12 to 20 KB on disk, so 2,000 saves of it are under 40 MiB and the person meets the older 2,000 limit first. Only
text that does not compress reaches 64 MiB, after about 400 saves. Reading the sum takes 0.5 ms at 2,000 saves in the day.

Old revisions are never removed (ADR-0055), and this does not change that.

## Rollout order

The order matters: a client that saves more than the database accepts shows an error the person cannot fix.

1. Migration 0797 through `apply-migrations`, with the owner's approval. It only widens, so the running release is unaffected.
2. Confirm that 0797 is applied.
3. Server, website and shared validator deploy.
4. The phone gets the new limit in its next build.

**An older phone app cannot open a project saved above 32 KiB.** Its own check refuses the document. The Editor shows its
load-failed screen with Try again and Back, not a blank Editor, but the words are "Check your connection and try again",
because every load failure in those builds says that. The server cannot change what those builds say. The project page on the
phone says the document cannot be edited there. Nothing is written in either case, so the project stays whole, and the website
opens it. The build that gets the new limit also gets its own message for a project it cannot read.

**A website tab opened before step 3 has the same limit.** If another device saves a larger project, that tab shows an error
and an empty timeline, and does not save on its own while the error shows. Reloading the page fixes it. Every earlier version
stays in the project's history.

## Going back

Turn the app limit down first. The database ceiling must stay at 160 KiB once a larger project exists: lowering it would
refuse every restore of a large revision, and the CHECK could not be validated. To remove only the daily ceiling, drop the
trigger `project_document_daily_bytes`.

## Not covered

150 captions of twelve words with word timing and a full style are about 154 KB, over the limit. The app refuses them with the
message it shows today.
