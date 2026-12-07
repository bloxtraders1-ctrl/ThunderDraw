'use strict';

const countdown = document.querySelector('[data-race-end]');
if (countdown) {
  const units = [...countdown.querySelectorAll('[data-race-unit]')];
  const duration = Number(countdown.dataset.raceEnd) - Number(countdown.dataset.raceNow);
  const loadedAt = performance.now();
  function renderRaceTime() {
    const seconds = Math.max(0, Math.ceil((duration - (performance.now() - loadedAt)) / 1000));
    const values = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
    units.forEach((unit, index) => { unit.textContent = String(values[index]).padStart(2, '0'); });
    if (seconds === 0) location.replace(countdown.dataset.raceNext || '/en/race');
    else setTimeout(renderRaceTime, 250);
  }
  renderRaceTime();
}
