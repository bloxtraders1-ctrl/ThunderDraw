'use strict';

const { randomInt } = require('node:crypto');
const { withTesterPackOdds } = require('./pack-opening.cjs');

const formats = {
  'Solo 2': [1, 1], 'Solo 3': [1, 1, 1], 'Solo 4': [1, 1, 1, 1], 'Solo 6': [1, 1, 1, 1, 1, 1],
  '2v2': [2, 2], '2v2v2': [2, 2, 2], '3v3': [3, 3],
};
const modes = ['Normal', 'Jackpot', 'Terminal', 'Share', 'Sprint'];
const speeds = ['Normal', 'Fast', 'Turbo'];
const seatCount = format => formats[format].reduce((sum, size) => sum + size, 0);

function validate(config, packs) {
  const { ids, mode, format, speed, inverted, lastChance } = config;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 1000 || !ids.every(id => packs.has(id))) {
    throw Error('Select between 1 and 1000 packs.');
  }
  if (!modes.includes(mode) || !Object.hasOwn(formats, format) || !speeds.includes(speed) ||
      typeof inverted !== 'boolean' || typeof lastChance !== 'boolean') {
    throw Error('Choose valid battle settings.');
  }
  return { ids, mode, format, speed, inverted, lastChance };
}

function splitPool(pool, winners, count) {
  const remainder = pool % winners.length;
  const each = Math.floor(pool / winners.length);
  const payouts = Array(count).fill(0);
  winners.forEach((player, index) => { payouts[player] = each + Number(index < remainder); });
  return payouts;
}

const scoreRound = (round, teams) => teams.map(team =>
  team.reduce((sum, player) => sum + round.draws[player].cents, 0));

function jackpotWeights(scores, inverted) {
  return inverted ? scores.map(score => 1 / Math.max(1, score)) : scores;
}

function normalizeWeights(weights, total) {
  return weights.map(weight => total ? weight / total : 1 / weights.length);
}

function jackpotRoundChances(config, result) {
  const legacy = config.inverted && !result.reciprocalOdds;
  const totals = result.teams.map(() => 0);
  return result.rounds.map((round, index) => {
    if (index === result.rounds.length - 1) return result.chances;
    const points = scoreRound(round, result.teams);
    points.forEach((value, team) => { totals[team] += value; });
    const scores = config.lastChance ? points : totals;
    const highest = legacy ? Math.max(...scores) : 0;
    const weights = legacy ? scores.map(score => highest - score + 1) : jackpotWeights(scores, config.inverted);
    return normalizeWeights(weights, weights.reduce((sum, weight) => sum + weight, 0));
  });
}

function settle(config, rounds, teams, roll = randomInt) {
  const count = teams.flat().length;
  const total = Array(count).fill(0);
  for (const round of rounds) {
    round.draws.forEach((item, index) => { total[index] += item.cents; });
  }
  const scoringRounds = (config.mode === 'Terminal' || config.lastChance) ? rounds.slice(-1) : rounds;
  const roundScores = scoringRounds.map(round => scoreRound(round, teams));
  const teamScores = teams.map((_, team) => roundScores.reduce((sum, round) => sum + round[team], 0));
  const extreme = config.inverted ? Math.min : Math.max;
  const scores = teamScores;
  let chances = null;
  let winningTeams;
  let jackpotPosition;
  const reciprocalOdds = config.mode === 'Jackpot' && config.inverted;

  switch (config.mode) {
    case 'Jackpot': {
      const weights = jackpotWeights(scores, config.inverted);
      const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
      chances = normalizeWeights(weights, totalWeight);
      const intervals = totalWeight ? weights : weights.map(() => 1);
      const range = totalWeight || teams.length;
      const precision = 2 ** 47;
      let ticket = reciprocalOdds ? roll(precision) / precision * range : roll(range);
      let winner = 0;
      while (ticket >= intervals[winner]) { ticket -= intervals[winner]; winner++; }
      winningTeams = [winner];
      jackpotPosition = (ticket + (reciprocalOdds ? 0 : .5)) / intervals[winner];
      break;
    }
    case 'Share': winningTeams = teams.map((_, index) => index); break;
    case 'Sprint': {
      scores.fill(0);
      for (const round of roundScores) {
        const best = extreme(...round);
        round.forEach((points, index) => { if (points === best) scores[index]++; });
      }
      winningTeams = scores.flatMap((score, index) => score === Math.max(...scores) ? [index] : []);
      break;
    }
    default: winningTeams = scores.flatMap((score, index) => score === extreme(...scores) ? [index] : []);
  }
  const pool = total.reduce((sum, cents) => sum + cents, 0);
  return { total, scores, chances, winningTeams, pool, payouts: splitPool(pool, winningTeams.flatMap(index => teams[index]), count),
    ...(jackpotPosition === undefined ? {} : { jackpotPosition }),
    ...(reciprocalOdds ? { reciprocalOdds } : {}) };
}

function makeBattle(config, packs, occupants = [], roll = randomInt, divisorForSeat = () => 1) {
  const teams = [];
  let seat = 0;
  for (const size of formats[config.format]) {
    teams.push(Array.from({ length: size }, () => seat++));
  }
  const players = Array.from({ length: seat }, (_, index) => occupants[index]?.name || (index === 0 ? 'You' : 'Bot ' + index));
  const rounds = config.ids.map(id => {
    const pack = packs.get(id);
    const draws = players.map((_, seatIndex) => {
      const divisor = divisorForSeat(seatIndex) || 1;
      const source = divisor > 1 ? withTesterPackOdds(pack, divisor) : pack;
      let ticket = roll(source.weight);
      const item = source.drops.find(drop => (ticket -= drop.weight) < 0);
      return { name: item.name, cents: item.cents, image: item.image, chance: item.weight / source.weight };
    });
    return { id, name: pack.name, draws };
  });
  return { players, teams, rounds, ...settle(config, rounds, teams, roll) };
}

module.exports = { formats, modes, speeds, seatCount, validate, makeBattle, settle, jackpotRoundChances };