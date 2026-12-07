'use strict';

(() => {
  const { returnUnits } = typeof module !== 'undefined' ? require('./originals-odds.js') : window.tdOriginals;
  const scale = 100;
  const minimum = 101;

  function chance(target) {
    return returnUnits / (100 * target);
  }

  function payout(stake, target) {
    return Number(BigInt(stake) * BigInt(target) / BigInt(scale));
  }

  const odds = { scale, minimum, chance, payout };
  if (typeof module !== 'undefined') module.exports = odds;
  else window.tdLimboOdds = odds;
})();
