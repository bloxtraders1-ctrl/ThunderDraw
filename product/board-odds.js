'use strict';

(() => {
  const originals = typeof module !== 'undefined' ? require('./originals-odds.js') : window.tdOriginals;
  const scale = 10_000;
  const mines = { size: 25, minimum: 1, maximum: 24 };
  const towers = {
    floors: 8,
    difficulties: {
      easy: { label: 'Easy', doors: 3, safe: 2 },
      medium: { label: 'Medium', doors: 2, safe: 1 },
      hard: { label: 'Hard', doors: 3, safe: 1 },
    },
  };
  const keno = {
    size: 40, drawCount: 10, maxPicks: 10,
    risks: {
      classic: { label: 'Classic' },
      low: { label: 'Low' },
      medium: { label: 'Medium' },
      high: { label: 'High' },
    },
  };

  function choose(n, k) {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    let count = 1;
    for (let i = 1; i <= k; i++) count = count * (n - i + 1) / i;
    return count;
  }

  const { returnUnits } = originals;
  const version = 2;

  function applyReturn(numerator, denominator, termsVersion) {
    if (termsVersion !== version) return Math.floor(9_900 * numerator / denominator);
    return Math.round(returnUnits * numerator / (100 * denominator)) * 100;
  }

  function minesMultiplier(hazards, cleared, termsVersion = version) {
    if (!cleared) return scale;
    return applyReturn(choose(mines.size, cleared), choose(mines.size - hazards, cleared), termsVersion);
  }

  function towersMultiplier(difficulty, cleared, termsVersion = version) {
    if (!cleared) return scale;
    const { doors, safe } = towers.difficulties[difficulty];
    return applyReturn(doors ** cleared, safe ** cleared, termsVersion);
  }

  // Reference curves by pick count, indexed by the number of matching tiles.
  // Stake Keno's published paytable supplies the curve, while kenoTable computes our amounts.
  const reference = {
    classic: [
      [0,3.96], [0,1.90,4.50], [0,1,3.10,10.40], [0,.80,1.80,5,22.50],
      [0,.25,1.40,4.10,16.50,36], [0,0,1,3.68,7,16.50,40],
      [0,0,.47,3,4.50,14,31,60], [0,0,0,2.20,4,13,22,55,70],
      [0,0,0,1.55,3,8,15,44,60,85], [0,0,0,1.40,2.25,4.50,8,17,50,80,100],
    ],
    low: [
      [.70,1.85], [0,2,3.80], [0,1.10,1.38,26], [0,0,2.20,7.90,90],
      [0,0,1.50,4.20,13,300], [0,0,1.10,2,6.20,100,700],
      [0,0,1.10,1.60,3.50,15,225,700], [0,0,1.10,1.50,2,5.50,39,100,800],
      [0,0,1.10,1.30,1.70,2.50,7.50,50,250,1000], [0,0,1.10,1.20,1.30,1.80,3.50,13,50,250,1000],
    ],
    medium: [
      [.40,2.75], [0,1.80,5.10], [0,0,2.80,50], [0,0,1.70,10,100],
      [0,0,1.40,4,14,390], [0,0,0,3,9,180,710],
      [0,0,0,2,7,30,400,800], [0,0,0,2,4,11,67,400,900],
      [0,0,0,2,2.50,5,15,100,500,1000], [0,0,0,1.60,2,4,7,26,100,500,1000],
    ],
    high: [
      [0,3.96], [0,0,17.10], [0,0,0,81.50], [0,0,0,10,259],
      [0,0,0,4.50,48,450], [0,0,0,0,11,350,710],
      [0,0,0,0,7,90,400,800], [0,0,0,0,5,20,270,600,900],
      [0,0,0,0,4,11,56,500,800,1000], [0,0,0,0,3.50,8,13,63,500,800,1000],
    ],
  };

  const kenoCache = new Map();
  function kenoTable(risk, picks) {
    const key = risk + ':' + picks;
    if (kenoCache.has(key)) return kenoCache.get(key);
    const weights = reference[risk][picks - 1];
    const outcomes = choose(keno.size, keno.drawCount);
    const ways = weights.map((_, hits) => choose(picks, hits) * choose(keno.size - picks, keno.drawCount - hits));
    // Preserve the published ceilings for the biggest prizes and fit the rest to the draw odds.
    const ceiling = risk === 'classic' ? 100 : 1_000;
    const budget = outcomes * returnUnits / 100;
    const fixed = weights.reduce((sum, weight, hits) => weight === ceiling ? sum + weight * 100 * ways[hits] : sum, 0);
    const flexible = weights.reduce((sum, weight, hits) => weight === ceiling ? sum : sum + weight * ways[hits], 0);
    const ratio = (budget - fixed) / flexible;
    const ideals = weights.map(weight => weight === ceiling ? weight * 100 : Math.min(ceiling * 100, weight * ratio));
    const base = ideals.map(Math.floor);
    const adjustable = ideals.flatMap((value, index) => value === base[index] ? [] : [index]);
    const baseTotal = base.reduce((sum, value, hits) => sum + ways[hits] * value, 0);
    let closest = base;
    let smallestError = Math.abs(budget - baseTotal);
    let closestTotal = baseTotal;
    for (let mask = 1; mask < 2 ** adjustable.length; mask++) {
      const candidate = base.slice();
      let total = baseTotal;
      for (const [bit, hits] of adjustable.entries()) {
        if (mask & (1 << bit)) {
          candidate[hits]++;
          total += ways[hits];
        }
      }
      const error = Math.abs(total - budget);
      if (error < smallestError && candidate.every((multiplier, hits) => !hits || multiplier >= candidate[hits - 1])) {
        closest = candidate;
        closestTotal = total;
        smallestError = error;
      }
    }
    // Resolve remaining rounding error with a small nudge to one paid outcome.
    for (const [hits, ideal] of ideals.entries()) {
      if (!ideal || weights[hits] === ceiling) continue;
      const adjustment = Math.round((budget - closestTotal) / ways[hits]);
      const adjusted = closest[hits] + adjustment;
      if (Math.abs(adjusted - ideal) > 3 || adjusted < Math.max(1, closest[hits - 1] ?? 0) ||
          adjusted > (closest[hits + 1] ?? ceiling * 100)) continue;
      const total = closestTotal + adjustment * ways[hits];
      if (Math.abs(total - budget) < smallestError) {
        closest[hits] = adjusted;
        closestTotal = total;
        smallestError = Math.abs(total - budget);
      }
    }
    const table = closest.map((cents, hits) => ({ hits, chance: ways[hits] / outcomes, multiplier: cents * 100 }));
    kenoCache.set(key, table);
    return table;
  }

  function payout(stake, multiplier) {
    return Number(BigInt(stake) * BigInt(multiplier) / BigInt(scale));
  }

  const odds = { scale, version, mines, towers, keno, minesMultiplier, towersMultiplier, kenoTable, payout };
  if (typeof module !== 'undefined') module.exports = odds;
  else window.tdBoardOdds = odds;
})();
