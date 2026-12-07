# ThunderDraw — private staging release

**Status: NOT approved for public or real-money launch.** This is the full Battle Settings build with a safety-first staging configuration. The uploaded RAR is preserved as the source archive. Do not put this build behind a public reverse proxy or use it to receive customer money.

## Run locally
1. Install Node.js 22 (the runtime used for these checks).
2. Extract the ZIP into a NEW directory, not over the original installation.
3. Windows: run `START.cmd`. Linux/macOS: run `sh start.sh`.
4. Open the printed localhost address (default http://127.0.0.1:50444/en).
5. Register with a new test email and password. New accounts have 1,000 virtual credits; these have no monetary value. The original accounts are not imported. Google sign-in is intentionally disabled in staging.
6. Run `npm test` on an isolated test copy. The checks create temporary test state. Stop any running server first.

## Changes in this build
- The complete existing site, including recent battle controls, remains the starting point. Upgrader remains disabled as in the source version.
- Explicit virtual-credit staging notice, simplified non-cash wallet, blocked cashier and wallet transfer routes, and blocked streamer cashout actions. Live chat tips use virtual credits.
- Production startup explicitly refused, localhost binding retained. No public exposure is supported.
- Removed copied accounts, activity, balances, battles, Google credential files and reset launcher. Known credential/address string scan found no match in the scanned non-media files after removal; this is not a comprehensive secret audit of archived capture content.
- Admin denied by default. A local staging owner can set `THUNDERDRAW_STAGING_ADMIN_ID` to a full test account ID; do not use that as production authorization. No real cashier actions are enabled. Production must use audited role grants and enforced administrator MFA.
- Health check `/healthz`, additional response headers, request timeouts and ignored state files.
- The imported Tester role contains account-specific odds adjustments for balance play and previews. The Admin role help describes standard paid odds for all roles, while the game code applies different odds to Tester accounts. This is a production blocker. Resolve the code and disclosure mismatch, then independently verify every enabled game before real-money use.

## Mandatory production gates
| Gate | Acceptance requirement |
|---|---|
| Regulatory approval | Qualified counsel confirms licensing, jurisdictions, age/KYC/AML, consumer protection, privacy, taxes and permitted payment arrangements. No real-money launch without approvals. |
| Ownership | Replace or obtain rights for mirrored third-party assets and capture data; inspect all captured content for personal data and secrets. |
| Backend | Replace replay architecture and JSON files with an independently reviewed production service and transactional database; isolate accounts, games, administration and payment services. |
| Wallet | Immutable double-entry ledger, integer amounts, atomic settlement, durable idempotency and reconciliation, concurrent request and crash/restart testing. No unexplained balances. |
| Fairness | Independent RNG, odds, RTP and provably-fair audit for every enabled game and all configurations; no undisclosed user-specific odds. |
| Security | External penetration test, strict CSP, HTTPS, secure cookies, admin MFA and least privilege, rate limiting, CSRF and abuse protection, secret management, encryption, access and audit logs. |
| Payments | Licensed provider, signed webhooks, idempotency, confirmation and reconciliation, withdrawal review, limits and incident procedures. |
| Responsible play | Age verification, deposit and loss limits, self-exclusion, timeouts, transparent game rules and support procedures. |
| Operations | Isolated staging, backups and tested restores, monitoring, alerting, incident response, rollback and performance tests. |
| UI QA | Real mobile/desktop browser tests for all pages and interactive flows, including battle Borrow/Funded and wallet. |

The previous archive contains account state and OAuth configuration. Keep it private; rotate any exposed credentials and never import historical balances without reconciliation. Do not overwrite it with this clean staging build.

## Verification
- `verify-thunderdraw.cjs`: PASS (HTTP and simulated DOM).
- `verify-fairness.cjs`: PASS (commitments, six Originals, packs, Borrow, Jackpot proof).
- `verify-towers.cjs`: PASS (HTTP and simulated DOM for Originals).
- `verify-staging.cjs`: PASS (startup fail-closed, health, security headers, account creation, virtual wallet, blocked cashier and OAuth endpoints, default-deny admin, route smoke tests).
- `verify-vip.cjs`: historical integration suite assumes real payment addresses, legacy owner and enabled cashier. Not run against this staging configuration; retained as a reference for future integration work. VIP/cashier functionality has not been recertified.
- The repaired archive starts through the existing launcher entry point. Its pack page and Borrow control were exercised in desktop WebKit at 320, 390, and 1366 px. Limbo’s existing stage background was also checked. Physical-device QA remains pending.
- Unit and smoke tests are not an independent security, compliance or game fairness audit.

## Signup and policy update
- New email registrations require an initially unchecked age/terms checkbox and the current policy version. The server rejects missing, invalid, repeated or outdated acceptance fields before account creation. Consent stores the version, server timestamp and self-attested age flag in the profile record. This is not identity or age verification.
- Terms and Privacy links open separate tabs so the signup form stays open. The Terms page includes account review, KYC, one-account-per-person, prohibited conduct, proportionate enforcement and appeals. No automated fund confiscation or duplicate-account detection was added. No identity documents should be uploaded in staging.
- The policies are drafts, not jurisdiction-specific legal approval. The pre-existing cashier and wagering terms require qualified legal review as part of the production gates. Review the applicable minimum age, early verification, lawful fund treatment, complaint process and privacy disclosures before accepting customers. Google sign-in stays disabled; any future registration path must capture equivalent consent before account creation. Existing profiles are not retroactively marked as having consented.
- `npm test` passed all four staging suites, including signup rejection cases, version/timestamp persistence, successful signup and subsequent sign-in, policy links and existing payment/production blocks. The viewport checks are summarized above.

## Clean UI archive repair
- Restored the CommonJS filenames expected by the launchers and tests.
- Restored the pack page and reel adapter implementations. Borrow opens as a preview with no automatic change to the opening price. Choose a percentage or use the minimum option to apply it.
- Kept the packaged staging version free of local accounts, wallet state and OAuth configuration. Wallet payouts are virtual credits during staging. The existing $5 standard-deposit and $15 withdrawal limits are configuration only because staging blocks payments.
- Verified on Node.js 24. The legacy VIP cashier suite remains separate because it expects working payment addresses and an active cashier.

## Crypto and tipping update
- The homepage shows only SOL on Solana, USDT on TRON (TRC20), USDC on Ethereum (ERC20), and LTC on Litecoin. The corresponding receiving addresses are stored in the server-side deposit configuration. The homepage, wallet and staging cashier do not disclose those addresses or accept payments.
- Direct tips and Tip Rain have a $1 minimum and no separate maximum. The sender must have sufficient eligible balance, and wallet and pool amounts must fit within safe integer cents.
- Newly received tips, including the player-funded portion of Chat Rain, require 5× qualifying wagering before withdrawal. Previously recorded requirements retain their amounts. The current staging terms version is 2026-12-08-staging-v2.
