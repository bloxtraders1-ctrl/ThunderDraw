'use strict';
const { termsVersion } = require('./terms-version.cjs');
const { rankEmblem } = require('./rank-emblems.cjs');

const { avatars, affiliateRate, minimumAffiliateClaimCents, affiliateWithdrawalBalance } = require('./accounts.cjs');
const { totalDeposits } = require('./wallet-deposit.cjs');
const { accountPolicy, accountHold, limitLabels } = require('./account-controls.cjs');
const { progression, formatWager, rankProgress } = require('./levels.cjs');

const escapeHTML = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const moneyFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });
const credits = cents => moneyFormat.format(cents / 100);
const date = timestamp => dateFormat.format(timestamp);
const initials = name => Array.from(name).slice(0, 2).join('').toUpperCase();
const ownAvatar = account => `<span class="td-avatar td-avatar--${account.avatar}">${account.avatarPhoto
  ? '<img src="/api/account/avatar" alt="">' : escapeHTML(initials(account.name))}</span>`;
const viewLinks = [
  ['/en/account', 'Account'], ['/en/account/security', 'Security'], ['/en/account/payments', 'Payments'],
  ['/en/account/unboxing', 'Unboxing'], ['/en/account/battles', 'Battles'],
  ['/en/account/originals', 'Originals'], ['/en/account/activity', 'Activity'], ['/en/affiliate', 'Affiliates']
];
const menuItems = [
  ['/en/account', 'Profile', 'M4.43 16.199a3.33 3.33 0 0 1 3.07-2.032h5c1.38 0 2.563.837 3.07 2.032m-2.237-8.282a3.333 3.333 0 1 1-6.666 0 3.333 3.333 0 0 1 6.666 0m5 2.083a8.333 8.333 0 1 1-16.666 0 8.333 8.333 0 0 1 16.666 0'],
  ['/en/affiliate', 'Affiliate', 'M6.667 8.333h-2.5v-2.5H2.5v2.5H0V10h2.5v2.5h1.667V10h2.5zM15 9.167c1.38 0 2.492-1.121 2.492-2.5a2.495 2.495 0 0 0-3.254-2.38c.47.675.754 1.496.754 2.38s-.284 1.704-.755 2.379q.363.12.763.12m-4.167 0c1.38 0 2.492-1.121 2.492-2.5a2.495 2.495 0 1 0-4.992 0c0 1.379 1.121 2.5 2.5 2.5m5.517 1.8c.692.604 1.15 1.383 1.15 2.366V15H20v-1.667c0-1.283-1.98-2.07-3.65-2.366m-5.517-.134c-1.666 0-5 .834-5 2.5V15h10v-1.667c0-1.666-3.333-2.5-5-2.5', true],
  ['/en/race', 'Race', 'M2 3h16v8c0 3-4 5-8 7-4-2-8-4-8-7zM6 7l2 2 2-4 2 4 2-2v5H6z'],
  ['/en/raffles', 'Rewards', 'M10.4 9.3 15.2 17.5M17 4.4A8.3 8.3 0 0 0 2.9 12.6c.2.5.7.6 1.2.4L16.8 5.6c.4-.2.5-.8.2-1.2M17.5 17.5h-15']
];
const menuIcon = (path, filled) => `<svg viewBox="0 0 20 20" aria-hidden="true" ${filled
  ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"'
}><path d="${path}"/></svg>`;
const logoutIcon = menuIcon('M11.7 3H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h6.7m1.1-11 4 4-4 4m4-4H7.8');
const statIcons = [
  'M10 1.7 18 6v8l-8 4.3L2 14V6zm0 16.6v-8M2 6l8 4.3L18 6',
  'M4 3l13 13m-14 1L17 3M4 7V3h4M13 3h4v4M3 13v4h4m6 0h4v-4',
  'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16m-4 8 4-4 4 4m-4-4v8',
  'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16m3.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  'M10 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16m0 4v8m-3-3 3 3 3-3',
  'M4 5h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1m13 3h-4v4h4',
  'M3 5h14v10H3zm7 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4',
  'M4 6h12v10H4zm3 10V8m3 8V8m3 8V8M2 6l8-4 8 4'
];
const notices = {
  googleEmail: 'Choose a Google account with a verified email address.',
  googleAccountRequired: 'This Google account does not have a ThunderDraw profile yet. Open Sign up to continue with Google.',
  setup: 'Google sign-in needs a local configuration. You can sign in with email here.',
  expired: 'Your Google sign-in expired. Try again.',
  factorExpired: 'Your verification session ended. Sign in again for a new code prompt.',
  cancelled: 'Google sign-in was cancelled.',
  failed: 'Google sign-in failed. Try again.',
  credentials: 'The email or password is incorrect.',
  duplicate: 'This email already has a ThunderDraw account. Use your original sign-in method.',
  name: 'Use 2–32 characters for your display name.',
  email: 'Enter a valid email address.',
  terms: 'Confirm your age and accept the current Terms & Conditions to create an account.',
  password: 'Choose a password with 15–128 characters.',
  referral: 'Enter a valid invite code or leave it blank.',
  bound: 'Your invite code was saved.',
  alreadyBound: 'An invite code is already linked to this account.',
  invalidCode: 'Use 3–20 letters, numbers, hyphens or underscores. Start with a letter or number.',
  codeInUse: 'That invite code is taken.',
  codeSaved: 'Your invite code was updated. Earlier links still work.',
  profile: 'Check your display name and avatar.',
  saved: 'Your profile was updated.',
  secured: 'Security settings saved.',
  claimed: 'Affiliate earnings were added to your main wallet. Rewards require 5× qualifying wagering before withdrawal.',
  minimumCredits: 'You need at least $10.00 in unclaimed affiliate earnings.',
  noCredits: 'There are no referral credits to claim yet.',
  restricted: 'Referral claims are paused for this account.',
  rate: 'Too many attempts. Wait a minute and try again.',
  affiliateReview: 'Historical referral binding dates require review before earnings can be credited. Contact support.',
  affiliateReserve: 'The reward reserve cannot cover this claim right now. Your earnings remain available to claim later.',
  busy: 'The account is busy. Try again.'
};
const notice = status => Object.hasOwn(notices, status)
  ? '<p class="td-auth-notice" role="status">' + escapeHTML(notices[status]) + '</p>' : '';

function authControls(mode, configured, referral, status, initial) {
  const signingUp = mode === 'signup';
  const fields = signingUp ? 'autocomplete="new-password" minlength="15"' : 'autocomplete="current-password"';
  return `<div class="td-auth-pane" data-auth-pane="${mode}"${(initial || 'signin') === mode ? '' : ' hidden'}>
    <h2>${signingUp ? 'Create your account' : 'Sign in to ThunderDraw'}</h2>
    ${initial === mode ? notice(status) : ''}
    ${configured && !signingUp ? '<a class="td-google-button" data-google-start href="/auth/google/start">Continue with Google</a><div class="td-auth-divider">or continue with email</div>' : ''}
    ${configured && signingUp ? `<form method="post" action="/auth/google/signup" data-thunder-auth data-google-signup-form>
        <input type="hidden" name="termsVersion" value="${escapeHTML(termsVersion)}">
        <button class="td-google-button" type="submit">Continue with Google</button>
        <div class="td-auth-consent"><input id="td-google-consent" type="checkbox" name="acceptTerms" value="1" required>
          <div><label for="td-google-consent">I confirm I am at least 18 (or the higher legal minimum age in my location) and agree to the Terms &amp; Conditions.</label>
          <p><a href="/en/policies/tac" target="_blank" rel="noopener noreferrer">Terms &amp; Conditions</a> · <a href="/en/policies/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy policy</a></p></div>
        </div>
        <details class="td-signup-invite"><summary>Add an invite code</summary>
          <label>Invite code (optional)<input name="ref" value="${escapeHTML(referral)}" maxlength="20"></label>
        </details>
        <p class="td-auth-notice" data-auth-error role="alert" hidden></p>
      </form><div class="td-auth-divider">or continue with email</div>` : ''}
    <form method="post" action="/auth/${signingUp ? 'signup' : 'signin'}" data-thunder-auth>
      ${signingUp ? '<label>Display name<input name="name" autocomplete="nickname" minlength="2" maxlength="32" required></label>' : ''}
      <label>Email<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
      <label>Password<input name="password" type="password" ${fields} maxlength="128" required></label>
      ${signingUp ? `<label>Invite code (optional)<input name="ref" value="${escapeHTML(referral)}"
        autocomplete="off" spellcheck="false" maxlength="20"></label>` : ''}
      ${signingUp ? `<input type="hidden" name="termsVersion" value="${escapeHTML(termsVersion)}">
      <div class="td-auth-consent"><input id="td-signup-consent" type="checkbox" name="acceptTerms" value="1" required aria-describedby="td-signup-consent-links"><div>
      <label for="td-signup-consent">I confirm I am at least 18 years old (or the higher legal minimum age in my location), and I agree to the Terms &amp; Conditions.</label>
      <p id="td-signup-consent-links"><a href="/en/policies/tac" target="_blank" rel="noopener noreferrer">Read Terms &amp; Conditions</a> · <a href="/en/policies/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy policy</a></p></div></div>` : ''}
      <p class="td-auth-notice" data-auth-error role="alert" hidden></p>
      <button class="td-account-button" type="submit">${signingUp ? 'Create account' : 'Sign in'}</button>
    </form>
    <button class="td-auth-switch" type="button" data-auth-tab="${signingUp ? 'signin' : 'signup'}">${signingUp ? 'Already have an account? Sign in' : 'New to ThunderDraw? Create an account'}</button>
  </div>`;
}

function headerAccount(account, route, configured, adminHref, streamer = false, { initial, status, referral = '' } = {}) {
  if (!account) return `<a class="td-site-signin" href="/en/account" data-auth-open="signin" aria-haspopup="dialog">Sign in</a>
    <a class="td-site-account-link" href="/en/join" data-auth-open="signup" aria-haspopup="dialog">Sign up</a>
    <dialog class="td-auth-dialog" id="td-auth-popup" aria-label="ThunderDraw account"${initial ? ` data-auth-initial="${escapeHTML(initial)}"` : ''}>
      <div class="td-auth-window"><img src="/_local/logo.webp" width="145" height="36" alt="ThunderDraw">
        <button type="button" class="td-auth-close" data-auth-close aria-label="Close account popup">×</button>
        ${authControls('signin', configured, '', status, initial)}
        ${authControls('signup', configured, referral, status, initial)}
      </div>
    </dialog>`;
  return `<details class="td-site-more td-profile-menu">
      <summary aria-label="Account menu">${ownAvatar(account)}<span>${escapeHTML(account.name)}</span></summary>
      <div>${menuItems.map(([href, name, path, filled]) => `<a href="${href}"${route === href ? ' aria-current="page"' : ''}>${menuIcon(path, filled)}${name}</a>`).join('')}
      <a href="/en/vip"${route === '/en/vip' ? ' aria-current="page"' : ''}>${menuIcon('M2 6l4 4 4-6 4 6 4-4-2 9H4z')}VIP Club</a>
      ${adminHref ? `<a href="${escapeHTML(adminHref)}">${menuIcon('M10 2 17 5v4c0 4-3 7-7 9-4-2-7-5-7-9V5zM7 10l2 2 4-4')}Admin dashboard</a>` : ''}
      ${streamer ? `<a href="/en/streamer"${route === '/en/streamer' ? ' aria-current="page"' : ''}>${menuIcon('M3 4h14v10H3zM8 17h4m-3-7 3-2-3-2z')}Streamer Dashboard</a>` : ''}
      ${account.referredBy ? '' : `<form action="/auth/invite" method="post" class="td-menu-invite" data-menu-invite>
        <label>Upline invite code<input name="ref" placeholder="Bind invite code" required maxlength="20" autocomplete="off" spellcheck="false"></label>
        <button type="submit">Bind</button><p role="status"></p>
      </form>`}
      <button type="button" data-auth-logout>${logoutIcon}Log out</button></div>
    </details>`;
}

function statsGrid(items, icons = false) {
  return `<dl class="td-profile-metrics">${items.map(([label, value], index) =>
    `<div>${icons ? '<span class="td-stat-icon">' + menuIcon(statIcons[index]) + '</span>' : ''}<dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}

function affiliatePage(account, wallet, affiliate, local) {
  const url = local + '/en/join?ref=' + account.code;
  const claimable = affiliate.available >= minimumAffiliateClaimCents && !accountHold(wallet) && !affiliate.requiresReview && !wallet.cashWalletUnavailable;
  const withdrawable = affiliateWithdrawalBalance(wallet);
  return `<section class="td-affiliate-banner"><div><h2>Invite players</h2>
    <p class="td-affiliate-rate"><strong>${affiliate.rate ?? affiliateRate}%</strong> affiliate commission</p>
    <p>Earn commission when referred players place eligible paid wagers.</p>
    <a href="#td-invite-link" class="td-account-button">Get invite link</a></div>
    <img src="/bolt.webp" alt="" width="164" height="164">
  </section>
  ${statsGrid([
    ['Referrals', affiliate.referrals.length], ['Deposits', credits(affiliate.deposits)],
    ['Credits staked', credits(affiliate.staked)], ['Total commission', credits(affiliate.claimed + affiliate.available)]
  ])}
  <section class="td-affiliate-intro td-profile-card">
    <h2>Your invite link</h2>
    <div class="td-referral-tools">
      <form action="/auth/referral-code" method="post" class="td-edit-referral">
        <label>Invite code<input name="code" value="${escapeHTML(account.code)}" required minlength="3" maxlength="20"
          autocomplete="off" spellcheck="false"></label>
        <button class="td-account-secondary" type="submit">Save code</button>
      </form>
      <label>Invite link<input id="td-invite-link" value="${escapeHTML(url)}" readonly></label>
      <button type="button" class="td-account-button" data-copy-invite>Copy link</button>
    </div><p class="td-copy-status" data-copy-status role="status"></p>
  </section>
  <section class="td-profile-card">
    <div class="td-profile-card-head"><div><h2>Unclaimed earnings</h2><p>${affiliate.active} active referrals · $${credits(affiliate.claimed)} claimed</p></div>
      <form action="/auth/claim" method="post"><button class="td-account-button"${claimable ? '' : ' disabled'}>Claim to wallet</button></form>
    </div>
    <strong class="td-claim-amount">${credits(affiliate.available)}</strong>
    <p>$${credits(minimumAffiliateClaimCents)} minimum to claim. Claimed earnings go to your main wallet.</p>
    ${affiliate.requiresReview ? '<p>Historical referral binding dates require review before claiming. Contact support.</p>' : ''}
    ${withdrawable || affiliate.hostedClaimed ? `<a href="/en/wallet?tab=withdraw" data-open-deposit="withdraw">Withdraw earnings from wallet ↗</a>` : ''}
  </section>
  ${account.referredBy ? '' : `<section id="td-bind-invite" class="td-profile-card">
    <h2>Link an invite code</h2><p>Apply the code of the player who referred you.</p>
    <form action="/auth/invite" method="post" class="td-invite-bind"><label>Inviter’s code
      <input name="ref" required maxlength="20" autocomplete="off" spellcheck="false"></label>
      <button class="td-account-button" type="submit">Link code</button>
    </form>
  </section>`}
  <section class="td-profile-card"><h2>Referral activity</h2>
    ${affiliate.referrals.length ? `<div class="td-table-region"><table>
      <thead><tr><th scope="col">Player</th><th scope="col">Joined</th><th scope="col">Deposits</th><th scope="col">Credits staked</th></tr></thead>
      <tbody>${affiliate.referrals.map(referral => `<tr><th scope="row">${escapeHTML(referral.name)}</th><td>${date(referral.createdAt)}</td><td>${credits(referral.deposits)}</td><td>${credits(referral.staked)}</td></tr>`).join('')}</tbody>
    </table></div>` : '<p class="td-empty-activity">Share your invite link to see referrals here.</p>'}
  </section>`;
}

function paymentsPage(wallet, query) {
  const mode = ['withdraw', 'pending'].includes(query.get('payment')) ? query.get('payment') : 'deposit';
  const page = Math.max(1, Math.min(10000, Number.parseInt(query.get('page'), 10) || 1));
  const statuses = { pending: 'Pending review', approved: 'Approved', rejected: 'Rejected', sent: 'Sent' };
  const history = [
    ...(wallet.depositClaims || []).map(entry => ({
      ...entry, label: entry.currency + ' deposit · ' + entry.network,
      details: [['Transaction ID', entry.reference],
        ['Deposit bonus', entry.bonus && entry.status !== 'rejected' ? '$' + credits(entry.bonus.cents) + (entry.status === 'approved' ? ' credited' : ' on approval') : '']],
      status: statuses[entry.status],
      value: (entry.status === 'approved' ? '+' : '') + credits(entry.cents)
    })),
    ...(wallet.deposits || []).filter(entry => !entry.manual).map(entry => ({
      ...entry, label: entry.detail || 'Deposit preview', status: 'Local preview', value: '+' + credits(entry.cents)
    })),
    ...(wallet.cartTransactions || []).filter(entry => entry.action === 'withdraw').map(entry => ({
      ...entry, withdrawal: true, label: (entry.status === 'preview' ? 'Preview withdrawal' : {
        'streamer-balance': 'Streamer balance withdrawal', 'affiliate-balance': 'Affiliate earnings withdrawal', 'cash-balance': 'Wallet withdrawal'
      }[entry.source] || 'Withdrawal') + ' · ' + entry.currency + ' · ' + entry.network,
      details: [['Destination', entry.address || (entry.addressSuffix ? '…' + entry.addressSuffix : '')],
        ['Destination tag', entry.destinationTag], ['Payout transaction ID', entry.payoutReference]],
      status: entry.status === 'preview' ? 'Local preview' : statuses[entry.status], value: credits(entry.cents)
    }))
  ].filter(entry => mode === 'withdraw' ? entry.withdrawal : !entry.withdrawal && (mode !== 'pending' || entry.status === statuses.pending))
    .sort((a, b) => b.date - a.date);
  const last = Math.max(1, Math.ceil(history.length / 15));
  const current = Math.min(page, last);
  const pageLink = (n, label) => `<a class="td-account-secondary" href="?payment=${mode}&amp;page=${n}">${label}</a>`;
  return `<section class="td-profile-card">
    <div class="td-profile-card-head">
      <div><h2>Payment history</h2><p>Track deposit decisions and withdrawal payouts.</p></div>
      <a href="/en/wallet?tab=withdraw" class="td-account-button" data-open-deposit="withdraw">Withdraw</a>
    </div>
    <nav class="td-payment-tabs" aria-label="Payment types">${[['deposit', 'Deposits'], ['pending', 'Pending deposits'], ['withdraw', 'Withdrawals']]
      .map(([key, label]) => `<a href="?payment=${key}"${mode === key ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>
    ${history.length ? `<div class="td-table-region"><table>
      <thead><tr><th scope="col">Method</th><th scope="col">Date</th><th scope="col">Amount (USD)</th><th scope="col">Status</th></tr></thead>
      <tbody>${history.slice((current - 1) * 15, current * 15).map(entry => `<tr><th scope="row">${escapeHTML(entry.label)}</th>
        <td>${date(entry.date)}</td><td>${entry.value}</td><td>${escapeHTML(entry.status || 'Recorded')}</td></tr>
        ${entry.details?.some(([, value]) => value) ? `<tr><td colspan="4" class="td-payment-details">${entry.details.map(([label, value]) => value
          ? `<span>${label} <code>${escapeHTML(value)}</code></span>` : '').join('')}</td></tr>` : ''}`).join('')}</tbody>
    </table></div>` : '<p class="td-empty-activity">No payments in this view yet.</p>'}
    ${last > 1 ? `<nav class="td-payment-tabs" aria-label="Payment pages">${current > 1 ? pageLink(current - 1, 'Previous') : ''}
      <span>Page ${current} of ${last}</span>${current < last ? pageLink(current + 1, 'Next') : ''}</nav>` : ''}
  </section>`;
}

const visibleHistoryDate = (wallet, date) => !wallet.launchHistoryStart || (Number.isFinite(date) && date >= wallet.launchHistoryStart);

function activityPage(wallet) {
  const entries = [
    
    ...(wallet.coinflip?.history || []).filter(round => visibleHistoryDate(wallet, round.date)).map(round => ({ name: round.status === 'paid' ? 'Coinflip payout' : 'Coinflip ended',
      value: round.status === 'paid' ? credits(round.payoutCents) + ' play credits' : credits(round.stakeCents) + ' stake', date: round.date })),
    ...(wallet.adminAudit || []).filter(event => event.action === 'Balance adjusted').map(event => ({
      name: 'Balance adjusted', value: (event.cents > 0 ? '+' : '') + credits(event.cents) + ' USD', date: event.date
    })),
    ...Object.values(wallet.raceAwards || {}).map(award => ({
      name: 'Weekly race prize', value: '+' + credits(award.cents) + ' USD', date: award.date
    })),
    ...(wallet.accountActivity || []).filter(entry => {
      const play = /^(?:Battle |Funded battle |Pack |Reward pack |Upgrade )/.test(entry.name);
      if (play && !visibleHistoryDate(wallet, entry.date)) return false;
      return !wallet.activityResetAt || entry.date >= wallet.activityResetAt
        || !['Battle entry', 'Battle cash payout', 'Battle payout'].includes(entry.name);
    })
      .map(entry => ({ name: entry.name, value: credits(entry.cents) + ' play credits', date: entry.date }))
  ].filter(entry => Number.isFinite(entry.date) && Math.abs(entry.date) <= 8.64e15)
    .sort((a, b) => b.date - a.date).slice(0, 20);
  return `<section class="td-profile-card"><h2>Recent activity</h2>
    ${entries.length ? `<ul class="td-activity">${entries.map(entry =>
      `<li><div><strong>${escapeHTML(entry.name)}</strong><p>${escapeHTML(entry.value)}</p></div><time>${date(entry.date)}</time></li>`).join('')}</ul>`
      : '<p class="td-empty-activity">Your wallet results and payouts will appear here.</p>'}
  </section>`;
}

function recordsPage(route, wallet, rooms, collected, accountId) {
  const round = (record, name) => [name, '$' + credits(record.stakeCents || 0) + ' staked',
    '$' + credits(record.payoutCents || 0) + ' returned', record.date];
  const gameNames = { limbo: 'Limbo', blackjack: 'Blackjack', mines: 'Mines', keno: 'Keno', towers: 'Towers' };
  const pages = {
    '/en/account/exchange': ['Item sales', 'Sales credited to your wallet.', (wallet.cartTransactions || [])
      .filter(receipt => receipt.action === 'sell').map(receipt => ['Item sale', receipt.items.length + ' items', '$' + credits(receipt.cents), receipt.date])],
    '/en/account/unboxing': ['Unboxing history', 'Cash payouts from packs and free rewards.', collected
      .filter(item => item.pack !== 'Item Upgrader').map(item => [item.name, item.pack || 'Pack', '$' + credits(item.cents), item.date])],
    '/en/account/battles': ['Battle history', 'Recent completed rooms.', rooms
      .map(room => [room.config.mode, room.config.format, '$' + credits(room.result.payouts[room.seats?.find(player => player.account === accountId)?.seat ?? 0] || 0) + ' returned', room.settledAt ?? room.createdAt,
        '/en/case-battles/' + encodeURIComponent(room.id)])],
    '/en/account/originals': ['Originals history', 'Your latest settled rounds for each game.', [
      ...(wallet.coinflip?.history || []).map(item => round(item, 'Coinflip')),
      ...Object.entries(gameNames).flatMap(([key, title]) => (wallet.houseGames?.[key]?.history || []).map(item => round(item, title)))
    ]]
  };
  const [title, details, rows] = pages[route];
  const savedRows = rows.filter(row => Number.isFinite(row[3]) && (route === '/en/account/exchange' || visibleHistoryDate(wallet, row[3]))).sort((a, b) => b[3] - a[3]).slice(0, 50);
  return `<section class="td-profile-card"><h2>${title}</h2><p>${details}</p>
    ${savedRows.length ? `<div class="td-table-region"><table><thead><tr>
      <th scope="col">Record</th><th scope="col">Details</th><th scope="col">Value</th><th scope="col">Date</th></tr></thead><tbody>
      ${savedRows.map(([name, detail, value, timestamp, href]) => `<tr><th scope="row">${href ? `<a href="${href}">${escapeHTML(name)}</a>`
        : escapeHTML(name)}</th><td>${escapeHTML(detail)}</td><td>${escapeHTML(value)}</td><td>${date(timestamp)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="td-empty-activity">No records here yet.</p>'}</section>`;
}

const otpField = (label, recovery = false) => `<label>${label}<input name="code" autocomplete="one-time-code"
  maxlength="${recovery ? 18 : 6}" ${recovery ? '' : 'inputmode="numeric" pattern="[0-9]{6}"'} required></label>`;

function securityPage(wallet, { error, secret, codes } = {}) {
  const { transactionPassword, totp } = wallet.profileSecurity || {};
  return `${error ? `<p class="td-auth-notice" role="alert">${escapeHTML(error)}</p>` : ''}
    ${codes ? `<section class="td-profile-card"><h2>Save your recovery codes</h2><p>Keep these somewhere safe. Each code works once and is only displayed here.</p>
      <ul class="td-recovery-codes">${codes.map(code => `<li><code>${code}</code></li>`).join('')}</ul><a href="/en/account/security">Done</a></section>` : ''}
    <section class="td-profile-card td-security-card"><h2>${menuIcon('M4 9h12v9H4zm2 0V6a4 4 0 0 1 8 0v3m-4 4v2')}Transaction password</h2>
      <p>Use a separate password to protect withdrawals. Sign in again if your session is more than 15 minutes old.</p>
      <details><summary>${transactionPassword ? 'Change transaction password' : 'Set transaction password'}</summary>
        <form class="td-profile-form" method="post" action="/auth/profile-security">
          ${transactionPassword ? '<label>Current transaction password<input type="password" name="current" autocomplete="off" required maxlength="128"></label>' : ''}
          <label>New transaction password<input type="password" name="password" minlength="12" maxlength="128" autocomplete="new-password" required></label>
          <label>Confirm transaction password<input type="password" name="confirm" minlength="12" maxlength="128" autocomplete="new-password" required></label>
          ${totp ? otpField('Authenticator code') : ''}
          <button class="td-account-button" name="action" value="password">Save password</button>
        </form>
      </details>
    </section>
    <section class="td-profile-card td-security-card"><h2>${menuIcon('M10 2 17 5v4c0 4-3 7-7 9-4-2-7-5-7-9V5zM7 10l2 2 4-4')}Two-factor authentication</h2>
      <p>${totp ? 'Your authenticator protects sign-in and withdrawals.' : 'Require an authenticator code when signing in or withdrawing.'}</p>
      ${totp ? `<details><summary>Disable authenticator</summary>
        <form class="td-profile-form" method="post" action="/auth/profile-security">${otpField('Authenticator or recovery code', true)}
          <button class="td-account-secondary" name="action" value="disable">Disable</button></form></details>`
        : secret ? `<form class="td-profile-form" method="post" action="/auth/profile-security">
          <p>Add a time-based account named ThunderDraw in your authenticator app using this setup key.</p>
          <code class="td-setup-key">${secret}</code>
          ${otpField('Authenticator code')}
          <button class="td-account-button" name="action" value="enable">Confirm and enable</button></form>`
          : '<form method="post" action="/auth/profile-security"><button class="td-account-button" name="action" value="start">Set up authenticator</button></form>'}
    </section>
    <section class="td-profile-card td-security-card"><h2>How-to guides</h2>
      <details><summary>Connect an authenticator</summary><p>Open the setup above, add the key to your app, then enter the six-digit code. Save your recovery codes before leaving.</p></details>
      <details><summary>Withdraw to a crypto wallet</summary><p>Open Wallet → Withdraw. Check your wagering progress and the minimum amount. Match the asset and network to your destination before submitting.</p>
        <a href="/en/wallet?tab=withdraw">Open withdrawals</a></details>
    </section>`;
}

function verifyPage(invalid) {
  return `<main class="td-profile-page td-factor-layout"><section class="td-profile-card td-factor-page" aria-labelledby="td-factor-title">
    <svg class="td-factor-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>
    <h1 id="td-factor-title">Verify your sign-in</h1>
    <p id="td-factor-help">Enter the six-digit code from your authenticator app or use a recovery code.</p>
    ${invalid ? '<p class="td-auth-notice" role="alert">That code could not be verified. Try another code.</p>' : ''}
    <form class="td-profile-form" method="post" action="/auth/factor">
      <label>Verification code<input name="code" autocomplete="one-time-code" autocapitalize="off" spellcheck="false"
        maxlength="18" aria-describedby="td-factor-help" required></label>
      <button type="submit" class="td-account-button">Continue</button>
    </form><a class="td-factor-back" href="/en/account?auth=signin">Back to sign-in</a></section></main>`;
}

function profilePage(account, wallet, affiliate, local, route, status, recentBattles = [], query = new URLSearchParams(), securityOptions) {
  const title = viewLinks.find(([href]) => href === route)?.[1] || 'Profile';
  const { wagered } = progression(wallet);
  const { rank, next, remaining, progress } = rankProgress(wagered);
  const accountId = account.id.slice(0, 12).toUpperCase();
  const restriction = accountHold(wallet);
  const limits = Object.entries(accountPolicy(wallet).limits || {});
  const collected = [...new Map([...(wallet.packHistory || []), ...(wallet.cartTransactions || [])
    .flatMap(receipt => receipt.items || [])].map(item => [item.id, item])).values()]
    .filter(item => visibleHistoryDate(wallet, item.date));
  const withdrawals = (wallet.cartTransactions || []).filter(entry => entry.status === 'sent')
    .reduce((total, entry) => total + entry.cents, 0);
  const completedSettlements = Object.values(wallet.battleSettlements || {})
    .filter(settlement => visibleHistoryDate(wallet, settlement.settledAt) &&
      (!wallet.activityResetAt || settlement.settledAt >= wallet.activityResetAt));
  const settledBattles = Math.max(completedSettlements.length, recentBattles.length);
  const upgrades = collected.filter(prize => prize.pack === 'Item Upgrader').length;
  const accountStats = route === '/en/account' ? `<section class="td-account-stats">
    <h2 class="td-account-stat-title">Account statistics</h2>
    ${statsGrid([
      ['Packs opened', wallet.cashStats?.packs ?? collected.length - upgrades], ['Battles completed', wallet.cashStats?.battles ?? settledBattles],
      ['Total deposits', '$' + credits(wallet.cashStats?.deposits ?? totalDeposits(wallet))], ['Withdrawals sent', '$' + credits(wallet.cashStats?.withdrawals ?? withdrawals)],
      ['Total qualifying wager', formatWager(wagered, true)], ['Wallet balance', wallet.cashWalletUnavailable ? 'Unavailable' : '$<span data-wallet-balance>' + credits(wallet.balanceCents) + '</span>'],
      ['Referral credits claimed', '$' + credits(wallet.affiliateClaimedCents || 0)],
      ['Saved Originals rounds', wallet.cashStats?.originals ?? [...(wallet.coinflip?.history || []),
        ...Object.values(wallet.houseGames || {}).flatMap(game => game.history || [])]
        .filter(round => visibleHistoryDate(wallet, round.date)).length]
    ], true)}</section>` : '';
  const view = route === '/en/affiliate' ? affiliatePage(account, wallet, affiliate, local)
    : route === '/en/account/activity' ? activityPage(wallet)
    : route === '/en/account/payments' ? paymentsPage(wallet, query)
    : route === '/en/account/security' ? securityPage(wallet, securityOptions) + `
      <section class="td-profile-card td-security-card"><h2>Account ID</h2>
        <code class="td-setup-key">${escapeHTML(account.id)}</code></section>`
    : route !== '/en/account' ? recordsPage(route, wallet, recentBattles, collected, account.id)
      : `<section class="td-profile-card"><h2>Personal info</h2>
        <form method="post" action="/auth/profile" class="td-profile-form">
          <label>Display name<input name="name" value="${escapeHTML(account.name)}" autocomplete="nickname" minlength="2" maxlength="32" required></label>
          <fieldset class="td-avatar-options"><legend>Avatar style</legend><div>
            ${avatars.map(color => `<label><input type="radio" name="avatar" value="${color}"${color === account.avatar ? ' checked' : ''}>
              <span class="td-avatar td-avatar--${color}" aria-label="${color} avatar" title="${color} avatar">${escapeHTML(initials(account.name))}</span></label>`).join('')}
          </div></fieldset>
          <input type="hidden" name="privacyPresent" value="1">
          <label class="td-profile-private"><input type="checkbox" name="privateProfile" value="1"${account.privateProfile ? ' checked' : ''}>
            Hide my display name on public leaderboards</label>
          <button class="td-account-button">Save changes</button>
        </form>
      </section>
      <section class="td-profile-card"><h2>Profile photo</h2>
        <form class="td-profile-form" data-avatar-form>
          <label>Upload photo<input type="file" name="photo" accept="image/png,image/jpeg,image/webp" required></label>
          <p>PNG, JPEG, or WebP up to 1 MB.</p>
          <div class="td-photo-actions"><button class="td-account-button" type="submit">Upload photo</button>
            ${account.avatarPhoto ? '<button class="td-account-secondary" type="button" data-avatar-remove>Remove photo</button>' : ''}</div>
          <p data-avatar-status role="status"></p>
        </form>
      </section>
      <section class="td-profile-card td-security-card"><h2>Sign-in method</h2>
        <p>${account.provider === 'google' ? 'Google' : 'Email and password'}</p>
        ${account.email ? `<details><summary>Show email address</summary><p>${escapeHTML(account.email)}</p></details>` : ''}
      </section>`;
  return `<main class="td-profile-page">
    <section class="td-profile-hero">
      ${ownAvatar(account)}
      <div><span class="td-profile-label">Player profile</span><h1>${escapeHTML(account.name)}</h1><p>Account ID <code>${accountId}</code>
        <button type="button" data-copy-account="${accountId}">Copy</button></p><span class="td-copy-status" data-id-status role="status"></span></div>
      <form class="td-profile-logout" method="post" action="/auth/sign-out"><button class="td-account-secondary">${logoutIcon} Log out</button></form>
      <div class="td-level-progress"><div><a class="td-profile-rank" href="/en/raffles${rank.level ? '#reward-level-' + rank.packSlot : ''}">${rank.level ? rankEmblem(rank, 'profile') : ''}<strong>${rank.name}</strong></a>
        <span>${next ? formatWager(remaining) + ' to ' + next.name : 'Highest rank reached'}</span></div>
        <progress max="10000" value="${progress}" aria-label="Wagering progress toward next rank"></progress></div>
    </section>
    ${restriction || limits.length ? `<section class="td-profile-card"><h2>Account controls</h2>
      ${restriction ? `<p role="status">${escapeHTML(restriction.error)}</p>` : ''}
      ${limits.length ? `<p>${limits.map(([key, value]) => `${limitLabels[key]} $${credits(value)}`).join(' · ')}. Daily limits reset at midnight UTC.</p>` : ''}</section>` : ''}
    ${accountStats}
    <nav class="td-profile-tabs" aria-label="Account">
      ${viewLinks.map(([href, label]) => `<a href="${href}"${route === href ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
    </nav>
    <div class="td-profile-content" aria-label="${title}">${notice(status)}${view}</div>
  </main>`;
}

module.exports = { escapeHTML, credits, headerAccount, profilePage, verifyPage,
  profileTitle: route => viewLinks.find(([href]) => href === route)?.[1] || 'Profile' };
