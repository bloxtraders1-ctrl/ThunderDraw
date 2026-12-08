# ThunderDraw cash play on Render

Apply this patch over the existing Cash Play project. It includes the restored Wallet popup. Extract the files into the project root with the existing folder structure, commit them, and deploy the updated branch to the current Render service.

## Cash play and demo modes

- Cash play uses the same cash Wallet for Limbo, Mines, Towers, Keno, Blackjack, Coinflip, Item Upgrader, paid Mystery Boxes, and standard Case Battles against bots. Paid packs and cash Case Battles still support Borrow. Coinflip respects the existing `THUNDERDRAW_COINFLIP` setting.
- Existing game demos keep their own balances or free preview controls. New cash Wallets start at zero. Legacy practice credit stays outside the cash ledger.
- Sponsored battles, tips, reward claims, and race or rank qualification are outside this release. Cash game results use the existing game engines with standard odds for all players.

## Existing Render service

Keep the configured cashier, deposit addresses, admin accounts, and persistent disk. Set `THUNDERDRAW_CASH_TREASURY_ID` to the full Account ID of the existing reserve account. The single reserve covers all players. You can copy the ID from Account → Security. A previously configured `THUNDERDRAW_CASH_PLAY_ENABLED=1` still works; the reserve ID also enables cash play when that flag is unset.

Check `/healthz` after deploying. Both `paymentsEnabled` and `cashPlayEnabled` should be `true`. The startup log identifies a missing or invalid reserve setting. A wager whose maximum payout exceeds the reserve is declined before charging the player. Cash for active rounds is reserved until the round finishes. Fund the reserve through the existing cashier with operating funds.

## Deposit bonus

The original standard and VIP deposit offer tiers appear in the Wallet. The cashier's approval credits the deposit and funds the selected bonus from the reserve in the same transaction. The Withdraw tab shows any qualifying wagers left before withdrawal. Existing approved deposits are unaffected.

## Tests

Run `npm test`. The hosted test exercises all cash games, demo isolation, deposit bonus approval, withdrawal requirements, and cash conservation with disposable accounts. It sends no funds.

## Wallet popup and cashier testing

Open the Wallet using the balance button in the header. The Withdraw tab accepts a specific USD amount, shows wagering progress, and reserves only that withdrawal amount. The current limits are $5 for a standard deposit and $15 for a withdrawal.

The configured reserve account can review its own requests when it is also signed in as an administrator with MFA. Other accounts still require a different cashier. Reserve funds already set aside for active games cannot be withdrawn. The tests use disposable balances and synthetic transaction IDs.
