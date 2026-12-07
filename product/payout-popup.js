'use strict';

window.tdPayoutPopup = function payoutPopup(stage) {
  let layer;
  let heading;
  let multiple;
  let value;
  let detail;
  let timer;

  function close() {
    clearTimeout(timer);
    if (layer) layer.hidden = true;
  }

  function mount() {
    layer = document.createElement('div');
    layer.className = 'td-payout-layer';
    layer.hidden = true;
    layer.innerHTML = `<div class="td-payout-card" role="group" aria-label="Round payout">
      <button class="td-payout-dismiss" type="button" aria-label="Dismiss payout">×</button>
      <p data-payout-heading></p>
      <strong data-payout-multiple></strong>
      <span data-payout-value></span>
      <span data-payout-detail></span>
    </div>`;
    heading = layer.querySelector('[data-payout-heading]');
    multiple = layer.querySelector('[data-payout-multiple]');
    value = layer.querySelector('[data-payout-value]');
    detail = layer.querySelector('[data-payout-detail]');
    layer.querySelector('button').addEventListener('click', close);
    layer.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        close();
      }
    });
    stage.append(layer);
  }

  return {
    close,
    show({ label = 'Win', amount, multiplier, item = '', demo = false, compact = false, delay = 0 }) {
      close();
      if (!layer) mount();
      heading.textContent = demo ? 'Demo · ' + label : label;
      multiple.textContent = multiplier;
      value.textContent = amount;
      detail.textContent = item;
      detail.hidden = !item;
      layer.toggleAttribute('data-compact', compact);
      layer.toggleAttribute('data-return', label === 'Payout');
      if (delay) timer = setTimeout(() => { layer.hidden = false; }, delay);
      else layer.hidden = false;
    },
  };
};
