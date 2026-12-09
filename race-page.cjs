'use strict';
const { gameRates, lowBands, limboLowTarget, requirements, adjustableWagerGames, wagerBands } = require('./wager-policy.cjs');

const { credits, escapeHTML } = require('./account-pages.cjs');
const { accountPolicy, accountStatuses } = require('./account-controls.cjs');
const { navIcons } = require('./site-icons.cjs');
const { creatorBoardSize } = require('./streamer.cjs');
const { racePrizes, raceWindow, raceClosing, standings, knownWeeks, prizeDecision } = require('./weekly-race.cjs');

const usd = cents => '$' + (cents % 100 ? credits(cents) : (cents / 100).toLocaleString('en-US'));
const date = ms => new Intl.DateTimeFormat('en', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
}).format(ms);

function racePicker(action, weeks, active, week, epoch, admin, monthly) {
  return `<form action="${action}" method="get" class="td-race-week">
    ${admin ? '<input type="hidden" name="tab" value="race">' : ''}
    ${monthly ? '<input type="hidden" name="period" value="monthly">' : ''}
    <label>${admin ? 'Review race' : 'Race history'} <select name="week">${weeks.map(value =>
      `<option value="${value}"${value === week ? ' selected' : ''}>${date(value)} – ${date(raceClosing(value, epoch, monthly) - 1)}${value === active ? ' (current)' : ''}</option>`).join('')}</select></label>
    <button>View race</button>
  </form>`;
}

function racePlayer(entry) {
  if (!entry) return '<span class="td-race-empty">Open position</span>';
  const initials = entry.name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  const name = escapeHTML(entry.name);
  return `<span class="td-race-player"><span class="td-race-avatar" aria-hidden="true">${escapeHTML(initials)}</span><span title="${name}">${name}</span></span>`;
}

function raceTable(rows, review, viewer) {
  return `<div class="td-race-table"><table>
    <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Wagered</th><th scope="col">Prize</th>${review ? '<th scope="col">Review</th>' : ''}</tr></thead>
    <tbody>${rows.map(({ entry, rank, prize, disqualified }) => `<tr${viewer && entry?.id === viewer ? ' class="td-race-your-row"' : ''}>
      <th scope="row"><span class="td-race-rank" data-rank="${rank}">${rank}</span></th>
      <td>${review ? entry ? escapeHTML(entry.name) : '—' : racePlayer(entry)}</td>
      <td>${entry ? '$' + credits(entry.cents) : '—'}</td>
      <td>${disqualified && !review ? '<span class="td-race-state td-race-disqualified">Disqualified</span>'
        : prize ? `<strong>${usd(prize)}</strong>` : '<span class="td-race-empty" aria-label="No prize">—</span>'}</td>
      ${review ? `<td>${entry ? review(entry) : '—'}</td>` : ''}
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function racePodium(rows) {
  const places = ['First place', 'Second place', 'Third place'];
  return `<ol class="td-race-podium" aria-label="Top three ranks">${rows.slice(0, 3).map(({ entry, rank, prize, disqualified }) =>
    `<li data-place="${rank}">
      <span class="td-race-place">${places[rank - 1]}</span>
      <img class="td-race-prize-icon" src="/_local/race-prize-${rank}.webp" alt="" width="512" height="512" decoding="async">
      <div class="td-race-podium-result">
        ${racePlayer(entry)}
        ${disqualified ? '<span class="td-race-state td-race-disqualified">Disqualified</span>'
          : prize ? `<strong>${usd(prize)}</strong>` : '<span class="td-race-empty td-race-unpaid">No prize</span>'}
        <div class="td-race-podium-stake"><span>Wagered</span><b>${entry ? '$' + credits(entry.cents) : '—'}</b></div>
      </div>
    </li>`).join('')}</ol>`;
}

function raceReview(entry, account, record, week, active, admin, monthly) {
  if (active) return '<span class="td-race-state">In progress</span>';
  const status = prizeDecision(entry, account?.wallet || {}, record, week, monthly);
  if (status === 'paid') return '<span class="td-race-state td-race-paid">Paid</span>';
  if (status === 'disqualified') return '<span class="td-race-state td-race-disqualified">Disqualified</span>';
  if (account?.raceEligible === false) return '<span class="td-race-state td-race-disqualified">Ineligible</span>';
  const accountStatus = account && accountPolicy(account.wallet).status;
  return `<form class="td-race-review" action="${admin}/action" method="post">
    <input type="hidden" name="week" value="${week}">
    ${monthly ? '<input type="hidden" name="period" value="monthly">' : ''}
    <input type="hidden" name="member" value="${escapeHTML(entry.id)}">
    ${accountStatus && accountStatus !== 'active' ? `<span>${accountStatuses[accountStatus]}</span>` : ''}
    <button class="td-admin-primary" name="operation" value="pay-race-prize">Pay</button>
    <button name="operation" value="disqualify-race-prize">Disqualify</button>
  </form>`;
}

function raceTimer(end, now, next) {
  const remaining = Math.max(0, Math.ceil((end - now) / 1000));
  const parts = [['Days', Math.floor(remaining / 86400)], ['Hours', Math.floor(remaining / 3600) % 24],
    ['Mins', Math.floor(remaining / 60) % 60], ['Secs', remaining % 60]];
  return `<div class="td-race-countdown" data-race-end="${end}" data-race-now="${now}" data-race-next="${escapeHTML(next)}" aria-label="Time remaining">
    ${parts.map(([label, value]) => `<span><b data-race-unit>${String(value).padStart(2, '0')}</b><small>${label}</small></span>`).join('')}
  </div>`;
}

function racePage(entries, journal, config) {
  const { week: input, now, epoch, monthly = false, accountId, admin = '' } = config;
  const weeks = knownWeeks(entries, journal, now, epoch, monthly);
  const active = raceWindow(now, epoch, monthly);
  const requested = Number(input);
  const week = weeks.includes(requested) ? requested : admin ? weeks[1] ?? active : active;
  const inProgress = week === active;
  const record = journal[week];
  const schedule = racePrizes(week, config, record);
  const prizePool = schedule.reduce((total, amount) => total + amount, 0);
  const participants = new Map(entries.map(entry => [entry.id, entry]));
  const ranked = record?.winners?.map(winner => {
    const participant = participants.get(winner.id);
    if (!admin && participant?.raceEligible === false) return undefined;
    return { ...winner, name: !admin && participant?.privateProfile ? 'Private player' : winner.name };
  }) ?? standings(entries, week, schedule, monthly);
  const rows = schedule.map((prize, index) => {
    const entry = ranked[index];
    return { prize: entry?.prize ?? prize, entry, rank: index + 1, disqualified: Boolean(record?.disqualified?.[entry?.id]) };
  });
  const end = raceClosing(week, epoch, monthly);
  const route = admin ? admin + '?tab=race' : '/en/race';
  const monthlyRoute = route + (admin ? '&amp;' : '?') + 'period=monthly';
  const switcher = `<nav class="td-race-period" aria-label="Race period">
    <a href="${route}"${monthly ? '' : ' aria-current="page"'}>Weekly</a>
    <a href="${monthlyRoute}"${monthly ? ' aria-current="page"' : ''}>Monthly</a>
  </nav>`;
  const title = usd(prizePool) + (monthly ? ' Monthly Race' : ' Weekly Race');
  const picker = weeks.length > 1 ? racePicker(admin || '/en/race', weeks, active, week, epoch, admin, monthly) : '';
  if (admin) {
    const accountById = new Map(entries.map(entry => [entry.id, entry]));
    return `<section class="td-admin-section td-race-admin">${switcher}<header class="td-race-heading">
      <h2>${title}</h2><span class="td-race-state">${inProgress ? 'In progress' : 'Completed'}</span>
      </header>${picker}<p>${inProgress ? 'Review opens when the current race ends.' : 'Review each winner individually. Disqualifying a player closes their prize slot.'}</p>
      ${raceTable(rows, entry => raceReview(entry, accountById.get(entry.id), record, week, inProgress, admin, monthly))}
    </section>`;
  }
  const member = entries.find(entry => entry.id === accountId && entry.raceEligible !== false);
  const personal = accountId ? ranked.find(entry => entry?.id === accountId) : undefined;
  return publicRacePage({
    title, description: `The top ${schedule.length} players share the ${monthly ? 'monthly' : 'weekly'} prize pool.`,
    wagerSettings: config.wagerSettings,
    now, start: week, end, inProgress, rows, member, ranked, picker, switcher,
    next: monthly ? '/en/race?period=monthly' : '/en/race',
    wager: personal?.cents ?? (monthly ? member?.wallet.raceMonths : member?.wallet.raceWeeks)?.[week]?.cents ?? 0,
    prize: personal && !record?.disqualified?.[personal.id] ? personal.prize : 0
  });
}

function creatorRacePage(owner, campaign, standings, viewer, now, path) {
  const ranked = standings.map(row => ({ ...row, name: row.username, cents: row.wagerCents }));
  const rows = Array.from({ length: creatorBoardSize }, (_, index) => ({
    prize: ranked[index]?.prizeCents ?? campaign.prizes[index] ?? 0, entry: ranked[index], rank: index + 1
  }));
  const personal = viewer && ranked.find(row => row.id === viewer.id);
  const inProgress = now < campaign.endsAt && campaign.status === 'active';
  return publicRacePage({
    title: owner.name + ' Creator Leaderboard',
    description: `${usd(campaign.pool)} prize pool · ${campaign.prizes.length} ${campaign.prizes.length === 1 ? 'prize place' : 'prize places'}`,
    now, start: campaign.startsAt, end: campaign.endsAt, inProgress, rows, member: viewer, ranked,
    wager: personal?.cents ?? 0, prize: personal?.prizeCents ?? 0, next: path,
    status: campaign.status === 'settled' ? 'Prizes paid' : inProgress ? '' : 'Awaiting payouts'
  });
}

function publicRacePage({ title, description, now, start, end, inProgress, rows, member, ranked, wager,
  prize, picker = '', next = '/en/race', status = '', switcher = '', wagerSettings = {} }) {
  const personalRank = member ? ranked.findIndex(entry => entry?.id === member.id) : -1;
  const bandOverrides = Object.entries(adjustableWagerGames).flatMap(([game, label]) =>
    wagerBands.filter(band => wagerSettings[game]?.rates[band.key] != null)
      .map(band => `<li>${label} · ${band.label} · ${wagerSettings[game].rates[band.key]}% of the stake</li>`));
  return `<main class="td-race">
    ${switcher}
    <header class="td-race-hero">
      <div class="td-race-hero-copy">
        <span class="td-race-emblem" aria-hidden="true">${navIcons.race}</span>
        <h1>${escapeHTML(title)}</h1><p>${escapeHTML(description)}</p>
      </div>
      <div class="td-race-clock">${inProgress ? `<span>Race ends in</span>${raceTimer(end, now, next)}`
        : `<span class="td-race-ended">Ended ${date(end)}</span>${status ? `<span>${status}</span>` : ''}`}</div>
    </header>
    ${racePodium(rows)}
    <section class="td-race-personal" aria-label="Your race standings">
      <div><h2>${inProgress ? 'Current rank' : 'Final rank'}</h2><strong>${personalRank >= 0 ? '#' + (personalRank + 1) : '—'}</strong>
        ${member ? racePlayer(member) : '<a href="/en/account" data-auth-open="signin">Sign in</a>'}</div>
      <div><h2>Your wager</h2><strong>$${credits(wager)}</strong></div>
      <div><h2>Your prize</h2><strong>${usd(prize)}</strong></div>
    </section>
    <section class="td-race-leaderboard" aria-labelledby="td-race-standings">
      <div class="td-race-list-heading">
        <div><h2 id="td-race-standings">Standings</h2><p>${date(start)} – ${date(end - 1)} · Top ${rows.length}</p></div>
        ${picker}
      </div>
      ${raceTable(rows.slice(3), null, member?.id)}
    </section>
    <details id="race-rules" class="td-race-rules">
      <summary>How wagering counts</summary>
      <div><p>Standings are based on qualifying cash wagers settled during the race. Admin and streamer accounts are ineligible. Race prizes require 5× qualifying wagering before withdrawal.</p>
      <dl>${Object.entries(gameRates).filter(([name]) => name !== 'upgrader' || wagerSettings.upgrader).map(([name, rate]) => `<div><dt>${adjustableWagerGames[name] ?? (name === 'packs' ? 'Mystery Boxes' : 'Case Battles')}</dt><dd>${wagerSettings[name]?.rates.base ?? rate}%</dd></div>`).join('')}</dl>
      ${bandOverrides.length ? `<h3>Multiplier rates</h3><p>These percentages apply within the listed bands.</p><ul>${bandOverrides.join('')}</ul>` : ''}
      <h3>Built-in low-target and cashout rules</h3>
      ${Object.values(wagerSettings).some(({ rates }) => rates.base != null || Object.values(rates).some(rate => rate != null)) ? '<p>Games use these built-in rules wherever a custom rate does not apply.</p>' : ''}
      <p>Limbo counts ${limboLowTarget.rate}% of the stake below ${(limboLowTarget.threshold / 100).toFixed(2)}× and ${gameRates.limbo}% at or above it.</p>
      <p>For other games, use the first row that covers a target or cash-out below 1.95×. At 1.95× or higher, the usual game rate applies.</p>
      <ul>${lowBands.map(([limit, rate]) => `<li>Up to ${(limit / 100).toFixed(2)}× counts at ${rate}% of the usual rate.</li>`).join('')}</ul>
      <p>For Mines and Keno, those first three bands count at 2%, 4%, and 10% of the usual rate. For Keno, the multiplier is the lowest positive payout for your risk setting and number of picks. Demo and play-credit stakes do not count. Standard deposits carry 1× wagering. Deposit offers show their own wagering terms. New tips require ${requirements.tip}× qualifying wagering before withdrawal. Race prizes and other rewards carry 5×.</p></div>
    </details>
  </main>`;
}

module.exports = { racePage, creatorRacePage };
