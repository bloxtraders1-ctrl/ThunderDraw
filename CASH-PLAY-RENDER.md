# Enable cash play on the existing Render service

This update adds real-money Limbo and paid Mystery Box openings, including Borrow. Stakes and payouts use the cash Wallet. The deposit and withdrawal forms and manual cashier approvals work as before. Demo modes stay inside their respective games. Other games, Case Battles, and rewards do not accept cash stakes in this update. The new cash wagers do not contribute to race, rank, or reward progression yet.

1. Extract this ZIP into the current ThunderDraw project root, over the Cash Wallet and Game Demos update. Commit and push the files to the branch connected to the existing Render service.
2. Use a dedicated ThunderDraw account as the game reserve. Fund it with operator funds through the existing cashier and copy its full 64-character Account ID from **Account → Security**. The public cashier settings, payment addresses, and disk path stay as configured.
3. In the existing service under **Environment**, set the reserve variable below and deploy the updated commit. An existing `THUNDERDRAW_CASH_PLAY_ENABLED=1` works, and you can leave that variable unset. Keep the mounted disk and its current data directory.

| Variable | Value |
| --- | --- |
| `THUNDERDRAW_CASH_TREASURY_ID` | The reserve account's full Account ID |

4. Once the deploy is live, open `/healthz`. Both `paymentsEnabled` and `cashPlayEnabled` should be `true`. An empty reserve leaves cash mode available. Individual bets that the reserve cannot cover are declined before charging the player. An approved reserve deposit becomes available immediately. If the cashier or reserve account is missing, the Render startup log identifies the issue.

The reserve account cannot wager or request a withdrawal while cash play is active. A stake that exceeds the available reserve's ability to cover its maximum payout is rejected before the draw and before a debit. If you need to pause cash games, set `THUNDERDRAW_CASH_PLAY_ENABLED=0` and deploy. The cashier can continue processing deposits and withdrawals.

`npm test` exercises the Render-style HTTP routes and cash ledger with disposable accounts and balances. It sends no funds.
