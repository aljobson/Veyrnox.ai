# Veyrnox.ai

A credit-metered AI generation platform: users spend credits to generate images, video, and voice.

To find what a part of the code is and what moves when it changes, start at [docs/map/AGENTS.md](docs/map/AGENTS.md).

## Language

### Credits and buying

**Credit**:
The unit a user spends on a generation. Every model's price is a whole number of credits.
_Avoid_: Token, coin, point

**Credit Pack**:
A fixed number of credits sold for a fixed price in a single one-off purchase.
_Avoid_: Bundle, plan, package

**Pack Credits**:
Credits a user received from a Top-up. They never expire.
_Avoid_: Purchased credits (ambiguous once Subscriptions exist), paid credits

**Free Credits**:
Credits granted once at sign-up at no charge. They expire 90 days after grant and are spent after Subscription Credits (if any) and before Pack Credits.
_Avoid_: Bonus credits, trial credits

**Top-up**:
A user buying a Credit Pack. The only way to buy credits today.
_Avoid_: Recharge, refill, purchase (when meaning this specifically)

**Supply Consent**:
A buyer's recorded acknowledgement, given before a Top-up, that credits arrive immediately and their right to cancel ends once they generate.
_Avoid_: Waiver, terms acceptance

**Auto-refill**:
Automatically buying a Credit Pack when a user's balance falls below a threshold. Not offered.
_Avoid_: Auto top-up, recurring top-up

**Subscription**:
A recurring plan that grants a monthly allotment of credits. Accepted (ADR-0064: Starter $19/270cr, Plus $59/1200cr, Ultra $129/3000cr). The ledger side is built (0183–0187) and so are the Stripe checkout, return, cancel and webhook routes; they sit behind `SUBSCRIPTIONS_ENABLED`, which is off, so nothing is on sale yet. Non-rollover: unspent Subscription Credits expire at cycle end and are spent before Free Credits (soonest-expiring-first). A Credit Pack always costs more per credit than the best-value Subscription.
_Avoid_: Tier, membership

**Sales Channel**:
Where a Top-up is bought. Today the `sales_channel` CHECK constraint (`supabase/0041`) allows **web** only; iOS App Store and Google Play are planned, each with its own Merchant of Record and its own Credit Pack prices. Each channel has its own Merchant of Record and its own Credit Pack prices.
_Avoid_: Platform, store (when meaning the channel)

**Merchant of Record**:
The company that legally sells to the user in a Sales Channel and collects and remits sales tax. Stripe Managed Payments on web (ADR-0031, amended 2026-09-23).
_Avoid_: Payment processor, billing provider (when meaning the legal seller)

### Reversals

**Top-up Refund**:
A Top-up's money being returned, in full or in part, by Veyrnox or by the Merchant of Record. Takes back a matching share of that Top-up's Pack Credits, never below a zero balance. Veyrnox grants one within 14 days only if nothing was generated since that Top-up.
_Avoid_: Refund (on its own), money-back

**Credit Refund**:
Returning the credits spent on a generation that failed or was rejected. No money moves.
_Avoid_: Refund (on its own), reversal

**Chargeback**:
A card dispute against a Top-up, either reported by the Merchant of Record or inferred from a Top-up Refund that arrives after credits were spent since that Top-up. Freezes the account.
_Avoid_: Dispute (when meaning the reversal itself)

**Operator**:
A named Veyrnox staff member acting on a user's account, such as unfreezing it. Every Operator action records who acted and why.
_Avoid_: Admin (when meaning the person), support

**Frozen**:
An account state, entered on a Chargeback and left only when an operator unfreezes it, that blocks generating, buying and publishing or sharing Music; a Frozen account over content also has its shared Music hidden. Sign-in, the library, downloads, and account deletion still work.
_Avoid_: Suspended, banned, locked

### Chat

**Chat Thread**:
A conversation a user has with one text model, with its own optional instructions. It belongs to one user and is reachable only through that user's verified id. Deleting one hides it at once.
_Avoid_: Session, conversation (in code), room

**Chat Reply**:
One answer to one user message. It is a job priced as a whole number of Credits from the model's catalog row ("Credits per reply"), debited before the model runs and refunded if it fails. A reply that was delivered is charged, whether or not it could be stored in the chat. Never priced per token or per word.
_Avoid_: Generation (that word means media), completion, token cost

**Reply Cap**:
The limits that make a flat Chat Reply price safe: replies stop at 1,024 tokens and at most 24,000 characters of history are sent. A catalog row's `provider_cost_per_unit` is the worst case at these caps.
_Avoid_: Max tokens (as a user-facing term)

### Social Cinema viewing

**Free Episodes**:
The opening episodes of a series that anyone can watch without paying. Shorts and trailers are always free.
_Avoid_: Preview, trial episodes, teaser

**Episode Unlock**:
A viewer spending credits once to watch a locked episode or film on that account for good.
_Avoid_: Purchase, rental, coin unlock

**Cinema Pass**:
A recurring plan that lets a viewer watch all published Cinema content while it is active. It grants no credits and is not a Subscription.
_Avoid_: VIP, membership, tier, unlimited plan

**Pass Play**:
A record of a Cinema Pass holder watching some of a title. It counts toward that Pass's monthly viewing ceiling.
_Avoid_: View, stream, session

**Free Play**:
A record of an account watching some of a free title. It counts toward that account's monthly ceiling on free viewing.
_Avoid_: View, stream, free view

**Unlock Reversal**:
Returning the credits of an Episode Unlock because the content was taken down. No money moves.
_Avoid_: Refund (on its own), chargeback

**Content Warning**:
An admin's recorded notice to a user that a generation breached the Acceptable Use Policy, with nothing removed. The first tier of violation handling.
_Avoid_: Strike (on its own), flag, report

**Takedown**:
An admin removing a generation's assets for an Acceptable Use breach, recorded against the job. The third Takedown on an account Freezes it.
_Avoid_: Delete, moderation action, ban

**Rights Attestation**:
A user's recorded statement, made when sending an upload, that they own it or have the consent of everyone identifiable in it. Kept per job and once per account with the wording version.
_Avoid_: Consent form, waiver, terms acceptance

### Social Cinema publishing

**Title**:
A film, short, trailer or series as one publishable whole. Seasons and episodes belong to their title and follow its state.
_Avoid_: Project, content item, root

**Rights Declaration**:
A creator's recorded, versioned statement, given when submitting a title for review, that they hold the rights to everything in it and have declared its AI use truthfully. Per title; distinct from the account-level Rights Attestation given on a generation upload.
_Avoid_: Terms acceptance, licence, waiver, attestation (that is the upload one)

**Submission**:
A creator asking for a title to be reviewed for publication. It waits until a Cinema administrator decides.
_Avoid_: Publish request, application (that is for creators)

**Publication**:
A title becoming visible in Social Cinema after an administrator approves its Submission.
_Avoid_: Release, go-live, launch

**Withdrawal**:
A creator taking a title back, out of review or out of Social Cinema. A published title's Episode Unlocks are reversed.
_Avoid_: Unpublish, delete, retract

**Suspension**:
An administrator taking a published title out of Social Cinema. It stays out, its creator cannot edit or resubmit it, and its Episode Unlocks are reversed.
_Avoid_: Ban, removal, strike, takedown (that is for a generation)

**Category**:
One of a fixed list of genres (romance, drama, thriller, comedy, horror, sci-fi, fantasy, action, mystery, documentary, animation, kids) a creator attaches to a title, one or two per title. Viewers browse the catalogue by Category; a title needs at least one before review.
_Avoid_: Genre (in code), tag, track (that is a contest)
