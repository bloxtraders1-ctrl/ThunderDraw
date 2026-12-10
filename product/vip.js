'use strict';

(() => {
  const page = document.querySelector('.td-vip');
  if (!page) return;
  page.addEventListener('click', event => {
    const button = event.target.closest('[data-vip-popup]');
    if (button) window.tdInfoDialog.open(document.getElementById(button.dataset.vipPopup), button);
  });

  const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
  const readoutMotion = new WeakMap();

  function setReadout(output, value) {
    if (output.textContent === value) return;
    output.textContent = value;
    if (!motion.matches || !output.animate) return;
    readoutMotion.get(output)?.cancel();
    readoutMotion.set(output, output.animate(
      [{ opacity: .55, transform: 'translateY(3px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 160, easing: 'ease-out' }
    ));
  }

  function paintRange(range) {
    const min = Number(range.min);
    const span = Number(range.max) - min;
    range.style.setProperty('--vip-fill', `${span > 0 ? (range.valueAsNumber - min) / span * 100 : 0}%`);
  }

  const explorer = document.querySelector('[data-vip-explorer]');
  if (explorer) {
    const slider = explorer.querySelector('input');
    const output = explorer.querySelector('output');
    const cards = [...document.querySelectorAll('[data-vip-target]')];

    function showMilestone() {
      const selected = cards[slider.valueAsNumber];
      if (!selected) return;
      const { vipTarget, vipReward } = selected.dataset;
      const description = 'Wager ' + vipTarget + ' · Earn ' + vipReward;
      output.querySelector('[data-milestone-target]').textContent = vipTarget;
      output.querySelector('[data-milestone-reward]').textContent = vipReward;
      paintRange(slider);
      slider.setAttribute('aria-valuetext', description);
    }

    slider.addEventListener('input', showMilestone);
    showMilestone();
    explorer.hidden = false;
  }

  const bountyExplorer = document.querySelector('[data-bounty-explorer]');
  if (bountyExplorer) {
    const fieldset = bountyExplorer.querySelector('.td-vip-bounty-picks');
    const range = fieldset.querySelector('input');
    const buttons = [...fieldset.querySelectorAll('[data-bounty-option]')];
    const amount = bountyExplorer.querySelector('[data-bounty-amount]');
    const reward = bountyExplorer.querySelector('[data-bounty-reward]');

    function showBounty() {
      const selected = buttons[range.valueAsNumber];
      if (!selected) return;
      setReadout(amount, selected.dataset.amount);
      setReadout(reward, selected.dataset.reward);
      const target = bountyExplorer.querySelector('[data-bounty-target]');
      if (target) target.value = selected.dataset.target;
      paintRange(range);
      range.setAttribute('aria-valuetext', selected.getAttribute('aria-label'));
      for (const button of buttons) button.setAttribute('aria-pressed', String(button === selected));
    }

    for (const button of buttons) {
      button.addEventListener('click', () => {
        range.value = button.dataset.bountyOption;
        showBounty();
      });
    }
    range.addEventListener('input', showBounty);
    showBounty();
    fieldset.hidden = false;
  }

  const rankExplorer = document.querySelector('[data-vip-ranks]');
  if (rankExplorer) {
    const picker = rankExplorer.querySelector('fieldset');
    const levelPicker = rankExplorer.querySelector('[data-vip-level-picker]');
    const select = levelPicker.querySelector('select');
    const choices = Array.from(select.options);
    const result = rankExplorer.querySelector('.td-vip-rank-result');
    const name = result.querySelector('[data-vip-rank-name]');
    const level = result.querySelector('[data-vip-rank-level]');
    const target = result.querySelector('[data-vip-rank-target]');
    const pack = result.querySelector('[data-vip-rank-pack]');
    const emblems = Array.from(rankExplorer.querySelectorAll('[data-vip-emblem]'));

    function showLevel() {
      const option = select.selectedOptions[0];
      const { target: requirement, packSlot, packName } = option.dataset;
      name.textContent = option.textContent;
      level.textContent = 'Level ' + option.value;
      target.textContent = requirement;
      pack.href = '/en/raffles/packs/' + packSlot;
      pack.textContent = packName;
      for (const emblem of emblems) emblem.toggleAttribute('data-selected', emblem.dataset.vipEmblem === option.value);
    }

    function showFamily(family, previousLevel) {
      const levels = choices.filter(option => option.dataset.family === family);
      select.textContent = '';
      select.append(...levels);
      select.value = levels.some(option => option.value === previousLevel) ? previousLevel : levels[0].value;
      select.disabled = levels.length === 1;
      showLevel();
    }

    picker.addEventListener('change', event => showFamily(event.target.value));
    select.addEventListener('change', showLevel);
    showFamily(picker.querySelector(':checked').value, select.value);
    picker.hidden = false;
    levelPicker.hidden = false;
  }

  const weightPicker = document.querySelector('[data-vip-weight-picker]');
  if (weightPicker) {
    const outcomes = Array.from(document.querySelectorAll('[data-vip-weight-credit]'))
      .map(output => ({ output, amounts: output.dataset.vipWeightCredit.split('|') }));
    weightPicker.addEventListener('change', event => {
      for (const { output, amounts } of outcomes) setReadout(output, amounts[Number(event.target.value)]);
    });
  }
})();
