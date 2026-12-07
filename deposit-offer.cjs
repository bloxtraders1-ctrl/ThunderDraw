'use strict';

const minimumBonusDeposit = 1000;
const bonusCap = 1_000_000;
const standard = [{ minimum: minimumBonusDeposit, rate: 10, wagering: 200 }];
const vip = [
  { minimum: minimumBonusDeposit, rate: 20, wagering: 200 },
  { minimum: 10000, rate: 50, wagering: 1250 },
  { minimum: 25000, rate: 100, wagering: 2500, cap: bonusCap },
];

function offerTiers(member) {
  return member ? vip : standard;
}

function quoteOffer(cents, member) {
  const tier = offerTiers(member).findLast(({ minimum }) => cents >= minimum);
  if (!tier || !Number.isSafeInteger(cents)) return null;
  return {
    rate: tier.rate,
    wagering: tier.wagering,
    cents: Math.min(tier.cap ?? Infinity, Math.floor(cents * tier.rate / 100)),
    requiredCents: Math.ceil(cents * tier.wagering / 100),
  };
}

module.exports = { minimumBonusDeposit, bonusCap, offerTiers, quoteOffer };
