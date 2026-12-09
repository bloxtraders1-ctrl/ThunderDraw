'use strict';

// Read-only projections of cash receipts. Never write a projected wallet back to disk.
function cashActivityView(rows, wagerCredit, houseQualifying, trackRaceStake, raceEpoch, monthlyRaceEpoch, cutoff = 0, onBet) {
  const view = { cashStats: { stakes: 0, packs: 0, battles: 0, originals: 0, incomplete: 0 },
    raceWeeks: {}, raceMonths: {}, chatPlayHistory: { bets: 0, bestProfit: null, games: {} },
    chatPlayStats: undefined };
  const pending = new Map();
  let qualified = 0n;
  function settled(game, stake, payout, date, credit, id, target) {
    if (date < cutoff) return;
    if (stake > 0 && onBet) onBet({ game, stake, payout, date, credit, id, target });
    if (!Number.isSafeInteger(credit) || credit < 0) {
      view.cashStats.incomplete++;
    } else {
      qualified += BigInt(credit);
      if (date >= raceEpoch) trackRaceStake(view, credit, date, raceEpoch, monthlyRaceEpoch);
    }
    if (game === 'packs') view.cashStats.packs++;
    else if (game === 'battles') view.cashStats.battles++;
    else view.cashStats.originals++;
    const history = view.chatPlayHistory;
    history.bets++;
    history.games[game] = (history.games[game] || 0) + 1;
    history.bestProfit = Math.max(history.bestProfit ?? 0, payout - stake);
  }
  for (const row of rows) {
    if (row.created_at >= cutoff) view.cashStats.stakes += row.stake;
    let result, signature;
    try { result = JSON.parse(row.result); signature = JSON.parse(row.signature); }
    catch { if (row.created_at >= cutoff) view.cashStats.incomplete++; continue; }
    const game = row.game;
    if (game === 'packs' || game === 'limbo' || game === 'battle' || game === 'upgrader') {
      const label = game === 'battle' ? 'battles' : game;
      let credit;
      try {
        if (Number.isSafeInteger(result.qualifyingWagerCents)) {
          credit = result.qualifyingWagerCents;
        } else {
          if (game === 'limbo' && !Number.isSafeInteger(signature.target)) throw Error('Missing target');
          if (game === 'upgrader' && (!Number.isSafeInteger(result.target?.cents) || row.stake <= 0)) throw Error('Missing quote');
          const multiplier = game === 'limbo' ? signature.target : game === 'upgrader'
            ? Math.floor(result.target.cents * 100 / row.stake) : undefined;
          credit = wagerCredit(label, row.stake, multiplier, { legacyLimbo: game === 'limbo' });
        }
      } catch {}
      settled(label, row.stake, row.payout, row.created_at, credit, row.id, game === 'limbo' ? signature.target : undefined);
      continue;
    }
    const round = result.round;
    if (!round || typeof round.id !== 'string') {
      if (row.created_at >= cutoff) view.cashStats.incomplete++;
      continue;
    }
    const key = game + ':' + round.id;
    const totals = pending.get(key) || { stake: 0, payout: 0, done: false };
    if (totals.done) continue;
    totals.stake += row.stake;
    totals.payout += row.payout;
    pending.set(key, totals);
    if (round.status === 'active' || (game === 'coinflip' && result.active)) continue;
    totals.done = true;
    let credit;
    try {
      credit = Number.isSafeInteger(result.qualifyingWagerCents) ? result.qualifyingWagerCents
        : game === 'coinflip' ? wagerCredit(game, totals.stake) : houseQualifying(game, round, totals.stake);
    } catch {}
    settled(game, totals.stake, totals.payout, row.created_at, credit, round.id);
  }
  view.wageredExactCents = qualified.toString();
  view.totalWageredCents = Number(qualified);
  return view;
}

module.exports = { cashActivityView };
