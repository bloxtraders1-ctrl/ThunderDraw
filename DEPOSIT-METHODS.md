# ThunderDraw deposit-method configuration

Copy `wallet-deposit.cjs`, `deposit-settings.cjs`, and `verify-staging.cjs` into the current project root. This update restores the receiving-address configuration on the existing Render service.

| Asset | Network | Existing Render variable |
|---|---|---|
| BNB | BNB Smart Chain | `DEPOSIT_BNB_ADDRESS` |
| BTC | Bitcoin | `DEPOSIT_BTC_ADDRESS` |
| DOGE | Dogecoin | `DEPOSIT_DOGE_ADDRESS` |
| ETH | Ethereum | `DEPOSIT_ETH_ADDRESS` |
| LTC | Litecoin | `DEPOSIT_LTC_ADDRESS` |
| SOL | Solana | `DEPOSIT_SOL_ADDRESS` |
| TRX | TRON | `DEPOSIT_TRX_ADDRESS` |
| USDT | BNB Smart Chain (BEP20) | `DEPOSIT_USDT_BEP20_ADDRESS` |
| USDT | Ethereum (ERC20) | `DEPOSIT_USDT_ERC20_ADDRESS` |
| USDT | TRON (TRC20) | `DEPOSIT_USDT_TRC20_ADDRESS` |
| USDC | Ethereum (ERC20) | `DEPOSIT_USDC_ERC20_ADDRESS` |

Keep each address under its asset and network key. The two Ethereum token keys are independent. USDC stays available as configuration if you set its separate key.

This patch changes the address registry and the corresponding homepage icons. It does not enable deposits or verify transactions on the seven restored asset and network combinations. Existing chain verification covers SOL, LTC, TRON USDT, and Ethereum USDC. No live configuration or receiving address values are included in the patch.
