'use strict';

const { maxStake, limbo, titles, blackjackPayouts } = require('./house-games.cjs');
const boardOdds = require('./product/board-odds.js');

function soundButton(game, title) {
  return `<button class="td-house-sound" type="button" data-${game}-sound aria-label="${title} sound" aria-pressed="true" title="Mute ${title} sounds">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M11 5 6 9H3v6h3l5 4z"/><path class="td-house-waves" d="M15 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>
        <path class="td-house-muted" d="m16 10 5 5m0-5-5 5"/>
      </svg>
    </button>`;
}

function limboStage() {
  return `<section class="td-house-stage td-limbo-stage" aria-label="Limbo result">
    ${soundButton('limbo', 'Limbo')}
    <div class="td-limbo-readout">
      <p>Rolled multiplier</p><strong data-limbo-result>—</strong>
      <div class="td-limbo-progress" aria-hidden="true"><span data-limbo-progress></span></div>
      <p data-limbo-target>Target 2.00×</p>
    </div>
    <p class="td-house-outcome" data-outcome role="status">Set a target and roll.</p>
  </section>`;
}

function blackjackStage() {
  return `<section class="td-house-stage td-blackjack-stage" aria-label="Blackjack table">
    ${soundButton('bj', 'Blackjack')}
    <div class="td-bj-felt">
      <div class="td-bj-dealer">
        <h2>Dealer <span data-dealer-total></span></h2>
        <div class="td-bj-cards" data-dealer-cards></div>
      </div>
      <div class="td-bj-table-line" aria-hidden="true"></div>
      <div class="td-bj-player" data-player-hands><h2>Your hand</h2></div>
    </div>
    <p class="td-house-outcome" data-outcome role="status">Set your stake and deal.</p>
  </section>`;
}

function stakeField() {
  return `<label for="td-house-stake">Stake (USD)</label>
    <div class="td-house-stake">
      <input id="td-house-stake" name="stake" type="number" inputmode="decimal" min="0.01" max="${(maxStake / 100).toFixed(2)}" step="0.01" value="1.00" required>
      <button type="button" data-stake-factor="0.5" aria-label="Halve stake">½</button>
      <button type="button" data-stake-factor="2" aria-label="Double stake">2×</button>
    </div>`;
}

function betPanelHeader(signedIn) {
  return `<div class="td-bet-header"><h2 id="td-bet-title">Bet</h2>
    <div class="td-demo-setting">
      <button type="button" class="td-demo-switch" role="switch" data-house-demo aria-checked="${!signedIn}"${signedIn ? '' : ' disabled'}>Demo <span aria-hidden="true"></span></button>
    </div>
  </div>`;
}

const signInToWager = '<a class="td-bet-signin" href="/en/account" data-auth-open="signin">Sign in to wager</a>';

function demoBalanceRow(signedIn) {
  return `<div class="td-house-balance" data-demo-balance-row${signedIn ? ' hidden' : ''}><span>Demo balance</span><strong data-house-balance>—</strong></div>`;
}

function houseGamePage(kind, signedIn) {
  const isLimbo = kind === 'limbo';
  const title = isLimbo ? 'Limbo' : 'Blackjack';
  const companion = isLimbo ? '<a href="/en/blackjack">Blackjack →</a>' : '<a href="/en/limbo">Limbo →</a>';
  const target = value => (value / limbo.scale).toFixed(2);
  return `<main class="td-house" data-house-game="${kind}" data-signed-in="${signedIn}">
    <header class="td-house-heading"><h1>${title}</h1>${companion}</header>
    <div class="td-house-layout">
      ${isLimbo ? limboStage() : blackjackStage()}
      <section class="td-house-controls td-bet-panel" aria-labelledby="td-bet-title">
        ${betPanelHeader(signedIn)}
        ${isLimbo ? `<div class="td-house-modes" role="group" aria-label="Bet mode">
          <button type="button" data-limbo-manual aria-pressed="true">Manual</button>
          <button type="button" data-limbo-auto aria-pressed="false">Auto</button>
        </div>` : ''}
        ${demoBalanceRow(signedIn)}
        <form data-house-bet>
          ${stakeField()}
          ${isLimbo ? `<label for="td-limbo-target">Target multiplier</label>
            <input id="td-limbo-target" name="target" type="number" min="${target(limbo.minimum)}" step="0.01" value="2.00" required>
            <dl class="td-limbo-quote">
              <div><dt>Win chance</dt><dd data-win-chance>${(limbo.chance(200) * 100).toFixed(2)}%</dd></div>
              <div><dt>Total payout if won</dt><dd data-payout-quote>$2.00</dd></div>
            </dl>
            <div class="td-limbo-auto-fields" data-limbo-auto-fields hidden>
              <label for="td-limbo-count">Number of bets</label>
              <input id="td-limbo-count" name="count" type="number" value="10" min="0" step="1" aria-describedby="td-limbo-count-hint" required disabled>
              <span id="td-limbo-count-hint">0 means unlimited bets.</span>
            </div>` : ''}
          <button type="submit" class="td-house-primary" data-house-start disabled>${isLimbo ? 'Roll' : 'Deal'}</button>
          ${isLimbo ? `<button class="td-limbo-stop" type="button" data-limbo-stop hidden>Stop Auto Bet</button>
            <p class="td-limbo-auto-status" data-limbo-auto-status role="status"></p>
            <button class="td-limbo-turbo" type="button" data-limbo-turbo aria-pressed="false">Turbo Bet<span aria-hidden="true"></span></button>` : ''}
        </form>
        ${isLimbo ? '' : `<div class="td-bj-actions" role="group" aria-label="Blackjack actions" data-bj-actions hidden>
          <button type="button" data-bj-action="hit" class="td-house-primary">Hit</button>
          <button type="button" data-bj-action="stand">Stand</button>
          <button type="button" data-bj-action="double">Double</button>
          <button type="button" data-bj-action="split">Split</button>
        </div>`}
        <p class="td-house-error" data-house-error role="alert"></p>
        <button type="button" data-reset-demo hidden>Reset demo balance</button>
        <details class="td-house-rules"><summary>Game rules</summary>
          <p>${isLimbo ? 'Win if the roll reaches your target. A win pays your stake multiplied by the target, rounded down to the nearest cent.'
            : `Beat the dealer without going over 21. Blackjack returns <span data-bj-natural>${target(blackjackPayouts.blackjack)}×</span> and other wins return <span data-bj-win>${target(blackjackPayouts.win)}×</span>. A push returns your stake.`}</p>
          ${isLimbo ? '' : '<p>The dealer stands on all 17s. Each round uses a fresh deck. Split matching ranks once. Split aces receive one card each. Double on your first two cards.</p>'}
        </details>
        ${signedIn ? '' : signInToWager}
      </section>
    </div>
    ${isLimbo ? '' : `<section class="td-house-history" aria-label="Recent results"><h2>Recent results</h2>
      <ol data-house-history><li class="td-house-empty">No rounds yet.</li></ol>
    </section>`}
  </main>`;
}

const boardCopy = {
  mines: { setting: 'Mines', start: 'Start round', status: 'Choose a mine count and start a round.',
    rules: 'Each diamond raises your payout. Cash out after finding one or reveal every diamond for an automatic payout. Hitting a mine ends the round.' },
  keno: { setting: 'Risk', start: 'Draw numbers', status: 'Pick up to 10 numbers to start.',
    rules: 'Ten different numbers are drawn from 1 to 40. Your payout depends on your risk level, how many numbers you picked, and how many match. The payout table shows each match count.' },
  towers: { setting: 'Difficulty', start: 'Start climb', status: 'Choose a difficulty to start climbing.',
    rules: 'Start at the bottom and choose one door on each floor. Find a gem to move up. Cash out after clearing a floor, or reach the top for an automatic payout. A bomb ends the round.' },
};

function boardGamePage(kind, signedIn) {
  const title = titles[kind];
  const copy = boardCopy[kind];
  const options = kind === 'mines'
    ? Array.from({ length: boardOdds.mines.maximum }, (_, index) => [index + 1, String(index + 1)])
    : Object.entries(kind === 'keno' ? boardOdds.keno.risks : boardOdds.towers.difficulties).map(([key, { label }]) => [key, label]);
  const defaultOption = { mines: 3, keno: 'classic', towers: 'easy' }[kind];
  const tiles = kind === 'towers' ? '' : Array.from({ length: boardOdds[kind].size }, (_, index) =>
    `<button type="button" class="td-board-tile" data-tile="${index}"${kind === 'keno' ? ` aria-pressed="false">${index + 1}` : ` aria-label="Tile ${index + 1}" disabled><span aria-hidden="true"></span>`}</button>`).join('');
  return `<main class="td-house td-board-page" data-board-game="${kind}" data-signed-in="${signedIn}">
    <header class="td-house-heading"><h1>${title}</h1></header>
    <div class="td-house-layout">
      <section class="td-house-stage td-board-stage" aria-label="${title} game board">
        <header class="td-board-toolbar">
          ${kind === 'towers' ? `<div class="td-tower-meta"><p data-board-meta>Ready to climb</p><span data-tower-odds></span></div>
            <div class="td-tower-progress"><span data-tower-progress-label>0 / ${boardOdds.towers.floors} cleared</span>
              <progress aria-label="Floors cleared" data-tower-progress value="0" max="${boardOdds.towers.floors}"></progress></div>`
            : '<p data-board-meta></p>'}
          ${soundButton(kind, title)}
        </header>
        <div class="td-board-grid" data-board-grid role="group" aria-label="${title} ${kind === 'towers' ? 'floors and doors' : kind === 'keno' ? 'numbers' : 'tiles'}">${tiles}</div>
        ${kind === 'keno' ? `<div class="td-keno-draw" data-keno-draw role="group" aria-label="Drawn numbers">
          ${Array.from({ length: boardOdds.keno.drawCount }, () => '<span aria-hidden="true"></span>').join('')}
        </div><div class="td-board-paytable" data-board-paytable aria-label="Payout by match count" hidden></div>` : ''}
        <p class="td-house-outcome" data-board-status role="status">${copy.status}</p>
      </section>
      <section class="td-house-controls td-bet-panel" aria-labelledby="td-bet-title">
        ${betPanelHeader(signedIn)}
        ${demoBalanceRow(signedIn)}
        <form data-house-bet>
          ${stakeField()}
          <label for="td-board-setting">${copy.setting}</label>
          <select id="td-board-setting" name="setting">${options.map(([value, label]) =>
            `<option value="${value}"${value === defaultOption ? ' selected' : ''}>${label}</option>`).join('')}</select>
          ${kind === 'keno' ? `<div class="td-board-tools">
            <button type="button" data-board-random>Quick pick</button><button type="button" data-board-clear disabled>Clear</button>
          </div>` : `<dl class="td-board-quotes">
            <div><dt>Next multiplier</dt><dd data-board-next>—</dd></div>
            <div><dt>Cash-out value</dt><dd data-board-cash-value>—</dd></div>
          </dl>`}
          <button type="submit" class="td-house-primary" data-board-start disabled>${copy.start}</button>
          ${kind === 'keno' ? '' : `<button type="button" data-board-cash class="td-house-primary" hidden>Cash out</button>`}
          ${kind === 'mines' || kind === 'towers' ?
            `<button type="button" data-board-random hidden>${kind === 'towers' ? 'Pick Random' : 'Pick a random tile'}</button>` : ''}
          <button type="button" data-board-retry hidden>Retry last action</button>
        </form>
        <section data-board-auto-controls hidden>
          <label for="td-board-auto-count">Demo auto rounds (1–10)</label>
          <input id="td-board-auto-count" data-board-auto-count type="number" min="1" max="10" step="1" value="5">
          <button type="button" class="td-house-primary" data-board-auto-start>Start demo auto</button>
          <button type="button" data-board-auto-stop hidden>Stop demo auto</button>
          <p data-board-auto-status role="status"></p>
          <p>Demo credits only. ${kind === 'keno' ? 'Uses your selected numbers.' : 'Reveals one random tile per round, then cashes out if successful.'}</p>
        </section>
        <p class="td-house-error" data-house-error role="alert"></p>
        <button type="button" data-reset-demo hidden>Reset demo balance</button>
        <details class="td-house-rules"><summary>Game rules</summary><p>${copy.rules}</p></details>
        ${signedIn ? '' : signInToWager}
      </section>
    </div>
  </main>`;
}

module.exports = { houseGamePage, boardGamePage };
