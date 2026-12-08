# ThunderDraw cash play on Render

Apply this patch over the existing Cash Play project. It includes the restored Wallet popup. Extract the files into the project root with the existing folder structure, commit them, and deploy the updated branch to the current Render service.

## Cash play and demo modes

- Cash play uses the same cash Wallet for Limbo, Mines, Towers, Keno, Blackjack, Coinflip, Item Upgrader, paid Mystery Boxes, and standard Case Battles against bots. Paid packs and cash Case Battles still support Borrow. Coinflip respects the existing `THUNDERDRAW_COINFLIP` setting.
- Existing game demos keep their own balances or free preview controls. New cash Wallets start at zero. Legacy practice credit stays outside the cash ledger.
- Sponsored battles, other reward claims, and race or rank qualification are outside this release. Cash game results use the existing game engines with standard odds for all players.

## Existing Render service

Keep the existing cashier configuration, data directory, and disk. `THUNDERDRAW_CASH_TREASURY_ID` now identifies the administrator who manages the reserve. Keep the existing full Account ID. That login is also a regular player and can place cash wagers and use deposit bonuses. Every new account starts with a zero cash balance and can play once it has approved funds.

After deployment, sign in as the configured operator with MFA, open **Admin → Cashier → Game reserve**, and use **Fund game reserve** to move the amount you choose from your approved operator cash. Keep what you want to play with in your Wallet. Existing balances stay where they are until you make this transfer. The same panel can return uncommitted funds to the operator Wallet. Reserve movements and wager settlements are recorded on the existing disk.

Check `/healthz` for `paymentsEnabled: true` and `cashPlayEnabled: true`. Each wager must fit what the reserve can pay. Existing games with funds already held continue using the reserve recorded when those games started.

## Deposit bonus

The original standard and VIP deposit offer tiers appear in the Wallet. The cashier's approval credits the deposit and funds the selected bonus from the reserve in the same transaction. The Withdraw tab shows any qualifying wagers left before withdrawal. Existing approved deposits are unaffected.

## Tests

Run `npm test`. The hosted test exercises all cash games, demo isolation, deposit bonus approval, withdrawal requirements, and cash conservation with disposable accounts. It sends no funds.

## Wallet popup and cashier testing

Open the Wallet using the balance button in the header. The Withdraw tab accepts a specific USD amount, shows wagering progress, and reserves only that withdrawal amount. The current limits are $5 for a standard deposit and $15 for a withdrawal. A player must have at least one approved or confirmed deposit to request a withdrawal.

The configured reserve operator can review their own requests when it is also signed in as an administrator with MFA. Other accounts still require a different cashier. Reserve funds already set aside for active games cannot be withdrawn. The tests use disposable balances and synthetic transaction IDs.

## December VIP offer and promo codes

The VIP deposit threshold is $750 through 15 December 2026 UTC and returns to $1,500 at 00:00 UTC on 16 December. Existing VIP memberships stay active. The wager bounty ladder also includes a $250 bounty for $50,000 of qualifying wagers and a $500 bounty for $100,000.

Open **Admin → Promo codes** to create a code. Enter its cash reward per player, optionally cap total claims, and choose whether an approved deposit within the past seven days is required. Players enter the code under **Wallet → Deposit → Promo Codes**, below Deposit with bonus. A code is redeemable once per account. Claims are funded from the game reserve and carry the site's 5× reward wagering rule.

## Domain cutover

Add `thunderdraw.bet` to the existing Render service under **Settings → Custom Domains**. Configure the DNS records shown by Render. A common setup is `A @ → 216.24.57.1` and `CNAME www → thunderdraw.onrender.com`, or use the apex CNAME flattening instructions if your DNS provider supports them.

Verify the domain in Render and wait for its TLS certificate. If Google sign-in is configured, add `https://thunderdraw.bet/auth/google/callback` as an authorized redirect URI on the existing Google OAuth web client. Then set `THUNDERDRAW_PUBLIC_ORIGIN=https://thunderdraw.bet` on the existing Render service. Keep its persistent disk in place. Check `https://thunderdraw.bet/healthz`, the homepage, and the sign-in flow after the deploy.

Cash tips are available in **Wallet → Tipping**. A received tip adds 5× its amount in qualifying wagering, the same multiplier as promo rewards. The sender must have cleared their outstanding wagering requirements. Standard deposits keep the $5 minimum.

## Clear pre-launch player histories

The first hosted startup records a launch cutoff on the persistent data disk if there is no existing cutoff. The lobby, pack opening proof feed, and player history views show activity from the cutoff onward. Later restarts reuse the same cutoff. Hosted battle and live-drop feeds exclude archived replay data. For a local replay, set `THUNDERDRAW_RESET_LAUNCH_HISTORY=1` when you want to set that cutoff.

The cutoff leaves payment history, cash balances, unsettled games, wagering progress, and stored settlement records intact. Account owners can still open their earlier completed battle links directly.
