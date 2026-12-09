'use strict';

const house = require('./house-games.cjs');
const board = require('./product/board-odds.js');
const coinflip = require('./coinflip-engine.cjs');
const fairness = require('./fairness.cjs');
const { wagerCredit } = require('./wager-policy.cjs');

const houseOpenings = new Set(['deal', 'start']);

function fail(message) {
  const { CashLedgerError } = require('./cash-ledger.cjs');
  throw new CashLedgerError(message);
}

function maxHousePayout(game, play) {
  switch (game) {
    case 'mines':
      return board.payout(play.stake, board.minesMultiplier(play.mines, board.mines.size - play.mines, board.version));
    case 'towers':
      return board.payout(play.stake, board.towersMultiplier(play.difficulty, board.towers.floors, board.version));
    case 'keno':
      return board.payout(play.stake, Math.max(...board.kenoTable(play.risk, play.picks.length).map(row => row.multiplier)));
    case 'blackjack':
      // One split and up to two doubles. A natural pays less than four winning bets.
      return 4 * Math.floor(play.stake * house.blackjackPayouts.win / 100);
  }
}

function houseView(state, game, balance) {
  const saved = state.houseGames?.[game];
  return { ...house.gameState({ ...state, balanceCents: balance }, game),
    cashBalanceCents: balance, fairness: fairness.publicProof(saved?.fairness, saved?.round?.status !== 'active') };
}

function houseQualifying(game, round, stake, rates) {
  let multiplier;
  if (game === 'mines') multiplier = board.minesMultiplier(round.mines, round.picks.length, round.oddsVersion ?? 1) / 100;
  if (game === 'towers') multiplier = board.towersMultiplier(round.difficulty, round.picks.length, round.oddsVersion ?? 1) / 100;
  if (game === 'keno') multiplier = Math.min(...board.kenoTable(round.risk, round.picks.length)
    .map(row => row.multiplier).filter(value => value > 0)) / 100;
  return wagerCredit(game, stake, multiplier, { rates, bandMultiplier: Math.floor(multiplier) });
}

function playHouse(ledger, options, play, rngFor, hold) {
  const { game } = options;
  const opening = houseOpenings.has(play.action);
  return ledger.playGame(options, (state, held) => {
    const round = state.houseGames?.[game]?.round;
    if (opening && round?.status === 'active') fail('Finish the current round first.');
    const raisesStake = ['double', 'split'].includes(play.action);
    if (!opening && (round?.status !== 'active' || round.id !== play.roundId || round.revision !== play.revision)) {
      fail('This round has changed. Check the current result.');
    }
    const stake = opening ? play.stake : raisesStake ? round.stakeCents : 0;
    if (stake && hold) fail(hold.error);
    return { stake, maximum: opening ? maxHousePayout(game, play) : held };
  }, (state, { stake, maximum, date, balance, rates }) => {
    let debited = 0;
    let payout = 0;
    const funds = {
      debit(cents) {
        debited += cents;
        return { source: { mode: 'cash' } };
      },
      pay(_, cents) {
        payout += cents;
        return {};
      },
    };
    const rng = opening ? rngFor(game) : null;
    const applied = house.applyPlay(state, game, play, funds, date, rng ? { board: rng.integer } : {});
    if (applied.error) fail(applied.error);
    if (debited !== stake) fail('Invalid game debit.');
    const saved = state.houseGames[game];
    if (rng) saved.fairness = rng.proof();
    // The ledger keeps action receipts, so they do not grow inside the game state.
    saved.receipts = {};
    const active = saved.round.status === 'active';
    const totalStake = (opening ? 0 : saved.cashStake ?? 0) + stake;
    if (active) saved.cashStake = totalStake;
    else delete saved.cashStake;
    const finalBalance = balance - stake + payout;
    return { result: houseView(state, game, finalBalance), payout,
      liability: active ? maximum : 0, remember: true, qualifying: active ? 0 : houseQualifying(game, saved.round, totalStake, rates) };
  });
}

function coinView(state, balance) {
  return { ...coinflip.state({ ...state, balanceCents: balance }),
    cashBalanceCents: balance, demoStartingBalanceCents: house.demoBalance };
}

function playCoin(ledger, options, play, rngFor, hold) {
  const opening = play.action === 'start';
  return ledger.playGame(options, (state, held) => {
    const active = state.coinflip?.active;
    if (opening && active) fail('Finish your active round first.');
    if (!opening && (active?.id !== play.roundId || active.hits !== play.step || active.stakeCents !== play.stake)) {
      fail('This round has changed. Check the current result.');
    }
    if (opening && hold) fail(hold.error);
    const { levels, multiplierScale } = coinflip.settings;
    return { stake: opening ? play.stake : 0,
      maximum: opening ? Math.floor(play.stake * levels.at(-1).multiplier / multiplierScale) : held };
  }, (state, { maximum, balance, rates }) => {
    state.balanceCents = balance;
    const rng = play.action === 'cashout' ? null : rngFor('coinflip');
    const result = coinflip.applyPlay(state, play, 1, undefined, undefined, rng?.integer);
    if (result.error) fail(result.error);
    if (rng) result.round.fairness = rng.proof();
    state.coinflip.receipts = {};
    state.coinflip.history.splice(12);
    delete state.balanceCents;
    const schedule = result.round.oddsVersion === 2 ? coinflip.settings.levels : coinflip.settings.legacyLevels;
    const bandMultiplier = play.action === 'cashout' ? result.round.multiplier : schedule[play.step].multiplier;
    return { result, payout: result.round.status === 'paid' ? result.round.payoutCents : 0,
      liability: result.active ? maximum : 0, remember: true,
      qualifying: result.active ? 0 : wagerCredit('coinflip', result.round.stakeCents, undefined, { rates, bandMultiplier }) };
  });
}

module.exports = { houseView, playHouse, coinView, playCoin, houseQualifying };
