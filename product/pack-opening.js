'use strict';

(() => {
  const input = document.getElementById('td-pack-context');
  if (!input) return;
  const state = JSON.parse(input.textContent);
  const odds = new Map((state.dropOdds || []).map(({ name, cents, probability }) =>
    [JSON.stringify([name, cents]), probability]));
  let receipt = '';
  let lastPayout = null;
  let pendingBalanceCents = null;
  let borrow = 0;
  let requestBorrow = 0;
  const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

  function borrowPrice(percent) {
    return money.format(Math.ceil(state.priceCents * (100 - percent) / 100) / 100);
  }

  function selectBorrow(value) {
    if (!receipt) borrow = Number(value);
    return borrow;
  }

  function canBorrow() { return !state.demoOnly && !state.reward && !state.streamer && state.priceCents > 0; }

  function borrowButton({ jsx }, percent, expanded, setExpanded, busy) {
    if (!canBorrow()) return null;
    return jsx('button', { type: 'button', className: 'td-pack-borrow-button',
      'aria-expanded': expanded, 'aria-controls': 'td-pack-borrow-panel',
      'data-active': percent > 0 || undefined, disabled: busy || Boolean(receipt),
      onClick: () => setExpanded(!expanded),
      children: percent ? 'Borrow ' + percent + '%' : 'Borrow' });
  }

  function borrowPanel({ jsx, jsxs }, percent, onChange, expanded, busy) {
    if (!canBorrow()) return null;
    const active = percent || 20;
    return jsx('div', { id: 'td-pack-borrow-panel', className: 'td-pack-borrow-panel', 'data-expanded': expanded,
      inert: expanded ? undefined : true, 'aria-hidden': !expanded, children: jsxs('div', { className: 'td-pack-borrow-inner', children: [
      jsxs('div', { className: 'td-pack-borrow-heading', children: [jsx('label', { htmlFor: 'td-borrow-range', children: 'Borrow percentage' }),
        jsx('strong', { children: percent ? percent + '%' : 'Off' }),
        jsx('button', { type: 'button', disabled: busy || Boolean(receipt), onClick: () => onChange(selectBorrow(percent ? 0 : active)), children: percent ? 'Turn off' : 'Use 20%' })] }),
      jsx('input', { id: 'td-borrow-range', type: 'range', min: 20, max: 80, step: 1, value: active,
        disabled: busy || Boolean(receipt), 'aria-valuetext': percent ? percent + '% borrowed' : 'Off; adjust to borrow',
        onChange: event => onChange(selectBorrow(event.target.value)) }),
      jsxs('div', { className: 'td-pack-borrow-scale', children: [jsx('span', { children: '20%' }), jsx('span', { children: '80%' })] }),
      jsx('p', { 'aria-live': 'polite', children: percent ? 'Pay ' + borrowPrice(percent) + ' · receive ' + (100 - percent) + '% of the drop value.' : 'Borrow is off. Pay the full price and receive the full drop value.' })
    ] }) });
  }

  if (state.streamer) {
    window.addEventListener('DOMContentLoaded', () => {
      const bar = document.createElement('aside');
      bar.className = 'td-pack-streamer-mode';
      const back = document.createElement('a');
      back.href = '/en/streamer#stream-balance';
      back.textContent = '← Streamer Dashboard';
      bar.append(back, document.createTextNode(state.streamer === 'claim' ? 'Opening with streamer balance' : state.streamer === 'practice'
        ? 'Practice opening · play credit only' : 'Opening with existing session funds · cash and play credit'));
      const main = document.querySelector('main');
      if (main) main.prepend(bar);
      else document.body.prepend(bar);
    }, { once: true });
  }

  function notice(message = '') {
    let region = document.getElementById('td-pack-notice');
    if (!region && message) {
      region = document.createElement('p');
      region.id = 'td-pack-notice';
      region.className = 'td-pack-notice';
      region.setAttribute('role', 'status');
      document.body.append(region);
    }
    if (region) {
      region.hidden = !message;
      region.textContent = message;
    }
  }

  function signIn() {
    const button = document.querySelector('[data-auth-open="signin"]');
    if (button) button.click();
    else location.assign('/en/account');
  }

  async function request(path, headers, body) {
    const response = await (window.tdFairness?.request || fetch)(path, { method: 'POST', headers, body });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status < 500) receipt = '';
      throw new Error(result?.message || 'Pack opening failed. Try again.');
    }
    if (!result) throw new Error('The pack result did not load. Try again.');
    return result;
  }

  async function open() {
    notice();
    if (!receipt) {
      receipt = crypto.randomUUID();
      requestBorrow = borrow;
    }
    const headers = { Accept: 'application/json', 'X-Open-Request': receipt };
    const query = new URLSearchParams();
    if (state.streamer) query.set('streamer', 1);
    if (requestBorrow) query.set('borrow', requestBorrow);
    const result = state.reward
      ? await request('/api/account/rewards', headers, new URLSearchParams({ action: state.reward, level: state.level }))
      : await request('/api/packs/' + state.packId + '/open?' + query, headers);
    receipt = '';
    lastPayout = result.practice || result.streamerBalance || result.promoPayout ? result : null;
    const cents = result.cashBalanceCents ?? result.balanceCents;
    // The receipt is already settled on the server. Publish its wallet total when the reel reveals the drop.
    pendingBalanceCents = Number.isSafeInteger(cents) ? cents : null;
    return (state.reward ? result.items : [result]).map(tdDrop => ({ tdDrop }));
  }

  function syncBalance() {
    if (pendingBalanceCents === null) return;
    const cents = pendingBalanceCents;
    pendingBalanceCents = null;
    for (const balance of document.querySelectorAll('[data-wallet-balance]')) {
      balance.textContent = money.format(cents / 100).slice(1);
    }
    window.dispatchEvent(new CustomEvent('td:wallet-balance', { detail: cents }));
    // Reconcile any other wallet activity that occurred during the animation.
    window.dispatchEvent(new CustomEvent('td:game-balance'));
  }

  function presentPayout() {
    syncBalance();
    if (!lastPayout) return;
    const { practice, streamerBalance, cashPayout, promoPayout } = lastPayout;
    lastPayout = null;
    const cash = money.format(cashPayout / 100);
    const credit = money.format(promoPayout / 100);
    notice(streamerBalance ? credit + ' added to streamer balance' : practice ? credit + ' in play credit' : cash + ' cash · ' + credit + ' play credit');
  }

  async function preview() {
    notice();
    const item = await request('/api/packs/' + state.packId + '/open?preview=1', { Accept: 'application/json' });
    return { tdDrop: item };
  }

  function displayDrops(items) {
    return items.map(item => {
      const cents = Math.round(Number(String(item.price).replaceAll(',', '')) * 100);
      const probability = odds.get(JSON.stringify([item.name.trim(), cents]));
      return probability === undefined ? item : { ...item, probability };
    });
  }

  window.thunderDrawOpening = { ...state, notice, signIn, open, preview, presentPayout, syncBalance, displayDrops, borrowButton, borrowPanel, borrowPrice };
})();
