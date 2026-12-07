'use strict';

const { withdrawalFields } = require('./profile-security.cjs');

const { currencies } = require('./wallet-deposit.cjs');
const { minimumWithdrawalCents } = require('./cart-engine.cjs');
const { escapeHTML } = require('./account-pages.cjs');
const { cartIcon } = require('./site-icons.cjs');

const priceIcon = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 3v9m-2-2 2 2 2-2m3-7h5M9 6h4M9 9h2"/></svg>';

function cartBody(wallet) {
  return `<div class="td-cart" data-cart data-minimum="${minimumWithdrawalCents}">
    <header class="td-cart-heading">
      <h2>${cartIcon} Cart</h2>
      <strong data-cart-value>$0.00</strong>
      <button type="button" class="td-cart-close" data-cart-close aria-label="Close cart" autofocus>×</button>
    </header>
    <div class="td-cart-content" data-cart-list-view>
      <button type="button" class="td-cart-sort" data-cart-sort aria-label="Sort by price" aria-pressed="false">Price ${priceIcon}</button>
      <div class="td-cart-grid" data-cart-items></div>
      <div class="td-cart-empty" data-cart-empty><span>${cartIcon}</span><p>Loading cart…</p></div>
    </div>
    <section class="td-cart-checkout" data-cart-withdraw-view hidden>
      <button type="button" class="td-cart-back" data-cart-back>← Back to cart</button>
      <h3>Crypto withdrawal</h3>
      <div class="td-cart-withdraw-layout">
        <form data-cart-withdraw-form>
          <div class="td-cart-fields">
            <label>Currency<select name="currency" data-cart-currency>
              ${Object.keys(currencies).map(currency => '<option>' + currency + '</option>').join('')}
            </select></label>
            <label>Network<select name="network">
              ${Object.entries(currencies).flatMap(([currency, networks]) => networks.map(network =>
                `<option data-currency="${currency}"${currency === 'USDT' ? '' : ' hidden disabled'}>${escapeHTML(network)}</option>`
              )).join('')}
            </select></label>
          </div>
          <label>Destination address<input name="address" required minlength="20" maxlength="90" autocomplete="off" autocapitalize="off" spellcheck="false" pattern="[A-Za-z0-9]+"></label>
          <label data-cart-tag hidden>XRP destination tag (if required)<input name="tag" inputmode="numeric" maxlength="10" pattern="[0-9]{1,10}" autocomplete="off" disabled></label>
      ${withdrawalFields(wallet)}
          <p class="td-cart-preview">Check the network and address. Selected items are held while the cashier processes your request. Track the payout in Payment History.</p>
          <button type="submit" class="td-cart-primary">Request withdrawal</button>
        </form>
        <aside class="td-cart-review" aria-label="Withdrawal summary">
          <h4>Selected items <span data-cart-count>0</span></h4>
          <ul data-cart-withdraw-items></ul>
          <div class="td-cart-review-total"><span>Withdrawal value</span><strong data-cart-withdraw-amount>$0.00</strong></div>
          <small>$10.00 minimum</small>
        </aside>
      </div>
    </section>
    <footer class="td-cart-footer">
      <p class="td-cart-note" data-cart-message role="status"></p>
      <a class="td-cart-history" href="/en/account/payments" data-cart-history hidden>View payment history</a>
      <div class="td-cart-actions" data-cart-actions>
        <strong data-cart-selection>0 selected · $0.00</strong>
        <button type="button" class="td-cart-secondary" data-cart-withdraw disabled>Withdraw</button>
        <button type="button" class="td-cart-primary" data-cart-sell disabled>Sell for $0.00</button>
      </div>
    </footer>
  </div>`;
}

function headerCart(initial, wallet) {
  return `<a class="td-site-cart" href="/en/inventory" data-open-cart aria-label="Inventory cart" title="Inventory cart" aria-haspopup="dialog">${cartIcon}</a>
    <dialog id="td-cart-dialog" class="td-cart-dialog" aria-label="Inventory cart"${initial ? ' data-cart-initial' : ''}>${cartBody(wallet)}</dialog>`;
}

module.exports = { headerCart };
