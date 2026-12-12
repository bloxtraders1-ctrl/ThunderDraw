'use strict';
const { audit, parseAdminDollars } = require('./account-controls.cjs');
const { randomUUID } = require('node:crypto');
const nonnegative = v => Number.isSafeInteger(v) && v >= 0;
const fault = (error, status = 400) => ({ error, status });
// Expected gaming revenue basis, not actual player losses or raw stakes.
// Monetary inputs are integer cents. Round once at the end, never per wager.
function edgeCommission(stakeCents, edgeBps, ratePercent) {
  if (![stakeCents, edgeBps, ratePercent].every(nonnegative) || edgeBps > 10000 || ratePercent > 100) throw new RangeError('Invalid commission inputs.');
  return Number(BigInt(stakeCents) * BigInt(edgeBps) * BigInt(ratePercent) / 1000000n);
}
function commissionOnVerifiedEdge(edgeCents, ratePercent) {
  if (![edgeCents, ratePercent].every(nonnegative) || ratePercent > 100) throw new RangeError('Invalid commission inputs.');
  return Number(BigInt(edgeCents) * BigInt(ratePercent) / 100n);
}
function snapshot(stats) {
  return { referrals: stats.referrals.length, deposits: stats.deposits, staked: stats.staked, earned: stats.earned, claimed: stats.claimed, rate: stats.rate };
}
// A correction is a durable, review-only record. Never fabricate referrals,
// mutate underlying wagers/deposits, affect leaderboard rank or credit cash.
function recordCorrection(wallet, fields, actor, now, stats) {
  const before = snapshot(stats);
  if (!Object.values(before).every(nonnegative) || before.rate > 100) return fault('Existing affiliate records require reconciliation.', 409);
  const reason = (fields.get('reason') || '').trim();
  const evidence = (fields.get('evidence') || '').trim();
  const count = fields.get('referrals') || '';
  const referrals = /^\d{1,15}$/.test(count) ? Number(count) : NaN;
  const deposits = parseAdminDollars(fields.get('deposited'));
  const staked = parseAdminDollars(fields.get('wagered'));
  const edge = parseAdminDollars(fields.get('verifiedEdge'));
  if (![referrals, deposits, staked, edge].every(nonnegative) || edge > staked || reason.length < 3 || reason.length > 160 || evidence.length < 3 || evidence.length > 500) return fault('Enter valid totals, verified house-edge revenue, a reason and receipt references.');
  const id = fields.get('requestId') || '';
  if (!/^[a-f0-9-]{36}$/i.test(id)) return fault('Refresh the correction form.');
  const records = wallet.affiliateCorrectionReviews || [];
  const prior = records.find(r => r.id === id);
  const proposed = { referrals, deposits, staked, verifiedEdge: edge, rate: before.rate, estimatedCommission: commissionOnVerifiedEdge(edge, before.rate) };
  if (prior) return JSON.stringify(prior.proposed) === JSON.stringify(proposed) && prior.reason === reason && prior.evidence === evidence ? { replayed: true } : fault('This correction request was already used.', 409);
  if (fields.get('expected') !== JSON.stringify(before)) return fault('Affiliate records changed. Refresh and review the latest totals.', 409);
  const record = { id, status: 'review-only', actor, date: now, before, proposed, reason, evidence };
  (wallet.affiliateCorrectionReviews ??= []).unshift(record);
  audit(wallet, { action: 'Affiliate correction recorded for review', actor, date: now, summary: `Referrals ${before.referrals} → ${referrals}; deposits ${before.deposits} → ${deposits} cents; wagers ${before.staked} → ${staked} cents; estimated commission ${proposed.estimatedCommission} cents. ${reason}`, correctionId: id });
  return { saved: true };
}
module.exports = { edgeCommission, commissionOnVerifiedEdge, snapshot, recordCorrection };
