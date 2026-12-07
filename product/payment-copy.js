'use strict';

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-copy-payment]');
  if (!button || button.disabled) return;
  const field = button.closest('[data-payment-copy]').querySelector('[data-payment-value]');
  const value = field.value ?? field.textContent;
  const label = button.textContent;
  button.disabled = true;
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = 'Copied';
  } catch {
    if (typeof field.select === 'function') {
      field.focus();
      field.select();
    } else {
      const range = document.createRange();
      range.selectNodeContents(field);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    button.textContent = 'Selected';
  }
  setTimeout(() => {
    button.textContent = label;
    button.disabled = false;
  }, 1400);
});
