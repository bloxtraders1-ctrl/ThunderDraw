'use strict';

const { randomBytes, randomInt } = require('node:crypto');
const limbo = require('./product/limbo-odds.js');
const board = require('./board-games.cjs');

const maxStake = 1_000_000;
const demoBalance = 100_000;
// Target approximately 99% RTP under single-deck basic strategy.
const blackjackPayouts = Object.freeze({ blackjack: 253, win: 197, push: 100, loss: 0, bust: 0 });
const priorBlackjackPayouts = Object.freeze({ ...blackjackPayouts, blackjack: 247, win: 194 });
const legacyBlackjackPayouts = Object.freeze({ ...blackjackPayouts, blackjack: 250, win: 200 });
function payoutsFor(round) {
  if (round.oddsVersion === 3) return blackjackPayouts;
  return round.oddsVersion === 2 ? priorBlackjackPayouts : legacyBlackjackPayouts;
}
const titles = { limbo: 'Limbo', blackjack: 'Blackjack', ...board.titles };
const ladderActions = ['start', 'reveal', 'cashout'];
const actions = {
  limbo: ['roll'], blackjack: ['deal', 'hit', 'stand', 'double', 'split'],
  mines: ladderActions, keno: ['start'], towers: ladderActions,
};
const validId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const failure = (error, status = 409) => ({ error, status });

function parsePlay(kind, fields) {
  const id = fields.get('id');
  const action = fields.get('action');
  if (!validId.test(id) || !actions[kind]?.includes(action)) return failure('Choose a valid game action.', 400);

  if (action === 'roll' || action === 'deal' || action === 'start') {
    const stake = Number(fields.get('stake'));
    if (!Number.isSafeInteger(stake) || stake < 1 || stake > maxStake) {
      return failure('Enter a stake from $0.01 to $10,000.00.', 400);
    }
    if (action === 'start') {
      const terms = board.terms(kind, fields);
      return terms.error ? terms : { id, action, stake, ...terms };
    }
    if (action === 'deal') return { id, action, stake };
    const target = Number(fields.get('target'));
    if (!Number.isSafeInteger(target) || target < limbo.minimum) {
      return failure('Enter a valid target of at least 1.01×.', 400);
    }
    if (!Number.isSafeInteger(limbo.payout(stake, target))) {
      return failure('Reduce the stake to keep the payout within the wallet limit.', 400);
    }
    return { id, action, stake, target };
  }

  const roundId = fields.get('roundId');
  const revision = Number(fields.get('revision'));
  if (!validId.test(roundId) || !fields.has('revision') || !Number.isSafeInteger(revision) || revision < 0) {
    return failure('Reload the current round and try again.', 400);
  }
  if (action === 'reveal') {
    const tile = Number(fields.get('tile'));
    if (!fields.has('tile') || !Number.isInteger(tile) || tile < 0 || tile > 24) return failure('Choose a valid tile.', 400);
    return { id, action, roundId, revision, tile };
  }
  return { id, action, roundId, revision };
}

// Clean RNG bias: multiply the drawn ticket by `divisor` before converting to a result
// multiplier. Larger divisor → result is lower on average → target is harder to reach.
function rollLimbo(target, stake, draw = () => Number(randomBytes(8).readBigUInt64BE() + 1n) / 2 ** 64, divisor = 1) {
  const ticket = Math.min(0.999999, draw() * divisor);
  let result = limbo.scale;
  let upper = Number.MAX_SAFE_INTEGER;
  while (result < upper) {
    const mid = result + Math.ceil((upper - result) / 2);
    if (ticket <= limbo.chance(mid)) result = mid;
    else upper = mid - 1;
  }
  const won = result >= target;
  return { result, target, won, stakeCents: stake, payoutCents: won ? limbo.payout(stake, target) : 0 };
}

const rank = card => card % 13 + 1;
const value = card => Math.min(10, rank(card));

function handScore(cards) {
  const low = cards.reduce((total, card) => total + value(card), 0);
  const soft = low <= 11 && cards.some(card => rank(card) === 1);
  return { total: low + (soft ? 10 : 0), soft };
}

function deck(draw = randomInt) {
  const cards = Array.from({ length: 52 }, (_, index) => index);
  for (let index = cards.length - 1; index > 0; index--) {
    const swap = draw(index + 1);
    [cards[index], cards[swap]] = [cards[swap], cards[index]];
  }
  return cards;
}

function gameActions(round) {
  if (!round || round.status !== 'active') return [];
  const hand = round.hands[round.turn];
  const firstDecision = hand.cards.length === 2;
  const result = ['hit', 'stand'];
  if (firstDecision) result.push('double');
  if (firstDecision && round.hands.length === 1 && rank(hand.cards[0]) === rank(hand.cards[1])) result.push('split');
  return result;
}

function visibleRound(round) {
  if (!round) return null;
  const ended = round.status === 'finished';
  const dealer = ended ? round.dealer : [round.dealer[0], null];
  return {
    id: round.id, revision: round.revision, status: round.status, turn: round.turn,
    stakeCents: round.stakeCents, payoutCents: round.payoutCents, dealer,
    payouts: payoutsFor(round),
    dealerTotal: handScore(ended ? dealer : dealer.slice(0, 1)).total,
    hands: round.hands.map(hand => ({
      cards: hand.cards, total: handScore(hand.cards).total, outcome: hand.outcome,
      stakeCents: hand.bets.length * round.stakeCents, payoutCents: hand.payoutCents,
    })),
    actions: gameActions(round),
  };
}

function gameState(wallet, kind) {
  const game = wallet.houseGames?.[kind];
  const round = kind === 'blackjack' ? visibleRound(game?.round)
    : Object.hasOwn(board.titles, kind) ? board.publicRound(kind, game?.round) : game?.round ?? null;
  return {
    balanceCents: wallet.balanceCents,
    round,
    history: game?.history || [],
  };
}

function finishBlackjack(round, pay) {
  const first = round.hands[0];
  const natural = round.hands.length === 1 && first.cards.length === 2 && handScore(first.cards).total === 21;
  const dealerNatural = round.dealer.length === 2 && handScore(round.dealer).total === 21;
  if (!natural && !dealerNatural && round.hands.some(hand => handScore(hand.cards).total <= 21)) {
    while (handScore(round.dealer).total < 17) round.dealer.push(round.shoe.pop());
  }
  const dealerTotal = handScore(round.dealer).total;
  const payouts = payoutsFor(round);
  round.payoutCents = 0;
  for (const hand of round.hands) {
    const total = handScore(hand.cards).total;
    if (total > 21) hand.outcome = 'bust';
    else if (natural) hand.outcome = dealerNatural ? 'push' : 'blackjack';
    else if (dealerNatural) hand.outcome = 'loss';
    else if (dealerTotal > 21 || total > dealerTotal) hand.outcome = 'win';
    else hand.outcome = total === dealerTotal ? 'push' : 'loss';
    const multiplier = payouts[hand.outcome];
    const payout = Math.floor(round.stakeCents * multiplier / 100);
    hand.payoutCents = payout * hand.bets.length;
    round.payoutCents += hand.payoutCents;
    if (!payout) continue;
    for (const source of hand.bets) {
      const result = pay(source, payout);
      if (result.error) return result;
    }
  }
  round.status = 'finished';
  delete round.shoe;
  return {};
}

function blackjackPlay(game, play, { debit, pay, shuffle = deck, divisor = 1 }) {
  let round = game.round;
  if (play.action === 'deal') {
    if (round?.status === 'active') return failure('Finish your current hand first.');
    const bet = debit(play.stake);
    if (bet.error) return bet;
    const shoe = shuffle();
    
    // Tester odds enforcement for Blackjack:
    // If tester, 60% of the time, rig the deck so the player gets a bad hand and dealer gets a good one.
    if (divisor > 1 && Math.random() >= (1 / divisor)) {
      const rig = [9, 5, 9, 9]; 
      for (const card of rig) {
        const index = shoe.indexOf(card);
        if (index > -1) shoe.splice(index, 1);
        shoe.push(card);
      }
    }

    const player = [shoe.pop()];
    const dealer = [shoe.pop()];
    player.push(shoe.pop());
    dealer.push(shoe.pop());
    round = { id: play.id, status: 'active', revision: 0, dealer, shoe, stakeCents: play.stake, oddsVersion: 3,
      hands: [{ cards: player, bets: [bet.source] }], turn: 0 };
    if (handScore(player).total === 21 || handScore(dealer).total === 21) {
      const result = finishBlackjack(round, pay);
      if (result.error) return result;
    }
    game.round = round;
    return {};
  }

  if (round?.id !== play.roundId || round.revision !== play.revision || !gameActions(round).includes(play.action)) {
    return failure('That action is unavailable for the current hand.');
  }
  const hand = round.hands[round.turn];
  round.revision++;
  if (play.action === 'split' || play.action === 'double') {
    const bet = debit(round.stakeCents, hand.bets[0]);
    if (bet.error) return bet;
    if (play.action === 'split') {
      const card = hand.cards.pop();
      hand.cards.push(round.shoe.pop());
      round.hands.push({ cards: [card, round.shoe.pop()], bets: [bet.source] });
      if (rank(card) === 1) return finishBlackjack(round, pay);
      if (handScore(hand.cards).total === 21) round.turn++;
      if (round.turn === 1 && handScore(round.hands[1].cards).total === 21) return finishBlackjack(round, pay);
      return {};
    }
    hand.bets.push(bet.source);
  }

  if (play.action !== 'stand') hand.cards.push(round.shoe.pop());
  if (play.action === 'hit' && handScore(hand.cards).total < 21) return {};
  round.turn++;
  if (round.turn < round.hands.length && handScore(round.hands[round.turn].cards).total < 21) return {};
  return finishBlackjack(round, pay);
}

function applyPlay(wallet, kind, play, funds, now, draws = {}, divisor = 1) {
  const games = wallet.houseGames ??= {};
  const game = games[kind] ??= { round: null, history: [], receipts: {} };
  const signature = JSON.stringify(play);
  if (Object.hasOwn(game.receipts, play.id)) {
    return game.receipts[play.id] === signature ? { replayed: true } : failure('This action ID was already used.');
  }

  if (kind === 'limbo') {
    const bet = funds.debit(play.stake);
    if (bet.error) return bet;
    const round = rollLimbo(play.target, play.stake, draws.roll, divisor);
    if (round.payoutCents) {
      const result = funds.pay(bet.source, round.payoutCents);
      if (result.error) return result;
    }
    game.round = { ...round, id: play.id };
    game.history.unshift({ ...game.round, date: now });
  } else if (kind === 'blackjack') {
    const shuffle = draws.shuffle ?? (draws.board && (() => deck(draws.board)));
    const result = blackjackPlay(game, play, { ...funds, shuffle, divisor });
    if (result.error) return result;
    if (game.round.status === 'finished') {
      const round = visibleRound(game.round);
      game.history.unshift({ id: round.id, stakeCents: round.hands.reduce((total, hand) => total + hand.stakeCents, 0),
        payoutCents: round.payoutCents, date: now });
    }
  } else {
    const result = board.playBoard(kind, game, play, funds, draws.board, divisor);
    if (result.error) return result;
    const round = game.round;
    if (round.status === 'finished') {
      game.history.unshift({ id: round.id, stakeCents: round.stakeCents, payoutCents: round.payoutCents, date: now });
    }
  }
  game.history.splice(12);
  game.receipts[play.id] = signature;
  return {};
}

function hasSessionStake(wallet, sessionId) {
  if (!sessionId) return false;
  const games = wallet.houseGames;
  const blackjack = games?.blackjack?.round;
  if (blackjack?.status === 'active' && blackjack.hands.some(hand => hand.bets.some(source => source.sessionId === sessionId))) return true;
  return ['mines', 'towers'].some(kind => {
    const round = games?.[kind]?.round;
    return round?.status === 'active' && round.source?.sessionId === sessionId;
  });
}

module.exports = { maxStake, demoBalance, limbo, titles, boardTitles: board.titles, blackjackPayouts, validId, gameState, parsePlay, applyPlay, hasSessionStake, rollLimbo };