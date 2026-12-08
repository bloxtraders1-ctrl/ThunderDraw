'use strict';

(() => {
  const format = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function markBalance(cents) {
    for (const value of document.querySelectorAll('[data-wallet-balance]')) value.textContent = format.format(cents / 100);
  }

  function markAffiliateBalance(cents) {
    for (const field of document.querySelectorAll('[data-affiliate-withdrawable]')) field.textContent = format.format(cents / 100);
    for (const form of document.querySelectorAll('[data-affiliate-withdraw-form]')) {
      form.elements.amount.max = (cents / 100).toFixed(2);
      form.querySelector('button[type="submit"]').disabled = !cents || form.hasAttribute('data-withdraw-locked') || form.hasAttribute('data-withdraw-busy');
    }
  }

  function markCashWithdrawal(cents, progress) {
    if (!progress) return;
    for (const bar of document.querySelectorAll('[data-wallet-progress]')) bar.value = progress.basisPoints;
    for (const label of document.querySelectorAll('[data-wallet-progress-percent]')) label.textContent = Math.floor(progress.basisPoints / 100) + '%';
    for (const label of document.querySelectorAll('[data-wallet-progress-left]')) {
      const next = progress.hasRemaining ? progress.left + ' left to wager' : 'Wagering complete';
      if (label.textContent !== next) label.textContent = next;
    }
    for (const breakdown of document.querySelectorAll('.td-withdraw-breakdown')) {
      breakdown.hidden = !progress.hasRemaining;
      for (const row of breakdown.querySelectorAll('[data-wallet-progress-source]')) {
        const amount = progress.bySource[row.dataset.walletProgressSource];
        row.hidden = !amount;
        row.querySelector('dd').textContent = amount || '';
      }
    }
    for (const form of document.querySelectorAll('[data-cash-withdraw-form]')) {
      form.elements.amount.max = (cents / 100).toFixed(2);
      form.toggleAttribute('data-withdraw-locked', !progress.allowed);
      form.querySelector('button[type="submit"]').disabled = !progress.allowed || form.hasAttribute('data-withdraw-busy');
    }
  }

  function viewWallet(panel, name) {
    const shown = name === 'promo' ? 'deposit' : name;
    for (const view of panel.querySelectorAll('[data-wallet-view]')) view.hidden = view.dataset.walletView !== shown;
    for (const form of panel.querySelectorAll('[data-deposit-content]')) {
      form.hidden = form.dataset.depositContent !== (name === 'promo' ? 'promo' : 'crypto');
    }
    for (const tab of panel.querySelectorAll('[data-wallet-tab]')) {
      if ([name, shown].includes(tab.dataset.walletTab)) tab.setAttribute('aria-current', 'true');
      else tab.removeAttribute('aria-current');
    }
    if (name === 'withdraw' || name === 'tip') void readWallet();
    if (name === 'history') {
      const history = panel.querySelector('[data-cash-history]');
      if (history) void loadPaymentHistory(history);
    }
  }

  async function loadPaymentHistory(history) {
    try {
      const response = await fetch('/en/wallet?tab=history', { cache: 'no-store' });
      if (!response.ok) return;
      const documentBody = new DOMParser().parseFromString(await response.text(), 'text/html');
      const contents = documentBody.querySelector('main [data-wallet-view="history"] > div');
      if (contents) history.replaceChildren(...contents.childNodes);
    } catch {}
  }

  function openWallet(tab) {
    const dialog = document.getElementById('td-deposit');
    if (!dialog?.showModal) return false;
    viewWallet(dialog, tab);
    if (!dialog.open) dialog.showModal();
    return true;
  }

  function markDepositOffer(form) {
    const tiers = JSON.parse(form.dataset.bonusTiers);
    const enabled = form.elements.depositType.value === 'bonus';
    form.querySelector('[data-deposit-offer-details]').hidden = !enabled;
    const input = form.elements.amount;
    const quote = form.querySelector('[data-deposit-bonus-quote]');
    input.min = enabled ? (tiers[0].minimum / 100).toFixed(2) : '5.00';
    quote.hidden = !enabled;
    if (!enabled) return;
    const cents = Math.round(input.valueAsNumber * 100);
    const tier = input.validity.valid && tiers.findLast(({ minimum }) => cents >= minimum);
    if (!tier) {
      quote.textContent = 'Enter an eligible deposit amount to see your bonus and required wagering.';
      return;
    }
    const award = Math.min(tier.cap ?? Infinity, Math.floor(cents * tier.rate / 100));
    const required = Math.ceil(cents * tier.wagering / 100);
    quote.textContent = '$' + format.format(award / 100) + ' bonus on approval · $' + format.format(required / 100) +
      ' qualifying wagering required (' + tier.wagering / 100 + '× the deposit).';
  }

  document.addEventListener('click', event => {
    const plain = !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
    const opener = event.target.closest('[data-open-deposit]');
    if (opener && plain && openWallet(opener.dataset.openDeposit || 'deposit')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const tab = event.target.closest('[data-wallet-tab]');
    if (tab && plain) {
      event.preventDefault();
      viewWallet(tab.closest('.td-deposit-panel'), tab.dataset.walletTab);
    }
    if (event.target.matches('.td-deposit-dialog')) event.target.close();
    const close = event.target.closest('[data-close-deposit]');
    if (close) close.closest('dialog').close();
  }, true);

  const walletRoute = document.querySelector('[data-cash-wallet-route]');
  if (walletRoute) {
    const promo = walletRoute.querySelector('[data-wallet-tab="promo"][aria-current]');
    const tab = promo ? 'promo' : walletRoute.querySelector('[data-wallet-tab][aria-current]')?.dataset.walletTab || 'deposit';
    const dialog = document.getElementById('td-deposit');
    const selector = tab === 'promo' ? '[data-deposit-content="promo"]' : '[data-wallet-view="' + tab + '"]';
    const message = walletRoute.querySelector(selector + ' [data-manual-wallet-status]');
    if (message?.textContent && dialog) {
      const status = dialog.querySelector(selector + ' [data-manual-wallet-status]');
      if (status) {
        status.textContent = message.textContent;
        status.toggleAttribute('data-error', message.hasAttribute('data-error'));
      }
    }
    openWallet(tab);
  }

  function syncDeposit(form, resetNetwork = false) {
    const currency = form.querySelector('[data-deposit-currency]');
    const network = form.querySelector('[data-deposit-network]');
    const address = form.querySelector('[data-receiving-address]');
    if (!currency || !network || !address) return false;
    for (const option of network.options) {
      option.disabled = option.hidden = option.dataset.currency !== currency.value || !option.dataset.address;
    }
    if (resetNetwork || !network.selectedOptions[0] || network.selectedOptions[0].disabled) {
      network.selectedIndex = Array.from(network.options).findIndex(option => !option.disabled);
    }
    const choice = network.selectedOptions[0];
    const valid = Boolean(choice && !choice.disabled && choice.dataset.currency === currency.value && choice.dataset.address);
    address.value = valid ? choice.dataset.address : '';
    for (const icon of form.querySelectorAll('[data-wallet-asset]')) icon.hidden = icon.dataset.walletAsset !== currency.value;
    for (const icon of form.querySelectorAll('[data-wallet-network]')) {
      icon.hidden = !valid || icon.dataset.walletNetwork !== network.value ||
        Boolean(icon.dataset.networkAsset && icon.dataset.networkAsset !== currency.value);
    }
    const label = form.querySelector('[data-deposit-route]');
    if (label) label.textContent = valid ? currency.value + ' on ' + network.value : 'No available network';
    const xrpNote = form.querySelector('[data-xrp-deposit-note]');
    if (xrpNote) xrpNote.hidden = !valid || currency.value !== 'XRP';
    const copy = form.querySelector('[data-copy-payment]');
    const submit = form.querySelector('button[type="submit"]');
    if (copy) copy.disabled = !valid;
    if (submit) submit.disabled = !valid;
    return valid;
  }

  function initDepositForms() {
    for (const form of document.querySelectorAll('[data-manual-wallet-form="deposit"]')) syncDeposit(form);
  }
  initDepositForms();
  window.addEventListener('pageshow', initDepositForms);
  document.addEventListener('change', event => {
    const input = event.target;
    if (input.matches('[data-deposit-currency], [data-deposit-network]')) {
      syncDeposit(input.form, input.matches('[data-deposit-currency]'));
      return;
    }
    if (input.matches('[data-deposit-choice]')) {
      viewWallet(input.closest('.td-deposit-panel'), 'deposit');
      if (input.form?.dataset.bonusTiers) markDepositOffer(input.form);
      return;
    }
    if (input.matches('[data-withdraw-network]')) {
      const tag = input.form.elements.tag;
      if (!tag) return;
      tag.disabled = !input.value.startsWith('XRP|');
      input.form.querySelector('[data-withdraw-tag]').hidden = tag.disabled;
      if (tag.disabled) tag.value = '';
    }
  }, true);

  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form.matches('[data-manual-wallet-form="deposit"]')) return;
    const previous = form.querySelector('[data-receiving-address]')?.value;
    const valid = syncDeposit(form);
    if (!valid || !previous || previous !== form.querySelector('[data-receiving-address]')?.value) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const status = form.querySelector('[data-manual-wallet-status]');
      if (status) {
        status.textContent = 'Review the current currency, network and address before submitting.';
        status.setAttribute('data-error', '');
      }
    }
  }, true);

  document.addEventListener('input', event => {
    const input = event.target;
    if (input.matches('[data-bonus-tiers] input[name="amount"]')) markDepositOffer(input.form);
  });
  window.addEventListener('pageshow', () => {
    for (const form of document.querySelectorAll('[data-bonus-tiers]')) markDepositOffer(form);
  });

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (form.matches('[data-promo-claim], [data-cash-tip]')) {
      const tip = form.hasAttribute('data-cash-tip');
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      if (button.disabled) return;
      const status = form.querySelector('[data-manual-wallet-status]');
      status.textContent = tip ? 'Sending tip…' : 'Checking code…';
      status.removeAttribute('data-error');
      button.disabled = true;
      try {
        const response = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' },
          body: new URLSearchParams(new FormData(form)) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || (tip ? 'Could not send the tip.' : 'Could not claim the code.'));
        status.textContent = tip ? 'Tip sent.' : result.replayed ? 'You already claimed this code.' :
          '$' + format.format(result.cents / 100) + ' added to your Wallet.';
        form.reset();
        if (tip) form.elements.id.value = crypto.randomUUID();
        window.dispatchEvent(new CustomEvent('td:wallet-balance', { detail: result.balanceCents }));
      } catch (error) {
        status.setAttribute('data-error', '');
        status.textContent = error.message || (tip ? 'Could not send the tip.' : 'Could not claim the code.');
      } finally {
        button.disabled = false;
      }
      return;
    }
    if (form.matches('[data-manual-wallet-form]')) {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      if (button.disabled) return;
      const deposit = form.dataset.manualWalletForm === 'deposit';
      const status = form.closest('[data-wallet-view]').querySelector('[data-manual-wallet-status]');
      button.disabled = true;
      if (!deposit) form.setAttribute('data-withdraw-busy', '');
      status.textContent = 'Submitting…';
      status.removeAttribute('data-error');
      try {
        const response = await fetch(form.action, {
          method: 'POST', headers: { Accept: 'application/json' },
          body: new URLSearchParams(new FormData(form))
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Could not submit the request.');
        status.textContent = !deposit ? 'Withdrawal requested.' : result.bonus
          ? 'Deposit submitted. Your $' + format.format(result.bonus.cents / 100) + ' bonus will credit on approval.'
          : 'Deposit submitted for review.';
        if (deposit) {
          form.elements.id.value = crypto.randomUUID();
          form.elements.reference.value = '';
          form.elements.amount.value = '';
          if (form.hasAttribute('data-bonus-tiers')) markDepositOffer(form);
        } else {
          form.reset();
          form.elements.id.value = crypto.randomUUID();
          form.elements.amount.max = (result.available / 100).toFixed(2);
          window.dispatchEvent(new CustomEvent('td:wallet-balance', { detail: result.available }));
          for (const field of document.querySelectorAll('[data-wallet-reserved]')) field.textContent = format.format(result.reserved / 100);
        }
      } catch (error) {
        status.setAttribute('data-error', '');
        status.textContent = error.message || 'Could not submit the request.';
      } finally {
        if (deposit) button.disabled = false;
        else {
          form.removeAttribute('data-withdraw-busy');
          void readWallet();
        }
      }
      return;
    }
    const cash = form.matches('[data-cash-withdraw-form]');
    const withdrawal = cash || form.matches('[data-affiliate-withdraw-form]');
    if (!withdrawal && !form.matches('[data-deposit-form]')) return;
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const status = form.querySelector(cash ? '[data-cash-withdraw-status]' : withdrawal ? '[data-affiliate-withdraw-status]' : '[data-deposit-status]');
    const action = withdrawal ? 'withdrawal' : 'deposit';
    button.disabled = true;
    if (withdrawal) form.setAttribute('data-withdraw-busy', '');
    status.textContent = 'Submitting ' + action + '…';
    status.removeAttribute('data-error');
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(form))
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'The ' + action + ' could not be submitted.');
      form.elements.amount.value = '';
      if (withdrawal) {
        ++update;
        form.elements.id.value = crypto.randomUUID();
        markAffiliateBalance(result.affiliateWithdrawableCents);
        markCashWithdrawal(result.balanceCents, result.withdrawal);
        window.dispatchEvent(new CustomEvent('td:wallet-balance', { detail: result.balanceCents }));
        status.textContent = 'Withdrawal requested. Check Payment history for its status.';
      } else {
        form.elements.reference.value = '';
        if (form.hasAttribute('data-bonus-tiers')) markDepositOffer(form);
        status.textContent = result.status === 'approved' ? 'This transfer has already been credited.'
          : result.bonus ? 'Deposit submitted. Your $' + format.format(result.bonus.cents / 100) + ' bonus will credit on approval.'
          : 'Deposit submitted for review. Check Payment history for its status.';
      }
    } catch (error) {
      status.setAttribute('data-error', '');
      status.textContent = error.message || 'The ' + action + ' could not be submitted.';
      if (cash) void readWallet();
    } finally {
      if (withdrawal) {
        form.removeAttribute('data-withdraw-busy');
        for (const key of ['otp', 'transactionPassword']) {
          if (form.elements[key]) form.elements[key].value = '';
        }
      }
      button.disabled = withdrawal && (Number(form.elements.amount.max) <= 0 || form.hasAttribute('data-withdraw-locked'));
    }
  });

  let update = 0;
  async function readWallet() {
    const current = ++update;
    try {
      const response = await fetch('/api/account/wallet', { cache: 'no-store' });
      if (!response.ok) return;
      const wallet = await response.json();
      if (current !== update) return;
      markBalance(wallet.cashBalanceCents);
      if (Number.isSafeInteger(wallet.reservedCents)) {
        const required = wallet.bonusRemaining || 0;
        for (const field of document.querySelectorAll('[data-wallet-reserved]')) field.textContent = format.format(wallet.reservedCents / 100);
        for (const progress of document.querySelectorAll('[data-wallet-bonus-progress]')) {
          progress.textContent = required ? '$' + format.format(required / 100) + ' in qualifying wagers left before withdrawal.' : 'Wagering complete';
        }
        for (const bar of document.querySelectorAll('[data-cash-wager-progress]')) bar.value = wallet.bonusProgress ?? 100;
        for (const rate of document.querySelectorAll('[data-cash-wager-rate]')) {
          rate.textContent = (wallet.bonusProgress ?? 100) + '%';
        }
        for (const notice of document.querySelectorAll('[data-wallet-deposit-required]')) notice.hidden = wallet.hasApprovedDeposit;
        for (const form of document.querySelectorAll('[data-manual-wallet-form="withdraw"]')) {
          form.elements.amount.max = (wallet.cashBalanceCents / 100).toFixed(2);
          form.querySelector('button[type="submit"]').disabled = Boolean(!wallet.hasApprovedDeposit || required ||
            form.hasAttribute('data-withdraw-busy') ||
            wallet.cashBalanceCents < Number(form.dataset.minimumWithdrawal));
        }
      }
      markAffiliateBalance(wallet.affiliateWithdrawableCents);
      markCashWithdrawal(wallet.cashBalanceCents, wallet.withdrawal);
      for (const [attribute, value] of [['data-playable-balance', wallet.balanceCents], ['data-credit-balance', wallet.creditCents]]) {
        for (const field of document.querySelectorAll('[' + attribute + ']')) field.textContent = format.format(value / 100);
      }
    } catch {}
  }
  function refresh(event) {
    const funded = document.querySelector('[data-playable-balance]');
    const hasBalance = Number.isSafeInteger(event.detail);
    if (hasBalance) {
      ++update;
      markBalance(event.detail);
    }
    if (!hasBalance || funded || document.querySelector('dialog[open] [data-wallet-view="withdraw"]:not([hidden]), .td-wallet-page [data-wallet-view="withdraw"]:not([hidden])')) void readWallet();
  }
  for (const eventName of ['td:game-balance', 'td:wallet-balance']) window.addEventListener(eventName, refresh);
})();
