'use strict';

(() => {
  const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const money = cents => price.format(cents / 100);
  const selections = new WeakMap();
  let items = [];
  let signedIn = false;
  let busy = false;
  let loadRevision = 0;

  function viewState(cart) {
    if (!selections.has(cart)) selections.set(cart, { ids: new Set(), ascending: false, pending: null });
    return selections.get(cart);
  }

  function selectedItems(cart) {
    const { ids } = viewState(cart);
    return items.filter(item => ids.has(item.id));
  }

  const value = entries => entries.reduce((total, item) => total + item.cents, 0);
  function feedback(cart, text, error = false) {
    const status = cart.querySelector('[data-cart-message]');
    status.textContent = text;
    status.toggleAttribute('data-error', error);
    cart.querySelector('[data-cart-history]').hidden = true;
  }

  function updateControls(cart) {
    const selected = selectedItems(cart);
    const cents = value(selected);
    const hasSelection = signedIn && selected.length > 0 && !busy;
    const withdraw = cart.querySelector('[data-cart-withdraw]');
    const sell = cart.querySelector('[data-cart-sell]');
    cart.querySelector('[data-cart-selection]').textContent = selected.length + ' selected · ' + money(cents);
    cart.querySelector('[data-cart-withdraw-amount]').textContent = money(cents);
    cart.querySelector('[data-cart-count]').textContent = selected.length;
    const summary = cart.querySelector('[data-cart-withdraw-items]');
    if (!cart.querySelector('[data-cart-withdraw-view]').hidden) {
      summary.replaceChildren(...selected.map(item => {
        const row = document.createElement('li');
        const name = document.createElement('span');
        name.textContent = item.name || 'Item';
        const priceLabel = document.createElement('strong');
        priceLabel.textContent = money(item.cents);
        row.append(name, priceLabel);
        return row;
      }));
    }
    cart.querySelector('[data-cart-value]').textContent = money(value(items));
    sell.textContent = 'Sell for ' + money(cents);
    sell.disabled = !hasSelection;
    withdraw.disabled = !hasSelection || cents < Number(cart.dataset.minimum);
    cart.querySelector('[data-cart-withdraw-form] button[type="submit"]').disabled = withdraw.disabled;
  }

  function itemTile(item, selected) {
    const tile = document.createElement('label');
    tile.className = 'td-cart-item';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.cartItem = item.id || '';
    checkbox.checked = selected;
    checkbox.disabled = !signedIn || !item.id || busy;
    const image = document.createElement('img');
    image.src = item.image || '/bolt.webp';
    image.alt = '';
    image.loading = 'lazy';
    const name = document.createElement('span');
    name.textContent = item.name || 'Item';
    name.title = name.textContent;
    const amount = document.createElement('strong');
    amount.textContent = money(item.cents);
    tile.append(checkbox, image, name, amount);
    return tile;
  }

  function render(cart) {
    const { ids, ascending } = viewState(cart);
    for (const id of ids) if (!items.some(item => item.id === id)) ids.delete(id);
    const ordered = [...items].sort((a, b) => ascending ? a.cents - b.cents : b.cents - a.cents);
    const empty = cart.querySelector('[data-cart-empty]');
    empty.hidden = Boolean(ordered.length);
    empty.querySelector('p').textContent = 'Your cart is empty';
    const sort = cart.querySelector('[data-cart-sort]');
    sort.setAttribute('aria-pressed', String(ascending));
    sort.setAttribute('aria-label', ascending ? 'Price, low to high' : 'Price, high to low');
    cart.querySelector('[data-cart-items]').replaceChildren(...ordered.map(item => itemTile(item, ids.has(item.id))));
    updateControls(cart);
  }

  function showCheckout(cart, open) {
    cart.querySelector('[data-cart-list-view]').hidden = open;
    cart.querySelector('[data-cart-withdraw-view]').hidden = !open;
    cart.querySelector('[data-cart-actions]').hidden = open;
    feedback(cart, '');
    updateControls(cart);
    if (open) cart.querySelector('[data-cart-currency]').focus();
  }

  function guestItems() {
    try {
      const saved = JSON.parse(localStorage.getItem('thunderdraw:inventory'));
      return Array.isArray(saved) ? saved.filter(item => Number.isSafeInteger(item.cents) && item.cents >= 0) : [];
    } catch {
      return [];
    }
  }

  async function load(cart) {
    if (busy) return;
    const revision = ++loadRevision;
    try {
      const response = await fetch('/api/account/cart');
      if (!response.ok) throw new Error('The cart could not be loaded.');
      const result = await response.json();
      if (revision !== loadRevision) return;
      signedIn = result.signedIn;
      items = signedIn ? result.items : [...result.items, ...guestItems()];
      document.querySelectorAll('[data-cart]').forEach(render);
      if (!signedIn && items.length) feedback(cart, 'Sign in to sell or withdraw account items.');
    } catch (error) {
      if (revision !== loadRevision) return;
      const empty = cart.querySelector('[data-cart-empty]');
      if (!items.length) empty.querySelector('p').textContent = error.message;
      feedback(cart, error.message, true);
    }
  }

  async function settle(cart, action, withdrawalForm) {
    if (busy || !signedIn) return;
    const selected = selectedItems(cart);
    if (!selected.length || (action === 'withdraw' && value(selected) < Number(cart.dataset.minimum))) return;
    const view = viewState(cart);
    const fields = new URLSearchParams({ action });
    for (const id of selected.map(item => item.id).sort()) fields.append('items', id);
    if (withdrawalForm) for (const [name, value] of new FormData(withdrawalForm)) fields.append(name, value);
    const requestDetails = new URLSearchParams(fields);
    requestDetails.delete('transactionPassword');
    requestDetails.delete('otp');
    const details = requestDetails.toString();
    if (view.pending?.details !== details) view.pending = { details, id: crypto.randomUUID() };
    fields.set('id', view.pending.id);
    if (withdrawalForm) {
      for (const key of ['otp', 'transactionPassword']) {
        if (withdrawalForm.elements[key]) withdrawalForm.elements[key].value = '';
      }
    }
    busy = true;
    ++loadRevision;
    updateControls(cart);
    for (const checkbox of cart.querySelectorAll('[data-cart-item]')) checkbox.disabled = true;
    feedback(cart, '');
    try {
      const response = await fetch('/api/account/cart', { method: 'POST', body: fields });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'The cart action could not be completed.');
      items = result.items;
      view.ids.clear();
      view.pending = null;
      if (withdrawalForm) {
        withdrawalForm.elements.address.value = '';
        if (withdrawalForm.elements.tag) withdrawalForm.elements.tag.value = '';
      }
      showCheckout(cart, false);
      window.dispatchEvent(new CustomEvent('td:wallet-balance', { detail: result.balanceCents }));
      const amount = money(result.transaction.cents);
      feedback(cart, action === 'sell' ? amount + ' added to your play balance.' : amount + ' withdrawal requested.');
      if (action === 'withdraw') cart.querySelector('[data-cart-history]').hidden = false;
    } catch (error) {
      feedback(cart, error.message || 'The cart action could not be completed.', true);
    } finally {
      busy = false;
      document.querySelectorAll('[data-cart]').forEach(render);
    }
  }

  function openCart(dialog) {
    if (!dialog.open) dialog.showModal();
    void load(dialog.querySelector('[data-cart]'));
  }

  document.addEventListener('click', event => {
    const opener = event.target.closest('[data-open-cart]');
    if (opener && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      const dialog = document.getElementById('td-cart-dialog');
      if (dialog?.showModal) {
        event.preventDefault();
        event.stopImmediatePropagation();
        openCart(dialog);
      }
    }
  }, true);

  document.addEventListener('click', event => {
    if (event.target.matches('.td-cart-dialog')) event.target.close();
    const action = event.target.closest('[data-cart-close], [data-cart-back], [data-cart-sort], [data-cart-withdraw], [data-cart-sell]');
    if (!action) return;
    const cart = action.closest('[data-cart]');
    if (action.hasAttribute('data-cart-close')) action.closest('dialog').close();
    if (action.hasAttribute('data-cart-back') && !busy) showCheckout(cart, false);
    if (action.hasAttribute('data-cart-sort')) {
      const view = viewState(cart);
      view.ascending = !view.ascending;
      render(cart);
    }
    if (action.hasAttribute('data-cart-withdraw') && !action.disabled) showCheckout(cart, true);
    if (action.hasAttribute('data-cart-sell')) void settle(cart, 'sell');
  });

  document.addEventListener('change', event => {
    const input = event.target;
    if (input.matches('[data-cart-item]')) {
      const cart = input.closest('[data-cart]');
      const view = viewState(cart);
      if (input.checked) view.ids.add(input.dataset.cartItem);
      else view.ids.delete(input.dataset.cartItem);
      updateControls(cart);
      const cents = value(selectedItems(cart));
      feedback(cart, view.ids.size && cents < Number(cart.dataset.minimum) ? 'Select at least $10.00 to withdraw.' : '');
    }
    if (input.matches('[data-cart-currency]')) {
      const network = input.form.elements.network;
      for (const option of network.options) option.disabled = option.hidden = option.dataset.currency !== input.value;
      network.selectedIndex = Array.from(network.options).findIndex(option => !option.disabled);
      const tag = input.form.elements.tag;
      tag.disabled = input.value !== 'XRP';
      input.form.querySelector('[data-cart-tag]').hidden = tag.disabled;
    }
  });

  document.addEventListener('submit', event => {
    const form = event.target;
    if (!form.matches('[data-cart-withdraw-form]')) return;
    event.preventDefault();
    void settle(form.closest('[data-cart]'), 'withdraw', form);
  });

  const initial = document.querySelector('[data-cart-initial]');
  if (initial?.showModal) {
    openCart(initial);
    const url = new URL(location.href);
    url.searchParams.delete('cart');
    history.replaceState(history.state, '', url);
  }
})();
