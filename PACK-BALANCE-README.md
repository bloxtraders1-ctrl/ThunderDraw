ThunderDraw — Pack balance refresh at reveal

Baseline: original project plus Phases 1–6, Streamer & Rewards partial patch and Admin Amount Limit Update. This patch only replaces:
  pack-opening.cjs
  product/pack-opening.js

Copy both files into the existing project, preserving the product/ path. Do not replace replay.cjs, the ledger, database, or other assets. No migration is needed. The server settles cash pack openings atomically as before; the UI publishes the receipt balance when the existing spin/reveal callback runs and requests a fresh wallet snapshot. If the animation fails after settlement, a finally callback flushes the pending balance. Preview openings do not update cash balance. No additional payout is issued.

Validation: node --check pack-opening.cjs; node --check product/pack-opening.js; node verify-pack-balance.cjs . (when the test and replacement files are copied into the project root). The test uses mocked browser events and actual saved opening chunk adaptation; it is not a live browser or production test.

Deploy both files together and hard-refresh the browser. Verify with a normal opening, a second opening, and an eligible reward pack in staging. A reveal must display the returned net wallet balance without requiring another opening. The displayed net opening balance is applied at reveal rather than before the reel; the ledger timing has not changed. Concurrent unrelated wallet events can still update the display while the animation runs.
