# ThunderDraw: Affiliate reconciliation and pending creator leaderboard edits

## Scope and limitations

This is a partial update, based on the supplied project archive and the previous Phases 1–6, Streamer & Rewards Partial, Admin Amount Limit, Affiliate & Demo Auto and Rain Qualifying patches. No production access or deployment was performed.

- Admin > Users > Manage: configured reserve operator can record an affiliate reconciliation request. It snapshots existing ledger-derived referral/deposit/wager/claimed/earned totals, accepts proposed corrected totals and supporting evidence, calculates the estimated commission using the verified expected house-edge revenue times the existing affiliate rate, and saves an audit record. It rejects stale snapshots, invalid amounts and repeated request IDs. The reported evidence is not independently verified by this patch.
- Requests are review-only. They do not alter verified referral records, player wagers, deposits, public affiliate stats, public standings, commission entitlements or cash balances. Live commission still uses the previous rule. A prospective commission migration requires verified game/version-specific edge data and effective-date/legacy-earnings reconciliation. Do not assume all pack, battle and Originals edges are 1%.
- Admin > Streamers > Cashout and leaderboard review: edit a pending proposal's duration (1–30 days) and up to ten descending prize amounts. Prize pool is the sum of prizes; existing cap and platform split remain in effect. The creator must accept the exact revision from Streamer Dashboard > Referral tools before admin approval. A stale revision cannot be approved. Active and settled campaigns are not editable; existing campaign payout paths are unchanged.
- No CSS, game rules, odds, payment settings, customer records or previous reward/battle code changed by this patch. Earlier streamer funding and live wagering issues outside this scope remain unchanged.

## Installation

Back up the current repository and persistent data. Compare replacement files with the latest deployed versions, especially if you made changes after the supplied Rain patch. In staging, copy the five .cjs source files from this package to the root of the project, together. `affiliate-reconciliation.cjs` is new. The other four files replace their counterparts. The test file is optional for runtime.

Run `node verify-affiliate-review.cjs` and `node --check` on each changed source file. Then verify administrator authentication and reserve-operator-only access, pending proposal edits and creator acceptance from separate staging accounts. Test that old campaigns remain unchanged and that no wallet credit occurs from correction records. Deploy only after staging verification.

## Tests performed

Node syntax checks on all five source files. Focused module tests for integer commission arithmetic, stale and invalid corrections, review-only behavior, duplicate IDs, proposal editing, creator consent, approved contribution, active campaign protection, and server-rendered forms. No live HTTP, SQLite production or browser end-to-end testing was performed. No change to the live commission formula is claimed.
