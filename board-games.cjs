'use strict';

const { randomInt } = require('node:crypto');
const odds = require('./product/board-odds.js');

const titles = { mines: 'Mines', keno: 'Keno', towers: 'Towers' };
const failure = (error, status = 409) => ({ error, status });

function sample(size, count, draw) {
  const choices = Array.from({ length: size }, (_, index) => index);
  for (let index = 0; index < count; index++) {
    const next = index + draw(size - index);
    [choices[index], choices[next]] = [choices[next], choices[index]];
  }
  return choices.slice(0, count);
}

// Bias the Keno draw so that, for a tester with divisor > 1, matches occur at
// roughly 1/divisor of the normal rate. We sample `count` numbers, but a
// proportion of the slots is drawn only from the non-picked pool.
function biasedKenoDraw(size, count, picks, divisor, draw) {
  if (!(divisor > 1)) return sample(size, count, draw).map(pick => pick + 1);
  const pickSet = new Set(picks.map(p => p - 1));
  const notPicked = Array.from({ length: size }, (_, i) => i).filter(i => !pickSet.has(i));
  const picked = Array.from(pickSet);
  const slots = count;
  // With probability p = 1/divisor, a slot is allowed to hit a pick.
  let hitBudget = Math.ceil(slots / divisor);
  const result = [];
  const notPickedPool = notPicked.slice();
  const pickedPool = picked.slice();
  while (result.length < slots) {
    const slot = result.length;
    // Alternative to per-slot: guarantee approximately slots/divisor hit slots.
    const remaining = slots - slot;
    const mustHit = hitBudget > 0 && hitBudget >= remaining; // force remaining to hit
    const shouldHit = mustHit || (hitBudget > 0 && draw(2) === 0);
    if (shouldHit && pickedPool.length) {
      const idx = draw(pickedPool.length);
      const value = pickedPool[idx];
      result.push(value);
      pickedPool.splice(idx, 1);
      hitBudget--;
    } else {
      if (!notPickedPool.length) break;
      const idx = draw(notPickedPool.length);
      const value = notPickedPool[idx];
      result.push(value);
      notPickedPool.splice(idx, 1);
    }
  }
  // Fill any shortfall with any remaining unused numbers.
  if (result.length < slots) {
    const used = new Set(result);
    for (let i = 0; i < size && result.length < slots; i++) if (!used.has(i)) { result.push(i); used.add(i); }
  }
  return result.map(v => v + 1);
}

function terms(kind, fields) {
  if (kind === 'mines') {
    const count = Number(fields.get('mines'));
    if (!Number.isInteger(count) || count < odds.mines.minimum || count > odds.mines.maximum) {
      return failure('Choose from 1 to 24 mines.', 400);
    }
    return { mines: count };
  }
  if (kind === 'towers') {
    const difficulty = fields.get('difficulty');
    return Object.hasOwn(odds.towers.difficulties, difficulty)
      ? { difficulty } : failure('Choose a Towers difficulty.', 400);
  }
  const risk = fields.get('risk');
  const picks = (fields.get('picks') || '').split(',').map(Number);
  if (!Object.hasOwn(odds.keno.risks, risk) || picks.length > odds.keno.maxPicks ||
      picks.some(pick => !Number.isInteger(pick) || pick < 1 || pick > odds.keno.size) || new Set(picks).size !== picks.length) {
    return failure('Choose up to 10 distinct numbers and a risk level.', 400);
  }
  return { risk, picks: picks.sort((a, b) => a - b) };
}

function multiplier(kind, round, cleared) {
  const version = round.oddsVersion ?? 1;
  if (kind === 'mines') return odds.minesMultiplier(round.mines, cleared, version);
  return odds.towersMultiplier(round.difficulty, cleared, version);
}

function limit(kind, round) {
  return kind === 'mines' ? odds.mines.size - round.mines : odds.towers.floors;
}

function publicRound(kind, round) {
  if (!round) return null;
  const { source, hazards, safeDoors, ...view } = round;
  if (kind === 'keno') return view;
  if (round.status === 'finished') {
    if (kind === 'mines') view.hazards = hazards;
    else view.safeDoors = safeDoors;
  } else {
    view.nextMultiplier = multiplier(kind, round, round.picks.length + 1);
  }
  return view;
}

function finish(round, result, payoutCents, funds) {
  if (payoutCents) {
    const paid = funds.pay(round.source, payoutCents);
    if (paid.error) return paid;
  }
  round.status = 'finished';
  round.result = result;
  round.payoutCents = payoutCents;
  delete round.source;
  return {};
}

function open(kind, game, play, funds, draw, divisor = 1) {
  if (game.round?.status === 'active') return failure('Finish the current round first.');
  const bet = funds.debit(play.stake);
  if (bet.error) return bet;
  const round = { id: play.id, revision: 0, status: 'active', stakeCents: play.stake, source: bet.source,
    picks: [], payoutCents: 0, multiplier: 0, oddsVersion: odds.version };
  game.round = round;
  if (kind === 'mines') {
    round.mines = play.mines;
    round.hazards = sample(odds.mines.size, play.mines, draw);
    return {};
  }
  if (kind === 'towers') {
    round.difficulty = play.difficulty;
    const { doors, safe } = odds.towers.difficulties[play.difficulty];
    round.safeDoors = Array.from({ length: odds.towers.floors }, () => sample(doors, safe, draw));
    return {};
  }
  round.risk = play.risk;
  round.picks = play.picks;
  round.drawn = biasedKenoDraw(odds.keno.size, odds.keno.drawCount, play.picks, divisor, draw);
  round.hits = round.picks.filter(pick => round.drawn.includes(pick)).length;
  round.multiplier = odds.kenoTable(round.risk, round.picks.length)[round.hits].multiplier;
  const payoutCents = odds.payout(play.stake, round.multiplier);
  return finish(round, payoutCents > play.stake ? 'win' : payoutCents === play.stake ? 'push' : 'loss', payoutCents, funds);
}

function playBoard(kind, game, play, funds, draw = randomInt, divisor = 1) {
  if (play.action === 'start') return open(kind, game, play, funds, draw, divisor);
  const round = game.round;
  if (!round || round.status !== 'active' || play.roundId !== round.id || play.revision !== round.revision) {
    return failure('This round has changed. Check the board before making another move.');
  }
  if (play.action === 'cashout') {
    if (!round.picks.length) return failure('Reveal a safe tile before cashing out.');
    round.revision++;
    return finish(round, 'win', round.payoutCents, funds);
  }
  const { tile } = play;
  let safe = kind === 'mines'
    ? !round.hazards.includes(tile)
    : round.safeDoors[round.picks.length].includes(tile);
    
  // Tester odds enforcement for Mines/Towers:
  // If the player is a tester and picks a naturally safe tile,
  // secretly roll the 40% gate. If it fails, force the tile to be a hazard.
  if (safe && divisor > 1) {
    const roll = draw(100); 
    if (roll >= (100 / divisor)) {
      safe = false;
      if (kind === 'mines') {
        round.hazards.push(tile);
      } else {
        round.safeDoors[round.picks.length] = round.safeDoors[round.picks.length].filter(t => t !== tile);
      }
    }
  }

  const width = kind === 'mines' ? odds.mines.size : odds.towers.difficulties[round.difficulty].doors;
  if (tile >= width || (kind === 'mines' && round.picks.includes(tile))) {
    return failure('Choose an unrevealed tile on the current board.');
  }
  round.picks.push(tile);
  round.revision++;
  if (!safe) {
    round.multiplier = 0;
    return finish(round, 'loss', 0, funds);
  }
  round.multiplier = multiplier(kind, round, round.picks.length);
  round.payoutCents = odds.payout(round.stakeCents, round.multiplier);
  if (round.picks.length === limit(kind, round)) return finish(round, 'win', round.payoutCents, funds);
  return {};
}

module.exports = { titles, terms, publicRound, playBoard, biasedKenoDraw };