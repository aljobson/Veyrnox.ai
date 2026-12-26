# ADR-0408: The Remake Challenge, run on Instagram

Status: Proposed 2026-12-25 (owner asked in chat for a Veyrnox version of a competitor's view challenge, on Instagram instead of Discord). Closed until the owner sets it.

## Context

The reference challenge asks people to remake a video, post it, and claim credits at view milestones through a Discord moderator.
We have no Discord. Our matching feature is the template swap (ADR-0351), which puts a person's own photo into a template's clip.

## Decision

1. **One public page**, `/challenge/remake`: the rewards, three steps, the live swap scenes with their prices, and the rules.
2. **Instagram is the whole entry desk.** People post a public Reel with our tag and hashtag, then claim by direct message with the
   Reel link, an insights screenshot, their account email and the name of the file they downloaded. No form, table or upload is added.
3. **One setting opens it.** `remakeChallenge` in `APP_RUNTIME_FLAGS`: `{"handle":"…","starts":"YYYY-MM-DD","ends":"YYYY-MM-DD"}`, in UTC,
   both days included. Missing or invalid means a 404 and no link, sitemap entry or help-assistant entry. An account of the sibling company is refused.
4. **Four phases by the clock:** before it opens, open, claiming (14 days after it closes), over. Nobody has to deploy to close it.
5. **Rewards** by views: 10,000 is 400 credits, 50,000 is 1,000, 250,000 is 3,000 and 1,000,000 is 8,000. A Reel earns its highest step once.
   One person can claim for up to 3 Reels, so one person can earn at most 24,000 credits. There is no limit on the number of people.
6. **Credits are added by a person** with the existing administrator grant (ADR-0086), which writes the ledger through `ledger_grant`.
   The reason is `Remake Challenge: <Reel link>`. The page moves no money. They are ordinary Pack Credits.
7. **Templates, not other people's videos.** The reference tells people to remake any popular video. Ours starts from templates, so an
   entry does not depend on someone else's copyright. People may only put themselves in a scene. The Acceptable Use rules forbid making
   a real person appear to do what they did not, so rewarding a friend's face would invite entries we would have to refuse.
8. **Disclosure.** The suggested caption carries `#ad` because a post made for a reward has to say so. The rules carry Instagram's
   required release and the statement that Instagram has no part in it.
9. **English only** for now. The rules are terms people rely on, so a translation needs a reader of that language first.

## Before it opens

- The owner chooses the Instagram account and dates and agrees the rewards and rules.
- Manual credit grants are on (`adminCreditGrants`, ADR-0086 amendment 1) and one real grant has been checked, or claims cannot be honoured.
- The `templateSwap` switch is on (it is today). Without it the page has no scenes to pick.
- 0746 is applied. It lets page analytics count the page by name; without it the page still works and counts as "other".

## Later

An entry form tied to the account, and reading views from Instagram directly, if claims become too many to check by hand.
