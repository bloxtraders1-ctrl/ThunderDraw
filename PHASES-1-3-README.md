# ThunderDraw phases 1–3 — replacement files

This patch was prepared against the uploaded ThunderDraw-Merge-20261209-015749.rar. The archived replay.cjs matched the previously supplied updated replay.cjs byte-for-byte. It contains complete files, not snippets. No production data, credentials, deployment settings, or original runtime files are included.

## Apply as one set

Back up the current Git revision and Render persistent storage (including the SQLite database using a consistent SQLite backup and the existing account data). In a staging copy of the same project revision, copy the following files to the matching paths:

- accounts.cjs
- admin-page.cjs
- cash-ledger.cjs
- cash-rewards.cjs (new)
- replay.cjs
- vip.cjs
- vip-page.cjs
- product/vip.js

Do not replace the existing data directory, database, credentials or any other files. The ledger opens two additional tables with CREATE TABLE IF NOT EXISTS. Existing tables and their data are retained. No environment variables are changed.

## Intended behavior

- Affiliate/streamer dashboards use qualifying settled cash wager receipts and approved cash deposit totals. Newly bound referrals now store the binding timestamp; dashboard totals and campaign events are calculated from receipts, not incremented a second time. Older profiles with no binding date use the earliest existing referral event if available, otherwise account creation time; the latter can include activity before a late binding. Verify ambiguous historical attribution before authorizing commission claims. Existing commission rates and claim/payout routes are not changed; the original affiliate claim route still uses the legacy wallet.
- Rewards/VIP rank progress uses lifetime settled cash receipts (not demo play or administrative lifetime total offsets). Existing legacy claimed-level markers are preserved. Level bonuses and eligible current UTC-month VIP milestones credit the cash ledger with the existing 5x reward turnover requirement; reward state, reserve debit and player credit are atomic and uniquely journaled. For VIP backfill, verified role audit dates determine eligibility; without a role history, counting begins at first observed VIP membership. Older completed months are not automatically backfilled. Manual off-ledger payments cannot be verified from the archive and should be reconciled before deploying.
- VIP members can select an existing bounty tier. A server-side 30-day lock cannot be bypassed by changing the client, and it remains in force after early completion. Only qualifying settlements during the selected window count; payouts are atomic and idempotent. Pending payouts due to an insufficient reserve are retried on subsequent cash settlements or Rewards/VIP visits; an expired earned bounty is retained even if a fresh target is selected. Existing legacy assigned bounties retain their recorded progress/credit marker and existing expiry (capped at 30 days from their recorded start). New selections use exactly 30 days. No bounty amount, VIP deposit threshold, reward schedule, game contribution rate or odds is changed.
- This patch does not implement the separate battle start, creator display, entry deduction or balance-animation changes. It also does not enable previously unavailable hosted daily-pack claims or VIP lossback claims; those are separate flows. Cash game settlement is observed for reward reconciliation, not changed. Existing deposit and withdrawal rules, cash play flags and styling are unchanged.

## Local validation

The included verify-cash-rewards.cjs is an optional test file: place it in the staging project root and run `node verify-cash-rewards.cjs`. It creates and removes its own temporary SQLite database, never touching the configured production ledger. All eight source files passed `node --check`. The focused test and the original `node verify-cash-activity-view.cjs` both passed. The focused test covers referral cutoff filtering, receipts, level credit, VIP eligibility, month rollover, selection/lock rendering, request replay, restart, reward turnover, insufficient reserve, pending credit, and expiry.

The original `verify-cash.cjs` fails at line 181 even on the unmodified source because its expected game response omits qualifyingWagerCents; the patched copy has the same failure. Existing VIP tests expecting calendar-month resets must be updated for the new rolling bounty requirement. The complete hosted server/browser suite, real production account migration and load/performance testing were not performed. Do not consider this production-verified. Check sample affiliate histories, existing claim markers and sufficient reward reserve in staging before deploying; historical reconciliation can result in newly earned real-money reward credits. Roll back code via Git if necessary; do not delete or restore a live ledger without carefully reconciling any new credits and transactions.
