# ThunderDraw update for the existing Render service

This update applies to the uploaded ThunderDraw-GitHub archive at commit `1ed2b5f`. Extract these files into the repository root and commit them. The three files ending in `.cjs.js` for deposit settings, wallet deposits, and streamer logic can be removed from the repository after their corrected `.cjs` counterparts are in place.

## Existing service settings

- Build command: `node --check replay.cjs`
- Start command: `npm start` or `node replay.cjs`
- Health check path: `/healthz`
- Runtime: Node 24. The app reads the port assigned by Render.
- Render supplies `RENDER_EXTERNAL_URL`. Set `THUNDERDRAW_PUBLIC_ORIGIN` only if you want the app to use an already configured custom HTTPS domain.
- Keep the same data directory during the first redeploy. To use a disk, back up and migrate `.td-accounts/`, `local-battles.json`, and `local-upgrader.json` to the disk mount path before switching `THUNDERDRAW_DATA_DIR`. Use a maintenance window so the old server cannot write while the copy is made. An empty directory starts a separate set of accounts and balances.
- For existing Google profiles, retain `THUNDERDRAW_GOOGLE_CLIENT_ID` and `THUNDERDRAW_GOOGLE_CLIENT_SECRET`. Register the configured HTTPS origin plus `/auth/google/callback` in the Google OAuth client.

The bundled Render blueprint is for creating a new service. Use the settings above on the existing service.

## What works in this update

The single public Render service accepts HTTPS same-origin actions and uses secure sign-in cookies. Game odds no longer vary by account role. Fresh drops and rounds use the published rules, including Tester pack previews. Saved balances, results, and battles are not rewritten.

The cashier stays unavailable while the wallet contains virtual balances and the cashier lacks verified on-chain settlement. The `ENABLE_REAL_MONEY`, `ENABLE_CRYPTO_DEPOSITS`, `ENABLE_WITHDRAWALS`, `ENABLE_CREATOR_CASHOUTS`, and related dashboard entries do not activate payments in this build. The health response reports `paymentsEnabled: false`. Run `npm test` against disposable state.
