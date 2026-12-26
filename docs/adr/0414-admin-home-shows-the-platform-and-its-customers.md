# ADR-0414 — The admin home shows the platform and its customers

Status: accepted; the charts and the customer list work once migration 0755 is applied.
Date: 2026-12-26.

## Context

The admin home opened with a sign-in panel and a list of links. Its only figures were the last 24 hours, below both. There was no trend,
no comparison and no list of customers: an administrator had to know an email address to open an account. "Credits debited" summed every
negative ledger row, so credits that expired or were taken back counted as use.

## Decision

1. **The home leads with the figures.** What needs attention, six headline figures with the change on the window before, then daily charts
   for 7, 30 or 90 days, then the last 24 hours, then every section grouped by the job it does. The sign-in panel moves to the end and
   keeps one place in the page.
2. **`admin_platform_overview`** (permission `payments`) returns it in one read: whole UTC days, today included. The earlier window ends
   at the same time of day, so a part-finished today is compared with a part day. A queue the role cannot open is null, not zero.
3. **`admin_customers_list`** (permission `users.read`) lists open accounts, newest first, 25 at a time, with a cursor on
   `(created_at, id)`. It returns email, joining date, last creation, creations, balance, and whether the account paid, is frozen or has
   confirmed its email. Deleted accounts are left out. Those three roles could already look any of this up one account at a time.
4. **Credits used means `debit:` rows only**, in the new figures and in `ops_metrics_24h`. Credits returned means `refund:` rows.
5. **Paid means money arrived**: a credited pack, or a subscription with a paid invoice or a store purchase. An abandoned checkout is
   counted as an unfinished checkout, never as a customer or as revenue.
6. **Charts are plain SVG**, with no new dependency. Four chart colours are their own tokens, because the text colours are too bright to
   tell apart as filled shapes. Every chart has a table with the same values and can be read with the arrow keys.

## Consequences

- Both functions only read. No ledger, balance or job row is written, and both refuse a frozen or deleted administrator.
- Until 0755 is applied, the overview and the list answer 503. The page says so and still shows the last 24 hours.
- Staff and test accounts are counted; the page says that too. Nothing in the data marks them today.
- `scripts/test-admin-platform-overview.mjs` runs in CI against the full migration replay.
