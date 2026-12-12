'use strict';
const vip = require('./vip.cjs');

const { randomUUID } = require('node:crypto');
const { escapeHTML, credits } = require('./account-pages.cjs');
const { accountPolicy, accountStatuses, limitLabels, accountRoles, accountRole } = require('./account-controls.cjs');
const { reviewFlags } = require('./review-flags.cjs');
const { racePage } = require('./race-page.cjs');
const { streamerTerms } = require('./streamer.cjs');
const { minimumClaimTurnover } = require('./streamer-funding.cjs');
const { depositAddresses } = require('./wallet-deposit.cjs');
const { progression, formatWager } = require('./levels.cjs');
const { adjustableWagerGames, wagerBands, wagerRateKeys } = require('./wager-policy.cjs');

const adminRoute = '/Noope-admin';
const hosted = process.env.RENDER === 'true' || Boolean(process.env.THUNDERDRAW_PUBLIC_ORIGIN) || process.env.NODE_ENV === 'production';
const configuredAdminIds = new Set((process.env.THUNDERDRAW_ADMIN_IDS ??
  (hosted ? '' : process.env.THUNDERDRAW_STAGING_ADMIN_ID || '')).split(',')
  .map(id => id.trim().toLowerCase()).filter(id => /^[a-f0-9]{64}$/.test(id)));
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const accountCode = id => id.slice(0, 12).toUpperCase();
const readableDate = value => Number.isFinite(value) && Math.abs(value) <= 8.64e15 ? dateFormat.format(value) : '—';
const dollars = cents => '$' + credits(cents);
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${escapeHTML(value)}">`;
const tabURL = tab => adminRoute + '?tab=' + tab;
const userURL = id => tabURL('users') + '&amp;member=' + encodeURIComponent(id);
const statusBadge = (status, label) => `<span class="td-admin-status td-admin-status--${status}">${label}</span>`;
const noticeText = {
  approve: 'Deposit approved and credited.',
  reject: 'Deposit rejected.',
  'mark-sent': 'Withdrawal marked sent.',
  'reject-withdrawal': 'Withdrawal rejected and funds returned.',
  controls: 'Account controls saved.',
  adjust: 'Balance adjustment recorded.',
  'save-maintenance': 'Game maintenance saved.',
  'save-rain': 'Rain settings saved.',
  'save-demo-odds': 'Demo odds saved.',
  'set-player-wager': 'Player qualifying wager corrected.',
  'cash-adjust': 'Cash balance adjustment recorded.',
  'save-wager-rates': 'Wager rates saved.',
  'pay-race-prize': 'Race prize credited to the player’s balance.',
  'disqualify-race-prize': 'Player disqualified from this race’s prize.',
  'save-deposit-address': 'Deposit address saved.',
  'request-deposit-address': 'Address change request recorded for verification. The receiving address has not changed.',
  'creator-settings': 'Streamer terms saved.',
  'creator-cashout-pay': 'Streamer cashout approved.',
  'creator-cashout-reject': 'Streamer cashout declined.',
  'creator-campaign-approve': 'Referral leaderboard started.',
  'creator-campaign-edit': 'Revised proposal saved; creator acceptance required.',
  'affiliate-correction-review': 'Affiliate correction recorded for review; no funds or statistics changed.',
  'creator-campaign-reject': 'Referral leaderboard declined.',
  'vip-settings': 'VIP rates updated.',
  'vip-bounty-start': 'The VIP wager bounty is active.',
  'vip-bounty': 'VIP wager bounty credited.',
  'creator-campaign-settle': 'Leaderboard prizes credited.',
};
const flagTypes = { address: 'Shared withdrawal address', ip: 'Shared sign-in IP', deposit: 'Repeated deposit TXID' };

function isAdmin(requester, listAccounts) {
  return Boolean(requester && configuredAdminIds.has(requester.id) && listAccounts().some(account => account.id === requester.id));
}

function copyField(label, value) {
  return `<div class="td-admin-copy" data-payment-copy>
    <dt>${label}</dt><dd>${value ? `<code data-payment-value>${escapeHTML(value)}</code>
      <button type="button" data-copy-payment aria-label="Copy ${label.toLowerCase()}">Copy</button>` : '<span>Not recorded</span>'}</dd>
  </div>`;
}

function paymentCard(record, kind, duplicate = false) {
  const { account, status } = record;
  const deposit = kind === 'deposit';
  const pending = status === 'pending';
  const labels = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', sent: 'Sent', preview: 'Legacy preview' };
  const source = { 'streamer-balance': 'Streamer balance', 'affiliate-balance': 'Affiliate earnings', 'cash-balance': 'Main wallet' }[record.source];
  const decision = deposit
    ? `<button class="td-admin-primary" name="operation" value="approve">Approve</button>
       <button class="td-admin-secondary" name="operation" value="reject">Reject</button>`
    : `<label>Payout transaction ID<input name="payoutReference" autocomplete="off" spellcheck="false" minlength="64" maxlength="88"
         placeholder="Paste after sending" required></label>
       <button class="td-admin-primary" name="operation" value="mark-sent">Mark sent</button>
       <button class="td-admin-secondary" name="operation" value="reject-withdrawal" formnovalidate>Reject and return ${source ? 'balance' : 'items'}</button>`;
  return `<article class="td-admin-payment">
    <header><div><a href="${userURL(account.id)}">${escapeHTML(account.name)}</a> <small>${accountCode(account.id)}</small>
      <p>${escapeHTML(record.currency)} · ${escapeHTML(record.network)} · ${readableDate(record.date)} UTC${source ? ' · ' + source : ''}</p></div>
      <div class="td-admin-payment-amount"><strong>${dollars(record.cents)}</strong>${statusBadge(status, labels[status] || status)}</div></header>
    <dl class="td-admin-payment-fields">
      ${deposit ? copyField('Transaction ID', record.reference) + copyField('Receiving address', record.receivingAddress || '')
        : copyField('Destination address', record.address || '')}
      ${deposit && record.bonus && status !== 'rejected' ? `<div><dt>Selected deposit bonus</dt><dd>${dollars(record.bonus.cents)} · ${dollars(record.bonus.requiredCents)} qualifying wagering</dd></div>` : ''}
      ${!deposit && record.destinationTag !== undefined && record.destinationTag !== '' ? copyField('Destination tag', record.destinationTag) : ''}
      ${!deposit && status === 'sent' ? copyField('Payout transaction ID', record.payoutReference) : ''}
    </dl>
    ${duplicate ? '<p class="td-admin-payment-warning">More than one account reported this transaction. Verify the sender before crediting it.</p>' : ''}
    ${status === 'preview' ? `<p>This preview saved only the address ending in <code>${escapeHTML(record.addressSuffix || '—')}</code>.</p>` : ''}
    ${pending && (deposit || record.address) ? `<form class="td-admin-decisions" action="${adminRoute}/action" method="post">
      ${hidden('member', account.id)}${hidden(deposit ? 'claim' : 'withdrawal', record.id)}${decision}</form>` : ''}
  </article>`;
}

function cashierPage(deposits, withdrawals, queue) {
  const viewingWithdrawals = queue === 'withdrawals';
  const kind = viewingWithdrawals ? 'withdrawal' : 'deposit';
  const records = viewingWithdrawals ? withdrawals : deposits;
  const claimants = new Map();
  for (const claim of deposits) {
    const accounts = claimants.get(claim.key) || new Set();
    accounts.add(claim.account.id);
    claimants.set(claim.key, accounts);
  }
  const pending = records.filter(record => record.status === 'pending').sort((a, b) => a.date - b.date);
  const history = records.filter(record => record.status !== 'pending')
    .sort((a, b) => (b.decidedAt || b.date) - (a.decidedAt || a.date)).slice(0, 50);
  const link = tabURL('cashier') + '&amp;queue=';
  const count = items => items.filter(record => record.status === 'pending').length;
  return `<nav class="td-admin-queue-tabs" aria-label="Cashier">
    <a href="${link}deposits"${viewingWithdrawals ? '' : ' aria-current="page"'}>Deposits <span>${count(deposits)}</span></a>
    <a href="${link}withdrawals"${viewingWithdrawals ? ' aria-current="page"' : ''}>Withdrawals <span>${count(withdrawals)}</span></a>
    </nav>
    <section class="td-admin-section td-admin-queue">
      <h2>Pending ${kind}s</h2>
      <p>${viewingWithdrawals ? 'Send the crypto payout to the destination shown, then record the payout transaction ID.'
        : 'Verify who sent the transfer, its receiving address, and the USD amount before approving.'}</p>
      ${pending.length ? pending.map(record => paymentCard(record, kind, !viewingWithdrawals && claimants.get(record.key)?.size > 1)).join('') : `<p class="td-admin-empty">No ${kind}s awaiting review.</p>`}
    </section>
    <details class="td-admin-section td-admin-queue"><summary>${viewingWithdrawals ? 'Withdrawal history' : 'Deposit decisions'} <span>${history.length}</span></summary>
      ${history.length ? history.map(record => paymentCard(record, kind)).join('') : `<p class="td-admin-empty">No ${kind}s reviewed yet.</p>`}</details>`;
}

const betGameNames = { limbo: 'Limbo', packs: 'Mystery Boxes', battles: 'Case Battles', mines: 'Mines',
  towers: 'Towers', keno: 'Keno', blackjack: 'Blackjack', coinflip: 'Coinflip', upgrader: 'Upgrader' };
const betURL = id => tabURL('bets') + (id ? '&amp;member=' + encodeURIComponent(id) : '');
function recentBetsPage(bets, account) {
  return `<section class="td-admin-section"><h2>Recent Bets${account ? ' · ' + escapeHTML(account.name) : ''}</h2>
    ${account ? `<p><a href="${betURL()}">View all players</a></p>` : ''}
    ${bets.length ? `<div class="td-admin-table"><table>
      <thead><tr><th scope="col">Settled (UTC)</th><th scope="col">Player</th><th scope="col">Game</th>
        <th scope="col">Stake</th><th scope="col">Qualifying</th><th scope="col">Payout</th><th scope="col">Net</th></tr></thead>
      <tbody>${bets.map(bet => {
        const net = bet.payout - bet.stake;
        return `<tr><td>${readableDate(bet.date)}<small><code>${escapeHTML(bet.id)}</code></small></td>
          <th scope="row"><a href="${userURL(bet.account.id)}">${escapeHTML(bet.account.name)}</a></th>
          <td>${betGameNames[bet.game] ?? escapeHTML(bet.game)}${Number.isSafeInteger(bet.target) ? '<small>' + (bet.target / 100).toFixed(2) + '× target</small>' : ''}</td>
          <td>${dollars(bet.stake)}</td><td>${Number.isSafeInteger(bet.credit) ? dollars(bet.credit) : '—'}</td>
          <td>${dollars(bet.payout)}</td><td>${net < 0 ? '−' : net > 0 ? '+' : ''}${dollars(Math.abs(net))}</td></tr>`;
      }).join('')}</tbody>
    </table></div>` : '<p>No settled cash bets to display.</p>'}</section>`;
}
function balanceEditor(account, mayAdjustCash) {
  if (hosted && !mayAdjustCash) return '<section><h3>Cash balance</h3><p>The configured reserve operator can edit available cash.</p></section>';
  if (hosted) return `<form method="post" action="${adminRoute}/action">
    <h3>Cash balance</h3>
    ${hidden('operation', 'cash-adjust')}${hidden('member', account.id)}${hidden('requestId', randomUUID())}
    ${hidden('expected', String(account.wallet.balanceCents))}
    <label>Action<select name="mode"><option value="set">Set available balance</option><option value="adjust">Add or subtract funds</option></select></label>
    <label>Amount (USD)<input type="number" name="amount" step="0.01" required></label>
    <p>Additions come from the available game reserve. Deductions go back to it. Use a negative amount to subtract funds.</p>
    <label>Reason<input type="text" name="reason" minlength="3" maxlength="160" required></label>
    <button class="td-admin-primary">Save cash balance</button>
  </form>`;
  return `<form method="post" action="${adminRoute}/action">
    <h3>Adjust balance</h3>
    ${hidden('operation', 'adjust')}${hidden('member', account.id)}${hidden('requestId', randomUUID())}
    <label>Adjustment (USD)<input type="number" name="amount" step="0.01" required></label>
    <label>Reason<input type="text" name="reason" minlength="3" maxlength="160" required></label>
    <button class="td-admin-secondary">Apply adjustment</button>
  </form>`;
}

function affiliateCorrectionForm(account) {
  const stats = account.affiliateReview;
  if (!stats) return '';
  const recent = account.affiliateCorrectionReviews?.[0];
  const amount = n => (n / 100).toFixed(2);
  return `<form method="post" action="${adminRoute}/action">
    <h3>Affiliate reconciliation</h3>
    ${hidden('operation', 'affiliate-correction-review')}${hidden('member', account.id)}${hidden('requestId', randomUUID())}${hidden('expected', JSON.stringify(stats))}
    <p>Ledger totals: ${stats.referrals} referrals · ${dollars(stats.deposits)} deposits · ${dollars(stats.staked)} qualifying wagers · ${dollars(stats.earned)} earned · ${dollars(stats.claimed)} claimed.</p>
    <label>Proposed total referrals<input name="referrals" type="number" min="0" step="1" value="${stats.referrals}" required></label>
    <label>Proposed deposited (USD)<input name="deposited" type="number" min="0" step=".01" value="${amount(stats.deposits)}" required></label>
    <label>Proposed qualifying wager (USD)<input name="wagered" type="number" min="0" step=".01" value="${amount(stats.staked)}" required></label>
    <label>Verified expected house-edge revenue (USD)<input name="verifiedEdge" type="number" min="0" step=".01" required></label>
    <p>Commission estimate = verified expected house-edge revenue × ${stats.rate}%. Use settlement-time game rules, not actual player losses.</p>
    <label>Receipt IDs / reconciliation evidence<input name="evidence" type="text" minlength="3" maxlength="500" required></label>
    ${reasonInput}
    <p>This records a proposed correction only; it cannot change public totals, competition standings or payable earnings.</p>
    <button class="td-admin-primary">Record correction for review</button>
    ${recent ? `<p>Last proposed: ${recent.proposed.referrals} referrals · ${dollars(recent.proposed.deposits)} deposits · ${dollars(recent.proposed.staked)} wagers · ${dollars(recent.proposed.estimatedCommission)} estimated commission (not payable).</p><p>Reason: ${escapeHTML(recent.reason)} · Evidence: ${escapeHTML(recent.evidence)}</p>` : ''}
  </form>`;
}

function userDetail(account, actor, mayAdjustCash, recentBets) {
  const { status, limits = {} } = accountPolicy(account.wallet);
  const role = accountRole(account.wallet);
  const bounty = vip.currentBounty(account.wallet, Date.now());
  return `<section class="td-admin-section">
    <h2>${escapeHTML(account.name)}</h2><p><code>${accountCode(account.id)}</code> · ${account.wallet.cashWalletUnavailable ? 'Cash wallet unavailable' : dollars(account.wallet.balanceCents) + ' available'}</p>
    <p><a href="${betURL(account.id)}">View player bets</a></p>
    ${account.wallet.cashStats ? `<dl class="td-admin-user-stats"><dt>Reserved withdrawals</dt><dd>${dollars(account.wallet.cashStats.reserved)}</dd>
      <dt>Total cash stakes</dt><dd>${dollars(account.wallet.cashStats.stakes)}</dd>
      <dt>Qualifying wager</dt><dd>${formatWager(progression(account.wallet).wagered, true)}</dd>
      <dt>Approved deposits</dt><dd>${dollars(account.wallet.cashStats.deposits)}</dd>
      <dt>Withdrawals sent</dt><dd>${dollars(account.wallet.cashStats.withdrawals)}</dd>
      <dt>Remaining turnover</dt><dd>${dollars(account.wallet.cashStats.remaining)}</dd></dl>
      ${account.wallet.cashStats.incomplete ? '<p>Some historical receipts could not be classified; qualifying totals may be incomplete.</p>' : ''}` : ''}
    <div class="td-admin-user-forms">
      <form method="post" action="${adminRoute}/action">
        <h3>Account status and limits</h3>
        ${hidden('operation', 'controls')}${hidden('member', account.id)}
        <label>Role<select name="accountRole">${Object.entries(accountRoles).map(([key, label]) =>
          `<option value="${key}"${key === role ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
        <p>All roles use standard paid odds. Admins and streamers are excluded from race standings. Use Role Odds to manage Coinflip demo odds.</p>
        <label>Account status<select name="accountStatus">${Object.entries(accountStatuses)
          .filter(([key]) => actor !== account.id || key === 'active')
          .map(([key, label]) => `<option value="${key}"${key === status ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
        <p>Under review and banned accounts cannot play or make new wallet requests. Limits are in USD. Leave blank for no limit. Daily limits reset at midnight UTC.</p>
        <div class="td-admin-limit-fields">${Object.entries(limitLabels).map(([key, label]) =>
          `<label>${label}<input type="number" name="${key}" min="0" max="1000000" step="0.01" value="${limits?.[key] == null ? '' : (limits[key] / 100).toFixed(2)}"></label>`).join('')}</div>
        <button class="td-admin-primary">Save controls</button>
      </form>
      ${balanceEditor(account, mayAdjustCash)}
      ${affiliateCorrectionForm(account)}
      ${mayAdjustCash && account.wallet.cashStats ? `<form method="post" action="${adminRoute}/action">
        <h3>Lifetime qualifying wager</h3>
        ${hidden('operation', 'set-player-wager')}${hidden('member', account.id)}
        ${hidden('expected', account.wallet.wageredExactCents)}
        <label>New total (USD)<input type="number" name="amount" min="0" max="1000000" step="0.01" required></label>
        <p>Corrects the player’s lifetime total. Race standings, settled bets and withdrawal turnover use their own records.</p>
        ${reasonInput}<button class="td-admin-primary">Save wager total</button>
      </form>` : ''}
      ${vip.isVip(account.wallet) ? `<form method="post" action="${adminRoute}/action">
        <h3>VIP perks</h3>${hidden('operation', 'vip-settings')}${hidden('member', account.id)}
        <label>Monthly lossback (%)<input name="lossback" type="number" min="0" max="20" step="1" value="${vip.settings(account.wallet).lossback}" required></label>
        <p>VIP deposit bonus rates depend on the approved deposit amount when a player selects the bonus offer.</p>
        <button class="td-admin-primary">Save VIP rates</button>
      </form><form method="post" action="${adminRoute}/action">
        <h3>Assign 30-day VIP wager bounty</h3>${hidden('operation', 'vip-bounty-start')}${hidden('member', account.id)}${hidden('requestId', randomUUID())}
        <label>Target and reward<select name="target" required>${vip.bountyTiers.map(tier =>
          `<option value="${tier.target}">${dollars(tier.target)} target · ${dollars(tier.reward)} bounty</option>`).join('')}</select></label>
        <p>Progress starts at zero. The target is locked for 30 days from selection.</p>
        ${bounty ? `<p>Latest bounty: ${escapeHTML(bounty.status)} · ${dollars(bounty.wagered)} of ${dollars(bounty.target)} · Ends ${readableDate(bounty.endsAt)} UTC.</p>` : ''}
        <button class="td-admin-primary">Assign 30-day bounty</button>
      </form><form method="post" action="${adminRoute}/action">
        <h3>Manual bounty credit</h3>${hidden('operation', 'vip-bounty')}${hidden('member', account.id)}${hidden('requestId', randomUUID())}
        <label>Amount (USD)<input name="bounty" type="number" min=".01" max="10000" step=".01" required></label>
        <button class="td-admin-secondary">Credit wager bounty</button>
      </form>` : `<p>VIP eligibility requires a single approved deposit of ${dollars(vip.minimumVipDeposit(Date.now()))} or more.</p>`}
    </div>
  </section>${recentBets.length ? recentBetsPage(recentBets.slice(0, 10), account) : ''}`;
}

function usersPage(entries, query, member, actor, mayAdjustCash, recentBets) {
  const selected = entries.find(account => account.id === member);
  const matches = entries.filter(account =>
    [account.name, account.id].some(value => value.toLowerCase().includes(query.toLowerCase())));
  return `${selected ? userDetail(selected, actor, mayAdjustCash, recentBets) : ''}
    <section class="td-admin-section"><h2>Users</h2>
      <form action="${adminRoute}" method="get" class="td-admin-search">${hidden('tab', 'users')}
        <input type="search" name="q" aria-label="Search by name or account ID" placeholder="Search by name or account ID" maxlength="80" value="${escapeHTML(query)}">
        <button class="td-admin-secondary">Search</button></form>
      ${matches.length ? `<div class="td-admin-table"><table>
        <thead><tr><th scope="col">Display name</th><th scope="col">Account ID</th><th scope="col">Role</th><th scope="col">Status</th><th scope="col">Balance</th><th scope="col">Cash wager</th><th scope="col">Qualifying wager</th><th scope="col">Deposits</th><th scope="col">Withdrawals</th><th scope="col">Pack results</th><th scope="col">Manage</th></tr></thead>
        <tbody>${matches.map(account => {
          const { status } = accountPolicy(account.wallet);
          return `<tr><th scope="row">${escapeHTML(account.name)}</th><td>${accountCode(account.id)}</td><td>${accountRoles[accountRole(account.wallet)]}</td>
            <td>${statusBadge(status, accountStatuses[status])}</td><td>${account.wallet.cashWalletUnavailable ? 'Unavailable' : dollars(account.wallet.balanceCents)}</td>
            <td>${account.wallet.cashStats ? dollars(account.wallet.cashStats.stakes) : '—'}</td>
            <td>${formatWager(progression(account.wallet).wagered, true)}</td>
            <td>${account.wallet.cashStats ? dollars(account.wallet.cashStats.deposits) : '—'}</td>
            <td>${account.wallet.cashStats ? dollars(account.wallet.cashStats.withdrawals) : '—'}</td>
            <td>${account.wallet.cashStats?.packs ?? (account.wallet.packHistory || []).length}</td><td><a href="${userURL(account.id)}">Manage</a></td></tr>`;
        }).join('')}</tbody></table></div>` : '<p>No matching users.</p>'}</section>`;
}

function flagsPage(flags, kind) {
  const type = Object.hasOwn(flagTypes, kind) ? kind : '';
  const matches = type ? flags.filter(flag => flag.type === type) : flags;
  return `<section class="td-admin-section"><h2>Review flags</h2>
    <p>Check accounts that share a withdrawal address, recent sign-in IP, or deposit transaction ID. A shared detail alone does not establish abuse.</p>
    <form class="td-admin-search" method="get" action="${adminRoute}">
      ${hidden('tab', 'flags')}<select name="kind" aria-label="Flag type"><option value="">All flags</option>
      ${Object.entries(flagTypes).map(([key, label]) => `<option value="${key}"${key === type ? ' selected' : ''}>${label}</option>`).join('')}</select>
      <button>Filter</button></form>
    ${matches.length ? matches.map(flag => `<article class="td-admin-flag"><header><strong>${flagTypes[flag.type]}</strong>
      <time>${readableDate(flag.date)} UTC</time></header><dl>${copyField('Matched detail', flag.label)}</dl>
      <ul>${flag.accounts.map(account => `<li><a href="${userURL(account.id)}">${escapeHTML(account.name)} <small>${accountCode(account.id)}</small></a></li>`).join('')}</ul>
      </article>`).join('') : '<p class="td-admin-empty">No matching flags.</p>'}
    </section>`;
}

function auditDetails(event) {
  if (event.summary) return escapeHTML(event.summary);
  if (event.reason && Number.isSafeInteger(event.before) && Number.isSafeInteger(event.after)) {
    return `${dollars(event.before)} → ${dollars(event.after)}<small>${escapeHTML(event.reason)}</small>`;
  }
  if (Number.isSafeInteger(event.cents)) return dollars(event.cents);
  if (event.action !== 'Account controls updated' || !event.before || !event.after) return '—';

  const { before, after } = event;
  const beforeRole = before.role || 'user';
  const afterRole = after.role || 'user';
  const previousLimits = before.limits || {};
  const currentLimits = after.limits || {};
  const limitAmount = amount => amount == null ? 'Unlimited' : dollars(amount);
  const changes = Object.entries(limitLabels).filter(([key]) => previousLimits[key] !== currentLimits[key])
    .map(([key, label]) => `${label} ${limitAmount(previousLimits[key])} → ${limitAmount(currentLimits[key])}`);
  const status = side => accountStatuses[side.status] || '—';
  return `${status(before)} → ${status(after)}
    ${beforeRole !== afterRole ? `<small>${accountRoles[beforeRole] || '—'} → ${accountRoles[afterRole] || '—'}</small>` : ''}
    ${changes.length ? `<small>${changes.join(' · ')}</small>` : ''}`;
}

function auditPage(entries, adjustments) {
  const accounts = new Map(entries.map(account => [account.id, account]));
  const events = entries.flatMap(account => (account.wallet.adminAudit || []).map(event => ({ ...event, account })))
    .concat(adjustments.map(row => ({ date: row.created_at, actor: row.actor, account: accounts.get(row.account) ?? { id: row.account },
      action: 'Cash balance adjusted', reason: row.reason, before: row.before_cents, after: row.after_cents })))
    .sort((a, b) => b.date - a.date).slice(0, 100);
  return `<section class="td-admin-section"><h2>Admin activity</h2>
    ${events.length ? `<div class="td-admin-table"><table>
      <thead><tr><th scope="col">Date (UTC)</th><th scope="col">Admin</th><th scope="col">Account</th><th scope="col">Action</th><th scope="col">Details</th></tr></thead>
      <tbody>${events.map(event => `<tr><td>${readableDate(event.date)}</td><td>${accountCode(event.actor)}</td>
        <td><a href="${userURL(event.account.id)}">${accountCode(event.account.id)}</a></td><td>${escapeHTML(event.action)}</td>
        <td>${auditDetails(event)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p>No admin changes recorded yet.</p>'}</section>`;
}

function depositSettingsPage(config, active, requests, mayRequest, cashierAvailable) {
  return `<section class="td-admin-section"><h2>Deposit addresses</h2>
    <p>${cashierAvailable ? 'Live cash ledger available. Configured receiving addresses are shown below.' : 'Live cash ledger unavailable. Configured addresses are not confirmation of payment availability.'}</p>
    <p>Address requests are recorded for independent wallet ownership verification and review. Submitting a request does not change where customer funds are sent.</p>
    <div class="td-admin-addresses">${Object.entries(depositAddresses).flatMap(([currency, networks]) =>
      Object.keys(networks).map(network => {
        const current = active[currency]?.[network] || '';
        const pending = requests[currency + ':' + network];
        return `<div><strong>${currency} · ${escapeHTML(network)}</strong>${statusBadge('pending', current ? 'Configured' : 'Not configured')}
          <p>Current: <code>${escapeHTML(current || '—')}</code></p>
          ${pending ? `<p>Requested (not active): <code>${escapeHTML(pending.address)}</code></p><p>Requested ${readableDate(pending.date)} UTC · ${accountCode(pending.actor)}</p>` : ''}
          ${mayRequest ? `<details><summary>Request address change</summary><form method="post" action="${adminRoute}/action">
            ${hidden('operation', 'request-deposit-address')}${hidden('currency', currency)}${hidden('network', network)}${hidden('previous', current)}
            <label>Proposed receiving address<input name="address" maxlength="160" autocomplete="off" spellcheck="false" required></label>
            <label>Reason and verification reference<input name="reason" minlength="3" maxlength="160" required></label>
            <button type="submit">Record change request</button></form></details>` : ''}</div>`;
      })).join('')}</div>
  </section>
  <section class="td-admin-section"><h2>Address history</h2>
    ${config.addressChanges?.length ? `<div class="td-admin-table"><table><thead><tr><th scope="col">Changed (UTC)</th><th scope="col">Network</th>
      <th scope="col">Previous address</th><th scope="col">New address</th><th scope="col">Admin</th></tr></thead><tbody>
      ${config.addressChanges.slice(0, 50).map(entry => `<tr><td>${readableDate(entry.date)}</td><td>${entry.currency} · ${escapeHTML(entry.network)}</td>
        <td><code>${escapeHTML(entry.previous || '—')}</code></td><td><code>${escapeHTML(entry.address || 'Disabled')}</code></td>
        <td>${accountCode(entry.actor)}</td></tr>`).join('')}</tbody></table></div>` : '<p>No address changes recorded.</p>'}
  </section>`;
}

function termsForm(account) {
  const terms = streamerTerms(account.wallet);
  const limits = [
    ['daily', 'Daily claim amount (USD)', terms.dailyCents / 100, 0, 1_000_000, '.01'],
    ['withdrawPercent', 'Withdrawable percentage (%)', terms.withdrawPercent, 0, 100, '1'],
    ['withdrawCap', 'Withdrawal cap per claim (USD)', terms.withdrawCapCents / 100, 0, 1_000_000, '.01'],
    ['minimumMinutes', 'Minimum session (minutes)', terms.minimumMinutes, 0, 720, '1'],
    ['turnover', 'Streamer wagering before withdrawal (×)', terms.turnover, minimumClaimTurnover, 100, '1']
  ];
  const campaign = [
    ['campaignCap', 'Prize pool limit (USD)', terms.campaignCapCents / 100, 0, 1_000_000, '.01'],
    ['platformShare', 'ThunderDraw share (%)', terms.platformShare, 0, 100, '1'],
    ['commission', 'Referral commission (%)', terms.commission, 0, 100, '1']
  ];
  const numberField = ([name, label, value, min, max, step]) =>
    `<label>${label}<input required name="${name}" type="number" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const enabled = terms.withdrawPercent && terms.withdrawCapCents;
  return `<section class="td-admin-section td-admin-streamer-profile">
    <div class="td-admin-streamer-title"><div><h2>${escapeHTML(account.name)}</h2><code>${accountCode(account.id)}</code></div>
      <a href="${userURL(account.id)}">Account controls ↗</a></div>
    <form action="${adminRoute}/action" method="post" class="td-admin-creator-terms">
      ${hidden('member', account.id)}${hidden('operation', 'creator-settings')}
      <fieldset><legend>Claim balance</legend>
        <div class="td-admin-limit-fields">${limits.map(numberField).join('')}</div>
        <p>${enabled ? `After <strong>${dollars(terms.dailyCents * terms.turnover)}</strong> in qualifying streamer wagers, ${terms.withdrawPercent}% of the claim balance can be withdrawn, up to ${dollars(terms.withdrawCapCents)} per claim.` : 'A zero percentage or cap keeps the claim playable only.'} Changes apply to future claims.</p>
      </fieldset>
      <fieldset><legend>Leaderboards and referrals</legend>
        <div class="td-admin-limit-fields">${campaign.map(numberField).join('')}</div>
      </fieldset>
      <button class="td-admin-primary">Save streamer terms</button>
    </form>
  </section>`;
}

function streamerQueue(entries, member, now) {
  const streamers = entries.filter(account => accountRole(account.wallet) === 'streamer');
  const chosen = streamers.find(account => account.id === member);
  const link = id => tabURL('streamers') + '&amp;member=' + encodeURIComponent(id);
  const decision = (account, record, buttons) => `<form class="td-admin-decisions" action="${adminRoute}/action" method="post">
    ${hidden('member', account.id)}${hidden('record', record.id)}${hidden('revision', record.adminRevision || '')}${buttons.map(([operation, label]) =>
      `<button name="operation" value="${operation}"${operation.endsWith('reject') ? '' : ' class="td-admin-primary"'}>${label}</button>`).join('')}</form>`;
  const reviews = entries.flatMap(account => {
    const creator = account.wallet.streamer;
    const board = creator?.campaign;
    const cashouts = (creator?.cashouts || []).filter(record => record.status === 'pending');
    return [
      ...cashouts.map(record => `<article class="td-admin-review-block"><h3>Play-credit cashout · ${dollars(record.cents)}</h3>
        <p>${escapeHTML(account.name)} · ${readableDate(record.date)} UTC</p>
        ${decision(account, record, [['creator-cashout-pay', 'Approve cashout'], ['creator-cashout-reject', 'Decline']])}</article>`),
      ...(!board || !['pending', 'active'].includes(board.status) ? [] : [`<article class="td-admin-review-block">
        <h3>Referral leaderboard · ${dollars(board.pool)}</h3>
        <p>${escapeHTML(account.name)} · ${board.duration} days · ${board.prizes.length} prizes</p>
        <p>Streamer contribution ${dollars(board.creatorShare)} · ThunderDraw contribution ${dollars(board.pool - board.creatorShare)}</p>
        ${board.status === 'pending' ? `${board.adminRevision && board.revisionAccepted !== board.adminRevision ? '<p>Awaiting creator acceptance of revised terms.</p>' : ''}
          ${decision(account, board, [...(board.adminRevision && board.revisionAccepted !== board.adminRevision ? [] : [['creator-campaign-approve', 'Approve and start']]), ['creator-campaign-reject', 'Decline']])}
          <form action="${adminRoute}/action" method="post" class="td-admin-creator-terms">
            ${hidden('member', account.id)}${hidden('record', board.id)}${hidden('revision', board.adminRevision || '')}${hidden('operation', 'creator-campaign-edit')}
            <h3>Edit pending leaderboard</h3>
            <label>Duration (days)<input type="number" name="duration" min="1" max="30" step="1" value="${board.duration}" required></label>
            <div class="td-admin-limit-fields">${Array.from({length:10}, (_, i) => `<label>Place ${i+1} (USD)<input type="number" name="prize" min=".01" step=".01" value="${board.prizes[i] ? (board.prizes[i]/100).toFixed(2) : ''}"></label>`).join('')}</div>
            ${reasonInput}<p>The prize pool is the sum of the prizes. Revised terms must be accepted by the creator before approval.</p>
            <button class="td-admin-primary">Save revised proposal</button>
          </form>`
          : board.endsAt <= now ? decision(account, board, [['creator-campaign-settle', 'Credit leaderboard prizes']])
            : `<p>Running until ${readableDate(board.endsAt)} UTC.</p>`}
      </article>`])
    ];
  });
  return `${chosen ? termsForm(chosen) : ''}
    <section class="td-admin-section"><h2>Streamers</h2><p>Assign the Streamer role in <a href="${tabURL('users')}">Users</a>, then edit the terms here.</p>
      ${streamers.length ? `<div class="td-admin-table"><table><thead><tr><th scope="col">Account</th><th scope="col">Daily payment</th>
        <th scope="col">Withdrawable per claim</th><th scope="col">Commission</th><th scope="col">Manage</th></tr></thead><tbody>
        ${streamers.map(account => {
          const terms = streamerTerms(account.wallet);
          return `<tr><th scope="row">${escapeHTML(account.name)}<small>${accountCode(account.id)}</small></th><td>${dollars(terms.dailyCents)}</td>
            <td>${terms.withdrawPercent && terms.withdrawCapCents ? `${terms.withdrawPercent}% · ${dollars(terms.withdrawCapCents)} cap` : 'Playable only'}</td><td>${terms.commission}%</td><td><a href="${link(account.id)}">Edit terms</a></td></tr>`;
        }).join('')}</tbody></table></div>` : '<p>No accounts have the Streamer role yet.</p>'}
    </section>
    <section class="td-admin-section"><h2>Cashout and leaderboard review</h2>${reviews.join('') || '<p>No streamer requests to review.</p>'}</section>`;
}

function wagerRatesPage(settings) {
  if (!settings) return '<section class="td-admin-section"><h2>Wager Rates</h2><p>Cash wager settings are unavailable.</p></section>';
  const labels = Object.fromEntries([['base', 'Default rate'], ...wagerBands.map(band => [band.key, band.label])]);
  const gameNotes = {
    limbo: 'Uses the chosen cashout target.',
    mines: 'Uses the multiplier for the picks cleared.',
    towers: 'Uses the multiplier for the floors cleared.',
    keno: 'Uses the lowest positive multiplier on the selected paytable.',
    coinflip: 'Uses the multiplier of the final flip or cashout.',
    blackjack: 'Applies a single rate to the full round stake, including splits and doubles.',
    upgrader: 'Uses the quoted target value divided by the stake.',
  };
  return `<section class="td-admin-section td-admin-wager-rates"><h2>Wager Rates</h2>
    <p>Packs and Case Battles count at <strong>100%</strong> of the cash stake.</p>
    <p>Enter whole percentages from 0 to 100. A blank band uses the game’s default rate. A blank default keeps the built-in rate for that bet. Changes apply when a cash bet settles.</p>
    ${Object.entries(adjustableWagerGames).map(([game, label]) => {
      const saved = settings[game];
      return `<form method="post" action="${adminRoute}/action">
        ${hidden('operation', 'save-wager-rates')}${hidden('game', game)}
        <fieldset><legend>${label}</legend><p>${gameNotes[game]}</p>
        <div class="td-admin-wager-fields">${wagerRateKeys(game).map(key => `<label>${labels[key]}
          <input type="number" name="${key}" min="0" max="100" step="1" inputmode="numeric" placeholder="%" value="${saved?.rates[key] ?? ''}"></label>`).join('')}</div>
        <div class="td-admin-wager-footer"><button class="td-admin-primary">Save ${label}</button>
        ${saved ? `<small>Updated ${readableDate(saved.updated_at)} UTC by ${accountCode(saved.actor)}</small>` : ''}</div></fieldset></form>`;
    }).join('')}</section>`;
}

const reasonInput = '<label>Reason<input name="reason" minlength="3" maxlength="160" required></label>';
const usdInput = (key, label, cents, min = '0') => `<label>${label}<input type="number" name="${key}"
  min="${min}" max="1000000" step="0.01" value="${(cents / 100).toFixed(2)}" required></label>`;

function runtimePage(tab, enabled, games, rain, demoOdds) {
  const titles = { maintenance: 'Game Maintenance', rain: 'Rain Settings', 'role-odds': 'Role Odds' };
  const title = titles[tab];
  const form = (action, fields, label) => `<form method="post" action="${adminRoute}/action">
    ${hidden('operation', action)}${fields}${reasonInput}<button class="td-admin-primary">${label}</button></form>`;
  let content = '<p>These settings require the cash ledger.</p>';
  if (enabled && tab === 'maintenance') {
    content = '<p>Pause new plays while players finish open rounds without adding to their stake.</p><div class="td-admin-runtime-grid">' +
      Object.entries(games).map(([game, [label, paused]]) => form('save-maintenance', `
        <h3>${label}</h3>${hidden('game', game)}
        <label>Status<select name="paused"><option value="0"${paused ? '' : ' selected'}>Open</option>
        <option value="1"${paused ? ' selected' : ''}>Under maintenance</option></select></label>`, 'Save ' + label)).join('') + '</div>';
  } else if (enabled && tab === 'rain') {
    content = '<p>The base amount applies to the next settlement. Player tips are added to the pool.</p>' +
      form('save-rain', usdInput('amount', 'Base Rain amount (USD)', rain.amount) +
        usdInput('tipMinimum', 'Minimum Rain tip (USD)', rain.tipMinimum, '0.01'), 'Save Rain settings');
  } else if (enabled) {
    content = '<p>Coinflip demo odds only. A divisor of 1 uses standard odds. A divisor of 2 halves the win chance per flip. Changes apply to new demo rounds.</p><div class="td-admin-runtime-grid">' +
      Object.entries({ ...accountRoles, admin: 'Admin' }).map(([role, label]) => form('save-demo-odds', `
        <h3>${label}</h3>${hidden('role', role)}
        <label>Win chance divisor<input type="number" name="divisor" min="1" max="10" step="1" value="${demoOdds(role)}" required></label>`, 'Save ' + label)).join('') + '</div>';
  }
  return `<section class="td-admin-section td-admin-runtime"><h2>${title}</h2>${content}</section>`;
}

function runtimeAuditPage(rows) {
  if (!rows.length) return '';
  return `<section class="td-admin-section"><h2>Settings and wager corrections</h2><div class="td-admin-table"><table>
  <thead><tr><th>Date (UTC)</th><th>Admin</th><th>Setting</th><th>Previous</th><th>Saved</th><th>Reason</th></tr></thead>
  <tbody>${rows.map(row => {
    const [kind, id] = row.key.split(':');
    const wager = kind === 'player-wager';
    const before = JSON.parse(row.before);
    const after = JSON.parse(row.after);
    const format = value => wager ? dollars(Number(value)) : escapeHTML(JSON.stringify(value));
    return `<tr><td>${readableDate(row.date)}</td><td>${accountCode(row.actor)}</td>
      <td>${wager ? `Lifetime wager · <a href="${userURL(id)}">${accountCode(id)}</a>` : escapeHTML(row.key)}</td>
      <td>${format(before)}</td><td>${format(after)}</td><td>${escapeHTML(row.reason)}</td></tr>`;
  }).join('')}</tbody></table></div></section>`;
}

function adminPage(accounts, { actor, params, error = '', raceJournal, race, depositsConfig = {}, cashQueue, promoCodes, recentBets = [], adjustments = [], mayAdjustCash = false, waitingBattles = 0, wagerSettings, gameMaintenance, rainSettings, demoOdds,
  canManageRuntime = false, runtimeAudit = [], liveDepositAddresses = {}, depositAddressRequests = {}, canRequestDepositAddress = false, liveCashierAvailable = false }) {
  const entries = [...accounts].sort((a, b) => b.createdAt - a.createdAt);
  const deposits = entries.flatMap(account => (account.wallet.depositClaims || []).map(claim => ({ ...claim, account })));
  const withdrawals = entries.flatMap(account => (account.wallet.cartTransactions || [])
    .filter(transaction => transaction.action === 'withdraw').map(transaction => ({ ...transaction, account })));
  const now = Date.now();
  const flags = reviewFlags(entries, now);
  const tabs = { overview: 'Overview', cashier: 'Cashier', 'promo-codes': 'Promo codes', battles: 'Battles', users: 'Users', bets: 'Recent Bets', streamers: 'Streamers', 'deposit-addresses': 'Deposit addresses',
    maintenance: 'Game Maintenance', rain: 'Rain Settings', 'role-odds': 'Role Odds',
    'wager-rates': 'Wager Rates', flags: 'Flags', race: 'Races', activity: 'Admin Activity' };
  const groups = [
    ['Workspace', ['overview', 'users', 'bets', 'flags']],
    ['Wallet', ['cashier', 'promo-codes', 'deposit-addresses']],
    ['Games & rewards', ['maintenance', 'battles', 'rain', 'wager-rates', 'role-odds', 'race', 'streamers']],
    ['Records', ['activity']],
  ];
  const tab = Object.hasOwn(tabs, params.get('tab')) ? params.get('tab') : 'overview';
  const counters = {
    cashier: cashQueue?.count ?? (deposits.filter(record => record.status === 'pending').length + withdrawals.filter(record => record.status === 'pending').length),
    streamers: entries.reduce((sum, entry) => {
      const streamer = entry.wallet.streamer;
      const board = streamer?.campaign;
      return sum + (streamer?.cashouts?.filter(record => record.status === 'pending').length || 0)
        + Number(board?.status === 'pending' || (board?.status === 'active' && board.endsAt <= now));
    }, 0),
    battles: waitingBattles, flags: flags.length
  };
  const saved = Object.hasOwn(noticeText, params.get('saved')) ? noticeText[params.get('saved')] : '';
  let content;
  switch (tab) {
    case 'users': content = usersPage(entries, (params.get('q') || '').trim().slice(0, 80), params.get('member'), actor, mayAdjustCash, recentBets); break;
    case 'bets': content = recentBetsPage(recentBets, entries.find(account => account.id === params.get('member'))); break;
    case 'streamers': content = streamerQueue(entries, params.get('member'), now); break;
    case 'deposit-addresses': content = depositSettingsPage(depositsConfig, liveDepositAddresses, depositAddressRequests, canRequestDepositAddress, liveCashierAvailable); break;
    case 'flags': content = flagsPage(flags, params.get('kind')); break;
    case 'race': content = racePage(entries, raceJournal, { ...race, week: params.get('week'), now: Date.now(), admin: adminRoute }); break;
    case 'activity': content = auditPage(entries, adjustments) + runtimeAuditPage(runtimeAudit); break;
    case 'maintenance': case 'rain': case 'role-odds':
      content = runtimePage(tab, canManageRuntime, gameMaintenance, rainSettings, demoOdds); break;
    case 'promo-codes': content = promoCodes ?? ''; break;
    case 'wager-rates': content = wagerRatesPage(wagerSettings); break;
    case 'battles': {
      const cancelled = params.get('cancelled');
      content = `<section class="td-admin-section"><h2>Waiting battles</h2>
        ${/^\d+$/.test(cancelled ?? '') ? `<p role="status">${cancelled} waiting battle(s) cancelled.</p>` : ''}
        <p>${waitingBattles} waiting battle(s). This closes open lobbies across all audiences and refunds any reserved sponsorships.</p>
        ${waitingBattles ? `<form method="post" action="${adminRoute}/action">
          ${hidden('operation', 'cancel-waiting-battles')}
          <label><input type="checkbox" name="confirm" value="1" required> Cancel all waiting battles</label>
          <button type="submit">Cancel waiting battles</button>
        </form>` : ''}</section>`;
      break;
    }
    case 'cashier': content = cashQueue?.html ?? cashierPage(deposits, withdrawals, params.get('queue')); break;
    default: content = `<section class="td-admin-section"><h2>Overview</h2><div class="td-admin-overview">
      ${[['cashier', 'Cashier reviews', counters.cashier], ['streamers', 'Streamer reviews', counters.streamers],
        ['users', 'Player accounts', entries.length], ['flags', 'Review flags', counters.flags]].map(([key, label, value]) =>
          `<a href="${tabURL(key)}"><span>${label}</span><b>${value}</b></a>`).join('')}
      </div></section>
      ${auditPage(entries, adjustments)}`;
  }
  return `<main class="td-admin">
    <header class="td-admin-header"><img src="/bolt.webp" alt="" width="42" height="54"><div><h1>ThunderDraw Admin</h1><p>Account <code>${accountCode(actor)}</code></p></div><a href="/en/account">Back to account</a></header>
    <div class="td-admin-workspace"><nav class="td-admin-tabs" aria-label="Admin">${groups.map(([group, keys]) =>
      `<div class="td-admin-nav-group" role="group" aria-label="${group}"><p>${group}</p>${keys.map(key =>
        `<a href="${tabURL(key)}"${tab === key ? ' aria-current="page"' : ''}>${tabs[key]}${counters[key] ? ` <span>${counters[key]}</span>` : ''}</a>`).join('')}</div>`).join('')}</nav>
    <div class="td-admin-content">
    ${error ? `<p class="td-admin-alert" role="alert">${escapeHTML(error)}</p>` : saved ? `<p class="td-admin-success" role="status">${saved}</p>` : ''}
    ${content}</div></div>
  </main>`;
}

module.exports = { adminRoute, isAdmin, adminPage };
