'use strict';

(() => {
  const page = document.querySelector('[data-house-game]');
  if (!page) return;

  const game = page.dataset.houseGame;
  const isLimbo = game === 'limbo';
  const odds = isLimbo ? window.tdLimboOdds : null;
  const find = selector => page.querySelector(selector);
  const form = find('[data-house-bet]');
  const stake = form.elements.stake;
  const target = form.elements.target;
  const start = find('[data-house-start]');
  const status = find('[data-outcome]');
  const stage = find('.td-house-stage');
  const payoutPopup = window.tdPayoutPopup(stage);
  const rollNumber = isLimbo ? find('[data-limbo-result]') : null;
  const rollProgress = isLimbo ? find('[data-limbo-progress]') : null;
  const gameSound = window.tdHouseSound(find(isLimbo ? '[data-limbo-sound]' : '[data-bj-sound]'), isLimbo ? 'Limbo' : 'Blackjack');
  const turboToggle = isLimbo ? find('[data-limbo-turbo]') : null;
  const turboPreference = 'td-limbo-turbo';
  const manualToggle = isLimbo ? find('[data-limbo-manual]') : null;
  const autoToggle = isLimbo ? find('[data-limbo-auto]') : null;
  const autoFields = isLimbo ? find('[data-limbo-auto-fields]') : null;
  const autoStop = isLimbo ? find('[data-limbo-stop]') : null;
  const autoStatus = isLimbo ? find('[data-limbo-auto-status]') : null;
  const count = form.elements.count;
  const error = find('[data-house-error]');
  const resetDemo = find('[data-reset-demo]');
  const demoToggle = find('[data-house-demo]');
  const demoBalanceRow = find('[data-demo-balance-row]');
  const demoBalance = find('[data-house-balance]');
  const signedIn = page.dataset.signedIn === 'true';
  const stakeFactors = [...page.querySelectorAll('[data-stake-factor]')];
  const actionButtons = [...page.querySelectorAll('[data-bj-action]')];
  const blackjackPayoutLabels = isLimbo ? [] : Object.entries({
    blackjack: find('[data-bj-natural]'), win: find('[data-bj-win]'),
  }).map(([outcome, node]) => ({ outcome, node, text: node?.textContent }));
  const moneyFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const fraction = cents => String(cents % 100).padStart(2, '0');
  const multiplier = cents => Number.isSafeInteger(cents) ? Math.floor(cents / 100) + '.' + fraction(cents) + '×' : '—';
  const money = cents => cents >= 2 ** 52
    ? moneyFormatter.formatToParts(BigInt(cents) / 100n).map(part => part.type === 'fraction' ? fraction(cents) : part.value).join('')
    : moneyFormatter.format(cents / 100);
  const toCents = amount => Math.round(Number(amount) * 100);
  function targetCents() {
    const parts = /^(\d+)(?:\.(\d{0,2}))?$/.exec(target.value);
    return parts ? Number(parts[1] + (parts[2] || '').padEnd(2, '0')) : NaN;
  }
  const demoKey = 'td-demo-' + game;
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const suits = ['♠', '♥', '♣', '♦'];
  const suitNames = ['spades', 'hearts', 'clubs', 'diamonds'];
  const outcomes = { blackjack: 'Blackjack', win: 'Win', push: 'Push', loss: 'Loss', bust: 'Bust' };

  const demoOnly = Boolean(document.documentElement?.hasAttribute?.('data-td-demo-only'));
  let mode = signedIn && !demoOnly ? 'balance' : 'demo';
  let demoSession;
  let current;
  let busy = false;
  let retry;
  let turbo = false;
  let auto = false;
  let autoRun;
  if (turboToggle) {
    try { turbo = localStorage.getItem(turboPreference) === 'on'; } catch {}
    turboToggle.setAttribute('aria-pressed', String(turbo));
    turboToggle.addEventListener('click', () => {
      if (busy || autoRun) return;
      turbo = !turbo;
      turboToggle.setAttribute('aria-pressed', String(turbo));
      try { localStorage.setItem(turboPreference, turbo ? 'on' : 'off'); } catch {}
    });
  }

  if (autoToggle) {
    const setBetMode = enabled => {
      if (busy || autoRun || enabled === auto) return;
      auto = enabled;
      autoStatus.textContent = '';
      controls();
    };
    manualToggle.onclick = () => setBetMode(false);
    autoToggle.onclick = () => setBetMode(true);
    autoStop.addEventListener('click', stopAuto);
    document.addEventListener('visibilitychange', () => { if (document.hidden) stopAuto(); });
    window.addEventListener('pagehide', stopAuto);
  }

  function session(reset = false) {
    if (!demoSession || reset) {
      let saved;
      try { saved = sessionStorage.getItem(demoKey); } catch {}
      demoSession = reset ? crypto.randomUUID() : saved || crypto.randomUUID();
      try { sessionStorage.setItem(demoKey, demoSession); } catch {}
    }
    return demoSession;
  }

  async function request(fields) {
    const query = new URLSearchParams({ mode });
    if (mode === 'demo') query.set('session', session());
    const response = await (window.tdFairness?.request || fetch)('/api/' + game + '?' + query, fields ? { method: 'POST', body: fields } : {});
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.message || 'Unable to play. Try again.'), { status: response.status });
    return data;
  }

  function quote() {
    if (!isLimbo) return;
    const amount = toCents(stake.value);
    const goal = targetCents();
    const valid = Number.isSafeInteger(goal) && goal >= odds.minimum && target.validity.valid;
    const percent = valid ? odds.chance(goal) * 100 : 0;
    const payout = valid && stake.value && stake.validity.valid ? odds.payout(amount, goal) : NaN;
    find('[data-win-chance]').textContent = valid ? (percent >= .01 ? percent.toFixed(2) : percent.toPrecision(2)) + '%' : '—';
    find('[data-payout-quote]').textContent = Number.isSafeInteger(payout) ? money(payout) : '—';
  }

  function controls() {
    const active = !isLimbo && current?.round?.status === 'active';
    const locked = busy || Boolean(autoRun);
    demoToggle.setAttribute('aria-checked', String(mode === 'demo'));
    demoToggle.disabled = demoOnly || !signedIn || locked;
    stake.disabled = Boolean(active || locked);
    for (const button of stakeFactors) button.disabled = stake.disabled;
    if (isLimbo) {
      target.disabled = locked;
      turboToggle.disabled = locked;
      autoToggle.disabled = locked;
      autoToggle.setAttribute('aria-pressed', String(auto));
      manualToggle.disabled = locked;
      manualToggle.setAttribute('aria-pressed', String(!auto));
      autoFields.hidden = !auto;
      count.disabled = !auto || locked;
      autoStop.hidden = !autoRun;
      autoStop.disabled = Boolean(autoRun?.stopped);
      autoStop.textContent = autoRun?.stopped ? 'Stopping…' : 'Stop Auto Bet';
    } else find('[data-bj-actions]').hidden = !active;
    start.hidden = Boolean(active || autoRun);
    start.disabled = locked || !current || toCents(stake.value) > current.balanceCents;
    if (isLimbo) start.textContent = auto ? 'Start Auto Bet' : busy ? 'Rolling…' : 'Roll';
    for (const button of actionButtons) {
      const move = button.dataset.bjAction;
      button.disabled = busy || !current?.round?.actions.includes(move) ||
        (['split', 'double'].includes(move) && current.balanceCents < current.round.stakeCents);
    }
    resetDemo.hidden = mode !== 'demo' || current?.balanceCents !== 0 || Boolean(active);
    resetDemo.disabled = locked;
  }

  function node(tag, className, text = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    return element;
  }

  function card(number) {
    if (number === null) {
      const hidden = node('span', 'td-bj-card td-bj-back');
      hidden.setAttribute('role', 'img');
      hidden.setAttribute('aria-label', 'Face-down card');
      return hidden;
    }
    const suit = Math.floor(number / ranks.length);
    const rank = ranks[number % ranks.length];
    const element = node('span', 'td-bj-card');
    if (suit % 2) element.dataset.red = '';
    element.setAttribute('role', 'img');
    element.setAttribute('aria-label', rank + ' of ' + suitNames[suit]);
    const label = node('span', 'td-bj-rank', rank);
    const mark = node('span', 'td-bj-suit', suits[suit]);
    const corner = node('span', 'td-bj-corner', rank + suits[suit]);
    label.setAttribute('aria-hidden', 'true');
    mark.setAttribute('aria-hidden', 'true');
    corner.setAttribute('aria-hidden', 'true');
    element.append(label, mark, corner);
    return element;
  }

  function showBlackjack(round, presentation) {
    const dealer = find('[data-dealer-cards]');
    const hands = find('[data-player-hands]');
    const dealerTotal = find('[data-dealer-total]');
    dealerTotal.textContent = round ? round.dealerTotal : '';
    if (!round) {
      dealer.replaceChildren(card(null), card(null));
      const placeholder = node('div', 'td-bj-hand');
      const cards = node('div', 'td-bj-cards');
      cards.append(card(null), card(null));
      placeholder.append(node('h2', '', 'Your hand'), cards);
      hands.replaceChildren(placeholder);
      status.textContent = 'Set your stake and deal.';
      return;
    }
    const previous = presentation?.previous?.id === round.id ? presentation.previous : null;
    function drawCards(numbers, earlier = []) {
      return numbers.map((number, index) => {
        const tile = card(number);
        if (!presentation || (index < earlier.length && earlier[index] === number)) return tile;
        presentation.changed++;
        if (presentation.animate) {
          const flip = index < earlier.length && earlier[index] === null;
          const animated = flip ? node('span', 'td-bj-card td-bj-turn') : tile;
          if (flip) {
            const back = card(null);
            back.setAttribute('aria-hidden', 'true');
            animated.append(tile, back);
          }
          const delay = presentation.nextCardAt;
          const duration = flip ? 730 : 470;
          animated.dataset.motion = flip ? 'flip' : 'deal';
          animated.style.animationDelay = delay + 'ms';
          animated.style.animationDuration = duration + 'ms';
          presentation.nextCardAt += flip ? 410 : 155;
          presentation.duration = Math.max(presentation.duration, delay + duration);
          gameSound.card((delay + (flip ? 270 : 0)) / 1000);
          return animated;
        }
        return tile;
      });
    }
    hands.replaceChildren(...round.hands.map((hand, index) => {
      const element = node('section', 'td-bj-hand');
      const active = round.status === 'active' && index === round.turn;
      if (active) element.dataset.active = '';
      const title = round.hands.length > 1 ? 'Hand ' + (index + 1) : 'Your hand';
      const heading = node('h2', '', title);
      heading.append(node('span', 'td-bj-total', hand.total));
      const cards = node('div', 'td-bj-cards');
      cards.append(...drawCards(hand.cards, previous?.hands[index]?.cards));
      element.append(heading, cards);
      if (hand.outcome) {
        element.dataset.outcome = hand.outcome;
        element.append(node('p', 'td-bj-result', outcomes[hand.outcome] + ' · ' + money(hand.payoutCents)));
      } else element.append(node('p', 'td-bj-wager', 'Stake ' + money(hand.stakeCents)));
      return element;
    }));
    dealer.replaceChildren(...drawCards(round.dealer, previous?.dealer));
    if (round.status === 'active') status.textContent = round.hands.length > 1 ? 'Playing hand ' + (round.turn + 1) : 'Choose your move.';
    else if (presentation?.duration) {
      stage.dataset.dealing = '';
      dealerTotal.textContent = '';
      status.textContent = 'Revealing result…';
    } else showBlackjackResult(round);
  }

  function showBlackjackResult(round) {
    const staked = round.hands.reduce((total, hand) => total + hand.stakeCents, 0);
    const result = round.payoutCents > staked ? 'win' : round.payoutCents < staked ? 'loss' : 'push';
    const heading = round.hands.some(hand => hand.outcome === 'blackjack') ? 'Blackjack' : outcomes[result];
    find('[data-dealer-total]').textContent = round.dealerTotal;
    stage.dataset.result = result;
    status.textContent = heading + ' · ' + money(round.payoutCents) + ' payout';
    return result;
  }

  async function presentBlackjack(previous) {
    const round = current.round;
    const animate = !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const presentation = { previous, animate, changed: 0, duration: 0, nextCardAt: 0 };
    render(presentation);
    if (presentation.changed && !animate) gameSound.card(0);
    if (presentation.duration) await new Promise(resolve => setTimeout(resolve, presentation.duration));
    delete stage.dataset.dealing;
    if (round?.status !== 'finished') return;
    const result = showBlackjackResult(round);
    stage.dataset.revealed = '';
    if (result === 'push') gameSound.push();
    else gameSound.finish(result === 'win', false);
  }

  function updateLimboNumber(rolled, goal) {
    const label = rolled == null ? '—' : multiplier(rolled);
    rollNumber.textContent = label;
    if (label.length > 9) rollNumber.dataset.long = '';
    else delete rollNumber.dataset.long;
    const fraction = Number.isFinite(goal) && goal > 100 ? Math.min(1, Math.max(0, (rolled - 100) / (goal - 100))) : 0;
    rollProgress.style.transform = 'scaleX(' + fraction + ')';
  }

  function climbToResult(round) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return;
    const distance = Math.max(1, round.result / 100);
    const duration = turbo ? 140 : Math.min(940, 490 + Math.log(distance) * 73);
    const began = performance.now();
    let lastTick = began;
    let previous = 100;
    return new Promise(resolve => {
      function frame(now) {
        const time = Math.min(1, (now - began) / duration);
        const eased = 1 - (1 - time) ** 2.55;
        const rolled = time === 1 ? round.result : Math.min(round.result, Math.floor(100 * distance ** eased));
        updateLimboNumber(rolled, round.target);
        if (rolled !== previous && time < 1 && now - lastTick >= 58) {
          gameSound.tick(eased);
          lastTick = now;
        }
        previous = rolled;
        if (time < 1) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
  }

  function render(presentation) {
    const round = current?.round;
    delete stage.dataset.result;
    demoBalanceRow.hidden = mode !== 'demo';
    demoBalance.textContent = mode === 'demo' && current ? money(current.balanceCents) : '—';
    if (isLimbo) {
      const goal = round?.target ?? targetCents();
      updateLimboNumber(round?.result ?? null, goal);
      find('[data-limbo-target]').textContent = 'Target ' + multiplier(goal);
      status.textContent = round ? multiplier(round.result) + (round.won ? ' · Won ' + money(round.payoutCents) : ' · Target missed') : 'Set a target and roll.';
      if (round) stage.dataset.result = round.won ? 'win' : 'loss';
    } else {
      for (const { outcome, node, text } of blackjackPayoutLabels) {
        if (node) node.textContent = round?.status === 'active' && round.payouts
          ? multiplier(round.payouts[outcome])
          : text;
      }
      showBlackjack(round, presentation);
      const history = current?.history ?? [];
      find('[data-house-history]').replaceChildren(...(history.length ? history.slice(0, 10).map(record => {
        const change = record.payoutCents - record.stakeCents;
        const item = node('li', 'td-house-record', change > 0 ? 'Win' : change < 0 ? 'Loss' : 'Push');
        item.dataset.result = change > 0 ? 'win' : change < 0 ? 'loss' : 'push';
        item.append(node('span', 'td-house-net', (change >= 0 ? '+' : '−') + money(Math.abs(change))));
        return item;
      }) : [node('li', 'td-house-empty', 'No rounds yet.')]));
    }
    controls();
  }

  async function load() {
    busy = true;
    payoutPopup.close();
    error.textContent = '';
    delete stage.dataset.revealed;
    render();
    try { current = await request(); }
    catch (err) { error.textContent = err.message; }
    finally {
      busy = false;
      render();
    }
  }

  async function play(values) {
    if (busy || !current) return false;
    const signature = JSON.stringify(values);
    if (retry?.signature !== signature) retry = { signature, id: crypto.randomUUID() };
    busy = true;
    if (!autoRun) payoutPopup.close();
    error.textContent = '';
    controls();
    gameSound.unlock();
    delete stage.dataset.revealed;
    const previous = current.round;
    if (isLimbo) {
      delete stage.dataset.result;
      if (turbo) stage.dataset.turbo = '';
      else delete stage.dataset.turbo;
      stage.dataset.rolling = '';
      status.textContent = 'Rolling toward ' + multiplier(values.target);
      find('[data-limbo-target]').textContent = 'Target ' + multiplier(values.target);
      updateLimboNumber(100, values.target);
    }
    try {
      current = await request(new URLSearchParams({ ...values, id: retry.id }));
      retry = undefined;
      if (isLimbo && current.round) {
        gameSound.tick(0);
        await climbToResult(current.round);
        delete stage.dataset.rolling;
        stage.dataset.revealed = '';
        gameSound.finish(current.round.won, turbo);
      }
      if (mode === 'balance') {
        window.dispatchEvent(new CustomEvent('td:game-balance', { detail: current.cashBalanceCents }));
      }
      if (isLimbo || current.replayed) render();
      else await presentBlackjack(previous);
      const round = current.round;
      if (isLimbo && round?.won) {
        payoutPopup.show({ amount: money(round.payoutCents), multiplier: multiplier(round.target),
          demo: mode === 'demo', compact: Boolean(autoRun) });
      } else if (isLimbo && autoRun) payoutPopup.close();
      else if (!isLimbo && round?.status === 'finished' &&
          (round.id !== previous?.id || round.revision !== previous?.revision)) {
        const totalStake = round.hands.reduce((total, hand) => total + hand.stakeCents, 0);
        if (round.payoutCents > totalStake) {
          payoutPopup.show({ label: round.hands.some(hand => hand.outcome === 'blackjack') ? 'Blackjack' : 'Win',
            amount: money(round.payoutCents), multiplier: (round.payoutCents / totalStake).toFixed(2) + '×', demo: mode === 'demo' });
        }
      }
      return true;
    } catch (err) {
      error.textContent = err.message;
      if (err.status >= 400 && err.status < 500) retry = undefined;
      if (err.status === 409) {
        try { current = await request(); } catch {}
      }
      render();
      return false;
    } finally {
      if (isLimbo) {
        delete stage.dataset.rolling;
      }
      busy = false;
      controls();
    }
  }

  function stopAuto() {
    if (!autoRun || autoRun.stopped) return;
    autoRun.stopped = true;
    autoStatus.textContent = 'Stopping after the current bet.';
    controls();
  }

  async function runAuto(values) {
    const requested = Number(count.value);
    if (document.hidden || !Number.isSafeInteger(requested) || requested < 0) return;
    const total = requested || Infinity;
    const tally = completed => requested ? completed + ' of ' + requested : String(completed);
    const canContinue = completed => !autoRun.stopped && !document.hidden && completed < total && current.balanceCents >= values.stake;
    payoutPopup.close();
    autoRun = { stopped: false };
    let completed = 0;
    try {
      while (canContinue(completed)) {
        autoStatus.textContent = 'Bet ' + tally(completed + 1);
        if (!await play(values)) break;
        completed++;
        if (canContinue(completed)) {
          await new Promise(resolve => setTimeout(resolve, turbo ? 185 : 420));
        }
      }
      const reason = completed === total ? 'Auto Bet complete.' : 'Auto Bet stopped.';
      autoStatus.textContent = reason + ' ' + tally(completed) + (completed === 1 && !requested ? ' bet completed.' : ' bets completed.');
      if (completed < total && !autoRun.stopped && !document.hidden && !error.textContent && current.balanceCents < values.stake) {
        error.textContent = 'Balance is too low for the next bet.';
      }
    } finally {
      autoRun = undefined;
      controls();
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || autoRun || !current || !form.checkValidity()) return;
    const values = { action: isLimbo ? 'roll' : 'deal', stake: toCents(stake.value) };
    if (isLimbo) {
      values.target = targetCents();
      if (!Number.isSafeInteger(values.target) || values.target < odds.minimum) {
        error.textContent = 'Enter a target of at least 1.01× with up to two decimal places.';
        return;
      }
      if (!Number.isSafeInteger(odds.payout(values.stake, values.target))) {
        error.textContent = 'Reduce the stake to keep the payout within the wallet limit.';
        return;
      }
    }
    if (auto) void runAuto(values);
    else void play(values);
  });
  form.addEventListener('input', () => {
    quote();
    controls();
    if (isLimbo && !current?.round && target.value && target.validity.valid) {
      const goal = targetCents();
      find('[data-limbo-target]').textContent = Number.isSafeInteger(goal) ? 'Target ' + multiplier(goal) : 'Target —';
    }
  });
  for (const button of stakeFactors) button.addEventListener('click', () => {
    const cents = Math.min(toCents(stake.max), Math.max(1, Math.floor(toCents(stake.value) * Number(button.dataset.stakeFactor))));
    stake.value = (cents / 100).toFixed(2);
    quote();
    controls();
  });
  demoToggle.addEventListener('click', () => {
    if (!signedIn || busy || autoRun) return;
    if (demoOnly) return;
    mode = mode === 'demo' ? 'balance' : 'demo';
    if (mode === 'demo') session(true);
    current = retry = undefined;
    void load();
  });
  for (const button of actionButtons) button.addEventListener('click', () => {
    const round = current?.round;
    if (round?.status === 'active') void play({ action: button.dataset.bjAction, roundId: round.id, revision: round.revision });
  });
  resetDemo.addEventListener('click', () => {
    if (busy || autoRun || mode !== 'demo') return;
    session(true);
    current = retry = undefined;
    void load();
  });

  quote();
  void load();
})();
