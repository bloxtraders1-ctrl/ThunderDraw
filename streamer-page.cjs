'use strict';

const { withdrawalFields } = require('./profile-security.cjs');

const { randomUUID } = require('node:crypto');
const { accountHold } = require('./account-controls.cjs');
const { escapeHTML, credits } = require('./account-pages.cjs');
const { claimLots, claimBalanceSummary, playWallet, activeFunding } = require('./streamer-funding.cjs');
const { currencies } = require('./wallet-deposit.cjs');
const { windows, streamerTerms, dailyClaimState } = require('./streamer.cjs');
const { activityPanel, durationLabel, isClaim } = require('./streamer-activity.cjs');

const dollars = cents => '$' + credits(cents || 0);
const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const stamp = value => when.format(value) + ' UTC';
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${escapeHTML(value)}">`;
const button = (action, label, disabled = false, secondary = false) => `<button name="action" value="${action}"${disabled ? ' disabled' : ''}${secondary ? ' class="td-creator-secondary"' : ''}>${label}</button>`;
const actionForm = (action, label, disabled, secondary) =>
  `<form action="/api/streamer/action" method="post">${button(action, label, disabled, secondary)}</form>`;
const mark = (title, value) => `<div><dt>${title}</dt><dd>${value}</dd></div>`;
const notice = { start: 'Session started.', end: 'Session saved.', daily: 'Streamer balance claimed.',
  'claim-balance': 'Streamer balance claimed and ready to play.', 'withdraw-balance': 'Withdrawal requested. Track its status in Payments.',
  funding: 'Wallet funding updated.', play: 'Practice pack opened.', cashout: 'Cashout sent to admin for review.',
  propose: 'Leaderboard sent to admin for approval.', 'accept-campaign-edit': 'Revised leaderboard terms accepted.', revoke: 'Leaderboard API key revoked.' };

function sessionCard(streamer, blocked) {
  const active = streamer.session;
  const sessions = streamer.sessions || [];
  return `<section class="td-creator-panel td-creator-session" id="stream-session">
    <div class="td-creator-row"><div><h2>Your session</h2><p>${active ? 'Started ' + stamp(active.startedAt) : 'Start a session to track your streaming time and save a recording link.'}</p></div>
      ${active ? `<strong data-stream-start="${active.startedAt}">Session active</strong>` : actionForm('start', 'Start session', blocked)}</div>
    ${active ? `<form class="td-creator-inline" action="/api/streamer/action" method="post">
      <label>Stream or recording link <input type="url" name="link" maxlength="500" placeholder="https://"></label>
      ${button('end', 'End session', blocked, true)}</form>` : ''}
    <details><summary>Recent sessions <span>${sessions.length}</span></summary>
      ${sessions.length ? `<ul class="td-creator-log">${sessions.slice(0, 10).map(item => `<li><span>${stamp(item.startedAt)} · ${escapeHTML(durationLabel(item.endedAt - item.startedAt))}</span>
        ${item.link ? `<a href="${escapeHTML(item.link)}" target="_blank" rel="noopener noreferrer">Watch stream ↗</a>` : '<span>Ended</span>'}</li>`).join('')}</ul>` : '<p>No sessions recorded yet.</p>'}</details>
  </section>`;
}

function balances(wallet, streamer, terms, packs, now, blocked, coinflipEnabled) {
  const session = streamer.session;
  const funding = session?.funding;
  const active = activeFunding(wallet);
  const play = playWallet(wallet);
  const hasClaims = claimLots(wallet).length > 0;
  const claim = claimBalanceSummary(wallet);
  const nextSource = active ? 'cash' : 'streamer';
  const cashoutReady = !blocked && session?.boost && !session.cashout && !(streamer.cashouts || []).some(record => record.status === 'pending')
    && terms.cashoutCapCents > 0 && session.playCents > session.boost;
  const options = session?.boost ? packs.filter(pack => pack.cents <= session.playCents) : [];
  return `<div class="td-creator-grid td-creator-balance-grid">
    <section class="td-creator-panel td-creator-wallet" id="stream-balance">
      <div class="td-creator-row"><h2>Wallet balance</h2>${active ? `<span class="td-creator-badge">${active.mode === 'claim' ? 'Streamer balance active' : 'Existing session funds'}</span>` : ''}</div>
      <strong class="td-creator-value">${dollars(play.balanceCents)}</strong><p class="td-creator-caption">Playable now</p>
      <dl class="td-creator-metrics">${mark('Cash', dollars(wallet.balanceCents))}
        ${mark(hasClaims ? 'Streamer balance' : 'Session play credit', dollars(hasClaims ? claim.credit : funding?.creditCents ?? session?.playCents))}
        ${hasClaims ? mark('Available to withdraw', dollars(claim.withdrawable)) : ''}</dl>
      ${hasClaims || funding ? `<div class="td-creator-actions">
        <form action="/api/streamer/action" method="post">${hidden('source', nextSource)}
          ${button('funding', nextSource === 'cash' ? 'Use cash only' : 'Use streamer balance', blocked, true)}</form>
        ${claim.withdrawable && !blocked ? '<button type="button" data-open-streamer-withdraw>Withdraw</button>' : ''}
      </div>` : ''}
      ${claim.wagerLeft ? `<p>${claim.locked ? dollars(claim.locked) + ' locked for withdrawal. ' : ''}${dollars(claim.wagerLeft)} in qualifying streamer wagers left.</p>` : ''}
      ${claim.withdrawable && !blocked ? withdrawalDialog(claim.withdrawable, wallet) : ''}
      ${session?.boost ? actionForm('cashout', 'Request existing session cashout', !cashoutReady, true) : ''}
    </section>
    ${dailyBonusCard(wallet, streamer, terms, now)}
  </div>
  ${active ? `<section class="td-creator-panel td-creator-games"><div class="td-creator-row">
    <h2>${active.mode === 'claim' ? 'Play with streamer balance' : 'Play with existing session funds'}</h2><div class="td-creator-actions">
    <a href="/en/mystery-boxes">Packs ↗</a><a href="/en/case-battles">Battles ↗</a><a href="/en/item-upgrader">Upgrader ↗</a>${coinflipEnabled ? '<a href="/en/coinflip">Coinflip ↗</a>' : ''}
    <a href="/en/limbo">Limbo ↗</a><a href="/en/blackjack">Blackjack ↗</a>
    <a href="/en/mines">Mines ↗</a><a href="/en/keno">Keno ↗</a><a href="/en/towers">Towers ↗</a>
    </div></div>${session?.lastDrop ? `<p>Last pack drop <strong>${escapeHTML(session.lastDrop.name)} · ${dollars(session.lastDrop.cents)}</strong></p>` : ''}</section>` : ''}
  ${session?.boost ? `<section class="td-creator-panel"><div class="td-creator-row"><h2>Original practice session</h2><strong>${dollars(session.playCents)}</strong></div>
    ${options.length ? `<form class="td-creator-inline" data-fair-practice action="/api/streamer/action" method="post">${hidden('requestId', randomUUID())}
      <label>Pack<select name="pack">${options.map(pack => `<option value="${pack.id}">${escapeHTML(pack.name)} · ${dollars(pack.cents)}</option>`).join('')}</select></label>
      ${button('play', 'Open practice pack', blocked)}</form>` : '<p>No packs available for this play balance.</p>'}
    <p data-fair-practice-status role="status">${session.lastDrop ? `Last drop ${escapeHTML(session.lastDrop.name)} · ${dollars(session.lastDrop.cents)}` : ''}</p></section>` : ''}
  ${streamer.cashouts?.length ? `<details class="td-creator-panel"><summary>Cashout requests</summary><ul class="td-creator-log">
    ${streamer.cashouts.slice(0, 10).map(item => `<li><span>${stamp(item.date)} · ${dollars(item.cents)}</span><span>${item.status}</span></li>`).join('')}</ul></details>` : ''}`;
}

function dailyBonusCard(wallet, streamer, terms, now) {
  const state = dailyClaimState(wallet, now);
  const withdrawalsEnabled = terms.withdrawPercent && terms.withdrawCapCents;
  const entries = streamer.cashBonuses || [];
  const remaining = entries.reduce((total, item) => total + item.remainingCents, 0);
  const held = entries.reduce((total, item) => total + item.cents, 0);
  const labels = {
    ready: 'Ready to claim', claimed: 'Claimed today', waiting: 'Session in progress',
    'needs-session': 'Session required', disabled: 'Disabled', blocked: 'Account restricted'
  };
  const countdown = state.at ? Math.ceil((state.at - now) / 1000) : 0;
  const clock = [Math.floor(countdown / 3600), Math.floor(countdown / 60) % 60, countdown % 60]
    .map(unit => String(unit).padStart(2, '0')).join(':');
  return `<section class="td-creator-panel td-creator-daily" id="daily-bonus">
    <div class="td-creator-row"><h2>Daily balance</h2><span class="td-creator-badge" data-daily-status="${state.kind}">${labels[state.kind]}</span></div>
    <strong class="td-creator-value">${dollars(terms.dailyCents)}</strong>
    ${terms.dailyCents ? `<p>${withdrawalsEnabled
      ? `${terms.withdrawPercent}% of the claim balance can be withdrawn after ${dollars(terms.dailyCents * terms.turnover)} in qualifying streamer wagers. ${dollars(terms.withdrawCapCents)} cap per claim.`
      : 'This claim is playable only.'}</p>` : ''}
    ${state.error ? `<p class="td-creator-claim-note" data-daily-note>${escapeHTML(state.error)}</p>` : ''}
    ${held ? `<div class="td-creator-bonus-progress"><b>${dollars(held)} in pending bonuses</b>
      <span>${dollars(remaining)} in qualifying cash wagers left to unlock</span></div>` : ''}
    ${(state.kind === 'needs-session' || state.resume) ? '<a class="td-creator-button td-creator-secondary" href="#stream-session">Go to session</a>' : ''}
    ${state.kind === 'ready' || state.at ? `<form action="/api/streamer/action" method="post">
      <button name="action" value="claim-balance"${state.at ? ` disabled data-stream-claim-at="${state.at}"${state.resume ? ' data-needs-session' : ''}` : ''}>
        ${state.at ? (state.kind === 'claimed' ? 'Next claim in ' : 'Claim in ') + clock : 'Claim Balance'}</button>
    </form>` : ''}
  </section>`;
}

function withdrawalDialog(available, wallet) {
  return `<dialog class="td-creator-dialog" aria-labelledby="td-streamer-withdraw-title" data-streamer-withdraw>
    <div class="td-creator-row"><h2 id="td-streamer-withdraw-title">Withdraw streamer balance</h2>
      <button type="button" class="td-creator-secondary" data-close-streamer-withdraw aria-label="Close">×</button></div>
    <p>${dollars(available)} available. Your request goes to the cashier for review.</p>
    <form action="/api/streamer/action" method="post">${hidden('id', randomUUID())}
      <label>Amount (USD)<input name="amount" type="number" min="15.00" max="${(available / 100).toFixed(2)}" step=".01" required></label>
      <label>Asset and network<select name="asset" required><option value="">Select a network</option>
        ${Object.entries(currencies).flatMap(([currency, networks]) => networks.map(network =>
          `<option value="${escapeHTML(currency + '|' + network)}">${currency} · ${escapeHTML(network)}</option>`)).join('')}</select></label>
      <label>Destination address<input name="address" required maxlength="130" autocomplete="off" spellcheck="false"></label>
      <label>XRP destination tag (optional)<input name="tag" inputmode="numeric" maxlength="10"></label>
      ${withdrawalFields(wallet)}
      ${button('withdraw-balance', 'Request withdrawal')}
      <a href="/en/account/payments">Payment history ↗</a>
    </form>
  </dialog>`;
}

function campaignCard(streamer, terms, now, blocked, boardURL) {
  const campaign = streamer.campaign;
  const pending = campaign?.status === 'pending';
  const active = campaign?.status === 'active';
  const boardStatus = campaign?.status === 'settled' ? 'Paid' : campaign?.status === 'rejected' ? 'Declined'
    : pending ? 'Awaiting approval' : active ? (campaign.endsAt > now ? 'Running' : 'Awaiting payout') : '';
  return `<section class="td-creator-panel" id="td-creator-board">
    <div class="td-creator-row"><h2>Referral leaderboard</h2>${boardStatus ? `<span class="td-creator-badge">${boardStatus}</span>` : ''}</div>
    ${campaign ? `<dl class="td-creator-metrics">${mark('Prize pool', dollars(campaign.pool))}${mark('Your contribution', dollars(campaign.creatorShare))}
      ${mark('ThunderDraw contribution', dollars(campaign.pool - campaign.creatorShare))}</dl>
      ${pending && campaign.adminRevision ? `<p>Revised duration: ${campaign.duration} days. Prizes: ${campaign.prizes.map(dollars).join(' · ')}.</p>
      ${campaign.revisionAccepted === campaign.adminRevision ? '<p>Revised terms accepted. Awaiting admin approval.</p>' : `<form action="/api/streamer/action" method="post">${hidden('record', campaign.id)}${hidden('revision', campaign.adminRevision)}${button('accept-campaign-edit', 'Accept revised terms', blocked)}</form>`}` : ''}
      ${active && campaign.endsAt > now ? `<p>Time left <strong data-stream-end="${campaign.endsAt}"></strong></p>` : ''}
      ` : ''}
    ${boardURL ? `<label class="td-creator-share-label">Unlisted board link
      <input id="td-creator-board-link" value="${escapeHTML(boardURL)}" readonly></label>
      <div class="td-creator-actions"><button type="button" class="td-creator-secondary" data-creator-copy="td-creator-board-link">Copy board link</button>
        <a href="${escapeHTML(new URL(boardURL).pathname)}">View leaderboard ↗</a><span data-board-status role="status"></span></div>`
      : '<p>Once your proposal is approved, you can share its direct link here.</p>'}
    ${pending || active ? '' : terms.campaignCapCents ? `<form action="/api/streamer/action" method="post" data-campaign-builder data-platform-share="${terms.platformShare}">
      <label>Duration (days)<input name="duration" type="number" min="1" max="30" value="7" required></label>
      <fieldset class="td-creator-prizes"><legend>Prizes (USD)</legend>
        ${Array.from({ length: 10 }, (_, index) => `<div data-prize-line${index > 3 ? ' hidden' : ''}>
        <label><span data-prize-label>Place ${index + 1}</span><input name="prize" type="number" min=".01" max="${terms.campaignCapCents / 100}" step=".01"></label>
        <button type="button" class="td-creator-secondary" data-remove-prize aria-label="Remove place ${index + 1}">Remove</button></div>`).join('')}
      </fieldset>
      <button type="button" class="td-creator-secondary" data-add-prize>Add a place</button>
      <dl class="td-creator-metrics">${mark('Prize pool', '<span data-pool>$0.00</span>')}${mark('Your share', '<span data-creator-share>$0.00</span>')}${mark('ThunderDraw share', '<span data-platform-share-total>$0.00</span>')}</dl>
      <p>Maximum pool ${dollars(terms.campaignCapCents)}. The timer starts when an admin approves the request.</p>
      ${button('propose', 'Submit for approval', blocked)}</form>` : '<p>Ask an admin to enable a prize-pool limit for your account.</p>'}
  </section>`;
}

function referralTools(account, wallet, affiliate, terms, local, now, blocked, boardURL) {
  const streamer = wallet.streamer || {};
  const key = streamer.key;
  const url = local + '/en/join?ref=' + encodeURIComponent(account.code);
  return `<div class="td-creator-grid td-creator-tools">
    <section class="td-creator-panel">
      <div class="td-creator-row"><h2>Referral tools</h2><a href="/en/affiliate">View earnings ↗</a></div>
      <label>Referral link <input id="td-creator-link" value="${escapeHTML(url)}" readonly></label>
      <button type="button" data-creator-copy="td-creator-link">Copy link</button>
      <details><summary>Edit code</summary><form class="td-creator-inline" action="/auth/referral-code" method="post" data-creator-code>
        <label>Referral code<input name="code" value="${escapeHTML(account.code)}" minlength="3" maxlength="20" required></label>
        <button>Save code</button></form></details>
      <dl class="td-creator-metrics">${mark('Referral earnings available', dollars(affiliate.available))}
        ${mark('Referral commission', affiliate.rate + '%')}</dl>
      <p data-creator-status role="status"></p>
    </section>
    <section class="td-creator-panel">
      <h2>API access</h2><p>Read-only access to your referral leaderboard and referral totals.</p>
      <label>Leaderboard API key<input readonly id="td-leaderboard-key" value="${key ? 'td_lb_••••••' + escapeHTML(key.suffix) : 'No key issued'}"></label>
      <form action="/api/streamer/action" method="post" data-key-generator>${button('key', key ? 'Regenerate API key' : 'Generate API key', blocked)}</form>
      <div class="td-creator-actions"><button type="button" data-creator-copy="td-leaderboard-key" data-copy-fresh-key hidden>Copy new key</button>
      <div data-revoke-key${key ? '' : ' hidden'}>${actionForm('revoke', 'Revoke key', blocked, true)}</div></div>
      <p data-key-status role="status"></p>
      <button type="button" class="td-creator-secondary" data-open-api-docs>API documentation</button>
      <dialog class="td-creator-dialog td-creator-api-dialog" aria-labelledby="td-creator-api-title" data-api-docs>
        <div class="td-creator-row"><h2 id="td-creator-api-title">API documentation</h2><button type="button" class="td-creator-secondary" data-close-api-docs aria-label="Close">×</button></div>
        <p>Keep the API key private. Send it as a bearer token in the Authorization header. Limits are 1–100 rows per request. Use offset for pagination.</p>
        <pre>curl -H "Authorization: Bearer YOUR_KEY" \
  "${escapeHTML(local)}/api/streamer/leaderboard?limit=10"</pre>
        <p>The leaderboard returns rank, username, wagerCents and prizeCents. The active or most recently settled board determines the time window.</p>
        <p><code>GET /api/streamer/referrals</code> returns display names and lifetime wager and deposit totals, in cents.</p>
        <p>Example response</p><pre>{ "leaderboard": [{ "rank": 1, "username": "Player", "wagerCents": 12500, "prizeCents": 5000 }], "total": 1 }</pre>
      </dialog>
    </section>
  </div>
  ${bannerCard(account.code)}
  ${campaignCard(streamer, terms, now, blocked, boardURL)}`;
}

function bannerCard(code) {
  const safe = escapeHTML(code);
  const formats = [
    ['portrait', 'stream-banner-portrait.webp', 1080, 1440],
    ['landscape', 'stream-banner.webp', 1920, 1080]
  ];
  return `<section class="td-creator-panel td-creator-brand-panel" data-brand-banners>
    <div class="td-creator-brand-copy">
      <h2>Stream banner</h2>
      <p>ThunderDraw · Claim 3 Free Packs</p>
      <div class="td-creator-banner-code"><span>Use code</span><b data-banner-code>${safe}</b></div>
      <fieldset class="td-creator-banner-formats"><legend>Format</legend>
        <div>${formats.map(([format, , width, height]) => `<label>
          <input type="radio" name="banner-format" value="${format}"${format === 'portrait' ? ' checked' : ''}>
          <span><strong>${format === 'portrait' ? 'Portrait' : 'Landscape'}</strong><small>${width} × ${height} px</small></span>
        </label>`).join('')}</div>
      </fieldset>
      <button type="button" data-download-banner disabled>Download PNG</button>
      <p data-banner-status role="status"></p>
    </div>
    <div class="td-creator-banner-gallery">
      <img src="/bolt.webp" width="34" height="34" data-banner-bolt alt="" hidden>
      ${formats.map(([format, background, width, height]) => `<figure class="td-creator-banner" data-banner-format="${format}"${format === 'portrait' ? '' : ' hidden'}>
        <img src="/_local/${background}" width="${width}" height="${height}" data-banner-background alt="">
        <canvas width="${width}" height="${height}" aria-label="ThunderDraw promotional banner" hidden></canvas>
      </figure>`).join('')}
    </div>
  </section>`;
}

function streamerPage(account, wallet, affiliate, { local, params, now, packs, coinflipEnabled = true, balancePlayAvailable = true, hostedCashBalance = null, error = '', boardURL = '' }) {
  const streamer = wallet.streamer || {};
  const terms = streamerTerms(wallet);
  const tools = params.get('tab') === 'tools';
  const selected = params.get('range');
  const range = Object.hasOwn(windows, selected) ? selected : 'week';
  const blocked = Boolean(accountHold(wallet));
  const saved = Object.hasOwn(notice, params.get('saved')) ? notice[params.get('saved')] : '';
  const received = (streamer.activity || []).filter(isClaim).reduce((sum, item) => sum + item.cents, 0);
  return `<main class="td-creator" data-creator-clock="${now}">
    <header class="td-creator-header">
      <div class="td-creator-header-title"><img src="/bolt.webp" width="34" height="34" alt="">
        <div><h1>Streamer Dashboard</h1><p class="td-creator-alias">${escapeHTML(account.name)}</p></div></div>
      <a class="td-creator-button td-creator-secondary" href="/en/affiliate">Affiliate overview <span aria-hidden="true">↗</span></a>
      <nav class="td-creator-tabs" aria-label="Streamer Dashboard">
        <a href="/en/streamer"${!tools ? ' aria-current="page"' : ''}>Overview</a>
        <a href="/en/streamer?tab=tools"${tools ? ' aria-current="page"' : ''}>Referral tools</a>
      </nav>
    </header>
    ${error || saved ? `<p class="td-creator-message" role="${error ? 'alert' : 'status'}">${escapeHTML(error || saved)}</p>` : ''}
    ${tools ? referralTools(account, wallet, affiliate, terms, local, now, blocked, boardURL) : `
      ${balancePlayAvailable ? balances(wallet, streamer, terms, packs, now, blocked, coinflipEnabled)
        : `<div class="td-creator-grid td-creator-balance-grid"><section class="td-creator-panel td-creator-wallet" id="stream-balance">
          <h2>Wallet balance</h2><strong class="td-creator-value">${hostedCashBalance === null ? 'Unavailable' : dollars(hostedCashBalance)}</strong>
          <p class="td-creator-caption">Cash wallet</p><dl class="td-creator-metrics">${mark('Existing streamer balance', dollars(claimBalanceSummary(wallet).credit))}</dl>
          <p>Streamer funding is not connected to hosted cash games. Existing streamer credit is preserved.</p></section>
          <section class="td-creator-panel td-creator-daily" id="daily-bonus"><div class="td-creator-row"><h2>Daily balance</h2>
          <span class="td-creator-badge">Unavailable</span></div><strong class="td-creator-value">${dollars(terms.dailyCents)}</strong>
          <p>Daily claims are paused until the hosted streamer funding connection is available.</p></section></div>`}
      ${sessionCard(streamer, blocked)}
      <section class="td-creator-panel td-creator-stats"><h2>Lifetime stats</h2><dl class="td-creator-metrics">
        ${mark('Balance claimed', dollars(received))}${mark('Referred players', affiliate.referrals.length)}
        ${mark('Referred wagers', dollars(affiliate.staked))}${mark('Affiliate earnings', dollars(affiliate.earned))}</dl></section>
      ${activityPanel(streamer, range, now)}
      <details class="td-creator-panel td-creator-help"><summary>How streamer balance works</summary>
        <p>Claim once per UTC day. Use the balance in your games or switch to your cash wallet. Claim-funded wagers and winnings stay in the streamer balance.</p>
        <p>Wager the required amount with your streamer balance before withdrawing. Coinflip counts 30% of the initial stake. Each claim’s withdrawal allowance follows its balance up to its cap. Pending and paid withdrawals use part of that allowance.</p>
      </details>
    `}
  </main>`;
}

module.exports = { streamerPage };
