# ThunderDraw admin access on Render

Apply these files over the Fair Odds and Self-Custody update. This update enables account-based admin access. The public cash game and cashier rollout is separate.

1. For each admin account, sign in and open Account → Security. Set up the authenticator and copy the full Account ID shown on that page. The short ID on the main profile is different.
2. On the existing Render service, set `THUNDERDRAW_ADMIN_IDS` to those full IDs separated by commas. Save and deploy this code with that setting.
3. Sign out and sign in again with the authenticator. Open **Admin** from the account menu.

The admin panel and privileged chat actions require a verified second factor on Render. Unlisted accounts receive 404 at the admin route. Local staging IDs do not grant hosted access. To remove access, remove the ID from the Render list and deploy the configuration.

No customer credentials, account data, wallet files, or authenticator details are part of this update. It does not switch the public games from the virtual wallet to the cash ledger.
