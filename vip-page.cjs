'use strict';

const { escapeHTML } = require('./account-pages.cjs');
const { randomUUID } = require('node:crypto');
const { dollars, gameRates, wagerCredit, requirements } = require('./wager-policy.cjs');
const { qualifyingDeposit, joinOfferActive, minimumVipDeposit, milestones, bountyTiers, bountyCap, currentBounty,
  monthlyMilestones, eligible, isVip, settings, maxLossback } = require('./vip.cjs');
const { bonusCap, offerTiers, quoteOffer } = require('./deposit-offer.cjs');
const { rankSteps, progression, rankProgress, formatWager } = require('./levels.cjs');

const asset = file => '/_local/vip-club/' + file + '.webp';
const wholeDollars = cents => dollars(cents).replace(/\.00$/, '');
const money = value => '<span class="td-vip-money">' + wholeDollars(value) + '</span>';
const shortDollars = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 2
});
const short = cents => shortDollars.format(cents / 100);
const resetDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthName = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const families = [...new Set(rankSteps.map(rank => rank.family))];
const familyName = rank => rank.name.replace(/ \d+$/, '');
const { rankEmblem } = require('./rank-emblems.cjs');
const benefitIcon = (name, size = 48) => `<img src="${asset('perk-' + name)}" width="${size}" height="${size}" alt="" loading="lazy" decoding="async">`;
const buttonClass = 'td-vip-action';
const popupButton = (id, label) => `<button type="button" class="${buttonClass} td-vip-action-secondary"
  aria-haspopup="dialog" aria-controls="${id}" data-vip-popup="${id}">${label}</button>`;

function popup(id, title, body) {
  return `<dialog id="${id}" class="td-info-dialog td-vip-info" aria-labelledby="${id}-title">
    <header class="td-info-header"><h2 id="${id}-title">${title}</h2>
      <button type="button" class="td-ui-button td-info-close" aria-label="Close ${title}" autofocus>×</button>
    </header>
    <div class="td-info-body td-vip-info-body" role="region" aria-labelledby="${id}-title" tabindex="0">${body}</div>
  </dialog>`;
}

function rankExplorer(account, wallet, dailyPacks) {
  const { wagered } = progression(wallet);
  const actual = rankProgress(wagered);
  const initial = account && actual.rank.level ? actual.rank : rankSteps[0];
  const packName = rank => dailyPacks[rank.packSlot - 1]?.name ?? 'Daily pack for ' + rank.name;
  return `<section class="td-vip-section" id="vip-ranks" aria-labelledby="vip-ranks-title">
    <header class="td-vip-section-heading">
      <div><h2 id="vip-ranks-title">The rank collection</h2><p>Ranks grow with lifetime qualifying wagers.</p></div>
      <a class="${buttonClass} td-vip-action-secondary" href="/en/raffles">View all rank levels</a>
    </header>
    ${account ? `<div class="td-vip-member-rank">
      ${actual.rank.level ? rankEmblem(actual.rank, 'member') : ''}
      <div><span>Your current rank</span><strong>${actual.rank.name}</strong></div>
      <div><span>Lifetime qualifying wager</span><strong class="td-vip-money">${formatWager(wagered)}</strong></div>
      ${actual.next ? `<div class="td-vip-member-next"><span><b class="td-vip-money">${formatWager(actual.remaining)}</b> to ${actual.next.name}</span>
        <progress max="10000" value="${actual.progress}" aria-label="Progress to the next lifetime rank"></progress></div>` : ''}
    </div>` : ''}
    <div class="td-vip-rank-layout" data-vip-ranks>
      <div class="td-vip-stage" aria-hidden="true">
        ${rankSteps.map(rank => `<div class="td-vip-stage-emblem" data-vip-emblem="${rank.level}"${rank.level === initial.level ? ' data-selected' : ''}>${rankEmblem(rank, 'stage')}</div>`).join('')}
      </div>
      <div class="td-vip-rank-console">
        <fieldset class="td-vip-rank-picker" hidden><legend>Preview a rank</legend>
          <div class="td-vip-rank-options">${families.map(family => {
            const first = rankSteps.find(rank => rank.family === family);
            return `<label><input type="radio" name="vip-rank" value="${family}"${family === initial.family ? ' checked' : ''}>
              <span>${rankEmblem(first, 'picker')}${familyName(first)}</span></label>`;
          }).join('')}</div>
        </fieldset>
        <div class="td-vip-rank-result" aria-live="polite">
          <div class="td-vip-rank-result-title"><h3 data-vip-rank-name>${initial.name}</h3>
            <span data-vip-rank-level>Level ${initial.level}</span></div>
          <dl>
            <div><dt>Lifetime wager to reach</dt><dd class="td-vip-money" data-vip-rank-target>${formatWager(initial.target)}</dd></div>
            <div><dt>Daily pack unlock</dt><dd><a data-vip-rank-pack href="/en/raffles/packs/${initial.packSlot}">${escapeHTML(packName(initial))}</a></dd></div>
          </dl>
        </div>
        <label class="td-vip-level-picker" data-vip-level-picker hidden>Preview level
          <select aria-label="Preview rank level">${rankSteps.map(rank => `<option value="${rank.level}" data-family="${rank.family}"
            data-target="${formatWager(rank.target)}" data-pack-slot="${rank.packSlot}" data-pack-name="${escapeHTML(packName(rank))}"
            ${rank.level === initial.level ? 'selected' : ''}>${rank.name}</option>`).join('')}</select>
        </label>
      </div>
    </div>
  </section>`;
}

function bountyPanel(offer, member, endsAt) {
  const assignedIndex = offer ? bountyTiers.findIndex(tier => tier.target === offer.target) : -1;
  const selected = assignedIndex < 0 ? bountyTiers.length - 1 : assignedIndex;
  const first = bountyTiers[selected];
  const statuses = { active: 'Active bounty', earned: 'Target reached · payout pending', credited: 'Bounty credited' };
  return `<section class="td-vip-section td-vip-bounty" id="vip-bounty" aria-labelledby="vip-bounty-title">
    <header class="td-vip-section-heading"><div><h2 id="vip-bounty-title">Wager bounty</h2>
      <p>Compare qualifying wager targets and the rewards they earn.</p></div>
      ${popupButton('vip-how-bounty', 'How It Works')}</header>
    <div class="td-vip-bounty-layout">
      <div class="td-vip-bounty-calculator" data-bounty-explorer>
        <div class="td-vip-bounty-readout" aria-live="polite">
          <div><span>Qualifying wager target</span><output for="td-vip-bounty-target" class="td-vip-money" data-bounty-amount>${short(first.target)}</output></div>
          <div><span>Bounty reward</span><output for="td-vip-bounty-target" class="td-vip-money" data-bounty-reward>${wholeDollars(first.reward)}</output></div>
        </div>
        <fieldset class="td-vip-bounty-picks" hidden${offer ? ' disabled' : ''}>
          <legend>Explore bounty tiers</legend>
          <input id="td-vip-bounty-target" type="range" min="0" max="${bountyTiers.length - 1}" step="1" value="${selected}"
            aria-label="Qualifying wager target and bounty reward">
          <div class="td-vip-bounty-stops">${bountyTiers.map(({ target, reward }, index) =>
            `<button type="button" data-bounty-option="${index}" data-target="${target}" data-amount="${short(target)}" data-reward="${wholeDollars(reward)}"
              aria-label="${wholeDollars(target)} target, ${wholeDollars(reward)} reward" aria-pressed="${index === selected}">${short(target)}</button>`).join('')}</div>
        </fieldset>
        ${member && !offer ? `<form method="post" action="/auth/vip-bounty" data-bounty-form>
          <input type="hidden" name="requestId" value="${randomUUID()}">
          <input type="hidden" name="target" value="${first.target}" data-bounty-target>
          <p>Your selection is locked for 30 days. Only qualifying wagers settled after selection count.</p>
          <label><input type="checkbox" required> Confirm the 30-day lock</label>
          <button type="submit" class="${buttonClass}">Select bounty</button>
        </form>` : ''}
      </div>
      <aside class="td-vip-bounty-side" aria-label="Member assignment and eligibility">
        ${benefitIcon('bounty')}
        ${offer ? `<h3>${statuses[offer.status]}</h3>
          <p>${money(offer.wagered ?? 0)} of ${money(offer.target)} qualified</p>
          <progress aria-label="Assigned bounty progress" value="${offer.wagered ?? 0}" max="${offer.target}"></progress>
          <strong>${money(offer.reward)} bounty reward</strong>`
          : `<h3>${member ? 'No active bounty' : 'Bounty eligibility'}</h3><p>${member
            ? 'Select a target to activate your 30-day bounty.'
            : 'An active VIP membership is required.'}</p>`}
        ${offer ? `<p class="td-vip-reset-note">Locked until <time datetime="${new Date(offer.endsAt).toISOString()}">${new Date(offer.endsAt).toISOString().replace('T',' ').slice(0,16)} UTC</time></p>` : '<p class="td-vip-reset-note">30 days from selection.</p>'}
        ${popupButton('vip-eligibility', 'Eligibility Details')}
      </aside>
    </div>
  </section>`;
}

function milestoneSection(member, wagered, credited) {
  const paid = milestones.filter(row => credited[row.target]);
  const next = milestones.find(row => !credited[row.target]);
  const left = next && BigInt(next.target) > wagered ? BigInt(next.target) - wagered : 0n;
  const percent = next ? Number((BigInt(next.target) - left) * 1000n / BigInt(next.target)) : 1000;
  return `<section class="td-vip-section td-vip-milestones" id="vip-milestones" aria-labelledby="vip-milestone-title">
    <div class="td-vip-milestone-intro">
      ${benefitIcon('milestones', 64)}
      <h2 id="vip-milestone-title">Wagering milestones</h2>
      <p>Earn each milestone once per UTC calendar month.</p>
      ${member ? `<div class="td-vip-progress">
        <strong>${next ? money(next.reward) + ' next reward' : 'All milestones credited'}</strong>
        <progress value="${percent}" max="1000" aria-label="Progress toward next VIP milestone"></progress>
        <p>${money(wagered)} qualified this month</p>
        <p>${next ? left ? money(left) + ' to go' : 'Credit pending' : paid.length + ' rewards credited'}</p>
      </div>` : ''}
      ${popupButton('vip-milestone-preview', 'Preview Milestones')}
    </div>
    <table class="td-vip-ladder" aria-label="Monthly milestone rewards">
      <thead><tr><th scope="col">Qualifying wager</th><th scope="col">Reward</th>${member ? '<th scope="col">Status</th>' : ''}</tr></thead>
      <tbody>${milestones.map(row => {
        const isPaid = Boolean(credited[row.target]);
        const isNext = member && next === row;
        return `<tr data-vip-target="${wholeDollars(row.target)}" data-vip-reward="${wholeDollars(row.reward)}"${isNext ? ' data-next' : ''}>
          <th scope="row">${money(row.target)}</th><td>${money(row.reward)}</td>
          ${member ? `<td><span>${isPaid ? 'Credited' : isNext ? 'Next milestone' : '—'}</span></td>` : ''}
        </tr>`;
      }).join('')}</tbody>
    </table>
  </section>
  ${popup('vip-milestone-preview', 'Preview Milestones', `<div class="td-vip-info-section td-vip-explorer" data-vip-explorer>
    <label for="td-vip-target">Explore qualifying milestones</label>
    <input id="td-vip-target" type="range" min="0" max="${milestones.length - 1}" value="${next ? milestones.indexOf(next) : 0}">
    <output for="td-vip-target" aria-live="polite">Wager <strong class="td-vip-money" data-milestone-target></strong> · Earn <strong class="td-vip-money" data-milestone-reward></strong></output>
  </div>`) }`;
}

function weightExamples(wagerSettings) {
  const games = [['packs', 'Mystery Boxes'], ['battles', 'Case Battles'], ['towers', 'Towers'],
    ['mines', 'Mines'], ['keno', 'Keno'], ['limbo', 'Limbo'], ['coinflip', 'Coinflip'], ['blackjack', 'Blackjack']];
  const baseRate = game => wagerSettings[game]?.rates.base ?? gameRates[game];
  const rates = [...new Set(games.map(([game]) => baseRate(game)))].sort((a, b) => b - a);
  const examples = [100_000, 1_000_000, 10_000_000];
  return popup('vip-weights', 'Qualifying Wager Examples', `<div class="td-vip-info-section">
    <p>Compare the base rates for settled cash wagers. Your multiplier can change what counts.</p>
    <fieldset class="td-vip-weight-picker" data-vip-weight-picker><legend>Example cash stake</legend>
      <div class="td-vip-weight-options">${examples.map((stake, index) =>
        `<label><input type="radio" name="vip-stake" value="${index}"${index === 1 ? ' checked' : ''}><span>${short(stake)}</span></label>`).join('')}</div>
    </fieldset>
    <table class="td-vip-info-table"><thead><tr><th scope="col">Games</th><th scope="col">Base rate</th><th scope="col">Amount counted</th></tr></thead>
      <tbody>${rates.map(rate => {
        const group = games.filter(([game]) => baseRate(game) === rate);
        const credits = examples.map(stake => wholeDollars(wagerCredit(group[0][0], stake, undefined, { rates: wagerSettings[group[0][0]]?.rates })));
        return `<tr><th scope="row">${group.map(([, label]) => label).join(', ')}</th><td>${rate}%</td>
          <td class="td-vip-money" data-vip-weight-credit="${credits.join('|')}">${credits[1]}</td></tr>`;
      }).join('')}</tbody>
    </table>
    <p><a class="${buttonClass} td-vip-action-secondary" href="/en/race#race-rules">Read the full wagering rules</a></p>
  </div>`);
}

function membershipPerks(member, lossback, tiers) {
  const maxDeposit = Math.max(...tiers.map(tier => tier.rate));
  const perks = [
    ['bounty', 'Wager bounty', 'Up to ' + money(bountyCap), 'Reach your selected qualifying target within 30 days.'],
    ['lossback', 'Monthly lossback', member ? lossback + '%' : 'Up to ' + maxLossback + '%', 'Claim eligible net cash losses after the calendar month closes.'],
    ['deposit', 'VIP deposit bonus', 'Up to ' + maxDeposit + '%', 'Opt into bonus deposits in the wallet. The bonus cap is ' + money(bonusCap) + '.'],
    ['packs', 'Daily packs', '2×', 'VIP members can open two of each eligible daily pack on Rewards.'],
    ['milestones', 'Monthly milestones', 'Up to ' + money(milestones.at(-1).reward), 'Qualifying wagers count toward each milestone on the monthly ladder.']
  ];
  return `<section class="td-vip-section td-vip-perks" id="vip-perks" aria-labelledby="vip-perks-title">
    <header class="td-vip-perks-heading"><h2 id="vip-perks-title">Membership perks</h2>
      <p>VIP also doubles eligible wagering bonuses.</p>
      <div class="td-vip-perk-actions">
        ${popupButton('vip-deposit', 'Deposit Bonus Tiers')}
        <a class="${buttonClass} td-vip-action-secondary" href="/en/raffles">Open Rewards</a>
        ${member ? '<form method="post" action="/auth/vip-lossback"><button class="td-vip-action" type="submit">Collect Monthly Lossback</button></form>' : ''}
      </div>
    </header>
    <ul class="td-vip-perk-list">${perks.map(([art, title, value, description]) => `
      <li>${benefitIcon(art)}<div><h3>${title}</h3><p>${description}</p></div><strong>${value}</strong></li>`).join('')}</ul>
  </section>`;
}

function supportingContent(account, member, approved, tiers, threshold, wagerSettings) {
  const nextPage = member ? ['/en/raffles', 'Open Rewards'] : account ? ['/en/wallet', 'Open Wallet'] : ['/en/account', 'Sign In'];
  return `
    ${popup('vip-join', 'How to Join VIP', `<ol class="td-vip-info-section td-vip-info-guide">
      <li><strong>Sign in to ThunderDraw</strong><p>Use your account to access the wallet and track rewards.</p></li>
      <li><strong>Meet the review threshold</strong><p>Make a single approved deposit of at least ${money(threshold)}.</p></li>
      <li><strong>Wait for VIP approval</strong><p>Approved members can select a bounty target on this page.</p></li>
      <li><strong>Track your rewards</strong><p>Review monthly rewards on VIP and open eligible daily packs on Rewards.</p></li>
    </ol><p><a class="${buttonClass}" href="${nextPage[0]}">${nextPage[1]}</a></p>`)}
    ${popup('vip-eligibility', 'VIP Eligibility', `<div class="td-vip-info-section">
      <p>${member ? 'Your VIP membership is active.' : approved ? 'A qualifying deposit has been received. Your account can be reviewed for VIP.' :
        'A single approved deposit of at least ' + money(threshold) + ' qualifies your account for VIP review.'}</p>
      <p>Wager bounties require VIP approval and a selected target.</p>
    </div>`)}
    ${popup('vip-how-bounty', 'How It Works', `<div class="td-vip-info-section">
      <h3>Selected targets</h3><p>Approved VIP members can select a target. It is locked for 30 days.</p>
      <h3>Qualifying wagers</h3><p>Eligible cash wagers settled while the bounty is active count toward your selected target. The contribution depends on the game and wager.</p>
      <h3>30-day period and payout</h3><p>Rewards are credited once when eligible wagers reach the selected target. A new target can be selected after the 30-day period ends. Insufficient reward reserve may delay credit.</p>
      ${popupButton('vip-weights', 'Qualifying Wager Examples')}
    </div>`)}
    ${popup('vip-deposit', 'Deposit Bonus Tiers', `<div class="td-vip-info-section">
      <p>Choose Deposit with bonus in your wallet. Eligible VIP deposits earn up to ${money(bonusCap)} in bonus credit per approved deposit.</p>
      <p>The multiplier applies to the full deposit amount. A ${wholeDollars(10000)} VIP bonus deposit adds a ${wholeDollars(quoteOffer(10000, true).cents)} cash bonus and requires ${wholeDollars(quoteOffer(10000, true).requiredCents)} in qualifying wagers before withdrawal.</p>
      <table class="td-vip-info-table"><thead><tr><th scope="col">Deposit</th><th scope="col">Bonus</th><th scope="col">Wagering on deposit</th></tr></thead>
        <tbody>${tiers.map((tier, index) => `<tr><th scope="row">${money(tier.minimum)}${tiers[index + 1] ? '–' + money(tiers[index + 1].minimum - 1) : '+'}</th>
          <td>${tier.rate}%</td><td>${tier.wagering / 100}×</td></tr>`).join('')}</tbody></table>
      <p>Received tips and promo rewards each require ${requirements.tip}× their value in qualifying wagers. These requirements add to any outstanding deposit bonus wagering.</p>
    </div>`)}
    ${popup('vip-faq', 'VIP FAQs', `<div class="td-vip-info-section td-vip-faq-copy">
      <h3>How do I qualify for VIP?</h3><p>Make a single approved deposit of at least ${money(threshold)} to qualify for VIP review.</p>
      <h3>Can a wager count for both rewards?</h3><p>Yes. Qualifying wagers settled during an active bounty contribute to both rewards.</p>
      <h3>What happens at the monthly reset?</h3><p>Milestone progress resets on the first of each month at 00:00 UTC. Bounties use a separate 30-day period from selection.</p>
      <h3>How does monthly lossback work?</h3><p>Lossback uses eligible net cash losses during VIP play. Claim it after the UTC calendar month closes.</p>
      <h3>Does my rank reset every month?</h3><p>Your rank uses lifetime qualifying wagers and carries forward.</p>
    </div>`)}
    ${weightExamples(wagerSettings)}`;
}

function vipPage(account, wallet, { claimed, error = '', dailyPacks = [], depositApproved, now = Date.now(), wagerSettings = {} } = {}) {
  const member = isVip(wallet);
  const approved = depositApproved ?? eligible(wallet, now);
  const { lossback } = settings(wallet);
  const threshold = minimumVipDeposit(now);
  const { wagered, credited, startsAt, endsAt } = monthlyMilestones(wallet, now);
  const assigned = member ? currentBounty(wallet, now) : null;
  const tiers = offerTiers(true);
  return `<main class="td-vip">
    <header class="td-vip-hero">
      <div class="td-vip-hero-media" aria-hidden="true">
        <picture><source media="(max-width: 600px)" srcset="${asset('hero-mobile')}">
          <img src="${asset('hero')}" alt="" width="1920" height="640" fetchpriority="high"></picture>
      </div>
      <div class="td-vip-hero-copy">
        <h1><span>ThunderDraw</span> VIP Club</h1>
        <p>Explore the rank collection, monthly rewards, and member benefits.</p>
        ${joinOfferActive(now) && !member ? `<p class="td-vip-join-offer">VIP offer through 15 December (UTC). One approved ${money(threshold)} deposit qualifies you for review. The usual ${money(qualifyingDeposit)} threshold returns on 16 December.</p>` : ''}
        <div class="td-vip-actions"><a class="${buttonClass}" href="#vip-ranks">Explore Ranks</a>${popupButton('vip-join', 'How to Join VIP')}</div>
        ${member || approved ? `<p class="td-vip-membership">${member ? 'VIP membership active' : 'Qualifying deposit received'}</p>` : ''}
      </div>
    </header>
    <nav class="td-vip-overview" aria-label="Featured VIP benefits">
      <a href="#vip-bounty"><span>30-day bounty</span><strong>Up to ${money(bountyCap)}</strong></a>
      <a href="#vip-milestones"><span>Monthly milestones</span><strong>Up to ${money(milestones.at(-1).reward)}</strong></a>
      <a href="#vip-perks"><span>Monthly lossback</span><strong>${member ? lossback + '%' : 'Up to ' + maxLossback + '%'}</strong></a>
      <a href="#vip-perks"><span>Eligible daily packs</span><strong>2×</strong></a>
    </nav>
    ${claimed ? '<p class="td-vip-notice" role="status">Monthly lossback credited.</p>' : ''}
    ${error ? `<p class="td-vip-notice" role="alert">${escapeHTML(error)}</p>` : ''}
    ${rankExplorer(account, wallet, dailyPacks)}
    <section class="td-vip-section td-vip-monthly" aria-labelledby="vip-monthly-title">
      <header class="td-vip-monthly-banner">
        <div><h2 id="vip-monthly-title">Monthly rewards</h2>
          <p><strong>${monthName.format(startsAt)}</strong> <span>Resets <time datetime="${new Date(endsAt).toISOString()}">${resetDate.format(endsAt)} at 00:00 UTC</time></span></p></div>
      </header>
      ${bountyPanel(assigned, member, endsAt)}
      ${wallet.cashPendingBounties ? '<p class="td-vip-notice" role="status">An earned bounty is awaiting reward reserve funding.</p>' : ''}
      ${milestoneSection(member, wagered, credited)}
    </section>
    ${membershipPerks(member, lossback, tiers)}
    <section id="vip-weighting" class="td-vip-weighting" aria-labelledby="vip-weighting-title">
      <div><h2 id="vip-weighting-title">What counts toward VIP</h2><p>See how stakes contribute to qualifying wagers by game.</p></div>
      ${popupButton('vip-weights', 'Qualifying Wager Examples')}
    </section>
    <section class="td-vip-section td-vip-guide" id="vip-guide" aria-labelledby="vip-faq-title">
      <div><h2 id="vip-faq-title">VIP rules and support</h2><p>Review eligibility, monthly resets, and account support.</p></div>
      <div class="td-vip-actions">
        ${popupButton('vip-join', 'How to Join VIP')}
        ${popupButton('vip-faq', 'VIP FAQs')}
        <a class="${buttonClass} td-vip-action-secondary" href="/en/policies/rules" aria-haspopup="dialog">Platform Rules</a>
        <a class="${buttonClass} td-vip-action-secondary" href="/en/policies/complaints-policy">Account Support</a>
        <a class="${buttonClass} td-vip-action-secondary" href="/en/policies/code-of-ethics">Responsible Play</a>
      </div>
    </section>
    ${supportingContent(account, member, approved, tiers, threshold, wagerSettings)}
  </main>`;
}

module.exports = { vipPage };
