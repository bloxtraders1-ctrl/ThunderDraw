'use strict';

const { randomUUID } = require('node:crypto');
const { escapeHTML, credits } = require('./account-pages.cjs');
const { minDeposit, minWithdrawal } = require('./wager-policy.cjs');
const { withdrawalFields } = require('./profile-security.cjs');

const money = cents => '$' + credits(cents);
const text = escapeHTML;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${text(value)}">`;
const time = value => new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const notices = {
  submitted: 'Deposit submitted.',
  requested: 'Withdrawal requested.',
};
const methods = addresses => Object.entries(addresses).flatMap(([asset, networks]) =>
  Object.entries(networks).map(([network, address]) => ({ asset, network, address })));

function cashWalletPage(balance, history, addresses, securityWallet, status, error, cashPlayEnabled = false) {
  if (!balance) return '<main class="td-profile-page"><section class="td-profile-card"><h1>Cash wallet</h1><p>Cash wallet is currently unavailable.</p></section></main>';
  const depositForms = methods(addresses).map(({ asset, network, address }) => `
    <details><summary>${text(asset)} · ${text(network)}</summary>
      <form method="post" action="/auth/deposit">
        <p>Send only ${text(asset)} on ${text(network)} to this address.</p>
        <code class="td-setup-key">${text(address)}</code>
        ${hidden('id', randomUUID())}${hidden('currency', asset)}${hidden('network', network)}${hidden('receivingAddress', address)}
        <label>Amount (USD)<input name="amount" inputmode="decimal" type="number" min="${minDeposit / 100}" step="0.01" required></label>
        <label>Transaction ID<input name="reference" maxlength="88" required></label>
        <button class="td-account-button" type="submit">Submit deposit</button>
      </form>
    </details>`).join('');
  const payoutOptions = methods(addresses).map(({ asset, network }) =>
    `<option value="${text(asset + ':' + network)}">${text(asset)} · ${text(network)}</option>`).join('');
  const rows = history.map(row => `<li><strong>${money(row.cents)} · ${text(row.asset)} ${text(row.kind)}</strong>
    <span>${text(row.status)} · ${time(row.created_at)}</span>
    ${row.reference ? `<code class="td-setup-key">${text(row.reference)}</code>` : ''}</li>`).join('');
  return `<main class="td-profile-page"><section class="td-profile-card">
    <h1>Cash wallet</h1><p>Available ${money(balance.available)} · Pending withdrawals ${money(balance.reserved)}</p>
    <p>${cashPlayEnabled ? 'Cash play is available in Limbo and Mystery Boxes.' : 'Cash play is currently unavailable.'}</p>
    ${error ? `<p role="alert">${text(error)}</p>` : Object.hasOwn(notices, status) ? `<p role="status">${notices[status]}</p>` : ''}
  </section>
  <section class="td-profile-card td-security-card td-auth-pane"><h2>Deposit</h2>
    <p>Minimum deposit ${money(minDeposit)}.</p>${depositForms || '<p>No receiving addresses are currently available.</p>'}
  </section>
  <section class="td-profile-card td-security-card td-auth-pane"><h2>Withdraw</h2>
    ${balance.available >= minWithdrawal && payoutOptions ? `<form method="post" action="/auth/withdraw-cash">
      <p>Withdraw your available balance of ${money(balance.available)}.</p>
      ${hidden('id', randomUUID())}${hidden('balance', balance.available)}
      <label>Asset and network<select name="method" required><option value="">Choose a network</option>${payoutOptions}</select></label>
      <label>Wallet address<input name="address" maxlength="90" required></label>
      ${withdrawalFields(securityWallet)}
      <button class="td-account-button" type="submit">Request withdrawal</button>
    </form>` : `<p>Minimum withdrawal ${money(minWithdrawal)}.</p>`}
  </section>
  <section class="td-profile-card"><h2>Cash activity</h2>${rows ? `<ul>${rows}</ul>` : '<p>No cash activity yet.</p>'}</section></main>`;
}

function cashQueuePage(rows, url, findAccount) {
  return `<section class="td-admin-section"><h2>Cashier</h2>${rows.map(row => {
    const deposit = row.kind === 'deposit';
    const account = findAccount(row.account);
    return `<article class="td-admin-record"><h3>${text(account?.name || row.account)} · ${money(row.cents)} ${text(row.kind)}</h3>
      <p>${text(row.asset)} · ${text(row.network)} · ${time(row.created_at)}</p>
      <p>Address <code>${text(row.address)}</code></p>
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

module.exports = { cashWalletPage, cashQueuePage };
