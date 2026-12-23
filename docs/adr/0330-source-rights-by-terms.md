# ADR-0330 — Source-rights statement is accepted through the Terms, not a checkbox

Status: accepted (owner, 2026-11-07).
Date: 2026-11-07.

## Context

Attaching a file to a generation asked for a per-generation tick: "I own this
file, or I have the permission of everyone identifiable in it…". The owner
judged it added friction and screen space without value, since the person has
already accepted the Terms of Service. The PR gate noted that the gateway
still records an explicit confirmation on the job (0096, 0146).

## Decision

1. The checkbox is removed on web and mobile. Attaching a file is the
   confirmation; clients send `consent: true` whenever a source is attached.
2. The statement now lives in Terms section 4 and the Acceptable Use Policy
   ("You must have the rights to what you upload"), which say plainly that
   attaching a file confirms it and that the confirmation is recorded against
   the generation and the account.
3. `RIGHTS_ATTESTATION_VERSION` becomes `terms-2026-11-07`, so the record
   shows these were made under the Terms-based wording, and users re-attest
   under it on their next upload. Earlier rows keep `aup-2026-09-26`.
4. The separate AI-sharing consent (ADR-0128) and the Publish and Cinema
   creator rights declarations are unchanged.

## Consequences

- A job's recorded consent now means "attached a file under these Terms", not
  "ticked a box". Auditors should read `rights_attestation_version` accordingly.
- Non-English legal text is machine-written and needs native and counsel review.
- If an explicit acknowledgement is wanted later, reintroduce it once (first
  upload) rather than per generation, under a new version.

## Amendment 1 (2026-12-23): parody, satire and fiction

The owner asked for an exception so art and news parody can depict public
figures, provided nothing is nude or sexual.

1. The Acceptable Use Policy now lets a text prompt depict an adult public
   figure without consent in parody, satire, commentary or fictional art. The
   conditions are on the page: obvious and labelled as parody; no nudity or
   sexual content; not passed off as real news or misleading about an election;
   no advertising or implied endorsement; no unlicensed upload and no imitated
   voice. Private individuals and under-18s are not covered.
   The Cinema Content Policy still applies to AI Social Streaming submissions.
2. The consent rule for uploaded files stands and Terms section 4 is unchanged.
   The policy sentence now says it is about uploaded files.
3. `RIGHTS_ATTESTATION_VERSION` becomes `aup-2026-12-23`, because the wording
   at `/legal/aup` changed. Users re-attest on their next upload.
4. No filter changes. Provider moderation still applies, and the short video
   writer and video agent still refuse real, named people. The writer may accept
   labelled fiction once its own switch is on (ADR-0029, public figures amendment).

The translations are machine-written. English and translations need counsel
review.
