'use strict';

const { randomUUID } = require('node:crypto');
const { escapeHTML, credits } = require('./account-pages.cjs');
const { minDeposit, minWithdrawal, minTip, requirements } = require('./wager-policy.cjs');
const { assetIcon, walletGlyph } = require('./wallet-reference-icons.cjs');
const { withdrawalFields } = require('./profile-security.cjs');
const { offerTiers, minimumBonusDeposit, bonusCap } = require('./deposit-offer.cjs');
const { isVip } = require('./vip.cjs');

const money = cents => '$' + credits(cents);
const text = escapeHTML;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${text(value)}">`;
const time = value => new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const paymentDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const statuses = { pending: 'Pending review', approved: 'Approved', sent: 'Sent', rejected: 'Rejected', credited: 'Credited' };
const notices = {
  submitted: 'Deposit submitted.',
  requested: 'Withdrawal requested.',
  'promo-claimed': 'Promo reward added to your Wallet.',
  'tip-sent': 'Tip sent.',
};
const methods = addresses => Object.entries(addresses).flatMap(([asset, networks]) =>
  Object.entries(networks).map(([network, address]) => ({ asset, network, address })));

function walletPanel(dialog, balance, history, addresses, securityWallet, status, error, tab,
  { bonusAvailable = false, promoAvailable = false, bonusRemaining = 0, bonusProgress = 100, hasApprovedDeposit = false } = {}) {
  const heading = dialog ? 'h2' : 'h1';
  const active = ['withdraw', 'history', 'tip'].includes(tab) ? tab : 'deposit';
  const promoSelected = promoAvailable && tab === 'promo';
  const formId = dialog ? 'td-dialog-crypto' : 'td-page-crypto';
  const choices = methods(addresses);
  const first = choices[0];
  const assets = [...new Set(choices.map(choice => choice.asset))];
  const tiers = bonusAvailable ? offerTiers(isVip(securityWallet)) : [];
  const payoutOptions = choices.map(({ asset, network }) =>
    `<option value="${text(asset + ':' + network)}">${text(asset)} · ${text(network)}</option>`).join('');
  const message = error || (Object.hasOwn(notices, status) ? notices[status] : '');
  const rows = history.map(row => `<li class="td-cash-record" data-status="${text(row.status)}">
    <div class="td-cash-record-head">
      <span class="td-cash-record-icon" aria-hidden="true">${row.asset ? assetIcon(row.asset) : walletGlyph}</span>
      <div><strong>${({ promo: 'Promo code', deposit: 'Deposit', withdrawal: 'Withdrawal',
        'tip-sent': 'Tip sent', 'tip-received': 'Tip received' })[row.kind]}</strong>
        <span class="td-cash-record-network">${row.asset ? text(row.asset) + ' · ' + text(row.network) : text(row.code || 'Wallet transfer')}</span></div>
      <div class="td-cash-record-total"><strong>${money(row.cents)}</strong><span class="td-cash-record-status">${text(statuses[row.status] || row.status)}</span></div>
    </div>
    <p><time datetime="${new Date(row.created_at).toISOString()}">${paymentDate.format(row.created_at)} UTC</time></p>
    ${row.bonus_cents ? `<p>Deposit bonus ${money(row.bonus_cents)} · ${money(row.bonus_required)} qualifying wagers</p>` : ''}
    ${row.reference ? `<details class="td-cash-record-reference"><summary>Transaction ID</summary>
      <div data-payment-copy><code data-payment-value>${text(row.reference)}</code>
      <button type="button" data-copy-payment>Copy</button></div>
    </details>` : ''}
  </li>`).join('');
  const tabs = [['deposit', 'Deposit'], ['withdraw', 'Withdraw'], ['tip', 'Tipping'], ['history', 'Payment history']];
  return `<div class="td-deposit-panel">
    <header class="td-deposit-heading"><${heading}>${walletGlyph}Wallet</${heading}>
      ${dialog ? '<button type="button" class="td-deposit-close" data-close-deposit aria-label="Close wallet">×</button>' : ''}</header>
    <nav class="td-deposit-tabs" aria-label="Wallet actions">
      ${tabs.map(([id, label]) => `<a href="/en/wallet?tab=${id}" data-wallet-tab="${id}"${active === id ? ' aria-current="true"' : ''}>${label}</a>`).join('')}
    </nav>
    ${!balance ? '<div class="td-deposit-form"><p role="status">Cash wallet is currently unavailable.</p></div>' : `
    <div class="td-deposit-layout" data-wallet-view="deposit"${active === 'deposit' ? '' : ' hidden'}>
      <aside class="td-deposit-rail">
        <fieldset class="td-crypto-choices td-deposit-method-list${bonusAvailable || promoAvailable ? '' : ' td-manual-crypto-choice'}">
          <legend>Deposit options</legend>
          <label class="td-deposit-selected">
            ${bonusAvailable ? `<input form="${formId}" type="radio" name="depositType" value="standard" data-deposit-choice checked>` : ''}
            <span><strong>Crypto</strong><small>Standard deposit · ${money(minDeposit)} minimum</small></span>
            <span class="td-asset-icons">${assets.map(asset => assetIcon(asset)).join('')}</span>
          </label>
          ${bonusAvailable ? `<label class="td-deposit-selected td-deposit-promo">
            <input form="${formId}" type="radio" name="depositType" value="bonus" data-deposit-choice>
            <span><strong>Deposit with bonus</strong><b>${tiers.length > 1 ? 'Up to ' : ''}${tiers.at(-1).rate}% bonus</b>
              <small>${money(minimumBonusDeposit)} minimum</small></span></label>` : ''}
          ${promoAvailable ? `<a class="td-deposit-selected td-promo-code-banner" href="/en/wallet?tab=promo"
            data-wallet-tab="promo"${promoSelected ? ' aria-current="true"' : ''}><span><strong>Promo Codes</strong>
              <small>Redeem a code</small></span></a>` : ''}
        </fieldset>
      </aside>
      ${first ? `<form id="${formId}" class="td-deposit-form" method="post" action="/auth/deposit" data-manual-wallet-form="deposit"
          data-deposit-content="crypto"${promoSelected ? ' hidden' : ''}
          ${bonusAvailable ? `data-bonus-tiers="${text(JSON.stringify(tiers))}"` : ''}>
        ${hidden('id', randomUUID())}
        ${bonusAvailable ? `<div class="td-deposit-options" data-deposit-offer-details hidden>
          <details class="td-deposit-offer-terms"><summary>Deposit bonus rates</summary>
            <ul>${tiers.map(tier => `<li><span>${money(tier.minimum)} and up</span><strong>${tier.rate}% bonus · ${tier.wagering / 100}× wagering</strong></li>`).join('')}</ul>
            <p>Bonus credits on approval. Wagering is based on the deposit amount.${tiers.some(tier => tier.cap) ? ' The top bonus is capped at ' + money(bonusCap) + '.' : ''}</p>
          </details><p class="td-deposit-bonus-quote" data-deposit-bonus-quote role="status" hidden></p>
        </div>` : ''}
        <label>Currency<span class="td-deposit-select">
          ${assets.map(asset => `<span class="td-select-icon" data-wallet-asset="${text(asset)}"${asset === first.asset ? '' : ' hidden'}>${assetIcon(asset)}</span>`).join('')}
          <select name="currency" data-deposit-currency>${assets.map(asset => `<option>${text(asset)}</option>`).join('')}</select>
        </span></label>
        <label>Network<span class="td-deposit-select">
          ${choices.map(({ asset, network }, index) => `<span class="td-select-icon" data-wallet-network="${text(network)}" data-network-asset="${text(asset)}"${index ? ' hidden' : ''}>${
            assetIcon(asset, ({ 'TRON (TRC20)': 'TRX', 'Ethereum (ERC20)': 'ETH', 'BSC (BEP20)': 'BNB' })[network])}</span>`).join('')}
          <select name="network" data-deposit-network>${choices.map(({ asset, network, address }) =>
            `<option data-currency="${text(asset)}" data-address="${text(address)}"${asset === first.asset ? '' : ' hidden disabled'}>${text(network)}</option>`).join('')}</select>
        </span></label>
        <div class="td-deposit-address" data-payment-copy>
          <label>Receiving address<input readonly name="receivingAddress" data-payment-value data-receiving-address value=""></label>
          <button type="button" data-copy-payment disabled>Copy address</button>
          <p class="td-deposit-preview">Send only <strong data-deposit-route>${text(first.asset)} on ${text(first.network)}</strong> to this address.</p>
        </div>
        <label>Transaction ID<input name="reference" required maxlength="88" autocomplete="off" spellcheck="false" placeholder="Paste the transaction ID"></label>
        <label>Deposit amount (USD)<span class="td-deposit-amount">
          <input name="amount" type="number" required min="${(minDeposit / 100).toFixed(2)}" step="0.01" inputmode="decimal" placeholder="Enter the USD amount">
          <span>USD</span></span></label>
        <p class="td-deposit-preview">After submitting, track the request in <a href="/en/wallet?tab=history" data-open-deposit="history">Payment history</a>.</p>
        <button class="td-deposit-submit" type="submit" disabled>Submit for review</button>
        <p class="td-deposit-status" data-manual-wallet-status role="status"${error && active === 'deposit' ? ' data-error' : ''}>${active === 'deposit' ? text(message) : ''}</p>
      </form>` : '<p class="td-deposit-status" data-deposit-content="crypto" role="status">No receiving addresses are currently available.</p>'}
      ${promoAvailable ? `<form class="td-deposit-form" method="post" action="/auth/promo-code" data-promo-claim
          data-deposit-content="promo"${promoSelected ? '' : ' hidden'}>
        <h2>Redeem a promo code</h2>
        <label>Promo code<input name="code" maxlength="32" required autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
        <button class="td-deposit-submit" type="submit">Claim code</button>
        <p class="td-deposit-preview">Promo rewards require ${requirements.reward}× qualifying wagers before withdrawal.</p>
        <p class="td-deposit-status" data-manual-wallet-status role="status"${promoSelected && error ? ' data-error' : ''}>${promoSelected ? text(message) : ''}</p>
      </form>` : ''}
    </div>
    <section class="td-deposit-layout" data-wallet-view="withdraw" aria-label="Withdraw from the wallet"${active === 'withdraw' ? '' : ' hidden'}>
      <aside class="td-deposit-rail td-wallet-withdraw-summary">
        <dl><div><dt>Available</dt><dd>$<span data-wallet-balance>${credits(balance.available)}</span></dd></div>
          <div><dt>Pending withdrawals</dt><dd>$<span data-wallet-reserved>${credits(balance.reserved)}</span></dd></div></dl>
        <div class="td-wallet-progress">
          <div class="td-wallet-progress-label"><h3>Wagering progress</h3><span data-cash-wager-rate>${bonusProgress}%</span></div>
          <progress data-cash-wager-progress aria-label="Bonus wagering progress" max="100" value="${bonusProgress}"></progress>
          <p data-wallet-bonus-progress>${bonusRemaining ? money(bonusRemaining) + ' in qualifying wagers left before withdrawal.' : 'Wagering complete'}</p>
        </div>
      </aside>
      <div class="td-deposit-form">
        <p>Minimum withdrawal ${money(minWithdrawal)}.</p>
        <p data-wallet-deposit-required${hasApprovedDeposit ? ' hidden' : ''}>An approved deposit is required before you can withdraw.</p>
        ${payoutOptions ?
          `<form class="td-wallet-withdraw-form" method="post" action="/auth/withdraw-cash" data-manual-wallet-form="withdraw"
              data-minimum-withdrawal="${minWithdrawal}">
            ${hidden('id', randomUUID())}
            <label>Amount (USD)<input name="amount" type="number" required min="${(minWithdrawal / 100).toFixed(2)}"
              max="${(balance.available / 100).toFixed(2)}" step="0.01" inputmode="decimal"></label>
            <label>Asset and network<select name="method" required><option value="">Select a network</option>${payoutOptions}</select></label>
            <label>Wallet address<input name="address" maxlength="90" required autocomplete="off" spellcheck="false"></label>
            ${withdrawalFields(securityWallet)}
            <button class="td-deposit-submit" type="submit"${!hasApprovedDeposit || balance.available < minWithdrawal || bonusRemaining ? ' disabled' : ''}>Request withdrawal</button>
            <details class="td-withdraw-help"><summary>How withdrawals work</summary>
              <p>Choose an amount and match the network to your destination wallet. The cashier reviews your request.</p>
            </details>
          </form>` : ''}
        <p class="td-deposit-status" data-manual-wallet-status role="status"${error && active === 'withdraw' ? ' data-error' : ''}>${active === 'withdraw' ? text(message) : ''}</p>
      </div>
    </section>
    <section class="td-deposit-layout" data-wallet-view="tip" aria-label="Tip another player"${active === 'tip' ? '' : ' hidden'}>
      <aside class="td-deposit-rail td-wallet-withdraw-summary">
        <div class="td-wallet-tip-banner"><h3>Send a tip</h3><p>${money(minTip)} minimum</p></div>
        <p>Received tips require ${requirements.tip}× qualifying wagers before withdrawal. Finish any outstanding wagering before sending a tip.</p>
      </aside>
      <form class="td-deposit-form" method="post" action="/auth/tip" data-cash-tip>
        ${hidden('id', randomUUID())}
        <label>Player name or #account code<input name="username" maxlength="64" autocomplete="off" required></label>
        <label>Amount (USD)<input name="amount" type="number" min="${(minTip / 100).toFixed(2)}" step="0.01" inputmode="decimal" required></label>
        <button class="td-deposit-submit" type="submit">Send tip</button>
        <p class="td-deposit-status" data-manual-wallet-status role="status"${active === 'tip' && error ? ' data-error' : ''}>${active === 'tip' ? text(message) : ''}</p>
      </form>
    </section>
    <section class="td-deposit-form td-cash-history" data-wallet-view="history"${active === 'history' ? '' : ' hidden'}>
      <h2>Payment history</h2><div${dialog ? ' data-cash-history' : ''}>${rows ? `<ul class="td-cash-records">${rows}</ul>` : '<p class="td-cash-history-empty">No deposits or withdrawals yet.</p>'}</div>
    </section>`}
  </div>`;
}

function cashWalletPage(balance, history, addresses, securityWallet, status, error, tab, reserve) {
  return `<main class="td-wallet-page" data-cash-wallet-route>${walletPanel(false, balance, history, addresses, securityWallet, status, error, tab, reserve)}</main>`;
}

function cashWalletHeader(balance, addresses, securityWallet, reserve) {
  return `<button type="button" class="td-wallet-entry" data-open-deposit aria-label="Open wallet" aria-haspopup="dialog" aria-controls="td-deposit">
    ${balance ? `$<span data-wallet-balance>${credits(balance.available)}</span>` : 'Wallet'}</button>
    <dialog id="td-deposit" class="td-deposit-dialog" aria-label="Wallet">${walletPanel(true, balance, [], addresses,
      securityWallet, '', '', 'deposit', reserve)}</dialog>`;
}

function cashQueuePage(rows, url, findAccount, reserve) {
  return `<section class="td-admin-section"><h2>Cashier</h2>
  ${reserve ? `<article class="td-admin-record"><h3>Game reserve</h3>
    <p>Available for payouts and bonuses <strong>${money(reserve.available)}</strong></p>
    <p>Held for active game liabilities <strong>${money(reserve.held ?? 0)}</strong></p>
    <p>Your playable Wallet <strong>${money(reserve.wallet)}</strong></p>
    ${reserve.moved ? '<p role="status">Reserve updated.</p>' : ''}
    <form method="post" action="${text(url)}/action">
      ${hidden('id', randomUUID())}
      <label>Amount (USD) <input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required></label>
      <button class="td-account-button" name="operation" value="reserve-fund">Fund game reserve</button>
      <button class="td-account-secondary" name="operation" value="reserve-release">Return available reserve to my Wallet</button>
    </form></article>` : ''}
  ${rows.map(row => {
    const deposit = row.kind === 'deposit';
    const account = findAccount(row.account);
    return `<article class="td-admin-record"><h3>${text(account?.name || row.account)} · ${money(row.cents)} ${text(row.kind)}</h3>
      <p>${text(row.asset)} · ${text(row.network)} · ${time(row.created_at)}</p>
      <p>Address <code>${text(row.address)}</code></p>
      ${row.bonus_cents ? `<p>Offer: ${money(row.bonus_cents)} bonus · ${money(row.bonus_required)} qualifying wagers</p>` : ''}
      ${deposit ? `<p>Transaction ID <code>${text(row.reference)}</code></p>
        ${row.duplicate_reference ? '<p role="status">Another request uses this transaction ID.</p>' : ''}` : ''}
      <form method="post" action="${text(url)}/action">
        ${hidden('record', row.id)}
        ${deposit ? '<button class="td-account-button" name="operation" value="cash-approve">Approve deposit</button>' :
          '<label>Payout transaction ID <input name="reference" maxlength="88" required></label><button class="td-account-button" name="operation" value="cash-sent">Mark sent</button>'}
        <button class="td-account-secondary" name="operation" value="cash-reject" formnovalidate>${deposit ? 'Reject' : 'Reject and release funds'}</button>
      </form></article>`;
  }).join('') || '<p>No pending requests.</p>'}</section>`;
}

function promoAdminPage(promos, url) {
  return `<section class="td-admin-section td-admin-promos"><h2>Promo codes</h2>
    ${promos ? `<article class="td-admin-record"><h3>Create a promo code</h3>
      <form class="td-admin-promo-form" method="post" action="${text(url)}/action">
        <label>Code<input name="code" maxlength="32" required></label>
        <label>Amount per claim (USD)<input name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required></label>
        <label>Redemption limit (optional)<input name="limit" type="number" min="1" step="1" inputmode="numeric"></label>
        <label class="td-admin-promo-check"><input type="checkbox" name="recentDeposit" value="1"> Require an approved deposit in the past seven days</label>
        <button class="td-account-button" name="operation" value="promo-create">Create promo code</button>
      </form></article>
      <h3>Existing promo codes</h3>
      ${promos.map(promo => `<article class="td-admin-record td-admin-promo-row">
        <div><h4>${text(promo.code)} · ${money(promo.cents)} per claim</h4>
          <p>${promo.claims}${promo.redemption_limit ? ' of ' + promo.redemption_limit : ''} claimed · ${promo.recent_deposit ? 'Recent deposit required' : 'Open to all players'}</p>
        </div>
        ${promo.disabled_at === null ? `<form method="post" action="${text(url)}/action">${hidden('code', promo.code)}
          <button class="td-account-secondary" name="operation" value="promo-disable">Disable code</button>
        </form>` : '<span>Disabled</span>'}
      </article>`).join('') || '<p>No promo codes yet.</p>'}`
    : '<p>Promo codes are unavailable while the cash wallet is offline.</p>'}
  </section>`;
}

module.exports = { cashWalletPage, cashWalletHeader, cashQueuePage, promoAdminPage };
