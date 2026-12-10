'use strict';
const { accountHold } = require('./account-controls.cjs');
const { progression, bonuses } = require('./levels.cjs');
const vip = require('./vip.cjs');
const duration = 30 * 86400000;
const valid = bet => Number.isSafeInteger(bet.credit) && bet.credit >= 0;
const sum = bets => bets.reduce((total, bet) => total + BigInt(bet.credit), 0n);
const monthKey = at => new Date(at).toISOString().slice(0, 7);
const keyFor = bet => bet.game + ':' + bet.id;

// Role changes are audited by saveControls. With no proof of an earlier VIP
// membership, begin at first observation rather than awarding pre-VIP play.
function vipAt(wallet, state, at) {
  const changes = (wallet.adminAudit || []).filter(e => e.action === 'Account controls updated' &&
    Number.isSafeInteger(e.date) && e.after && e.before).sort((a,b) => a.date-b.date);
  if (!changes.length) return vip.isVip(wallet) && at >= state.firstVipAt;
  let role = changes[0].before.role || 'user';
  for (const event of changes) { if (event.date > at) break; role = event.after.role || 'user'; }
  return role === 'vip-user';
}
function initialize(state, wallet, now, observedAt = now) {
  if (state.initialized) return;
  state.initialized = true;
  if (vip.isVip(wallet)) state.firstVipAt = observedAt;
  state.levelBonusesThrough = Math.max(0, Math.min(bonuses.length-1, Number.isInteger(wallet.levelBonusesThrough) ? wallet.levelBonusesThrough : 0));
  state.months = {};
  // Preserve a previously assigned legacy offer and any recorded payout. Do
  // not reopen a completed offer or manufacture a fresh monthly assignment.
  const legacy = vip.currentBounty(wallet, now);
  if (legacy) {
    const source = wallet.vip.bountyOffers[wallet.vip.bountyOfferId];
    const startedAt = legacy.startedAt;
    state.bounty = { ...legacy, id: 'legacy-' + wallet.vip.bountyOfferId + '-' + startedAt,
      startedAt, endsAt: source.rolling ? source.endsAt : Math.min(legacy.endsAt, startedAt + duration),
      legacyProgress: legacy.wagered || 0, legacy: true };
  }
}
function activeBounty(state, now) {
  const offer = state.bounty;
  if (!offer || now < offer.startedAt || now >= offer.endsAt) return null;
  return { ...offer, status: offer.creditedAt ? 'credited' : offer.wagered >= offer.target ? 'earned' : 'active' };
}
function calculate(state, wallet, bets, now, credit, observedAt = now) {
  initialize(state, wallet, now, observedAt);
  if (vip.isVip(wallet) && state.firstVipAt === undefined) state.firstVipAt = observedAt;
  const actual = bets.filter(valid);
  const total = sum(actual);
  const level = progression({ wageredExactCents: total.toString() }).level;
  const held = accountHold(wallet);
  if (!held) {
    for (let i = state.levelBonusesThrough + 1; i <= level; i++) {
      // Use existing bonus schedule and current VIP multiplier, as in levels.cjs.
      if (!credit('level:' + i, bonuses[i] * (vip.isVip(wallet) ? 2 : 1))) break;
      state.levelBonusesThrough = i;
    }
  }
  const month = monthKey(now);
  const eligible = actual.filter(bet => vipAt(wallet, state, bet.date));
  if (vip.isVip(wallet)) {
    const record = state.months[month] ??= { milestones: {} };
    const legacy = vip.monthlyMilestones(wallet, now);
    Object.assign(record.milestones, legacy.credited);
    record.qualified = sum(eligible.filter(bet => monthKey(bet.date) === month)).toString();

    const offer = state.bounty;
    if (offer && !offer.creditedAt) {
      const inWindow = eligible.filter(bet => bet.date >= offer.startedAt && bet.date < offer.endsAt &&
        !(bet.date === offer.startedAt && (offer.excluded || []).includes(keyFor(bet))));
      const qualified = sum(inWindow);
      offer.wagered = Number(qualified > BigInt(offer.target) ? BigInt(offer.target) : qualified);
      if (offer.legacy) offer.wagered = Math.max(offer.wagered, Math.min(offer.target, offer.legacyProgress || 0));
      if (!held && offer.wagered >= offer.target && credit('bounty:' + offer.id, offer.reward)) offer.creditedAt = now;
    }
  }
  // Preserve unpaid earned rewards when the calendar month or bounty expires.
  if (!held) {
    for (const [key, record] of Object.entries(state.months)) for (const tier of vip.milestones) {
      if (BigInt(record.qualified ?? 0) < BigInt(tier.target) || record.milestones[tier.target]) continue;
      if (credit('milestone:' + key + ':' + tier.target, tier.reward)) record.milestones[tier.target] = now;
    }
    for (const offer of state.pendingBounties || []) {
      if (!offer.creditedAt && credit('bounty:' + offer.id, offer.reward)) offer.creditedAt = now;
    }
  }
  return total;
}
function select(state, wallet, bets, fields, now, credit) {
  if (!vip.isVip(wallet)) return { status:403, error:'VIP access is required.' };
  if (accountHold(wallet)) return accountHold(wallet);
  const id = fields.get('requestId') || '';
  const raw = fields.get('target') || '';
  const tier = /^\d{1,10}$/.test(raw) && vip.bountyTiers.find(t => t.target === Number(raw));
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) || !tier) return {status:400,error:'Choose a valid wager bounty tier.'};
  if ((state.bountyRequests || {})[id] !== undefined) return state.bountyRequests[id] === tier.target ? {replayed:true} : {status:409,error:'This request was already used.'};
  calculate(state, wallet, bets, now, credit);
  if (activeBounty(state, now)) return {status:409,error:'Your bounty is locked until its 30-day period ends.'};
  if (state.bounty && state.bounty.wagered >= state.bounty.target && !state.bounty.creditedAt) {
    (state.pendingBounties ??= []).push(state.bounty);
  }
  (state.bountyRequests ??= {})[id] = tier.target;
  state.bounty = { ...tier, id, startedAt:now, endsAt:now+duration, wagered:0,
    excluded:bets.filter(b => b.date === now).map(keyFor) };
  return {};
}
function view(wallet, state, total, now) {
  const month = monthKey(now);
  const oldVip = wallet.vip || {};
  const record = state.months?.[month];
  const oldMonth = oldVip.months?.[month] || {};
  const months = {...oldVip.months, ...(record ? {[month]: {...oldMonth, qualified:record.qualified, milestones:record.milestones}} : {})};
  return {...wallet, wageredExactCents:total.toString(), totalWageredCents:Number(total),
    levelBonusesThrough: state.levelBonusesThrough ?? wallet.levelBonusesThrough,
    vip:{...oldVip, months}, cashBounty:activeBounty(state, now),
    cashPendingBounties: (state.pendingBounties || []).filter(o => !o.creditedAt).length +
      Number(Boolean(state.bounty && now >= state.bounty.endsAt && state.bounty.wagered >= state.bounty.target && !state.bounty.creditedAt))};
}
// Referrals use only qualified settled cash receipts, never demo play or the
// administrative lifetime-wager adjustment. Old profiles lack binding dates.
function referralSince(referral, wallet) {
  const legacyDate = (wallet.referralEvents || []).reduce((first, e) => Number.isSafeInteger(e.date) ? Math.min(first, e.date) : first, Infinity);
  return referral.referredAt ?? (Number.isFinite(legacyDate) ? legacyDate : referral.createdAt);
}
function referralEvents(bets, since) {
  return bets.filter(b => valid(b) && b.credit > 0 && b.date >= since).map(b => ({ date:b.date, cents:b.credit }));
}
module.exports = { calculate, select, view, activeBounty, duration, referralSince, referralEvents };
