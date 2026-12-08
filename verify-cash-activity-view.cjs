'use strict';
const assert = require('node:assert/strict');
const { cashActivityView } = require('./cash-activity-view.cjs');
// Fixed test inputs; no real account data or database.
const credit = (game, stake, multiplier) => game === 'coinflip' ? Math.floor(stake * .3) :
  game === 'limbo' && multiplier <= 105 ? Math.floor(stake * .1) : stake;
const house = (game, round, stake) => stake;
const track = (wallet, cents, date) => {
  wallet.raceWeeks[0] = { cents: (wallet.raceWeeks[0]?.cents || 0) + cents, reachedAt: date };
};
const row = (game, stake, payout, date, result, signature = {}) =>
  ({ game, stake, payout, created_at: date, result: JSON.stringify(result), signature: JSON.stringify(signature) });
const rows = [
  row('packs', 200, 400, 1, {}),
  row('limbo', 100, 105, 2, {}, { target: 105 }),
  row('mines', 300, 0, 3, { round: { id: 'r1', status: 'active' } }),
  row('mines', 0, 500, 4, { round: { id: 'r1', status: 'finished' } }),
  row('coinflip', 100, 0, 5, { round: { id: 'r2', status: 'lost' } }),
  row('battle', 400, 0, 6, {}),
  row('towers', 600, 0, 7, { round: { id: 'r3', status: 'active' } })
];
const first = cashActivityView(rows, credit, house, track, 0, 0);
assert.equal(first.cashStats.stakes, 1700);
assert.equal(first.wageredExactCents, '940');
assert.equal(first.raceWeeks[0].cents, 940);
assert.equal(first.chatPlayHistory.bets, 5);
assert.equal(first.cashStats.packs, 1);
assert.equal(first.cashStats.battles, 1);
assert.equal(first.cashStats.originals, 3);
assert.equal(first.chatPlayHistory.bestProfit, 200);
assert.equal(first.cashStats.incomplete, 0);
const after = cashActivityView(rows, credit, house, track, 0, 0, 4);
assert.equal(after.wageredExactCents, '730');
assert.equal(after.chatPlayHistory.bets, 3);
assert.deepEqual(first, cashActivityView(rows, credit, house, track, 0, 0));
console.log('PASS cash activity projections: stake totals, settled qualifying wagers, active exclusion, race totals, cutoff, repeatability.');
