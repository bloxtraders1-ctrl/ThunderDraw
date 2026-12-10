# ThunderDraw — battle fixes (Phases 4–6)

## Install

This is a source-only update, based on the previously supplied Phases 1–3 update. If you have not yet installed Phases 1–3, install the cumulative Phases 1–6 package instead. Stop the service and make a consistent backup of your persistent data directory before replacing the four production files below. Do not copy over or reset your live SQLite database, local-battles.json, account directory, secrets, or Render environment settings.

Replace together:
- replay.cjs
- cash-ledger.cjs
- local-battles.cjs
- product/app.js

Optional test files: verify-battle-escrow.cjs, verify-battle-http.cjs (copy into the project root). The tests create and remove isolated temporary fixtures and do not use production balances. Run with Node 22.16+ / your current Render Node runtime. The HTTP test needs the original project assets and files; run only in a development/staging copy.

## Changes

- Hosted paid rooms reserve the creator's available entry cost when created; guests reserve their costs on joining. Leaving/cancellation returns an unconsumed reservation. Settlement consumes the reservation without another charge. New cash creates use the existing client request ID to deduplicate retries. Recreations now include their own request ID. Chat-suggested cash rooms are also reserved at creation. Existing paid rooms from before the migration retain their previous unreserved-entry behavior until they close, unless a new guest joins and reserves their own entry.
- Free rooms automatically start when every required seat is occupied. The last join attempts to start the room, and a periodic recovery pass retries full free rooms after transient failures or service restart. Existing deposit requirements, account restrictions, maintenance checks and treasury solvency checks remain in force. Free rooms have no cash entry charge.
- Room and lobby creator labels come from the account's public display name, respecting existing privacy settings.
- Hosted cash-battle winnings are placed in durable payout escrow on settlement, rather than immediately increasing available player cash. A server-side deadline is based on the existing normal/fast/turbo animation timings, plus a small buffer; the server releases due payouts exactly once. A browser finishing its animation refreshes the available balance. A slow client or late spectator can be out of sync with the shared server deadline; funds do not depend on a client callback. Reduced-motion users can see results before the shared release deadline. Old non-hosted wallet-based games retain their prior timing. Existing reward credits remain independent of battle winnings.
- The SQLite schema adds two tables, cash_battle_entries and cash_battle_payouts. Existing balance and withdrawal columns are not repurposed. Startup/periodic reconciliation refunds orphaned entries and recovers a committed settlement when the separate room JSON has not been saved yet. This uses the project's existing single-service persistent storage model. Do not run multiple instances against different room JSON files and the same ledger. Do not roll back to an older server while reservations or scheduled payouts are outstanding; settle/refund them using the updated service first.

## Verification

Passed: syntax checks for the four production files; isolated ledger/room tests (reservation, refund, retries, payout schedule, restart, free rooms, creator name, old paid room); isolated hosted HTTP test (paid creation/retry, join/leave/cancellation, creator names, full free-room auto-start, delayed payout, duplicate-start protection); Phases 1–3 cash reward and activity projection tests.

Not run: production deployment, live-player funds, or real browser animation E2E. Two older general checks still fail as they did before this patch: verify-cash.cjs expects a legacy response without qualifyingWagerCents; verify-thunderdraw.cjs expects a 404 where the existing maintenance configuration returns 503. Older HTTP test fixtures that create cash battles without a requestId need to supply one, as the existing creation UI already does.

Keep the existing environment configuration. No CSS, game odds, RTP, cash-play enablement, payment settings, or unrelated feature files were modified. Verify the four changed files together in staging before deploying, especially balance conservation and cancellation. Monitor the server logs for any battle recovery errors.
