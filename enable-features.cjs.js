// enable-features.cjs
process.env.NODE_ENV = process.env.NODE_ENV || "production";
process.env.APP_MODE = process.env.APP_MODE || "live";

process.env.ENABLE_REAL_MONEY = process.env.ENABLE_REAL_MONEY || "true";
process.env.ENABLE_CRYPTO_DEPOSITS = process.env.ENABLE_CRYPTO_DEPOSITS || "true";
process.env.ENABLE_WITHDRAWALS = process.env.ENABLE_WITHDRAWALS || "true";
process.env.ENABLE_CREATOR_CASHOUTS = process.env.ENABLE_CREATOR_CASHOUTS || "true";
process.env.ENABLE_MANUAL_CASHIER = process.env.ENABLE_MANUAL_CASHIER || "true";

console.log("[ThunderDraw] feature flags loaded", {
  NODE_ENV: process.env.NODE_ENV,
  APP_MODE: process.env.APP_MODE,
  ENABLE_REAL_MONEY: process.env.ENABLE_REAL_MONEY,
  ENABLE_CRYPTO_DEPOSITS: process.env.ENABLE_CRYPTO_DEPOSITS,
  ENABLE_WITHDRAWALS: process.env.ENABLE_WITHDRAWALS,
  ENABLE_CREATOR_CASHOUTS: process.env.ENABLE_CREATOR_CASHOUTS,
  ENABLE_MANUAL_CASHIER: process.env.ENABLE_MANUAL_CASHIER,
});