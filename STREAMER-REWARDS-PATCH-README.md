# ThunderDraw — targeted streamer dashboard and daily reward pack patch

This is a partial Phases 7–10 update, based on the supplied original archive with ThunderDraw_Phases_1-6.zip overlaid. It is NOT a full hosted streamer-funding migration.

Replace these three files together (back up existing source and persistent SQLite database first):
- replay.cjs
- cash-ledger.cjs
- streamer-page.cjs

The other two .cjs files in this archive are standalone test scripts; they do not need to be deployed. No account data or database is included.

Changes:
- The hosted streamer dashboard displays actual cash ledger funds, the existing separate streamer balance, and configured daily fill amount, using existing dashboard panel styles. It accurately indicates that hosted streamer funding remains unavailable.
- Hosted daily free reward packs use settled qualifying cash wager totals, existing rank eligibility, existing free-pack drop weights, regular/VIP pack count, existing reserve and reward turnover rules, and a persistent 24-hour per-rank cooldown. A new additive SQLite table records claims and prevents repeated payouts. Existing legacy cooldowns are honored. Latest receipts are visible to the Rewards page and fairness endpoint.
- Session start/end were tested through authenticated hosted HTTP calls. The supplied source already allows same-origin form posts and correctly stores sessions. No session code or security policy was changed because the reported production failure could not be reproduced. A live browser console/network capture and live session state are needed to identify the actual cause.

Still outstanding: hosted streamer daily fill. The legacy per-claim wallet uses credit lots with turnover, withdrawal percentages and caps; hosted games debit an independent SQLite cash ledger. Enabling the old daily action would create a non-spendable or incorrectly withdrawable balance. A proper migration needs separate, reserve-backed claim balances, funding-aware stake and payout routing, and safe withdrawal reconciliation. The restriction is unchanged in this patch. Do not treat this as a completed streamer funding fix.

Validation (Node 22.16, isolated temporary data):
- node --check replay.cjs / cash-ledger.cjs / streamer-page.cjs
- node verify-streamer-daily.cjs
- node verify-streamer-daily-http.cjs
- node verify-cash-rewards.cjs
- node verify-battle-escrow.cjs

All passed. No live deployment or browser visual testing was performed. A real daily pack claim requires the configured reserve to cover the maximum possible payout. Test in staging with a regular account, a VIP account, a streamer and a locked account before production deployment. If the live project has additional edits after Phases 1–6, merge these narrow changes instead of blindly replacing the files. No configuration settings, cash gameplay routes, deposit or withdrawal logic, game odds, CSS, or prior battle patches were changed.
