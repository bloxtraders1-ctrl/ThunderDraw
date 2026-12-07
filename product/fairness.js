'use strict';

(() => {
  const encoder = new TextEncoder();
  const seedPattern = /^[A-Za-z0-9_.:-]{1,100}$/;
  const precision = 2 ** 48;
  const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const fromHex = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
  const money = cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
  const percent = fraction => new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 6 }).format(fraction);
  const path = location.pathname.replace(/\/$/, '');
  const packId = /^\/en\/mystery-boxes\/(\d+)(?:\/open)?$/.exec(path)?.[1];
  const battleId = /^\/en\/case-battles\/([a-f\d-]{36})$/.exec(path)?.[1];
  const reward = new URLSearchParams(location.search).get('reward');
  const names = {
    limbo: 'Limbo', blackjack: 'Blackjack', mines: 'Mines', towers: 'Towers', keno: 'Keno', coinflip: 'Coinflip',
    upgrader: 'Item Upgrader', packs: 'Mystery Boxes', rewards: 'Free packs', battle: 'Case Battles'
  };
  const descriptions = {
    limbo: 'A uniform 64-bit draw determines the result multiplier. The win probability comes from your selected target.',
    blackjack: 'A 52-card deck is shuffled before the deal. The remaining shoe and dealer hole card stay private while the hand is active.',
    mines: 'The mine positions are drawn without replacement before the first reveal. Each safe selection changes the remaining safe-tile odds.',
    towers: 'Safe doors are drawn independently for each floor before you open a door. The difficulty sets the number of safe doors per floor.',
    keno: 'Ten numbers are drawn without replacement. Your risk setting, the number of picks, and matches determine the payout.',
    coinflip: 'A winning ticket selects the side you chose. The roll range and payout are set by the current flip level.',
    upgrader: 'Your stake and target item value set the winning ticket count. The upgrade wins if the drawn ticket is below that count.',
    packs: 'Every item occupies a set number of tickets. One uniform ticket selects the item in its range.',
    rewards: 'Each opening assigns 90% of tickets to the lowest-value tier. Items at the same lowest value share that tier.',
    battle: 'Every seat opens each selected pack using its paid drop weights. Scoring and payout follow the room mode. Jackpot uses an additional weighted draw.'
  };
  const page = path.split('/')[2];
  const game = page === 'mystery-boxes' ? reward === null ? 'packs' : 'rewards'
    : page === 'case-battles' ? 'battle' : page === 'raffles' ? 'rewards'
      : page === 'streamer' ? 'packs' : page === 'item-upgrader' ? 'upgrader' : page;
  if (!names[game]) return;

  let latest;
  let outcome;
  let room;
  let armed;
  let verdict;
  let renderedPack = '';
  const requested = new Map();
  let commitments = new Map();
  try { commitments = new Map(JSON.parse(sessionStorage.getItem('td-fair-commitments') || '[]')); } catch {}
  let modal;

  function rememberCommitment(id, hash) {
    if (commitments.has(id)) return;
    commitments.set(id, hash);
    if (commitments.size > 100) commitments.delete(commitments.keys().next().value);
    try { sessionStorage.setItem('td-fair-commitments', JSON.stringify([...commitments])); } catch {}
  }

  async function prepare(kind) {
    const response = await fetch('/api/fairness/commit?game=' + encodeURIComponent(kind), { method: 'POST' });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || 'Could not prepare a fairness commitment.');
    rememberCommitment(body.id, body.commitment);
    return body;
  }

  function plan(url, method, body) {
    const house = /^\/api\/(limbo|blackjack|mines|keno|towers)$/.exec(url.pathname)?.[1];
    const action = body?.get?.('action');
    if (method !== 'POST') return null;
    if (house && ['roll', 'deal', 'start'].includes(action)) return house;
    if (url.pathname === '/api/coinflip' && action !== 'cashout') return 'coinflip';
    if (url.pathname === '/api/upgrader/roll') return 'upgrader';
    if (/^\/api\/packs\/\d+\/open$/.test(url.pathname)) return 'packs';
    if (url.pathname === '/api/account/rewards' && ['daily', 'welcome'].includes(action)) return 'rewards';
    if (url.pathname === '/api/streamer/action' && action === 'play') return 'packs';
    if (/^\/_local\/battle\/[a-f\d-]{36}(?:\/bots\/\d+)?$/.test(url.pathname)) return 'battle';
    return null;
  }

  function consume(data) {
    if (data?.config && data?.art) room = data;
    const proof = data?.fairness ?? data?.round?.fairness ?? data?.active?.fairness ?? data?.history?.[0]?.fairness;
    if (!proof) return;
    const ticketSeen = commitments.get(proof.id);
    if (room && !room.result && !proof.serverSeed) rememberCommitment(proof.id, proof.commitment);
    if (latest?.id === proof.id && latest.serverSeed && !proof.serverSeed) return;
    latest = proof;
    const round = data.round;
    if (Array.isArray(data.items)) outcome = data.items.map(item => item.name + ' · ' + money(item.cents)).join(', ');
    else if (data.name && Number.isSafeInteger(data.cents)) outcome = data.name + ' · ' + money(data.cents);
    else if (data.result?.payouts) outcome = 'Settled pool ' + money(data.result.pool);
    else if (round && proof.game === 'limbo') outcome = (round.result / 100).toFixed(2) + '× · Payout ' + money(round.payoutCents);
    else if (round) outcome = [round.status, round.result, round.landed, Number.isSafeInteger(round.payoutCents) ? 'Payout ' + money(round.payoutCents) : ''].filter(Boolean).join(' · ');
    else if (data.target && 'won' in data) outcome = data.target.name + ' · ' + (data.won ? 'Success' : 'Miss');
    else if (!ticketSeen) outcome = '';
    if (modal?.open) showProof();
  }

  async function request(pathname, config = {}) {
    const url = new URL(pathname, location.href);
    const method = (config.method || 'GET').toUpperCase();
    const kind = plan(url, method, config.body);
    const headers = new Headers(config.headers);
    const key = kind && (headers.get('X-Open-Request') || config.body?.get?.('id') || config.body?.get?.('requestId'));
    if (kind) {
      let prep = key && requested.get(key);
      if (!prep) {
        const ticket = kind === 'battle' ? null : armed?.game === kind ? armed : await prepare(kind);
        if (armed === ticket) {
          armed = null;
          showNextCommitment();
        }
        const seed = modal?.querySelector('[name="clientSeed"]').value.trim() || hex(crypto.getRandomValues(new Uint8Array(16)));
        if (!seedPattern.test(seed)) throw new Error('Open Fairness and enter a valid client seed before playing.');
        prep = { ticket, seed };
        if (key) {
          requested.set(key, prep);
          if (requested.size > 64) requested.delete(requested.keys().next().value);
        }
      }
      headers.set('X-TD-Client-Seed', prep.seed);
      if (prep.ticket) headers.set('X-TD-Fair-Commitment', prep.ticket.id);
    }
    const response = await fetch(pathname, { ...config, headers });
    if (kind || /^\/(?:_local\/battle\/|api\/(?:limbo|mines|keno|towers|blackjack|coinflip)(?:$|\/))/.test(url.pathname)) {
      if (response.ok) {
        const copy = await response.clone().json().catch(() => null);
        consume(copy);
      }
      if (key && response.status < 500) requested.delete(key);
    }
    return response;
  }

  async function verify(proof) {
    if (!/^[a-f\d]{64}$/.test(proof?.serverSeed || '') || proof.algorithm !== 'HMAC-SHA256 v1' || !Array.isArray(proof.draws)) return false;
    const seed = fromHex(proof.serverSeed);
    const hashed = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', seed)));
    if (hashed !== proof.commitment || (commitments.has(proof.id) && commitments.get(proof.id) !== hashed)) return false;
    const key = await crypto.subtle.importKey('raw', seed, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    for (const [index, draw] of proof.draws.entries()) {
      const digest = async retry => new Uint8Array(await crypto.subtle.sign('HMAC', key,
        encoder.encode(JSON.stringify([proof.game, proof.id, proof.clientSeed, index, retry]))));
      if ('hex' in draw) {
        if (hex((await digest(0)).slice(0, 8)) !== draw.hex) return false;
        continue;
      }
      if (!Number.isSafeInteger(draw.range) || draw.range < 1 || draw.range > precision) return false;
      const ceiling = precision - precision % draw.range;
      let candidate;
      let retry = 0;
      do {
        const bytes = await digest(retry++);
        candidate = bytes.slice(0, 6).reduce((value, byte) => value * 256 + byte, 0);
      } while (candidate >= ceiling);
      if (candidate % draw.range !== draw.value) return false;
    }
    return true;
  }

  function text(tag, value) {
    const el = document.createElement(tag);
    el.textContent = value;
    return el;
  }

  function replace(element, ...children) {
    element.textContent = '';
    element.append(...children);
  }

  function fieldList(rows) {
    const list = document.createElement('dl');
    for (const [label, value, code] of rows) {
      const detail = text('dd', code ? '' : value);
      if (code) detail.append(text('code', value));
      list.append(text('dt', label), detail);
    }
    return list;
  }

  function tableOf(columns, values) {
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const label of columns) header.append(text('th', label));
    const body = table.createTBody();
    for (const valuesOfRow of values) {
      const row = body.insertRow();
      for (const value of valuesOfRow) row.append(text('td', String(value)));
    }
    return table;
  }

  function proofSection(label, content) {
    const section = document.createElement('section');
    section.className = 'td-fair-disclosure';
    section.append(text('h4', label), content);
    return section;
  }

  function showProof() {
    const body = modal.querySelector('[data-fair-proof]');
    const output = modal.querySelector('[data-fair-verdict]');
    const actions = modal.querySelector('[data-fair-proof-actions]');
    actions.hidden = activeTab !== 'proof' || !latest?.serverSeed;
    output.hidden = !verdict || verdict.id !== latest?.id;
    output.textContent = output.hidden ? '' : verdict.text;
    output.dataset.state = output.hidden ? '' : verdict.state;
    const ticket = latest ?? armed;
    const state = document.createElement('div');
    state.className = 'td-fair-proof-card';
    state.dataset.status = !ticket ? 'empty' : ticket.serverSeed ? 'settled' : latest ? 'pending' : 'prepared';
    const status = text('span', { empty: 'Awaiting a round', settled: 'Ready to verify', pending: 'Reveal pending', prepared: 'Commitment prepared' }[state.dataset.status]);
    status.className = 'td-fair-state';
    state.append(status);
    if (!ticket) {
      state.append(text('h3', 'Round proof'), text('p', battleId ? 'A new local battle will show its proof here.' : 'Play a round to see its result and proof here.'));
      replace(body, state);
      return;
    }
    state.append(text('h3', latest && outcome ? outcome : latest ? 'Round proof' : 'Next round'));
    if (!ticket.serverSeed) {
      state.append(text('p', latest ? 'The server seed and draw transcript are revealed after settlement.' : 'This commitment is ready for your next draw.'));
    }
    const digest = fieldList([['SHA-256 commitment', ticket.commitment, true]]);
    digest.className = 'td-fair-digest';
    state.append(digest);
    const rows = [['Commitment ID', ticket.id, true]];
    if (ticket.algorithm) rows.push(['Algorithm', ticket.algorithm]);
    if (ticket.clientSeed) rows.push(['Client seed', ticket.clientSeed, true]);
    if (ticket.serverSeed) {
      rows.push(['Server seed', ticket.serverSeed, true], ['Draws', String(ticket.draws.length)], ['First draw nonce', '0']);
    }
    replace(body, state, proofSection('Seeds and round details', fieldList(rows)));
    if (ticket.serverSeed) {
      body.append(proofSection('Random draw transcript', text('pre', JSON.stringify(ticket.draws, null, 2))));
    }
  }

  function showNextCommitment() {
    const target = modal.querySelector('[data-fair-prepared]');
    target.hidden = !armed;
    if (armed) replace(target, fieldList([['Next commitment', armed.commitment, true]]));
  }

  async function packOdds(id, rewardLevel, target) {
    const query = new URLSearchParams({ id });
    if (rewardLevel !== null) query.set('reward', rewardLevel);
    const response = await fetch('/api/fairness/pack?' + query);
    if (!response.ok) throw new Error('Could not load the pack odds.');
    const pack = await response.json();
    let low = 0;
    const rows = pack.drops.map(drop => {
      const high = low + drop.weight;
      const range = high === low ? '—' : low + '–' + (high - 1);
      low = high;
      return [drop.name, money(drop.cents), percent(drop.weight / pack.weight), range];
    });
    replace(target, text('h4', pack.name), tableOf(['Item', 'Value', 'Chance', 'Tickets'], rows));
  }

  function gameRules(rule) {
    if (game === 'limbo') return fieldList([['Minimum target', rule.minimum + '×'],
      ['Win probability', rule.baseWinPercent + '% ÷ target multiplier']]);
    if (game === 'blackjack') return fieldList([['Cards per deck', rule.deckSize], ['Blackjack payout', rule.payouts.blackjack / 100 + '×'],
      ['Win payout', rule.payouts.win / 100 + '×'], ['Push', 'Stake returned']]);
    if (game === 'mines') return fieldList([['Tiles', rule.size], ['Mines', rule.minimum + '–' + rule.maximum],
      ['Next safe tile', 'Remaining safe tiles ÷ unrevealed tiles']]);
    if (game === 'towers') return tableOf(['Difficulty', 'Floors', 'Doors per floor', 'Safe door chance'],
      Object.values(rule.difficulties).map(item => [item.label, rule.floors, item.doors, percent(item.safe / item.doors)]));
    if (game === 'coinflip') return tableOf(['Flip', 'Paid win chance', 'Demo win chance', 'Payout'],
      rule.levels.map((level, index) => [index + 1, percent(1 / level.denominator),
        percent(1 / (level.denominator * rule.demoDivisor)), level.multiplier / rule.multiplierScale + '×']));
    if (game === 'keno') {
      const risk = document.createElement('select');
      risk.setAttribute('aria-label', 'Risk level');
      for (const [key, value] of Object.entries(rule.risks)) risk.add(new Option(value.label, key));
      const picks = document.createElement('select');
      picks.setAttribute('aria-label', 'Number of picks');
      for (let i = 1; i <= rule.maxPicks; i++) picks.add(new Option(i + ' picks', i));
      const block = document.createElement('div');
      const payouts = document.createElement('div');
      const show = () => replace(payouts, tableOf(['Matches', 'Chance', 'Payout'],
        rule.tables.find(entry => entry.risk === risk.value).payouts[picks.value - 1]
          .map(row => [row.hits, percent(row.chance), row.multiplier / 10_000 + '×'])));
      risk.onchange = picks.onchange = show;
      show();
      block.append(risk, picks, payouts);
      return block;
    }
    return fieldList([['Status', rule.available ? 'Available' : 'Disabled'], ['Maximum chance', rule.maxChance + '%']]);
  }

  async function showRules() {
    const target = modal.querySelector('[data-fair-rules]');
    if (target.childNodes.length && (!battleId || renderedPack)) return;
    if (packId) return packOdds(packId, reward, target);
    if (game === 'battle' && room?.config) {
      const ids = [...new Set(room.config.ids)];
      const selector = document.createElement('select');
      selector.setAttribute('aria-label', 'Battle pack');
      for (const id of ids) selector.add(new Option(room.art[id]?.name || 'Pack ' + id, id));
      const odds = document.createElement('div');
      replace(target, fieldList([['Mode', room.config.mode + (room.config.inverted ? ' · inverted' : '')],
        ['Format', room.config.format], ['Rounds', String(room.config.ids.length)]]), selector, odds);
      selector.onchange = () => packOdds(selector.value, null, odds).catch(error => odds.textContent = error.message);
      await packOdds(selector.value, null, odds);
      renderedPack = selector.value;
      return;
    }
    if (['battle', 'packs', 'rewards'].includes(game)) {
      replace(target, text('p', 'Open a specific pack or a local battle to see its ticket weights.'));
      return;
    }
    const response = await fetch('/api/fairness/rules?game=' + game);
    if (!response.ok) throw new Error('Could not load the game rules.');
    const rules = await response.json();
    replace(target, gameRules(rules), proofSection('Raw game settings', text('pre', JSON.stringify(rules, null, 2))));
  }

  const launch = document.createElement('button');
  launch.type = 'button';
  launch.innerHTML = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false"
      stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M12 3 4.5 6.5V11c0 4.7 3.2 7.9 7.5 10 4.3-2.1 7.5-5.3 7.5-10V6.5L12 3Z"/>
      <path d="m8.5 12 2.3 2.3 4.7-4.8"/>
    </svg><span>Fairness</span>`;
  launch.setAttribute('aria-haspopup', 'dialog');

  function mountLauncher(panel) {
    launch.className = panel ? 'td-ui-button td-fair-launch td-fair-inline' : 'td-ui-button td-fair-launch';
    (panel || document.body).append(launch);
  }
  modal = document.createElement('dialog');
  modal.className = 'td-info-dialog td-fair-modal';
  modal.setAttribute('aria-labelledby', 'td-fair-title');
  modal.innerHTML = `<header class="td-info-header td-fair-header">
      <h2 id="td-fair-title"></h2>
      <button type="button" class="td-ui-button td-info-close" data-fair-close aria-label="Close fairness" autofocus>×</button>
    </header>
    <div class="td-fair-tabs" role="tablist" aria-label="Fairness information">
      <button type="button" role="tab" id="td-fair-tab-proof" aria-controls="td-fair-panel-proof" aria-selected="true" data-fair-tab="proof">Round proof</button>
      <button type="button" role="tab" id="td-fair-tab-rules" aria-controls="td-fair-panel-rules" aria-selected="false" tabindex="-1" data-fair-tab="rules">Rules &amp; odds</button>
      <button type="button" role="tab" id="td-fair-tab-seed" aria-controls="td-fair-panel-seed" aria-selected="false" tabindex="-1" data-fair-tab="seed">Seed settings</button>
    </div>
    <div class="td-info-body td-fair-body" data-fair-body>
      <section id="td-fair-panel-proof" role="tabpanel" aria-labelledby="td-fair-tab-proof" tabindex="0" data-fair-panel="proof">
        <div data-fair-proof></div>
      </section>
      <section id="td-fair-panel-rules" role="tabpanel" aria-labelledby="td-fair-tab-rules" tabindex="0" data-fair-panel="rules" hidden>
        <p class="td-fair-intro" data-fair-description></p>
        <p data-fair-rules-status role="status" hidden></p>
        <div data-fair-rules></div>
      </section>
      <section id="td-fair-panel-seed" role="tabpanel" aria-labelledby="td-fair-tab-seed" tabindex="0" data-fair-panel="seed" hidden>
        <div class="td-fair-seed-card">
          <label for="td-fair-client-seed">Client seed</label>
          <p id="td-fair-seed-hint">Choose a seed for upcoming draws or leave it blank to generate one automatically.</p>
          <input name="clientSeed" id="td-fair-client-seed" maxlength="100" placeholder="Automatic" aria-describedby="td-fair-seed-hint" autocomplete="off" autocapitalize="none" spellcheck="false">
          <button type="button" class="td-fair-secondary" data-fair-prepare>Prepare next commitment</button>
          <p data-fair-seed-status role="status" hidden></p>
          <div class="td-fair-prepared" data-fair-prepared hidden></div>
        </div>
      </section>
    </div>
    <footer class="td-fair-footer" data-fair-proof-actions hidden>
      <p data-fair-verdict role="status" hidden></p>
      <div class="td-fair-actions">
        <button type="button" class="td-fair-primary" data-fair-verify>Verify random draws</button>
        <button type="button" class="td-fair-secondary" data-fair-export>Download proof</button>
      </div>
    </footer>`;
  modal.querySelector('h2').textContent = names[game] + ' fairness';
  modal.querySelector('[data-fair-description]').textContent = descriptions[game];
  const next = modal.querySelector('[data-fair-prepare]');
  const tabs = modal.querySelector('[role="tablist"]');
  let activeTab = 'proof';
  let loadingRules = false;

  async function loadRules() {
    if (loadingRules) return;
    loadingRules = true;
    const status = modal.querySelector('[data-fair-rules-status]');
    status.hidden = false;
    status.textContent = 'Loading odds…';
    try {
      await showRules();
      status.hidden = true;
    } catch (error) { status.textContent = error.message; }
    finally { loadingRules = false; }
  }

  function selectTab(name, focus = false) {
    activeTab = name;
    for (const tab of tabs.querySelectorAll('[data-fair-tab]')) {
      const selected = tab.dataset.fairTab === name;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      modal.querySelector('[data-fair-panel="' + tab.dataset.fairTab + '"]').hidden = !selected;
      if (focus && selected) tab.focus();
    }
    modal.querySelector('[data-fair-body]').scrollTop = 0;
    if (name === 'rules') loadRules();
    else if (name === 'seed') showNextCommitment();
    else showProof();
    modal.querySelector('[data-fair-proof-actions]').hidden = name !== 'proof' || !latest?.serverSeed;
  }

  tabs.onclick = event => {
    const tab = event.target.closest('[data-fair-tab]');
    if (tab) selectTab(tab.dataset.fairTab);
  };
  tabs.onkeydown = event => {
    const order = ['proof', 'rules', 'seed'];
    const index = order.indexOf(activeTab);
    const shortcuts = {
      ArrowLeft: order[(index + order.length - 1) % order.length],
      ArrowRight: order[(index + 1) % order.length],
      Home: order[0], End: order[order.length - 1]
    };
    if (!shortcuts[event.key]) return;
    event.preventDefault();
    selectTab(shortcuts[event.key], true);
  };
  next.hidden = game === 'battle' || page === 'raffles' || (page === 'mystery-boxes' && !packId);
  launch.onclick = () => {
    window.tdInfoDialog.open(modal, launch);
    document.documentElement.classList.add('td-fair-open');
    selectTab('proof');
    if (!latest && (game === 'rewards' || packId || page === 'streamer')) {
      const query = new URLSearchParams({ game });
      if (packId) query.set('id', packId);
      if (reward !== null) query.set('reward', reward);
      fetch('/api/fairness/latest?' + query).then(response => response.json()).then(result => {
        if (!latest) consume(result);
      }).catch(() => {});
    }
  };
  modal.onclose = () => {
    document.documentElement.classList.remove('td-fair-open');
  };
  next.onclick = async () => {
    const status = modal.querySelector('[data-fair-seed-status]');
    next.disabled = true;
    status.hidden = true;
    try {
      armed = await prepare(game);
      showNextCommitment();
    } catch (error) {
      status.hidden = false;
      status.textContent = error.message;
    }
    finally { next.disabled = false; }
  };
  const verifyButton = modal.querySelector('[data-fair-verify]');
  verifyButton.onclick = async () => {
    const proof = latest;
    if (!proof?.serverSeed) return;
    verifyButton.disabled = true;
    verdict = { id: proof.id, state: 'checking', text: 'Checking the commitment and draws…' };
    showProof();
    try {
      const matches = await verify(proof);
      verdict = { id: proof.id, state: matches ? 'verified' : 'error', text: !matches ? 'Verification failed. A hash or draw did not match.'
        : commitments.has(proof.id) ? 'Verified. The draws match your recorded commitment.'
          : 'The draws match the revealed seed. An earlier commitment is unavailable in this browser.' };
    } catch { verdict = { id: proof.id, state: 'error', text: 'This browser could not verify the proof.' }; }
    finally {
      verifyButton.disabled = false;
      showProof();
    }
  };
  modal.querySelector('[data-fair-export]').onclick = () => {
    if (!latest?.serverSeed) return;
    const uri = URL.createObjectURL(new Blob([JSON.stringify(latest, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = uri;
    link.download = 'thunderdraw-fairness-' + latest.id + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(uri), 1000);
  };
  document.body.append(modal);
  mountLauncher(document.body.querySelector('.td-bet-panel, .td-house-controls'));
  window.tdFairness = { request, verify, mountLauncher };
})();
