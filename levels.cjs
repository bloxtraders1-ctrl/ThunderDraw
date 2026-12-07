'use strict';

const { accountHold } = require('./account-controls.cjs');

const { requireWager } = require('./wager-policy.cjs');
const { isVip } = require('./vip.cjs');

const maxLevel = 100;
const cooldown = 24 * 60 * 60 * 1000;
const bonusThresholds = [0n, ...Array.from({ length: maxLevel }, (_, index) => 100_000n * BigInt(index + 1) ** 2n)];
const bonuses = [0, ...Array.from({ length: maxLevel }, (_, index) => 200 + Math.round(59_800 * index / 99))];

const rankBands = [
  ['Bronze', 1_000], ['Silver', 10_000], ['Gold', 30_000], ['Platinum', 150_000],
  ['Diamond', 800_000], ['Overlord', 2_000_000], ['Obsidian', 5_000_000], ['Maxed', 10_000_000]
];
const rankFamilies = rankBands.slice(0, -1).map(([family]) => family);
const stepsPerRank = 5;
const maxRank = rankFamilies.length * stepsPerRank + 1;
const legacyPackSlot = level => 1 + Math.floor((level - 1) * (maxLevel - 1) / (maxRank - 1));
const rankSteps = rankBands.flatMap(([family, start], index) => {
  const upper = rankBands[index + 1]?.[1];
  if (upper === undefined) {
    return [{ name: family, family: 'maxed', step: 5, level: maxRank, packSlot: maxLevel, target: BigInt(start * 100) }];
  }
  return Array.from({ length: stepsPerRank }, (_, step) => {
    const level = index * stepsPerRank + step + 1;
    return { name: family + ' ' + (step + 1), family: family.toLowerCase(), step: step + 1, level,
      packSlot: legacyPackSlot(level), target: BigInt((start + step * (upper - start) / stepsPerRank) * 100) };
  });
});
const unranked = { name: 'Unranked', family: 'unranked', level: 0, target: 0n };
const ranksByPackSlot = new Map(rankSteps.map(rank => [rank.packSlot, rank]));
const rankForPackSlot = slot => ranksByPackSlot.get(slot);
const rankForWager = wagered => rankSteps.findLast(rank => rank.target <= wagered) ?? unranked;

function rankProgress(wagered) {
  const rank = rankForWager(wagered);
  const next = rankSteps[rank.level];
  const remaining = next ? next.target - wagered : 0n;
  const progress = next ? Number((wagered - rank.target) * 10_000n / (next.target - rank.target)) : 10_000;
  return { rank, next, remaining, progress };
}

function wageredCents(wallet) {
  if (typeof wallet.wageredExactCents === 'string' && /^\d+$/.test(wallet.wageredExactCents)) {
    return BigInt(wallet.wageredExactCents);
  }
  const legacy = wallet.totalWageredCents ?? wallet.referralStakeCents ?? 0;
  return Number.isInteger(legacy) && legacy >= 0 ? BigInt(legacy) : 0n;
}

function progression(wallet) {
  const wagered = wageredCents(wallet);
  const level = bonusThresholds.findLastIndex(required => wagered >= required);
  const next = bonusThresholds[level + 1] ?? null;
  const current = bonusThresholds[level];
  const progress = next === null ? 10_000 : Number((wagered - current) * 10_000n / (next - current));
  const rewarded = Number.isInteger(wallet.levelBonusesThrough)
    ? Math.min(level, Math.max(0, wallet.levelBonusesThrough)) : 0;
  return { level, wagered, next, progress, rewarded };
}

function awardLevelBonuses(wallet, now) {
  const { level, rewarded } = progression(wallet);
  const awards = bonuses.slice(rewarded + 1, level + 1).map(cents => cents * (isVip(wallet) ? 2 : 1));
  const amount = awards.reduce((total, cents) => total + cents, 0);
  if (!amount) return { replayed: true, cents: 0 };
  if (!Number.isSafeInteger(wallet.balanceCents + amount)) return { status: 409, error: 'Your balance is at its limit.' };
  wallet.balanceCents += amount;
  requireWager(wallet, 'reward', amount);
  wallet.levelBonusesThrough = level;
  const activity = awards.map((cents, index) => ({ name: 'Wagering bonus · ' + formatWager(bonusThresholds[rewarded + index + 1]), cents, date: now }));
  wallet.accountActivity = [...activity.reverse(), ...(wallet.accountActivity || [])].slice(0, 20);
  return { cents: amount };
}

function addWager(wallet, cents, now) {
  const total = wageredCents(wallet) + BigInt(cents);
  wallet.wageredExactCents = total.toString();
  // Retain the numeric field for compatibility with older exports.
  wallet.totalWageredCents = Number(total);
  awardLevelBonuses(wallet, now);
}

function formatWager(cents, showCents = false) {
  const fraction = cents % 100n;
  return '$' + (cents / 100n).toLocaleString('en-US') + (fraction || showCents ? '.' + String(fraction).padStart(2, '0') : '');
}

function welcomeAvailable(account, wallet, epoch) {
  return Boolean(account && account.createdAt >= epoch && !wallet.welcomePackClaim);
}

function rewardPackLadder(catalog, topPrice = 70_000) {
  const sorted = catalog.filter(pack => pack.cents > 0 && pack.weight > 0)
    .sort((a, b) => a.cents - b.cents || a.id - b.id);
  if (sorted.length < maxLevel) throw Error('The Rewards ladder needs at least 100 packs.');
  let top = maxLevel - 1;
  for (let index = top + 1; index < sorted.length; index++) {
    if (Math.abs(sorted[index].cents - topPrice) < Math.abs(sorted[top].cents - topPrice)) top = index;
  }

  const minimum = sorted[0].cents;
  const spread = sorted[top].cents - minimum;
  let chosen = 0;
  return Array.from({ length: maxLevel }, (_, index) => {
    if (!index) return sorted[0];
    if (index === maxLevel - 1) return sorted[top];
    const price = minimum + spread * (index / (maxLevel - 1)) ** 3;
    const limit = top - (maxLevel - 1 - index);
    chosen++;
    while (chosen < limit && Math.abs(sorted[chosen + 1].cents - price) <= Math.abs(sorted[chosen].cents - price)) chosen++;
    return sorted[chosen];
  });
}

function rewardPackStatus(account, wallet, epoch, level, welcome, now) {
  if (!account) return { label: 'Sign in to open this pack', kind: 'guest' };
  if (accountHold(wallet)) return { label: 'Pack opening is paused for this account', kind: 'locked' };
  if (welcome) return welcomeAvailable(account, wallet, epoch)
    ? { label: isVip(wallet) ? 'Open 6 welcome packs' : 'Open 3 welcome packs', kind: 'ready' }
    : { label: wallet.welcomePackClaim ? 'Welcome packs already opened' : 'Welcome packs are for new accounts', kind: 'locked' };
  const rank = rankForPackSlot(level);
  if (!rank) return { label: 'This pack is no longer on the daily ladder', kind: 'locked' };
  if (wageredCents(wallet) < rank.target) return { label: 'Unlocks at ' + formatWager(rank.target) + ' wagered', kind: 'locked' };
  const claim = wallet.dailyPackClaims?.[level];
  const readyAt = claim ? claim.date + cooldown : 0;
  return readyAt > now
    ? { label: 'Cooling down', kind: 'cooldown', readyAt }
    : { label: isVip(wallet) ? 'Open 2 free packs' : 'Open free pack', kind: 'ready' };
}

module.exports = {
  cooldown, bonuses, progression, awardLevelBonuses, addWager, formatWager,
  welcomeAvailable, rewardPackLadder, rewardPackStatus, rankFamilies, rankSteps, rankForPackSlot, rankProgress
};
