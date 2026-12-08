'use strict';

(() => {
  const returnUnits = 9_900;
  const upgradeReturnUnits = 9_750;
  const returnScale = 10_000;
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function upgradeTerms(target, stake, maxChance) {
    const rollRange = target * returnScale;
    const maxStake = Math.min(target - 1, Math.floor(rollRange * maxChance / (100 * upgradeReturnUnits)));
    return { rollRange, maxStake, winningTickets: stake * upgradeReturnUnits };
  }

  const odds = { returnUnits, returnScale, upgradeTerms, multiplierLabel: value => format.format(value) + '×' };
  if (typeof module !== 'undefined') module.exports = odds;
  else window.tdOriginals = odds;
})();
