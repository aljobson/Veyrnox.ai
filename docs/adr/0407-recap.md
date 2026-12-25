# ADR-0407: A recap people can share

Status: Accepted 2026-12-25 (owner asked in chat for the "app wrapped" guide's prompts to be built). Open to administrators only.

## Context

Your wins shows totals. Totals are a report; people share what says something about them. The guide asks for three cards: what a
person did, how they compare, and what their habits say about them.

## Decision

1. **Three cards.** The kind they created most, a personal best, and one of six types. A card with nothing true to say is left out.
2. **No comparison with other people.** "Top 10%" needs a large group to be honest. Until there is one, the second card is the
   person's own best day or longest run of days. A percentile card later needs its own amendment.
3. **Who gets one.** At least 5 finished creations on at least 2 days. Below that, a friendly message with a way to create.
4. **Which period.** The last finished month where the person is; the whole last year during January. A period still running is refused.
5. **What counts** is what Your wins and the Library count (0658): finished, not deleted, no chat, analysis or parts of a longer video.
6. **Saved, not recalculated.** `build_user_recap` (0743) works the figures out on the first open and keeps them in `user_recaps`.
   It works them out again only if something in that period was deleted or finished since, so the number never disagrees with the
   Library. There is no nightly job: it would store a profile of people who never look. Days and hours use the browser's time zone.
7. **Types, first match wins:** Night Owl (30% from 22:00 to 05:00), Early Bird (30% from 05:00 to 09:00), Weekender (half on Saturday
   or Sunday), Regular (active days: 8 or more, 24 or more for a year), All-Rounder (pictures, video and sound), Specialist (everyone else).
8. **Never on a card:** prompts, pictures, titles, model names, credits or money, failed or refunded work, names, photos, places.
9. **The picture** is drawn on its own 1080x1920 canvas in the browser. It is sent nowhere unless the person shares it. Words stay out
   of the top 250 and bottom 350 pixels, which Instagram covers. The system share sheet opens; without one the picture downloads.
10. **Analytics:** opened, card viewed, share tapped, share completed, with the card's name only. No figure, date or type.
11. **Private by default.** The route uses the verified account only. The table has no grants. Rows go with the account, and are in the
    privacy export under `profile.recaps`.
12. **Switch.** The `recap` key of `APP_RUNTIME_FLAGS`: `"owner"` is administrators, `true` is everyone, anything else is off.

Read only over jobs: no ledger row, balance or job is written.

## Before it opens to everyone

- 0743 applied in production and the reconciliation job clean for 24 hours.
- The owner has opened their own recap on a phone and agrees with the numbers.
- Someone who reads each language has checked the words.

## Later

The same recap in the mobile app. A "Share to Instagram Stories" button there, which needs a Meta (Facebook) App ID.
