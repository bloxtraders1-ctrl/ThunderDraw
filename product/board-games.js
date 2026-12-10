'use strict';

(() => {
  const page = document.querySelector('[data-board-game]');
  if (!page) return;
  const odds = window.tdBoardOdds;
  const game = page.dataset.boardGame;
  const isMines = game === 'mines';
  const isKeno = game === 'keno';
  const isTowers = game === 'towers';
  const signedIn = page.dataset.signedIn === 'true';
  const find = selector => page.querySelector(selector);
  const form = find('[data-house-bet]');
  const stake = form.elements.stake;
  const setting = form.elements.setting;
  const grid = find('[data-board-grid]');
  const drawTray = isKeno ? find('[data-keno-draw]') : null;
  const start = find('[data-board-start]');
  const cash = find('[data-board-cash]');
  const random = find('[data-board-random]');
  const clear = find('[data-board-clear]');
  const retry = find('[data-board-retry]');
  const reset = find('[data-reset-demo]');
  const autoControls = find('[data-board-auto-controls]');
  const autoCount = find('[data-board-auto-count]');
  const autoStart = find('[data-board-auto-start]');
  const autoStop = find('[data-board-auto-stop]');
  const autoStatus = find('[data-board-auto-status]');
  const toggle = find('[data-house-demo]');
  const demoBalanceRow = find('[data-demo-balance-row]');
  const demoBalance = find('[data-house-balance]');
  const error = find('[data-house-error]');
  const stage = find('.td-board-stage');
  const towerProgress = isTowers ? find('[data-tower-progress]') : null;
  const towerProgressLabel = isTowers ? find('[data-tower-progress-label]') : null;
  const towerOdds = isTowers ? find('[data-tower-odds]') : null;
  const payoutPopup = window.tdPayoutPopup(stage);
  const status = find('[data-board-status]');
  const defaultStatus = status.textContent;
  const defaultStart = start.textContent;
  const sound = window.tdHouseSound(find('[data-' + game + '-sound]'), page.querySelector('h1').textContent);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const money = cents => moneyFormat.format(cents / 100);
  const multiplierFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  const times = value => multiplierFormat.format(value / odds.scale) + '×';
  const cents = () => Math.round(Number(stake.value) * 100);
  const factors = [...page.querySelectorAll('[data-stake-factor]')];
  const picks = new Set();
  const sessionKey = 'td-demo-' + game;

  let demoSession;
  const demoOnly = Boolean(document.documentElement?.hasAttribute?.('data-td-demo-only'));
  let mode = signedIn && !demoOnly ? 'balance' : 'demo';
  let state;
  let busy = false;
  let pending;
  let towerWidth;
  let shownDraw = [];
  let drawing = false;
  let tableKey = '';
  let autoRunning = false;
  let autoStopped = false;

  function session(renew = false) {
    if (!renew && demoSession) return demoSession;
    try { if (!renew) demoSession = sessionStorage.getItem(sessionKey); } catch {}
    if (renew || !demoSession) demoSession = crypto.randomUUID();
    try { sessionStorage.setItem(sessionKey, demoSession); } catch {}
    return demoSession;
  }

  async function request(command) {
    if (autoRunning && mode !== 'demo') throw new Error('Automatic rounds are demo only.');
    const query = new URLSearchParams({ mode });
    if (mode === 'demo') query.set('session', session());
    const response = await (window.tdFairness?.request || fetch)('/api/' + game + '?' + query, command
      ? { method: 'POST', body: new URLSearchParams(command) } : {});
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.message || 'The game request failed.'), { status: response.status });
    return result;
  }

  function element(tag, className, content = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = content;
    return node;
  }

  function activeRound() {
    return state?.round?.status === 'active' ? state.round : null;
  }

  function towerTiles(width) {
    if (towerWidth === width) return;
    towerWidth = width;
    grid.replaceChildren(...Array.from({ length: odds.towers.floors }, (_, index) => {
      const floor = odds.towers.floors - 1 - index;
      const row = element('div', 'td-tower-floor');
      row.dataset.floor = floor;
      row.style.setProperty('--tower-floor', floor);
      const doors = element('div', 'td-tower-doors');
      doors.style.setProperty('--doors', width);
      for (let column = 0; column < width; column++) {
        const tile = element('button', 'td-board-tile');
        tile.type = 'button';
        tile.dataset.tile = column;
        tile.append(element('span', 'td-tower-door-symbol'));
        tile.firstChild.setAttribute('aria-hidden', 'true');
        doors.append(tile);
      }
      row.append(doors);
      return row;
    }));
  }

  function floorsCleared(round) {
    return round ? round.picks.length - Number(round.result === 'loss') : 0;
  }

  function renderTiles() {
    const round = state?.round;
    const active = activeRound();
    const locked = busy || Boolean(pending) || autoRunning;
    const difficulty = round?.difficulty ?? setting.value;
    const towerQuotes = [];
    const towerStake = isTowers ? (round?.stakeCents ?? (stake.validity.valid ? cents() : 0)) : 0;
    const quoteType = towerStake > 0 ? ' payout if cleared' : ' multiplier';
    if (isTowers) {
      towerTiles(odds.towers.difficulties[difficulty].doors);
      const cleared = floorsCleared(round);
      const oddsVersion = round ? (round.oddsVersion ?? 1) : odds.version;
      for (const row of grid.children) {
        const floor = Number(row.dataset.floor);
        const current = Boolean(active && floor === cleared);
        row.toggleAttribute('data-current', current);
        row.toggleAttribute('data-cleared', floor < cleared);
        row.toggleAttribute('data-failed', round?.result === 'loss' && floor === cleared);
        if (current) row.setAttribute('aria-current', 'step');
        else row.removeAttribute('aria-current');
        const multiplier = odds.towersMultiplier(difficulty, floor + 1, oddsVersion);
        towerQuotes[floor] = towerStake > 0 ? money(odds.payout(towerStake, multiplier)) : times(multiplier);
      }
    }
    for (const tile of grid.querySelectorAll('[data-tile]')) {
      const index = Number(tile.dataset.tile);
      if (isKeno) {
        const picked = picks.has(index + 1);
        const drawn = shownDraw.includes(index + 1);
        tile.setAttribute('aria-pressed', String(picked));
        tile.dataset.tileState = drawn ? (picked ? 'match' : 'drawn') : picked ? 'picked' : 'covered';
        tile.disabled = locked;
        tile.setAttribute('aria-label', String(index + 1) + (drawn ? (picked ? ', matched' : ', drawn') : ''));
        continue;
      }
      const floor = isTowers ? Number(tile.closest('[data-floor]').dataset.floor) : 0;
      const picked = isMines ? round?.picks.includes(index) : round?.picks[floor] === index;
      const boardOver = round?.status === 'finished';
      const hazard = boardOver && (isMines ? round.hazards.includes(index) : !round.safeDoors[floor].includes(index));
      const value = picked ? (hazard ? 'trap' : 'safe') : boardOver ? (hazard ? 'hidden-trap' : 'unpicked') : 'covered';
      tile.dataset.tileState = value;
      tile.disabled = locked || !active || picked || (isTowers && floor !== active.picks.length);
      const label = isMines ? 'Tile ' + (index + 1) : 'Floor ' + (floor + 1) + ', door ' + (index + 1);
      const clue = isMines ? (hazard ? 'mine' : 'safe') : (hazard ? 'bomb' : 'gem');
      if (isTowers) {
        tile.firstChild.textContent = value === 'covered' ? towerQuotes[floor] : '';
      }
      const detail = picked || boardOver ? ', ' + clue : isTowers ? ', ' + towerQuotes[floor] + quoteType : '';
      tile.setAttribute('aria-label', label + detail);
    }
  }

  function renderDrawTray() {
    for (const [index, chip] of Array.from(drawTray.children).entries()) {
      const number = shownDraw[index];
      chip.textContent = number ?? '';
      chip.dataset.drawState = number === undefined ? 'empty' : picks.has(number) ? 'match' : 'drawn';
      chip.setAttribute('aria-hidden', String(number === undefined));
      if (number !== undefined) chip.setAttribute('aria-label', number + (picks.has(number) ? ', matched' : ''));
    }
  }

  function renderPaytable() {
    if (!isKeno) return;
    const table = find('[data-board-paytable]');
    const key = setting.value + ':' + picks.size;
    table.hidden = !picks.size;
    if (!picks.size) {
      tableKey = '';
      table.replaceChildren();
      return;
    }
    if (tableKey !== key) {
      tableKey = key;
      const cells = odds.kenoTable(setting.value, picks.size).map(row => {
        const cell = element('div', 'td-keno-pay');
        cell.dataset.hits = row.hits;
        cell.append(element('span', '', row.hits + (row.hits === 1 ? ' hit' : ' hits')));
        cell.append(element('strong', '', row.multiplier ? times(row.multiplier) : '—'));
        const percent = row.chance * 100;
        cell.title = 'Chance ' + (percent >= .01 ? percent.toFixed(2) : percent.toPrecision(2)) + '%';
        return cell;
      });
      table.replaceChildren(...cells);
    }
    for (const cell of table.children) {
      cell.toggleAttribute('data-result-hits', !drawing && shownDraw.length === odds.keno.drawCount &&
        state?.round?.hits === Number(cell.dataset.hits));
    }
  }

  function render() {
    const round = state?.round;
    const active = activeRound();
    const locked = busy || Boolean(pending) || autoRunning;
    const amount = cents();
    demoBalanceRow.hidden = mode !== 'demo';
    demoBalance.textContent = mode === 'demo' && state ? money(state.balanceCents) : '—';
    stake.disabled = Boolean(active || locked);
    setting.disabled = stake.disabled;
    for (const factor of factors) factor.disabled = stake.disabled;
    toggle.setAttribute('aria-checked', String(mode === 'demo'));
    toggle.disabled = demoOnly || !signedIn || locked;
    start.hidden = Boolean(active || pending);
    start.disabled = locked || !state || !stake.value || !stake.validity.valid || amount > state.balanceCents || (isKeno && !picks.size);
    start.textContent = round?.status === 'finished' && !isKeno ? (isMines ? 'New round' : 'New climb') : defaultStart;
    retry.hidden = !pending;
    retry.disabled = busy || autoRunning;
    if (autoControls) {
      autoControls.hidden = mode !== 'demo';
      autoCount.disabled = locked || Boolean(active);
      autoStart.hidden = autoRunning;
      autoStart.disabled = start.disabled || Boolean(active) || !autoCount.validity?.valid;
      autoStop.hidden = !autoRunning;
      autoStop.disabled = autoStopped;
    }
    reset.hidden = mode !== 'demo' || !state || Boolean(active) || state.balanceCents >= Math.round(Number(stake.min) * 100);
    reset.disabled = locked;
    if (isKeno) {
      random.disabled = locked;
      clear.disabled = locked || !picks.size;
      find('[data-board-meta]').textContent = drawing ? shownDraw.length + ' / ' + odds.keno.drawCount + ' drawn'
        : shownDraw.length ? shownDraw.filter(number => picks.has(number)).length + ' / ' + picks.size + ' matched'
          : picks.size + ' / ' + odds.keno.maxPicks + ' picked';
      renderDrawTray();
    } else {
      const next = active?.nextMultiplier ?? (isMines
        ? odds.minesMultiplier(Number(setting.value), 1) : odds.towersMultiplier(setting.value, 1));
      find('[data-board-next]').textContent = times(next);
      find('[data-board-cash-value]').textContent = active?.picks.length ? money(active.payoutCents) : '—';
      cash.hidden = !active || Boolean(pending);
      cash.disabled = locked || !active?.picks.length;
      cash.textContent = active?.picks.length ? 'Cash out ' + money(active.payoutCents) : 'Cash out';
      random.hidden = !active || Boolean(pending);
      random.disabled = locked || !active;
      if (isMines) {
        const safeLeft = odds.mines.size - Number(setting.value) - (active?.picks.length || 0);
        find('[data-board-meta]').textContent = active
          ? safeLeft + (safeLeft === 1 ? ' diamond left' : ' diamonds left')
          : setting.value + (setting.value === '1' ? ' mine' : ' mines');
      } else {
        const { safe, doors } = odds.towers.difficulties[round?.difficulty ?? setting.value];
        const cleared = floorsCleared(round);
        const total = odds.towers.floors;
        find('[data-board-meta]').textContent = active ? 'Floor ' + (cleared + 1) + ' of ' + total
          : round?.result === 'loss' ? 'Bomb hit' : round?.result === 'win'
            ? cleared === total ? 'Summit reached' : 'Cashed out' : 'Ready to climb';
        towerOdds.textContent = safe + ' of ' + doors + ' doors safe';
        towerProgress.value = cleared;
        towerProgressLabel.textContent = cleared + ' / ' + total + ' cleared';
      }
    }
    renderTiles();
    renderPaytable();
  }

  function showStatus(round) {
    delete stage.dataset.result;
    if (!round) status.textContent = defaultStatus;
    else if (round.status === 'active') status.textContent = isMines ? 'Choose a tile.' : 'Choose a door on floor ' + (round.picks.length + 1) + '.';
    else {
      stage.dataset.result = round.result;
      if (isKeno) status.textContent = round.hits + (round.hits === 1 ? ' match' : ' matches') + ' · ' +
        (round.payoutCents ? times(round.multiplier) + ' · Payout ' + money(round.payoutCents) : 'No payout');
      else if (round.result === 'loss') status.textContent = isMines ? 'Mine hit · Round over' : 'Bomb hit · Climb over';
      else {
        const cleared = isMines ? round.picks.length === odds.mines.size - round.mines : round.picks.length === odds.towers.floors;
        const label = cleared ? (isMines ? 'Board cleared' : 'Top floor cleared') : 'Cashed out';
        status.textContent = label + ' · ' + money(round.payoutCents) + ' · ' + times(round.multiplier);
      }
    }
  }

  function restoreTerms(round) {
    if (!round) return;
    if (isKeno) {
      setting.value = round.risk;
      round.picks.forEach(value => picks.add(value));
      shownDraw = round.drawn;
    } else setting.value = isMines ? String(round.mines) : round.difficulty;
    stake.value = (round.stakeCents / 100).toFixed(2);
  }

  async function load() {
    busy = true;
    payoutPopup.close();
    error.textContent = '';
    picks.clear();
    shownDraw = [];
    resetBoardEffects();
    showStatus(null);
    render();
    try {
      state = await request();
      restoreTerms(state.round);
      showStatus(state.round);
    } catch (reason) { error.textContent = reason.message; }
    finally {
      busy = false;
      render();
    }
  }

  function highlight(tile) {
    if (!tile || motion.matches || document.hidden) return;
    tile.removeAttribute('data-new');
    void tile.offsetWidth;
    tile.setAttribute('data-new', '');
  }

  function resetBoardEffects() {
    if (isMines) stage.removeAttribute('data-mine-settlement');
    if (isTowers) stage.removeAttribute('data-tower-finish');
    if (isMines || isTowers) {
      for (const tile of grid.querySelectorAll('[data-new]')) tile.removeAttribute('data-new');
    }
  }

  function revealMineBoard(round) {
    if (motion.matches || document.hidden) return;
    const lastPick = round.picks.at(-1);
    const columns = Math.sqrt(odds.mines.size);
    const row = Math.floor(lastPick / columns);
    const column = lastPick % columns;
    for (const tile of grid.querySelectorAll('[data-tile]')) {
      const index = Number(tile.dataset.tile);
      const distance = Math.abs(Math.floor(index / columns) - row) + Math.abs(index % columns - column);
      tile.style.setProperty('--mine-delay', (95 + distance * 42) + 'ms');
    }
    stage.setAttribute('data-mine-settlement', round.result);
  }

  async function presentDraw(round) {
    shownDraw = [];
    drawing = true;
    stage.setAttribute('data-drawing', '');
    render();
    const numbers = round.drawn;
    for (const [index, number] of numbers.entries()) {
      if (motion.matches || document.hidden) {
        shownDraw = numbers.slice();
        break;
      }
      shownDraw.push(number);
      renderTiles();
      renderDrawTray();
      find('[data-board-meta]').textContent = shownDraw.length + ' / ' + numbers.length + ' drawn';
      highlight(grid.querySelector('[data-tile="' + (number - 1) + '"]'));
      sound.kenoDraw(picks.has(number), index);
      await new Promise(resolve => setTimeout(resolve, index < 2 || index === numbers.length - 1 ? 155 : 105));
    }
    drawing = false;
    stage.removeAttribute('data-drawing');
  }

  async function play(fields, keyboard = false) {
    if (busy || !state) return false;
    if (!pending) pending = { ...fields, id: crypto.randomUUID() };
    const command = pending;
    const previous = state.round;
    const previousStep = previous?.picks.length ?? 0;
    const reveal = command.action === 'reveal';
    const row = isTowers ? grid.querySelector('[data-floor="' + previousStep + '"]') : grid;
    const door = reveal ? row?.querySelector('[data-tile="' + command.tile + '"]') : null;
    const pendingAttribute = isTowers ? 'data-tower-pending' : 'data-mine-pending';
    door?.setAttribute(pendingAttribute, '');
    if (command.action === 'start') resetBoardEffects();
    busy = true;
    payoutPopup.close();
    const audioReady = sound.unlock();
    if (isTowers && reveal) void Promise.resolve(audioReady).then(() => sound.tower('door'));
    if (isMines && reveal) void Promise.resolve(audioReady).then(() => sound.mine('tap'));
    error.textContent = '';
    if (isKeno) {
      shownDraw = [];
      status.textContent = 'Drawing numbers…';
    }
    render();
    try {
      const next = await request(command);
      pending = undefined;
      const round = next.round;
      const newRound = round && (round.id !== previous?.id || round.revision !== previous.revision);
      if (isTowers && reveal && newRound && !motion.matches && !document.hidden) {
        await new Promise(resolve => setTimeout(resolve, 125));
      }
      door?.removeAttribute(pendingAttribute);
      state = next;
      if (mode === 'balance') window.dispatchEvent(new CustomEvent('td:game-balance', { detail: state.cashBalanceCents }));
      if (isKeno && newRound) await presentDraw(round);
      render();
      if (newRound && reveal) highlight(door);
      showStatus(round);
      if (newRound && round.status === 'finished') {
        if (isMines) revealMineBoard(round);
        if (isTowers) {
          const outcome = round.result === 'loss' ? 'trap' : command.action === 'cashout' ? 'cashout' : 'summit';
          stage.setAttribute('data-tower-finish', outcome);
          sound.tower(outcome);
        } else if (isMines) {
          const outcome = round.result === 'loss' ? 'hit' : command.action === 'cashout' ? 'cashout' : 'cleared';
          sound.mine(outcome);
        } else if (round.result === 'push') sound.push();
        else sound.finish(round.result === 'win', false);
        if (round.payoutCents > 0 && round.result !== 'push') {
          const label = command.action === 'cashout' ? 'Cashed out'
            : isMines && round.result === 'win' ? 'Board cleared' : round.result === 'win' ? 'Win' : 'Payout';
          payoutPopup.show({ label, amount: money(round.payoutCents), multiplier: times(round.multiplier), demo: mode === 'demo',
            delay: !motion.matches && !document.hidden ? (isMines ? 640 : isTowers ? 380 : 0) : 0 });
        }
      } else if (newRound) {
        if (isTowers) sound.tower(reveal ? 'safe' : 'start', round.picks.length);
        else if (isMines && reveal) sound.mine('diamond', round.picks.length);
        else sound.tick(reveal ? Math.min(.95, round.picks.length / 8) : .12);
      }
      return true;
    } catch (reason) {
      if (reason.status >= 400 && reason.status < 500) pending = undefined;
      if (reason.status === 409) {
        try {
          state = await request();
          picks.clear();
          shownDraw = [];
          restoreTerms(state.round);
        } catch {}
      }
      if (isKeno) shownDraw = state.round?.drawn ?? [];
      showStatus(state.round);
      error.textContent = pending ? 'Connection interrupted. Retry the last action to recover its result.' : reason.message;
      return false;
    } finally {
      door?.removeAttribute(pendingAttribute);
      busy = false;
      render();
      if (keyboard) (pending ? retry : grid.querySelector('button:not(:disabled)') || start)?.focus();
    }
  }

  function clearResult() {
    if (state?.round?.status === 'finished') state = { ...state, round: null };
    shownDraw = [];
    payoutPopup.close();
    resetBoardEffects();
    showStatus(null);
  }

  function stopAuto() {
    if (!autoRunning) return;
    autoStopped = true;
    autoStatus.textContent = 'Stopping after the current action…';
    render();
  }

  // A bounded, local demo run. It cannot select the cash wallet, restart itself,
  // or continue while hidden. Stop leaves any active demo round to manual play.
  async function runAuto() {
    if (mode !== 'demo' || autoRunning || busy || pending || !state || activeRound() ||
        start.disabled || document.hidden || !autoCount.validity?.valid) return;
    const total = Number(autoCount.value);
    if (!Number.isInteger(total) || total < 1 || total > 10) return;
    const amount = cents();
    const terms = isMines ? { mines: setting.value } : isTowers ? { difficulty: setting.value }
      : { picks: [...picks].join(','), risk: setting.value };
    autoRunning = true;
    autoStopped = false;
    let completed = 0;
    let reason = '';
    const allowed = () => !autoStopped && !document.hidden && mode === 'demo';
    render();
    try {
      while (completed < total && allowed()) {
        if (pending || activeRound() || !state || amount > state.balanceCents) { reason = 'Demo balance too low or unfinished round.'; break; }
        autoStatus.textContent = 'Demo round ' + (completed + 1) + ' of ' + total;
        if (!await play({ action: 'start', stake: amount, ...terms })) { reason = 'Demo action failed.'; break; }
        if (!isKeno && allowed() && activeRound()) {
          const round = activeRound();
          const count = isMines ? odds.mines.size : odds.towers.difficulties[round.difficulty].doors;
          const tile = Math.floor(Math.random() * count);
          if (!await play({ action: 'reveal', tile, roundId: round.id, revision: round.revision })) { reason = 'Demo reveal failed.'; break; }
          if (allowed() && activeRound()?.picks.length) {
            const current = activeRound();
            if (!await play({ action: 'cashout', roundId: current.id, revision: current.revision })) { reason = 'Demo cash out failed.'; break; }
          }
        }
        if (activeRound()) break;
        completed++;
        if (completed < total && allowed()) await new Promise(resolve => setTimeout(resolve, 1000));
      }
    } catch (error) { reason = 'Demo run interrupted.'; }
    finally {
      autoRunning = false;
      autoStopped = false;
      autoStatus.textContent = completed + ' of ' + total + ' demo rounds completed.' + (reason ? ' ' + reason : '') +
        (activeRound() ? ' Finish the active demo round manually.' : '');
      render();
    }
  }
  autoCount?.addEventListener('input', render);
  autoStart?.addEventListener('click', () => void runAuto());
  autoStop?.addEventListener('click', stopAuto);
  document.addEventListener?.('visibilitychange', () => { if (document.hidden) stopAuto(); });
  window.addEventListener('pagehide', stopAuto);

  form.addEventListener('submit', event => {
    event.preventDefault();
    if (autoRunning || busy || pending || !state || activeRound() || !form.checkValidity() || start.disabled) return;
    const terms = isMines ? { mines: setting.value } : isTowers ? { difficulty: setting.value }
      : { picks: [...picks].join(','), risk: setting.value };
    void play({ action: 'start', stake: cents(), ...terms }, event.submitter?.matches(':focus-visible'));
  });
  form.addEventListener('input', event => {
    if (event.target === setting || (isTowers && event.target === stake && state?.round?.status === 'finished')) {
      clearResult();
    }
    render();
  });
  for (const factor of factors) factor.addEventListener('click', () => {
    const value = Math.max(1, Math.min(Math.round(Number(stake.max) * 100), Math.floor(cents() * Number(factor.dataset.stakeFactor))));
    stake.value = (value / 100).toFixed(2);
    if (isTowers && state?.round?.status === 'finished') clearResult();
    render();
  });
  function revealTile(tile, keyboard) {
    const round = activeRound();
    if (round && tile && !tile.disabled && !busy && !pending) {
      void play({ action: 'reveal', tile: tile.dataset.tile, roundId: round.id, revision: round.revision }, keyboard);
    }
  }

  grid.addEventListener('click', event => {
    const tile = event.target.closest('[data-tile]');
    if (autoRunning || !tile || tile.disabled || busy || pending || !state) return;
    if (!isKeno) {
      revealTile(tile, event.detail === 0);
      return;
    }
    const number = Number(tile.dataset.tile) + 1;
    const picked = !picks.has(number);
    if (!picked) picks.delete(number);
    else if (picks.size < odds.keno.maxPicks) picks.add(number);
    else return;
    clearResult();
    sound.kenoSelect(picked);
    status.textContent = picks.size ? 'Ready to draw.' : defaultStatus;
    render();
    highlight(tile);
  });
  cash?.addEventListener('click', event => {
    const round = activeRound();
    if (!autoRunning && round?.picks.length && !pending) void play({ action: 'cashout', roundId: round.id, revision: round.revision }, event.detail === 0);
  });
  retry.addEventListener('click', event => { if (!autoRunning && pending) void play(pending, event.detail === 0); });
  random?.addEventListener('click', event => {
    if (autoRunning || busy || pending) return;
    if (!isKeno) {
      const round = activeRound();
      if (!round) return;
      const row = isTowers ? grid.querySelector('[data-floor="' + round.picks.length + '"]') : grid;
      if (!row) return;
      const tiles = row.querySelectorAll('button:not(:disabled)');
      revealTile(tiles[Math.floor(Math.random() * tiles.length)], event.detail === 0);
    } else {
      const count = picks.size || 5;
      const pool = Array.from({ length: odds.keno.size }, (_, index) => index + 1);
      picks.clear();
      while (picks.size < count) picks.add(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
      clearResult();
      sound.kenoSelect(true);
      status.textContent = 'Ready to draw.';
      render();
    }
  });
  clear?.addEventListener('click', () => {
    picks.clear();
    clearResult();
    sound.kenoSelect(false);
    render();
  });
  toggle.addEventListener('click', () => {
    if (autoRunning || !signedIn || busy || pending) return;
    if (demoOnly) return;
    mode = mode === 'demo' ? 'balance' : 'demo';
    if (mode === 'demo') session(true);
    state = undefined;
    void load();
  });
  reset.addEventListener('click', () => {
    if (autoRunning || mode !== 'demo' || busy || pending || activeRound()) return;
    session(true);
    state = undefined;
    void load();
  });
  window.addEventListener('td:wallet-balance', async () => {
    if (mode !== 'balance' || busy || pending || !state) return;
    const before = state;
    try {
      const current = await request();
      if (mode !== 'balance' || busy || pending || state !== before) return;
      const previousRound = state.round;
      state = current;
      if (current.round?.id !== previousRound?.id || current.round?.revision !== previousRound?.revision) {
        resetBoardEffects();
        picks.clear();
        shownDraw = [];
        restoreTerms(current.round);
        showStatus(current.round);
      }
      render();
    } catch {}
  });
  void load();
})();
