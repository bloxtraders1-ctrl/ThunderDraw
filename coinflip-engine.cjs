'use strict';

const { randomInt } = require('node:crypto');
const { returnUnits } = require('./product/originals-odds.js');

const sides = ['lightning', 'rain'];
const maxStake = 10_000_000;
const multiplierScale = 100;
const legacyLevels = Array.from({ length: 11 }, (_, index) => ({
  multiplier: Math.min(195 * 2 ** index, 102_400),
  denominator: 2 ** (index + 1),
}));
const priorLevels = legacyLevels.slice(0, 10);
const levels = priorLevels.map(level => ({
  multiplier: returnUnits / 100 * level.denominator,
  denominator: level.denominator,
}));
const oddsVersion = 3;
const settings = { levels, legacyLevels, priorLevels, oddsVersion, maxStake, multiplierScale };

function state(wallet) {
  return {
    balanceCents: wallet.balanceCents,
    active: wallet.coinflip?.active ?? null,
    history: (wallet.coinflip?.history ?? []).slice(0, 12),
    settings,
  };
}

function applyPlay(wallet, play, divisor = 1, settle, openingFunding, draw = randomInt) {
  const game = wallet.coinflip ??= { active: null, history: [], receipts: {} };
  const recorded = game.receipts[play.id];
  const signature = [play.action, play.roundId, play.step, play.side, play.stake].join('|');
  if (recorded) {
    if (recorded.signature !== signature) return { error: 'That action ID has already been used.' };
    return { round: recorded.round, replayed: true, ...state(wallet) };
  }

  const opening = play.action === 'start';
  const tracksBalance = play.mode === 'balance' || play.demoBankroll;
  if (opening && game.active) return { error: 'Finish your active round first.' };
  if (!opening && (game.active?.id !== play.roundId || game.active.hits !== play.step ||
    game.active.stakeCents !== play.stake)) {
    return { error: 'This round has changed. Check the current result.' };
  }
  if (opening && tracksBalance && !openingFunding && wallet.balanceCents < play.stake) {
    return { error: 'Your play balance is too low for this stake.' };
  }
  const version = opening ? oddsVersion : game.active.oddsVersion;
  const schedule = version === oddsVersion ? levels : version === 2 ? priorLevels : legacyLevels;

  let round;
  if (play.action === 'cashout') {
    round = { ...game.active, status: 'paid', date: Date.now() };
  } else {
    const denominator = schedule[play.step].denominator * divisor;
    const won = draw(denominator) === 0;
    const landed = won ? play.side : sides.find(side => side !== play.side);
    const hits = play.step + Number(won);
    const multiplier = won ? schedule[hits - 1].multiplier : 0;
    round = {
      id: play.roundId,
      side: play.side,
      landed,
      hits,
      denominator,
      stakeCents: play.stake,
      multiplier,
      payoutCents: Math.floor(play.stake * multiplier / multiplierScale),
      status: !won ? 'lost' : hits === schedule.length ? 'paid' : 'active',
      date: Date.now(),
    };
    if (version) round.oddsVersion = version;
  }

  const funding = opening ? openingFunding : game.active.funding;
  if (funding) round.funding = funding;
  if (play.mode === 'balance' && funding) {
    const result = settle(round, funding);
    if (result.error) return result;
    Object.assign(round, result);
  } else if (tracksBalance) {
    const balance = wallet.balanceCents - (opening ? play.stake : 0) + (round.status === 'paid' ? round.payoutCents : 0);
    if (!Number.isSafeInteger(balance)) return { error: 'The play balance is at its limit.' };
    wallet.balanceCents = balance;
  }
  game.active = round.status === 'active' ? round : null;
  if (!game.active) game.history.unshift(round);
  game.receipts[play.id] = { signature, round };
  return { round, ...state(wallet) };
}

module.exports = { sides, settings, state, applyPlay };