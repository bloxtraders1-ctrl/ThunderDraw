'use strict';

function parseBorrow(value) {
  if (value == null || value === '' || value === '0' || value === 0) return 0;
  if (!/^(?:[2-7][0-9]|80)$/.test(String(value))) throw Error('Choose 0% or between 20% and 80% borrow.');
  return Number(value);
}

function cashTerms(entry, payout, percent) {
  const playerShare = BigInt(100 - percent);
  return {
    percent,
    stake: Number((BigInt(entry) * playerShare + 99n) / 100n),
    payout: Number(BigInt(payout) * playerShare / 100n)
  };
}

module.exports = { parseBorrow, cashTerms };
