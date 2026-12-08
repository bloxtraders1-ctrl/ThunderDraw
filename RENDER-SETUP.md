# ThunderDraw Render changes

This update is based on commit `1d6761d`. Copy the files at the ZIP root into the existing ThunderDraw repository at the matching paths. Commit those files. Keep account files, battle saves, and credentials out of Git.

## Render

The included blueprint defines a password-protected Render web service for testing the deployment. Use it to create a new service, or apply the matching settings to an existing one.

- Runtime Node 24. Build command `node --check replay.cjs`. Start command `node replay.cjs`. Health check `/healthz`.
- Persistent disk mounted at `/var/data`. The service uses `THUNDERDRAW_DATA_DIR=/var/data`, stores accounts and wallets in `/var/data/.td-accounts`, and stores battles in `/var/data/local-battles.json`.
- Set `THUNDERDRAW_RENDER_PREVIEW=1` and configure a random `THUNDERDRAW_PREVIEW_PASSWORD` of 24–128 characters in Render. The browser prompt uses username `preview`.
- For the Render-managed hostname, the app uses `RENDER_EXTERNAL_URL`. When testing a verified custom hostname, set `THUNDERDRAW_PREVIEW_ORIGIN` to its HTTPS origin.
- Use disposable state on the hosted service. Local Windows launch continues to use the existing local files. Sessions are held in memory, so users sign in again after a server restart.

## Google sign-in

Set `THUNDERDRAW_GOOGLE_CLIENT_ID` and `THUNDERDRAW_GOOGLE_CLIENT_SECRET` in Render. In the Google web OAuth client, register the exact service origin followed by `/auth/google/callback`. For example, the callback for a configured `https://thunderdraw.bet` origin is `https://thunderdraw.bet/auth/google/callback`.

Google sign-in matches existing Google profiles by verified Google identity. New accounts use email signup and its age and terms form. Two accounts with the same email are not linked automatically.

## Tips and cash

The wallet uses the same transfer logic as chat for virtual tips. Tips have a one-credit minimum and no separate cap. Available balance, account holds, duplicate requests and the existing 5× requirement are enforced by the transfer engine.

Deposits, withdrawals, cashier actions, creator cashouts and public cash startup remain gated. This update does not change game odds or enable Item Upgrader.

Run `npm test` in a disposable checkout. To test Google end to end, use real OAuth credentials on the configured hosted service and an existing test Google profile.
