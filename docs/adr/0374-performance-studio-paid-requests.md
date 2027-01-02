# ADR-0374: Performance studio paid requests

Status: Implemented in source; not yet exercised against a live server.
Date: 2026-11-21

## Context

A read-only audit of the web lip-sync and dubbing studio found five defects in its paid path. Each was confirmed against the repository's server validators or by a failing test:

1. Bare asset ids were read by the server as images, so lip sync was refused with `source_slot_invalid` or `source_count_exceeded` after the speech job had been charged.
2. Burned subtitles sent `whole: true`, which the clip editor refuses as `inputs_invalid:clips`.
3. Subtitles were quoted at 7 units. The server charges 8 for a 36 to 40 second clip.
4. The speech length guard counted spaces, so Chinese, Japanese and Korean scripts were underestimated and could be paid for before the render was refused.
5. Every POST created a new idempotency key, so Retry after a lost reply could charge twice.

## Decision

- Every lip-sync source names its slot.
- Subtitles send the clip's measured length from `/jobs/:id/media-info`.
- The studio shows the subtitle price as "up to" the most the selected model's length can cost. Before charging, it asks the server for the exact price with a request pinned to 0 credits, which is refused uncharged. A price above the approved one stops without a charge.
- The speech estimate counts Han, kana and Hangul by character and follows the chosen speed. The rates are ordinary speaking rates and have not been calibrated against the speech model.
- One key belongs to one exact request body until its outcome is known. A retry of an unresolved request looks the key up first:
  - a job that was found is adopted, with no new charge;
  - a confirmed refund allows a new key;
  - no job replays the same key and body, because `ledger_debit` refuses a known key with different inputs;
  - a failed lookup sends nothing.
- An uploaded file is reused for the same browser file, so a retry keeps the same body. A `source_*` refusal forgets the upload.
- The studio no longer says "was not charged" when the outcome is unknown.

## Consequences

Customers see "up to" on the subtitle price and may be charged less than that figure. No ledger, catalog or server route changes.

Open attempts live in the page's memory. Reloading the page during an unresolved request loses the key, so a later attempt could still charge again.

The engines `sync-lipsync-v3` and `sync-lipsync-1.9-long` still have no catalog row or capability record. This decision does not change them.

## Amendment 1 (2026-12-28): the clip editor and Smart Cut

Create in the web clip editor (`EditSheet.js`, also used by Smart Cut) had the same defect as item 5: every press made a new key, and after a lost reply the sheet said the credits were not taken. It now sends through the same attempt path. The open attempts live outside the sheet and in the tab's `sessionStorage`, so closing the sheet or reloading the page keeps the key. A new tab does not have it. The Performance studio still keeps its attempts in memory only.

The shared attempt path also changed, for both:

- A success reply without a job id (a connection cut after the headers) counts as unresolved, not as finished.
- The price is not part of a request's identity, so a price change does not lose the key.
- When the lookup finds no job but the server says the key is used, the press looks the key up once more, because the first request may have landed in between. A job found then is opened. Only when the server still shows none was the first job deleted, and the press starts a new one. If that second lookup gives no clear answer, the key is kept and nothing is sent.

When the outcome is unknown the sheet says so, and says that trying again will not charge twice. The Create error is shown next to the button; it was below the visible area.

No ledger, catalog or server route changes.

## Amendment 2 (2027-01-02): the song windows

The paid windows on a song's page (Cover, Extend, Replace a section, Add a section, Mashup, Sample, Get stems, Isolate, Add vocals or instrumental) kept their key only while the window was open. After a lost reply the window said that no credits were spent. Closing it and ordering again made a new key and charged again.

- The key is made from the quote id (`cover.<quote id>`), so one price is never sent under two keys.
- The browser keeps the order in `localStorage`, by account, tool and song. It is kept from just before a request leaves until the server turns it down or an open window has shown it accepted. If the browser cannot keep it, nothing is sent. An order is sent only for the account that opened its window. An order that could not leave keeps its price.
- While an order is kept, its window shows the ordered words, the time and the price, and offers only the same press again. Once it has been sent again with no clear answer the person can start over, after a warning that they may pay for a second order.
- An order that was sent again is marked, also when the person started over and came back to the same price. Two requests may then be on their way, and a refusal speaks only for its own. Only an answer that means the price can never be bought ends a marked order: `quote_expired`, `quote_stale`, `revision_conflict`, `source_changed` or `not_found`.
- So the server must not use those answers for a problem that passes. Isolate and Add vocals or instrumental answered `revision_conflict` when the song file could not be read for a moment. They now answer `source_unavailable`, as Get stems does.
- One order is kept at a time. A window that still shows an older one shows the kept one instead of sending its own. If none is kept any more, it was bought, refused or given up meanwhile. Then nothing is sent, and the window says to look in the songs before ordering again.
- Signing out removes the words and keeps the order. Forgetting the order could charge twice.
- When a price or an order fails, the window says what failed. It does not say that nothing was spent, because an earlier order may have been charged.

Two more rules make the price match the words. A song window locks its form while the price loads. In the Lyrics form and in Chat, Create first saves words that are not saved yet, and asks for no price if that fails. Chat also takes the price off whenever the words it would sell change. When the same words were changed here and in another tab, it asks which version to keep before it sells either.

Another browser or device does not know about a kept order, and clearing the site's storage loses it. Ordering there can still charge again.

No ledger or catalog change. The phone app already kept its keys (ADR-0354), already knows `source_unavailable`, and is unchanged.

## Amendment 3 (2027-01-02): Chat's song box

Chat made a random key for each price and held it only in the open page. After a lost reply, a reload, a changed word or the Custom switch dropped that key. The next Send was then a new order for the same song, and it was charged again. Chat also said that the order had not been confirmed when it may have been charged.

- Chat now sends its song through the kept order of amendment 2, with the key `chat.<quote id>`. Chat keeps its own order, apart from the song windows and the Create page.
- While an order is kept, Chat shows it in place of the form, also when its models cannot be loaded. It shows the brief, or the title, lyrics and style of a Custom song.
- Every clear refusal takes the price off. A second press at the same price counts as a repeat, and a refusal of a repeat does not end its order. When the terms of a Custom song changed, Chat still asks for the new price at once, and its form stays locked until that price is there.
- `music_unavailable` with status 503 is a clear refusal. The server gives it before it buys anything.
- A repeated order can name a song that has finished. Chat and the Create page read such a song once more, so that it appears.
- When the progress of an accepted song cannot be read, the form shows no error, and the page reads again. This also holds for the Create page.
- The general Music error says only that Music is unavailable, in all languages. It also appears after an order that was charged, so it makes no statement about orders.

The Create page keeps its own record of an unanswered order, as before. The limits of amendment 2 hold for Chat too: another browser or device does not know about a kept order.

No ledger or catalog change. The phone app is unchanged.

## Amendment 4 (2027-01-02): the phone app

Amendment 2 said that the phone app already kept its keys. It kept them only while the screen of a song tool was open. After a lost reply, Back and a new order made a new key and charged again. Create on the phone kept its order longer, but lost it when the app restarted or the person signed out. Its Discard button dropped an unanswered order without a warning.

- The nine song tools and Create on the phone now follow amendments 2 and 3. The key is made from the quote id (`cover.<quote id>`, `create.<quote id>`). An order is kept by account, tool and song, from just before the request leaves until the server turns it down or an open screen has shown it accepted. If the phone cannot keep it, nothing is sent. If the phone cannot read what it keeps, the screen offers Retry and sells nothing. A damaged record counts as no order, because nothing else could ever end it.
- Create keeps running after its screen closes, until the person signs out or switches account. An answer that comes in that time ends the order, and the song is listed under Your songs.
- The website and the phone use one file to decide whether an answer ends an order (`app/veyrnox/_lib/music/orderAnswers.mjs`).
- The order is in the phone's keychain, as quote id, price, time, provider contract and whether it was sent again. The ordered words are in the app's user documents. Signing out removes the words and keeps the order. Deleting the account removes both.
- While an order is kept, its screen shows the time, the price and the words in place of the form, and offers only the same press again. In the song tools this also holds when the song is in the bin or cannot be loaded. Create shows the order once its own limits have loaded. Start over appears once that press was sent again with no clear answer, and it warns first. It replaces Discard.
- The phone's own AI consent and paywall checks run before a press is sent, so a press they stop changes nothing. The paywall check does not stop a kept order that is sent again: the order may have taken the person's last credits, and the server answers the same key without a second charge. If the first press never arrived, the server's own balance and plan rules decide.
- When the phone counts as offline, Create and the song tools try the connection first. Without one nothing is sent, and the order does not count as sent again, so Start over stays hidden. Create had no such check.
- After a repeated order the phone shows a balance only when the server sends one. Get stems showed the quoted balance, which could be out of date.

Another phone or browser does not know about a kept order. Ordering there can still charge again.

No ledger, catalog or server route changes.

## Amendment 5 (2027-01-02): one key, one order

Amendments 2 to 4 rely on the server: the same press sent again gets the order it already has, and is not charged again. The database now holds the other half of that rule for every debit: a key belongs to one order.

- Creations and Chat keep their own comparison (ADR-0263). For every other debit, also one added later, the model, the price and the inputs must all be the same.
- A key that already has another order is refused with `idempotency_conflict` (409). Nothing is charged, booked or sent, and the price stays valid for a press with a key of its own.
- A song order looks for its own earlier press first, under the account's lock. The same press sent twice, also at the same moment, still returns the first order.
- The free daily song, which is switched off, follows the same rule.

The website and the phone app make each key from a quote id or a random id, so two of their orders never share one. The routes already answer `idempotency_conflict` with 409.

Migration `0799_debit_key_one_order.sql` replaces `private.ledger_debit_for_admission` and `private.music_admit_daily_free_job`, with the same arguments and grants. No price, route or app change.
