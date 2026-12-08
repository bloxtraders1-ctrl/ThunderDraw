'use strict';
const { isVip } = require('./vip.cjs');
const { rankEmblem } = require('./rank-emblems.cjs');

const { escapeHTML, credits } = require('./account-pages.cjs');
const { accountHold } = require('./account-controls.cjs');
const { bonuses, progression, formatWager, welcomeAvailable, rewardPackStatus, rankFamilies, rankSteps, rankProgress } = require('./levels.cjs');

const money = cents => '$' + credits(cents);
const packUrl = (pack, level) => '/en/mystery-boxes/' + pack.id + '?reward=' + level;
const countdown = (deadline, now) => {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
};

function packArt(pack, className, width, height, lazy = true) {
  return `<img class="${className}" src="${escapeHTML(pack.cover || '/bolt.webp')}" alt="" width="${width}" height="${height}"${lazy ? ' loading="lazy"' : ''}>`;
}

function timer(deadline, now) {
  return `<span data-reward-deadline="${deadline}" aria-label="Time remaining">${countdown(deadline, now)}</span>`;
}

function welcomeReward(account, wallet, epoch, pack, hold) {
  if (hold) return { title: 'Claiming paused', description: hold.error };

  if (!account || welcomeAvailable(account, wallet, epoch)) {
    return {
      title: isVip(wallet) ? '6 VIP welcome packs' : '3 welcome packs', description: 'Each pack has a 90% chance to drop a lowest-value item. Free pack prizes require 5× qualifying wagers before withdrawal.',
      pack, label: account ? 'Claim welcome packs' : 'Create account',
      href: account ? packUrl(pack, 'welcome') : '/en/join', signup: !account
    };
  }
  return null;
}

function spotlight(reward, milestones) {
  if (!reward && !milestones) return '';
  return `<section class="td-reward-spotlight${reward?.pack ? ' td-welcome-banner' : ''}" aria-labelledby="td-reward-spotlight-heading">
    ${reward?.pack ? `<div class="td-welcome-packs-art" aria-hidden="true">
      ${Array.from({ length: 3 }, () => packArt(reward.pack, 'td-reward-spotlight-art', 95, 120, false)).join('')}
    </div>` : ''}
    <div class="td-reward-spotlight-copy">
      <h2 id="td-reward-spotlight-heading">${escapeHTML(reward?.title || 'Unclaimed wagering bonuses')}</h2>
      ${reward ? `<p>${escapeHTML(reward.description)}</p>` : ''}
    </div>
    ${reward?.href ? `<a class="td-reward-button"
      href="${escapeHTML(reward.href)}"${reward.signup ? ' data-auth-open="signup"' : ''}>${reward.label}<span aria-hidden="true">↗</span></a>` : ''}
    ${milestones ? `<form class="td-reward-collect" action="/api/account/rewards" method="post">
      <button class="td-reward-button td-reward-secondary" name="action" value="bonuses">Collect ${money(milestones)} in bonuses</button>
    </form>` : ''}
  </section>`;
}

function dailyShortcut(entries, hold, now) {
  if (hold) return '<p class="td-shortcut-note">Daily pack opening is paused.</p>';
  const ready = entries.findLast(entry => entry.status.kind === 'ready');
  const choice = ready || entries.reduce((first, entry) =>
    entry.status.kind === 'cooldown' && (!first || entry.status.readyAt < first.status.readyAt) ? entry : first, null);
  if (!choice) return '<a class="td-reward-button" href="#daily-packs">View daily packs ↓</a>';
  const { pack, step, status } = choice;
  return `<div class="td-daily-shortcut">
    <span>${step.name} · ${escapeHTML(pack.name)}</span>
    <a class="td-reward-button" href="${packUrl(pack, step.packSlot)}" data-pack-open${ready ? '' : ' hidden'}>Open daily pack</a>
    ${ready ? '' : `<span data-pack-cooldown>Available in ${timer(status.readyAt, now)}</span>`}
  </div>`;
}

function dailyBanner({ pack, step, status }, now) {
  const playable = status.kind === 'ready' || status.kind === 'cooldown';
  const slot = step.packSlot;
  return `<li class="td-daily-pack" id="reward-level-${slot}" data-reward-state="${status.kind}" data-rank-tone="${step.family}">
    <div class="td-daily-rank">${rankEmblem(step, 'daily')}<strong>${step.name}</strong></div>
    ${packArt(pack, 'td-reward-pack-art', 110, 148)}
    <div class="td-reward-pack-meta"><strong>${escapeHTML(pack.name)}</strong><span>${money(pack.cents)} pack value</span></div>
    <div class="td-daily-action">
      ${playable ? `<a class="td-reward-button" href="${packUrl(pack, slot)}" data-pack-open
        aria-label="Open ${escapeHTML(pack.name)}"${status.readyAt ? ' hidden' : ''}>Open now →</a>` : ''}
      ${status.readyAt ? `<button type="button" class="td-reward-button" data-pack-cooldown disabled>Ready in ${timer(status.readyAt, now)}</button>` : ''}
      ${playable ? '' : `<p class="td-daily-locked">${escapeHTML(status.label)}</p>`}
    </div>
  </li>`;
}

function rankBadge({ pack, step }, unlocked) {
  return `<details class="td-rank-badge" name="td-rank-badge" ${unlocked ? 'data-reached' : ''}>
    <summary>${rankEmblem(step, 'badge')}<strong>${step.name}</strong><span>${unlocked ? 'Unlocked' : 'Locked'}</span></summary>
    <div class="td-rank-badge-info"><b>${formatWager(step.target)}</b><span>Qualifying wager</span>
      <strong>${escapeHTML(pack.name)}</strong><a href="#reward-level-${step.packSlot}">View daily pack ↓</a>
    </div>
  </details>`;
}

function rewardsPage(catalog, { account, wallet, epoch, now, claim, error, bonus }) {
  const rewardMultiple = isVip(wallet) ? 2 : 1;
  const { level, wagered, rewarded } = progression(wallet);
  const { rank, next, remaining, progress } = rankProgress(wagered);
  const ladder = rankSteps.map(step => ({
    step, pack: catalog[step.packSlot - 1],
    status: rewardPackStatus(account, wallet, epoch, step.packSlot, false, now)
  }));
  const unlocked = ladder.filter(entry => entry.step.level <= rank.level);
  const locked = ladder.slice(unlocked.length);
  const ready = ladder.filter(({ status }) => status.kind === 'ready').length;
  const receipt = claim && [wallet.welcomePackClaim, ...Object.values(wallet.dailyPackClaims || {})].find(entry => entry?.id === claim);
  const hold = account && accountHold(wallet);
  const milestones = hold ? 0 : bonuses.slice(rewarded + 1, level + 1).reduce((total, cents) => total + cents, 0) * rewardMultiple;
  const reward = welcomeReward(account, wallet, epoch, catalog[0], hold);
  return `<main class="td-rewards" data-reward-clock="${now}">
    <header class="td-rewards-hero">
      <div class="td-reward-hero-copy">
        <h1>ThunderDraw<br><em>Rewards</em></h1>
        <p class="td-reward-description">${rewardMultiple === 2 ? 'Your VIP membership doubles daily packs and wagering bonuses.' : 'Unlock daily packs and bonuses as your qualifying wagers rise.'}</p>
        ${account ? dailyShortcut(unlocked, hold, now) : '<a class="td-reward-button" href="#daily-packs">Explore daily packs <span aria-hidden="true">↓</span></a>'}
      </div>
    </header>
    ${spotlight(reward, milestones)}
    <section class="td-rewards-progress" aria-label="Your rank progress">
      <div class="td-level-heading">${rank.level ? rankEmblem(rank, 'progress') : ''}<strong>${rank.name}</strong>
        ${account ? '<a href="/en/account">Your profile ↗</a>' : '<a href="/en/account" data-auth-open="signin">Sign in ↗</a>'}</div>
      <div class="td-level-meter">
        <div class="td-level-data">
          <span>${formatWager(wagered)} wagered</span>
          <span class="td-next-rank">${account && next ? rankEmblem(next, 'next') : ''}${next ? formatWager(remaining) + ' to ' + next.name : 'Highest rank reached'}</span>
        </div>
        <progress value="${progress}" max="10000" aria-label="Progress to next rank"></progress>
      </div>
      <a class="td-level-ready" href="#daily-packs"><strong>${ready}</strong> ${ready === 1 ? 'pack' : 'packs'} ready</a>
    </section>
    <section class="td-rank-route" aria-labelledby="td-rank-title">
      <header><h2 id="td-rank-title">Rank badges</h2><p>Each badge unlocks one daily pack. Select a badge to see its target and pack.</p></header>
      ${[...rankFamilies, 'Maxed'].map(family => {
        const tone = family.toLowerCase();
        const entries = ladder.filter(entry => entry.step.family === tone);
        return `<section class="td-rank-band" data-rank-tone="${tone}">
          <header><h3>${family}</h3><span>${formatWager(entries[0].step.target)} to enter</span></header>
          <div class="td-rank-badges">${entries.map(entry => rankBadge(entry, entry.step.level <= rank.level)).join('')}</div>
        </section>`;
      }).join('')}
    </section>
    <a class="td-rewards-vip-card" href="/en/vip">
      <span class="td-rewards-vip-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m3 6 5 5 4-7 4 7 5-5-2 12H5zM7 21h10"/></svg></span>
      <span><strong>VIP Club</strong><small>Membership perks and wagering milestones</small></span><span aria-hidden="true">↗</span>
    </a>
    ${error ? `<p class="td-reward-message" role="alert">${escapeHTML(error)}</p>` : ''}
    ${bonus ? '<p class="td-reward-message" role="status">Your earned wagering bonuses were added to your balance.</p>' : ''}
    ${receipt ? `<section class="td-reward-result" aria-labelledby="td-reward-result-title">
      <div><h2 id="td-reward-result-title">Packs opened</h2><a href="/en/wallet">View wallet ↗</a></div>
      <ul>${receipt.items.map(item => `<li><img src="${escapeHTML(item.image || '/bolt.webp')}" alt="" width="64" height="64">
        <strong>${escapeHTML(item.name)}</strong><span>${money(item.cents)}</span></li>`).join('')}</ul>
    </section>` : ''}
    <section class="td-daily-rewards" id="daily-packs" aria-labelledby="td-daily-rewards-title">
      <header class="td-daily-heading">
        <div><h2 id="td-daily-rewards-title">Open daily packs</h2><p>${rewardMultiple === 2 ? 'Open each unlocked pack twice every 24 hours.' : 'Open each unlocked pack once every 24 hours.'} Each free pack has a 90% chance to drop a lowest-value item. Free pack prizes require 5× qualified wagering.</p></div>
        <output class="td-reward-ready-count" aria-live="polite">${ready} ready to open</output>
      </header>
      <nav class="td-pack-filters" aria-label="Daily pack categories">
        <a href="#td-packs-unlocked">Unlocked <b>${unlocked.length}</b></a>
        <a href="#td-packs-locked">Locked <b>${locked.length}</b></a>
      </nav>
      ${[['unlocked', 'Unlocked packs', unlocked, 'Reach Bronze 1 to open your first daily pack.'],
        ['locked', 'Locked packs', locked, 'Every daily pack is unlocked.']].map(([key, label, entries, empty]) =>
        `<section class="td-pack-category" id="td-packs-${key}">
          <h3>${label}</h3>
          ${entries.length ? `<ol class="td-daily-list">${entries.map(entry => dailyBanner(entry, now)).join('')}</ol>` : `<p>${empty}</p>`}
        </section>`).join('')}
    </section>
  </main>`;
}

module.exports = { rewardsPage };
