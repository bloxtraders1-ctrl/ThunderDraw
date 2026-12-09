'use strict';

const minDeposit = 500;
const minWithdrawal = 1500;
const minTip = 100;
const requirements = { deposit: 1, tip: 5, reward: 5 };
const turnoverSources = ['deposit', 'depositBonus', 'tip', 'reward'];
const gameRates = { packs: 100, battles: 100, upgrader: 100, mines: 100, towers: 100,
  keno: 100, limbo: 50, coinflip: 30, blackjack: 13 };
const limboLowTarget = Object.freeze({ threshold: 195, rate: 30 });
const lowBands = [[105, 10], [110, 20], [120, 50], [194, 75]];
const extraLow = new Set(['limbo', 'upgrader', 'mines', 'keno']);

function parseTipAmount(input) {
  const amount = /^(\d*)(?:\.(\d{1,2}))?$/.exec(input?.trim() || '');
  if (!amount || (!amount[1] && !amount[2])) return null;
  const cents = Number(amount[1]) * 100 + Number((amount[2] || '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

const dollars = cents => {
  const value = BigInt(cents);
  return '$' + (value / 100n).toLocaleString('en-US') + '.' + String(value % 100n).padStart(2, '0');
};
const remaining = wallet => turnoverSources.reduce((sum, key) => sum + BigInt(wallet.turnover?.[key] ?? 0), 0n);

function cycleTotal(wallet, left) {
  const saved = BigInt(wallet.turnoverCycleTotal ?? 0);
  return saved >= left ? saved : left;
}

function withdrawalProgress(wallet) {
  const left = remaining(wallet);
  const total = cycleTotal(wallet, left);
  return {
    left: dollars(left),
    hasRemaining: left > 0n,
    basisPoints: left ? Number((total - left) * 10000n / total) : 10000,
    bySource: Object.fromEntries(turnoverSources.filter(source => BigInt(wallet.turnover?.[source] ?? 0) > 0n)
      .map(source => [source, dollars(wallet.turnover[source])])),
  };
}

function requireWager(wallet, source, cents) {
  if (!Number.isSafeInteger(cents) || cents <= 0) return;
  requireWagerTotal(wallet, source, BigInt(cents) * BigInt(requirements[source]));
}

function requireWagerTotal(wallet, source, added) {
  if (!turnoverSources.includes(source) || added <= 0n) return;
  const left = remaining(wallet);
  wallet.turnoverCycleTotal = ((left ? cycleTotal(wallet, left) : 0n) + added).toString();
  const turnover = wallet.turnover ??= {};
  turnover[source] = (BigInt(turnover[source] ?? 0) + added).toString();
}

function advanceWager(wallet, cents) {
  const pending = remaining(wallet);
  if (!pending || !cents) return;
  wallet.turnoverCycleTotal = cycleTotal(wallet, pending).toString();
  let left = BigInt(cents);
  for (const source of turnoverSources) {
    const old = BigInt(wallet.turnover?.[source] ?? 0);
    if (!old || !left) continue;
    const used = old < left ? old : left;
    wallet.turnover[source] = (old - used).toString();
    left -= used;
  }
}

function wagerCredit(game, cents, multiplierHundredths, { legacyLimbo = false } = {}) {
  if (!Number.isSafeInteger(cents) || cents <= 0) return 0;
  if (game === 'limbo' && !legacyLimbo && multiplierHundredths < limboLowTarget.threshold) {
    return Number(BigInt(cents) * BigInt(limboLowTarget.rate) / 100n);
  }
  const band = lowBands.find(([limit]) => multiplierHundredths <= limit);
  let percent = band?.[1] ?? 100;
  if (band && band[0] <= 120 && extraLow.has(game)) percent /= 5;
  return Number(BigInt(cents) * BigInt(gameRates[game] ?? 100) * BigInt(percent) / 10000n);
}

function withdrawalHold(wallet) {
  const amount = remaining(wallet);
  return amount ? { status: 409, error: dollars(amount) + ' in qualifying wagers remains before you can withdraw or send tips.' } : null;
}

module.exports = { minDeposit, minWithdrawal, minTip, parseTipAmount, requirements, gameRates, lowBands, limboLowTarget, dollars, remaining,
  requireWager, requireWagerTotal, advanceWager, wagerCredit, withdrawalHold, withdrawalProgress };
