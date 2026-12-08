# ThunderDraw self-custody settlement

The operator command uses a separate SQLite cash ledger. An account starts at zero. Cash balance and cash reservations live in the ledger. The app's existing accounts, virtual wallets, game data, and battles are outside this ledger.

The public game and cashier routes still use the existing virtual wallet. They must be wired to cash settlement and tested together before customer deposits are accepted. This package contains the operator code and fixture tests. It performs no on-chain sends.

## Operator configuration

- `THUNDERDRAW_CASH_LEDGER` is the absolute path to a new private SQLite file on a persistent disk, for example `/var/data/thunderdraw-cash.sqlite`.
- `THUNDERDRAW_SOL_RPC_URL` and `THUNDERDRAW_ETH_RPC_URL` are read-capable HTTPS mainnet endpoints.
- TRON verification uses the official mainnet TronGrid Solidity endpoint. `THUNDERDRAW_TRON_API_KEY` is optional if the endpoint permits access without one.
- `THUNDERDRAW_LTC_RPC_URL` is an HTTPS endpoint backed by a synced Litecoin mainnet node with transaction indexing. `THUNDERDRAW_LTC_RPC_AUTH` is an optional dedicated RPC username and password in `username:password` form. `THUNDERDRAW_LTC_CONFIRMATIONS` sets the required number of confirmations.
- Keep RPC credentials out of Git. Your signing keys stay in your wallets.

## Workflow and verification

Run `node cash-operator.cjs` with an action and pass the JSON parameters via standard input. Use fixture state for testing.

| Action | Parameters | Effect |
| --- | --- | --- |
| `issue` | `id` (UUID), `account` (64 hex characters), `kind`, `cents`, `asset`, `address`, `atomicAmount` (decimal string), `until` (Unix milliseconds), and payout `source` | Records an operator-approved quote. Withdrawal and creator cashout orders reserve ledger funds immediately. |
| `verify` | `id`, `reference` | Checks the asset, address, exact quoted amount, reference, time window, and finality. Credits a verified deposit or confirms a manually sent payout. |
| `balance` | `account` | Reads available and reserved cash in cents. |
| `order` | `id` | Reads the status and saved transaction reference. |
| `cancel` | `id`, and for payouts `payoutWasNeverSent: true` | Cancels a pending deposit quote or releases a pending payout after the operator verifies it was never sent. |

Kinds are `deposit`, `withdrawal`, and `creator-cashout`. Currency names are `SOL`, `USDT` (TRON), `USDC` (Ethereum), and `LTC`. Atomic amounts are lamports for SOL, millionths for USDT and USDC, and litoshis for LTC. Operators must set the exchange quote at order creation. The shown dollar amount is committed at issuance and is never taken from a transaction claimant. New deposit quotes to the same address and asset must use a distinct exact amount. Issue orders before transferring crypto.

The verifier handles direct SOL system transfers, the official USDT and USDC token contracts, and single-address Litecoin outputs. A Litecoin payout verifies that every input uses the specified source address. Payments routed through unsupported programs, batched outputs, and other assets can require a separate workflow. A chain transaction can settle one order. Manually sent payouts require the original operator order and matched source and destination.

Run `npm test` on Node 24. The fixtures exercise success, failed receipts, wrong assets and amounts, confirmation thresholds, duplicate use, payout reservation and release, and persistence. They do not connect to live nodes or send funds. The Render validation in `RENDER-UPDATE.md` uses an isolated local fixture.

References for the chain responses used by the verifier

- [Solana getTransaction](https://solana.com/developers/docs/rpc/http/gettransaction)
- [Ethereum JSON-RPC](https://ethereum.org/developers/docs/apis/json-rpc/)
- [Circle USDC contract addresses](https://developers.circle.com/stablecoins/usdc-contract-addresses)
- [TRON solidified transaction receipts](https://developers.tron.network/reference/gettransactioninfobyid-1)
- [Tether supported protocols](https://tether.to/en/supported-protocols/)
