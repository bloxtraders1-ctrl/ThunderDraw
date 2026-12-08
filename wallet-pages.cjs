'use strict';

const { withdrawalFields } = require('./profile-security.cjs');

const { randomUUID } = require('node:crypto');
const { currencies: withdrawalNetworks, depositAddresses } = require('./wallet-deposit.cjs');
const { remaining, dollars, minWithdrawal, minTip, withdrawalProgress } = require('./wager-policy.cjs');
const { claimLots, playWallet } = require('./streamer-funding.cjs');
const { accountHold, accountRole } = require('./account-controls.cjs');
const { isVip } = require('./vip.cjs');
const { bonusCap, minimumBonusDeposit, offerTiers } = require('./deposit-offer.cjs');
const { escapeHTML, credits } = require('./account-pages.cjs');
const { assetIcon, walletGlyph } = require('./wallet-reference-icons.cjs');

function depositOptions(tiers) {
  return `<div class="td-deposit-options" data-deposit-offer-details hidden>
    <details class="td-deposit-offer-terms">
      <summary>Deposit bonus rates</summary>
      <ul>${tiers.map((tier, index) => {
        const next = tiers[index + 1];
        const amount = dollars(tier.minimum) + (next ? '–' + dollars(next.minimum - 1) : '+');
        return `<li><span>${amount}</span><strong>${tier.rate}% bonus · ${tier.wagering / 100}× wagering</strong></li>`;
      }).join('')}</ul>
      <p>Bonus credits on approval. The required wager is based on the deposit amount.${tiers.some(tier => tier.cap) ? ' The 100% bonus is capped at ' + dollars(bonusCap) + ' per deposit.' : ''}</p>
    </details>
    <p class="td-deposit-bonus-quote" data-deposit-bonus-quote role="status" hidden></p>
  </div>`;
}

function walletBody(dialog, wallet, addresses, message = '', error = false, tab = 'deposit') {
  return `<div class="td-deposit-panel">
    <header class="td-deposit-heading"><h2>Wallet</h2>${dialog ? '<button type="button" class="td-deposit-close" data-close-deposit aria-label="Close wallet">×</button>' : ''}</header>
    <section class="td-staging-wallet">
      <p><strong>Virtual balance: $<span data-wallet-balance>${credits(wallet.balanceCents || 0)}</span></strong></p>
      <p>These are non-withdrawable virtual credits. Deposits and withdrawals are unavailable.</p>
      ${dialog ? '<a class="td-account-button" href="/en/wallet?tab=tip">Send a tip</a>' : `
        <div class="td-auth-pane"><form method="post" action="/auth/tip">
          <h3>Send a tip</h3>
          ${message ? `<p role="${error ? 'alert' : 'status'}">${escapeHTML(message)}</p>` : ''}
          <input type="hidden" name="id" value="${randomUUID()}">
          <label>Player name or #account code<input name="username" maxlength="64" required></label>
          <label>Amount in credits<input name="amount" type="number" min="${minTip / 100}" step="0.01" inputmode="decimal" required></label>
          <button class="td-account-button" type="submit">Send tip</button>
        </form></div>`}
    </section>
  </div>`;
}

function fundingSummary(wallet) {
  const balance = playWallet(wallet);
  if (accountRole(wallet) !== 'streamer' || (!claimLots(wallet).length && !wallet.streamer?.session?.funding)) return '';
  return `<div class="td-wallet-funding">
    <dl><div><dt>Playable now</dt><dd>$<span data-playable-balance>${credits(balance.balanceCents)}</span></dd></div>
    <div><dt>Cash</dt><dd>$<span data-wallet-balance>${credits(balance.cashBalanceCents)}</span></dd></div>
    <div><dt>${claimLots(wallet).length ? 'Streamer balance' : 'Session play credit'}</dt><dd>$<span data-credit-balance>${credits(balance.creditCents)}</span></dd></div></dl>
    <a href="/en/streamer#stream-balance">Manage streamer funding ↗</a>
  </div>`;
}

function headerDeposit(wallet, addresses = depositAddresses) {
  const funding = accountRole(wallet) === 'streamer' && Boolean(claimLots(wallet).length || wallet.streamer?.session?.funding);
  return `<a class="td-wallet-entry" href="/en/wallet" data-open-deposit aria-label="Open wallet"${funding ? ' title="Playable balance"' : ''}>
    $<span ${funding ? 'data-playable-balance' : 'data-wallet-balance'}>${credits(playWallet(wallet).balanceCents)}</span></a>
    <dialog id="td-deposit" class="td-deposit-dialog" aria-label="Wallet">${fundingSummary(wallet)}${walletBody(true, wallet, addresses)}</dialog>`;
}

function walletPage(wallet, message, error, addresses = depositAddresses, tab = 'deposit') {
  return `<main class="td-wallet-page">${fundingSummary(wallet)}${walletBody(false, wallet, addresses, message, error, tab)}</main>`;
}

module.exports = { headerDeposit, walletPage };
