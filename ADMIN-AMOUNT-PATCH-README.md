# Admin amount cap patch

Baseline: ThunderDraw Phases 1–6 plus the Streamer & Rewards Partial patch. Install those prior updates first if not already installed. Replace these three files together in the project root:
- account-controls.cjs
- replay.cjs
- admin-page.cjs

The $1,000,000 per-operation application cap is removed for operator cash balance set/add/subtract and game reserve funding/release. The local legacy admin balance adjustment uses the same dedicated parser. Customer payment parsing, account controls, other admin settings, and gameplay limits remain unchanged. The existing integer-cent storage maximum (9,007,199,254,740,991 cents) still applies, as do actual available funds, configured operator authorization, MFA, audit records, request replay protection, and deposit-bonus funding restrictions. No ledger schema changes.

Optional test: copy verify-admin-amounts.cjs to the project root and run `node verify-admin-amounts.cjs` with Node 22+. This launches an isolated hosted-mode server with a temporary fixture database and tests large transfers and adjustments, access control, idempotency, overflow and insufficient-fund rejection. Never run fixtures on production data.

Syntax checks and the isolated hosted HTTP test passed. Live production was not tested or deployed. Back up the source and database before deployment.
