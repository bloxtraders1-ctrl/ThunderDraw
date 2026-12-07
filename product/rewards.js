'use strict';

(() => {
  const page = document.querySelector('[data-reward-clock]');
  if (!page) return;
  const serverTime = Number(page.dataset.rewardClock);
  const opened = performance.now();
  let timers = Array.from(page.querySelectorAll('[data-reward-deadline]'));
  const count = page.querySelector('.td-reward-ready-count');

  function tick() {
    const now = serverTime + performance.now() - opened;
    let updated = false;
    timers = timers.filter(timer => {
      const seconds = Math.max(0, Math.ceil((Number(timer.dataset.rewardDeadline) - now) / 1000));
      if (seconds > 0) {
        const value = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
          .map(part => String(part).padStart(2, '0')).join(':');
        if (timer.textContent !== value) timer.textContent = value;
        return true;
      }
      const card = timer.closest('.td-daily-pack, .td-daily-shortcut');
      if (card.matches('.td-daily-pack')) card.dataset.rewardState = 'ready';
      card.querySelector('[data-pack-cooldown]').hidden = true;
      card.querySelector('[data-pack-open]').hidden = false;
      updated = true;
      return false;
    });
    if (updated) {
      const ready = page.querySelectorAll('.td-daily-pack[data-reward-state="ready"]').length;
      count.textContent = ready + ' ready to open';
      const total = page.querySelector('.td-level-ready');
      total.querySelector('strong').textContent = ready;
      total.lastChild.textContent = ready === 1 ? ' pack ready' : ' packs ready';
    }
    if (timers.length) setTimeout(tick, 1000);
  }
  tick();
})();
