# ThunderDraw cash wallet on Render

Apply this patch over the races, wallet and Google update. It adds the existing deposit and withdrawal workflow to a separate cash ledger. Cash gameplay and creator cashouts are outside this update.

## Configure the existing service

- Keep the same persistent data directory so accounts and battle saves remain available. Set `THUNDERDRAW_DATA_DIR` to that directory on the mounted Render disk.
- Keep your existing `DEPOSIT_*_ADDRESS` values. At least one valid receiving address is required. Each displayed method uses its own asset and network key.
- Set `THUNDERDRAW_ADMIN_IDS` to the existing administrator account IDs, separated by commas. Enable an authenticator on at least one assigned account before enabling the cashier.
- Set `THUNDERDRAW_CASHIER_ENABLED=1` and deploy this patch. Leave the previous environment key named `ENABLE_REAL_MONEY` out of this setup. The separate cash ledger defaults to `cash.sqlite` in the configured data directory. If you already use the self-custody operator ledger, set `THUNDERDRAW_CASH_LEDGER` to its existing absolute path on that same disk.
- Open `/healthz` after deploying. An enabled cashier shows `paymentsEnabled: true` with `cashPlayEnabled: false`. If the cashier settings are incomplete, the site starts with payments closed and Render logs report each missing prerequisite.

Render preserves only files written under the disk mount. See [Render Persistent Disks](https://render.com/docs/disks).

## Existing workflow

A player selects the receiving method in Wallet, sends the crypto, and submits the USD amount and transaction ID. The request stays pending until a cashier checks the transfer and matches it to that customer. Cashiers review and make one-click deposit decisions in **Admin → Cashier**. A transaction ID is public, so match the payer to the request as part of the existing external review. The ledger prevents the same transfer from crediting twice.

For a withdrawal, the player selects the network and enters their address. A request reserves the entire displayed available cash balance. Existing transaction security settings still apply to the account. After sending the payout from your wallet, add its transaction ID in the cashier panel and mark it sent. Coordinate ownership of pending payouts before broadcasting from an external wallet. Reject a withdrawal only if it has never been sent. Rejection releases the reservation.

The cash wallet starts at zero. Old practice balances, legacy claims, and game rewards remain outside it. Run tests in a disposable checkout and data directory. The HTTP tests use fixture accounts and transaction IDs and send no funds.
