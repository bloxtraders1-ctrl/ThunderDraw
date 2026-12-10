'use strict';

const { accountRole, accountHold, parseDollars, audit } = require('./account-controls.cjs');
const { requireWager } = require('./wager-policy.cjs');

const qualifyingDeposit = 150000;
const joinOfferStart = Date.UTC(2026, 11, 7);
const joinOfferEnd = Date.UTC(2026, 11, 16);
const joinOfferActive = (now = Date.now()) => now >= joinOfferStart && now < joinOfferEnd;
const minimumVipDeposit = (now = Date.now()) => joinOfferActive(now) ? qualifyingDeposit / 2 : qualifyingDeposit;
const maxLossback = 20;
const milestones = [[50000,100],[100000,200],[200000,400],[500000,800],[1000000,1500],[1500000,2500],[2000000,3500],[3500000,5000],[7000000,10000]]
  .map(([target, reward]) => ({ target: target * 100, reward: reward * 100 }));
const bountyTiers = [250_000, 500_000, 1_000_000, 2_500_000, 4_000_000, 5_000_000, 10_000_000, 20_000_000]
  .map(dollars => {
    const target = dollars * 100;
    return { target, reward: target / 200 };
  });
const bountyByTarget = new Map(bountyTiers.map(tier => [tier.target, tier]));
const bountyCap = bountyTiers.at(-1).reward;
const requestId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function monthWindow(now) {
  const date = new Date(now);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return { key: monthKey(now), startsAt: Date.UTC(year, month, 1), endsAt: Date.UTC(year, month + 1, 1) };
}

function monthlyMilestones(wallet, now) {
  const { key, startsAt, endsAt } = monthWindow(now);
  const vip = wallet.vip;
  const month = vip?.months?.[key];
  // Preserve legacy credits issued during this month without importing lifetime wager totals.
  const credited = month?.milestones ?? Object.fromEntries(Object.entries(vip?.milestones ?? {})
    .filter(([, at]) => Number.isSafeInteger(at) && at >= startsAt && at < endsAt));
  return { key, startsAt, endsAt, credited, wagered: BigInt(month?.qualified ?? 0) };
}

function currentBounty(wallet, now) {
  if (Object.hasOwn(wallet, 'cashBounty')) return wallet.cashBounty;
  const vip = wallet.vip;
  const offer = vip?.bountyOffers?.[vip.bountyOfferId];
  if (!offer || now < offer.startedAt) return null;
  if (offer.rolling) {
    if (now >= offer.endsAt) return null;
    return { ...offer, status: offer.creditedAt ? 'credited' : offer.wagered >= offer.target ? 'earned' : 'active' };
  }
  const { key, startsAt, endsAt } = monthWindow(now);
  const snapshot = vip.months?.[key]?.bounty;
  const legacyCredit = (offer.creditedAt >= startsAt && offer.creditedAt < endsAt) ? offer.creditedAt : undefined;
  const carry = !offer.monthly && (legacyCredit || offer.startedAt >= startsAt);
  const bounty = snapshot ?? {
    target: offer.target, reward: offer.reward, startedAt: Math.max(startsAt, offer.startedAt),
    wagered: carry ? offer.wagered : 0, ...(legacyCredit ? { creditedAt: legacyCredit } : {})
  };
  const status = bounty.creditedAt ? 'credited' : bounty.wagered >= bounty.target ? 'earned' : 'active';
  return { ...bounty, status, endsAt, key };
}

function startBounty(wallet, fields, actor, now) {
  if (!isVip(wallet)) return { status: 403, error: 'VIP access is required.' };
  const id = fields.get('requestId');
  const target = fields.get('target') || '';
  const tier = /^\d{1,10}$/.test(target) && bountyByTarget.get(Number(target));
  if (!id || !requestId.test(id) || !tier) return { status: 400, error: 'Choose a valid wager bounty tier.' };
  const vip = wallet.vip ??= {};
  const offers = vip.bountyOffers ??= {};
  if (Object.hasOwn(offers, id)) {
    return offers[id].target === tier.target ? { replayed: true } : { status: 409, error: 'This request was already used.' };
  }
  const previous = currentBounty(wallet, now);
  if (previous && (previous.rolling || previous.wagered || previous.creditedAt || offers[vip.bountyOfferId].startedAt >= monthWindow(now).startsAt)) {
    return { status: 409, error: 'The current wager bounty is locked.' };
  }
  const hold = accountHold(wallet);
  if (hold) return hold;
  offers[id] = { ...tier, startedAt: now, endsAt: now + 30 * 86400000, rolling: true, wagered: 0 };
  vip.bountyOfferId = id;
  audit(wallet, { actor, action: 'VIP 30-day wager bounty selected', cents: tier.reward, date: now });
  return {};
}

function recordBounty(wallet, month, qualified, now) {
  const active = currentBounty(wallet, now);
  if (!active || active.creditedAt) return;
  const { target, reward: amount, startedAt, wagered } = active;
  const bounty = active.rolling ? wallet.vip.bountyOffers[wallet.vip.bountyOfferId] : (month.bounty ??= { target, reward: amount, startedAt, wagered });
  if (qualified > 0) bounty.wagered = Math.min(target, bounty.wagered + qualified);
  if (bounty.wagered >= target && !reward(wallet, amount, 'VIP wager bounty credited', now).error) {
    bounty.creditedAt = now;
  }
}

const isVip = wallet => accountRole(wallet) === 'vip-user';
const eligible = (wallet, now = Date.now()) => (wallet.deposits || []).some(deposit => deposit.cents >= minimumVipDeposit(now));
const monthKey = now => new Date(now).toISOString().slice(0, 7);
const defaults = { lossback: 0, depositBonus: 0 };
const settings = wallet => wallet.vip?.settings ?? defaults;
const activity = (wallet, name, cents, date) => {
  wallet.accountActivity = [{ name, cents, date }, ...(wallet.accountActivity || [])].slice(0, 20);
};

function reward(wallet, cents, name, now) {
  if (!cents) return {};
  const balance = wallet.balanceCents + cents;
  if (!Number.isSafeInteger(balance)) return { status: 409, error: 'The reward exceeds the wallet limit.' };
  wallet.balanceCents = balance;
  requireWager(wallet, 'reward', cents);
  activity(wallet, name, cents, now);
  return {};
}

function recordVip(wallet, qualified, staked, payout, now) {
  if (!isVip(wallet) || (!staked && !payout)) return;
  const vip = wallet.vip ??= {};
  vip.wagered = (BigInt(vip.wagered ?? 0) + BigInt(qualified)).toString();
  const month = (vip.months ??= {})[monthKey(now)] ??= { net: '0', rate: settings(wallet).lossback };
  month.net = (BigInt(month.net) + BigInt(staked) - BigInt(payout)).toString();
  const { wagered, credited } = monthlyMilestones(wallet, now);
  const total = wagered + BigInt(qualified);
  month.qualified = total.toString();
  const claimed = month.milestones ??= credited;
  for (const { target, reward: amount } of milestones) {
    if (total < BigInt(target) || claimed[target]) continue;
    const result = reward(wallet, amount, 'VIP wagering milestone', now);
    if (!result.error) claimed[target] = now;
  }
  recordBounty(wallet, month, qualified, now);
}

function claimLossback(wallet, now) {
  const hold = accountHold(wallet);
  if (hold) return hold;
  if (!isVip(wallet)) return { status: 403, error: 'VIP access is required.' };
  const months = Object.entries(wallet.vip?.months ?? {});
  const current = monthKey(now);
  const due = months.filter(([key, record]) => key < current && !record.claimedAt && BigInt(record.net) > 0n && record.rate);
  const credit = due.reduce((sum, [, record]) => sum + BigInt(record.net) * BigInt(record.rate) / 100n, 0n);
  if (!credit || credit > BigInt(Number.MAX_SAFE_INTEGER)) return { status: 409, error: 'No monthly lossback is ready to collect.' };
  const result = reward(wallet, Number(credit), 'VIP monthly lossback', now);
  if (result.error) return result;
  for (const [, record] of due) record.claimedAt = now;
  return {};
}

function approveVipDeposit(wallet, cents, now) {
  return isVip(wallet) ? reward(wallet, Math.floor(cents * settings(wallet).depositBonus / 100), 'VIP deposit bonus', now) : {};
}

function adminVip(wallet, fields, actor, now) {
  if (!isVip(wallet)) return { status: 409, error: 'Assign VIP User before editing VIP rewards.' };
  if (fields.get('operation') === 'vip-bounty-start') return startBounty(wallet, fields, actor, now);
  const vip = wallet.vip ??= {};
  if (fields.get('operation') === 'vip-bounty') {
    const id = fields.get('requestId');
    const cents = parseDollars(fields.get('bounty'));
    if (!/^[a-f0-9-]{36}$/i.test(id || '') || !cents || cents > 1000000) return { status: 400, error: 'Enter a wager bounty up to $10,000.' };
    const awards = vip.bounties ??= {};
    if (awards[id]) return awards[id] === cents ? { replayed: true } : { status: 409, error: 'This request was already used.' };
    const result = reward(wallet, cents, 'VIP wager bounty', now);
    if (result.error) return result;
    awards[id] = cents;
    audit(wallet, { actor, action: 'VIP wager bounty', cents, date: now });
    return {};
  }
  const readRate = (name, cap) => /^\d{1,3}$/.test(fields.get(name) || '') && Number(fields.get(name)) <= cap
    ? Number(fields.get(name)) : null;
  const lossback = readRate('lossback', maxLossback);
  if (lossback === null) return { status: 400, error: 'Use a lossback rate from 0% to ' + maxLossback + '%.' };
  vip.settings = { ...settings(wallet), lossback };
  const month = vip.months?.[monthKey(now)];
  if (month) month.rate = lossback;
  audit(wallet, { actor, action: 'VIP rates updated', summary: lossback + '% lossback', date: now });
  return {};
}

module.exports = { qualifyingDeposit, joinOfferActive, minimumVipDeposit, maxLossback, milestones, bountyTiers, bountyCap, currentBounty, monthlyMilestones, isVip, eligible, settings, reward, recordVip, claimLossback, approveVipDeposit, adminVip, startBounty };
