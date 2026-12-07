ThunderDraw local preview
Double-click START.cmd on Windows with Node.js 20+ installed. Keep the window open.
The launcher opens the ThunderDraw homepage at the address printed in the console. If port 50444
is in use, it opens ThunderDraw on a free port.

Case Battles > Create Battle > Add pack > Create opens the local battle room.
Call bots individually or fill every open seat at once. The opening begins
automatically when all seats are filled. A signed-in host pays the entry when
the battle starts, and their share of any winnings goes to their site balance.
Guest battles are free previews. Turn on Crazy in Extra options for
any battle mode. Lower totals win in Normal and Terminal. Crazy Jackpot weighs
each seat or team by the inverse of its scoring total, with a one-cent floor.
Select a pack icon in the battle room to see its drops. The same celebration
sound plays when a Mythic or Golden drop lands and when a winner is revealed.
Jackpot draws a random ticket using the displayed odds. A player or team
with lower odds can still win. Gadget Geek's RTX 4090 chance is now 1% and
the pack costs $140.54, giving it an expected drop value of about $123.67.
Pack openings charge the listed price and credit the drop value directly to the signed-in wallet.
Preview openings leave balances and pack history intact.
Rewards tracks lifetime paid wagers from cases, battles, Upgrader, Coinflip,
Limbo, Blackjack, Mines, Keno, and Towers.
The lifetime wagering threshold is $1,000 multiplied by the level squared,
from $1,000 at Level 1 to $10 million at Level 100.
Level-up bonuses increase evenly from $2.00 to $600.00 and are credited on
level-up. Existing earned bonuses can also be collected from Rewards.
Each unlocked level has one free pack every 24 hours, from Rock Bottom at
Level 1 to Gaming Mania at Level 100. Reward packs use the same opening reel
and catalog drop odds as paid packs. Accounts created after Rewards launched
can open three Level 1 packs together once, with no wagering requirement.
Free pack drops credit the wallet without counting as wagers; existing reward wagering requirements still apply.
Rewards shows all 100 levels in one ladder with a countdown on each daily
pack that is waiting to reset.

Streamer Dashboard
In Admin > Users, assign the Streamer role. Set that account’s daily claim,
withdrawal limits, leaderboard terms and commission under Admin > Streamers.
Streamers can start a session, record a stream URL, and use Referral tools to
manage their invite link and generate a read-only leaderboard key. Copy the
key when it is issued and send it in the Authorization: Bearer header.
Leaderboards reserve the streamer contribution on approval. After the board
ends, credit results under Admin > Streamers.

Admin > Deposit addresses changes which addresses the wallet displays.
The network is validated and past claims keep their recorded addresses.
Item Upgrader uses the signed-in account's balance.
The Upgrader catalog lists items from $1 to $100,000. Select an item and set
a stake below its price. The success chance is stake divided by target price,
capped at 80%. Upgrade deducts the stake and credits the payout on a win (currently disabled).
Demo Spin uses the same odds and leaves balance and payout history intact.
Turbo speeds up the animation. The circular arrow reverses the pointer.
The local server saves signed-in balances and won items in .td-accounts.
Green hexagons appear behind the target on a win and red hexagons on a loss.

Open Originals in the main menu to find Coinflip, Item Upgrader, Limbo,
Blackjack, Mines, Keno, and Towers. Use Demo in the game controls to practice.
Limbo accepts targets from 1.01× and shows the win chance for the chosen target.
Blackjack uses one shuffled deck per hand. A natural returns 2.47×, other wins
return 1.94×, and the dealer stands on soft 17. You can hit, stand, double on
the first two cards, or split matching ranks once. Split aces each receive
one card. A wallet hand can be resumed after reloading or signing back in.
Mines uses a 5×5 board with 1 to 24 mines. Each safe pick raises the cash-out
value. Clearing every safe tile pays automatically.
Keno draws 10 numbers from 40. Choose up to 10 numbers, select a risk level,
and use the payout table to see the multiplier for each match count.
Towers has eight floors and three difficulties. Pick a door on the current
floor and cash out after clearing a floor, or reach the top for automatic payout.
Wallet rounds in Mines and Towers can be resumed after reopening the page.
Cash wagers in these games earn lifetime wagering credit. Streamer balance
wagers earn credit toward the claim withdrawal requirement.
Crash is hidden.

Google sign-in
1. Create a Web application OAuth client in Google Cloud. If the consent
   screen is in testing, add each Google account you want to test with.
2. Register this exact authorized redirect URI:
   http://127.0.0.1:50444/auth/google/callback
3. If you already have a google-auth.local.json file next to START.cmd, keep it.
   Otherwise copy google-auth.example.json to google-auth.local.json in that
   folder and fill in clientId and clientSecret. Keep the local file private.
   You can also set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the environment.
4. Restart ThunderDraw and select Sign in, then Sign in with Google.
   If port 50444 is taken, close the older ThunderDraw instance and restart
   this one, or register the exact callback URI printed by the launcher.

New accounts start at $0. Existing balances and items are retained. Previous
guest pack items stay in the browser for the same address and port. A server
restart requires signing back in.

Sign up and Profile
Choose Sign up in the menu to open the account popup. You can use Google
or create a local account using email and a password. Open the account menu
to edit your display name, change your avatar or upload a photo, and view
your recent activity. Email accounts use local sign-in without email delivery.

Affiliates
Open Affiliates in the account menu to edit your invite code and copy your link.
Previously shared codes and links still point to your account after an edit.
On this local build, open the link in another browser profile or private
window on the same computer to test a new account signup. You can also paste
the invite code at signup or link it once from the account menu. Commission
starts after signup or linking. The default commission is 3% of eligible
referred wagers. Once unclaimed earnings reach $10.00, use Claim to wallet.
Open Wallet > Withdraw to request a crypto payout of the claimed earnings
still in your main balance. The cashier reviews the request and a rejection
returns the reserved funds. Previously claimed credits stay in the play balance.

Manual crypto deposit review
Open the wallet and choose the coin and network to copy its receiving address.
After sending from a crypto wallet, submit the transaction ID and USD amount.
Under Cashier > Deposits, verify who paid, the receiving address and the USD
value. Click Approve to credit the submitted amount once or Reject to decline it.
Members can see the decision under Account > Payments.

The authorized admin can open the account menu and select Admin dashboard.
Use Users to adjust a balance with a reason, pause an account for review,
ban it from play and wallet activity, reactivate it, or set USD limits.
Blank limit fields mean unlimited. Daily limits reset at midnight UTC.
Admin activity records decisions, balance adjustments and control changes.
In Users, choose User, Streamer, or Tester. All three roles share standard paid
odds, wallet access, and race eligibility. Tester demos use half the
standard chance in Coinflip, Upgrader, and pack previews. Role labels are visible
in Admin.

Review flags
The admin Flags page groups accounts with shared withdrawal destinations,
duplicate deposit transactions, and matching sign-in IPs in the past 30 days.
IP details shown in Admin are masked. Local loopback connections are ignored.
If running behind a proxy, only configure THUNDERDRAW_TRUSTED_PROXY when the
trusted direct proxy overwrites X-Forwarded-For with one confirmed client IP
and outside clients cannot connect around that proxy. Untrusted headers are ignored.

Weekly race
The $500 weekly prize pool covers 20 places. Paid pack openings, Upgrader,
and 30% of the cash stake from Coinflip count. Races roll over every seven
days. The current week moves to the 20-place schedule on first launch after
the update. Earlier completed races keep their existing ten-place schedules.
Choose a completed race in Admin > Weekly Race, then Pay or Disqualify each winner. Pay credits
only that player's site balance. Disqualification closes that prize slot.

Deposit reference
The archived SharkDraw HTTrack mirror supplied the deposit panel structure,
wallet colors, and crypto icons. The original wallet interface is in chunk
2whf27vxxa7-l.js, and the currency artwork is in chunk 440b0effrhpcl.js.

Cash payouts and withdrawals
Pack and battle results credit the wallet directly. The former inventory is retired.
Legacy unsold account drops convert to wallet credit without duplicating previous sales.
Standard deposits start at $5; wallet withdrawals start at $15.
The cashier still reviews withdrawal requests and records the payout reference.

To update an existing copy, close ThunderDraw before extracting the new ZIP
over that folder. Preserve local-upgrader.json, local-battles.json,
google-auth.local.json, and .td-accounts when moving the site.

The saved site includes read-only snapshots of other pages. Payments are offline.
The capture is missing 141 individual product photos. On first view the server tries their original
image URLs and saves successful downloads in recovered. When a photo cannot be downloaded,
the item displays a Photo unavailable tile. Drop values and probabilities remain intact.

The gold reel and Super Spin symbols use the blue lightning mark. Credit drops
and live-feed vouchers display Lightning Voucher artwork with the amount
printed on the card. Physical items retain their existing prize values and names.
The battle room shares the site's navigation and supports replay.

Foil pack covers
The original pack art is printed on a front-facing foil pouch with crimped
seams, sharp folds and a color accent. A mouse or hover-capable pen lifts
the upright pack and moves the reflection. Touch and system reduced-motion
settings display the still cover.


Streamer balance
Under Admin > Users, assign Streamer. Under Admin > Streamers, set the
daily claim amount, withdrawable percentage, and withdrawal cap per
claim. The wagering requirement defaults to three times the original
claim amount. Admin can set a higher multiplier or a minimum session time.
New claims reset at midnight UTC and fund the separate streamer balance.
After qualifying, the withdrawal allowance follows the claim balance as it
rises or falls, up to the configured per-claim cap. Pending and paid withdrawals
count toward the percentage and cap. Rejected requests restore the reserved
amount and allowance. A zero percentage or cap makes new claims playable only.
New claims keep the terms in effect when issued.

Claim-funded bets in packs, Battles and Originals use streamer balance,
and their payouts return to that balance. In the dashboard, use
the wallet button to switch between streamer balance and personal cash.
Claim-funded wagers count toward that claim’s withdrawal requirement. Coinflip
counts 30% of its initial stake. Claim-funded wagers do not count toward cash
wagering totals. Cash bonuses and withdrawals already recorded remain in the
wallet and cashier.

In Referral tools, save the referral code and choose Portrait or
Landscape. Download PNG exports the ThunderDraw wordmark, the saved
code and the Claim 3 Free Packs message in the selected format.
Activity charts show session time and balance claims for the selected period.

Once Admin approves a creator leaderboard, copy its unlisted link in
Referral tools. The public page uses /creator-leaderboard/username,
where the username is converted into a URL handle. For example, Lol Bro
uses /creator-leaderboard/lol-bro. If names collide, the dashboard
shows the exact handle. The main Race and homepage contain no directory
or links to creator leaderboards. Anyone with a direct link can view it.
Creator leaderboards show the top ten ranks. The campaign's configured
prize schedule determines which ranks receive payouts.
The existing bearer-key API remains available to the streamer.
