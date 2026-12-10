const app = document.querySelector('#app');
const path = location.pathname.replace(/\/$/, '') || '/';
const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const money = cents => moneyFormat.format(cents / 100);
const publishBalance = cents => window.dispatchEvent(new CustomEvent('td:game-balance', { detail: cents }));
const percent = fraction => new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 4 }).format(fraction);
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const art = (url, css = '', loading = 'lazy') => url
  ? `<img class="${css}" alt="" src="${escape(url)}" loading="${loading}" draggable="false">`
  : `<img class="fallback-art ${css}" alt="Artwork unavailable" src="/bolt.webp" loading="${loading}">`;
const back = (href, label) => `<a class="back" href="${href}">← ${label}</a>`;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const pause = ms => new Promise(resolve => setTimeout(resolve, reducedMotion.matches ? Math.min(60, ms) : ms));
const reelBrake = 'cubic-bezier(.15,.63,.37,1)';
const spinTime = { Normal: 6000, Fast: 4000, Turbo: 2000 };
const dropRarity = { base: 'Common', blue: 'Uncommon', red: 'Mythic', gold: 'Golden' };
const isCelebrationHit = tone => tone === 'red' || tone === 'gold';
const accents = ['#69baff', '#a998f3', '#69cec7', '#f2a5bf', '#99b7ed', '#b7d198'];
const modeDescriptions = {
  Normal: 'The highest combined pull value wins the pool.',
  Jackpot: 'Your share of the pull value sets your chance to win.',
  Terminal: 'The final round decides who wins the entire pool.'
};

let packs, formats, modes, speeds, packById;

async function request(url, config) {
  const response = await (window.tdFairness?.request || fetch)(url, config);
  const result = await response.json();
  if (!response.ok) throw Error(result.error || result.message || 'Request failed.');
  return result;
}

function readSaved(key, fallback) {
  try { return JSON.parse(localStorage.getItem('thunderdraw:' + key)) ?? fallback; }
  catch { return fallback; }
}

function save(key, data) {
  localStorage.setItem('thunderdraw:' + key, JSON.stringify(data));
}

function showError(node, error) {
  node.textContent = error.message;
}

function gameDemoSwitch(id) {
  return `<div class="td-demo-setting"><button type="button" id="${id}" class="td-demo-switch" role="switch" aria-checked="false">Demo <span aria-hidden="true"></span></button></div>`;
}

function packCard(pack) {
  return `<a class="pack-card" href="/packs/${pack.id}">
    <div class="pack-art">${art(pack.cover)}</div>
    <div class="pack-info"><h3>${escape(pack.name)}</h3>
      <div><strong>${money(pack.cents)}</strong><span aria-hidden="true">→</span></div>
    </div></a>`;
}

function packCatalog() {
  let priceRange = 0;
  const ranges = [[0,Infinity],[0,500],[500,2500],[2500,10000],[10000,Infinity]];
  app.innerHTML = `
    <section id="collection" class="collection">
      <div class="section-head"><div><h1>Pack catalog</h1><p id="pack-count" class="muted" aria-live="polite"></p></div>
      <div class="filters"><label class="search"><span aria-hidden="true">⌕</span><input id="pack-search" type="search" placeholder="Search packs" aria-label="Search packs"></label>
      <select id="pack-sort" aria-label="Sort packs"><option value="default">Catalog order</option><option value="low">Price low to high</option><option value="high">Price high to low</option><option value="name">Name A–Z</option></select></div></div>
      <div class="price-tabs" aria-label="Pack price filters">${['All packs','Under $5','$5–$25','$25–$100','$100+'].map((name,i)=>`<button aria-pressed="${i===0}" data-range="${i}">${name}</button>`).join('')}</div>
      <div class="pack-grid" id="pack-grid"></div>
      <div class="load-more"><button class="button secondary" id="load-more">Show more packs</button></div>
    </section>`;
  const search = document.querySelector('#pack-search');
  const sort = document.querySelector('#pack-sort');
  const grid = document.querySelector('#pack-grid');
  const more = document.querySelector('#load-more');
  let limit = 24;
  function update() {
    const query = search.value.trim().toLowerCase();
    const [min,max] = ranges[priceRange];
    const filtered = packs.filter(pack => pack.name.toLowerCase().includes(query) && pack.cents >= min && pack.cents < max);
    if (sort.value === 'low') filtered.sort((a, b) => a.cents - b.cents);
    if (sort.value === 'high') filtered.sort((a, b) => b.cents - a.cents);
    if (sort.value === 'name') filtered.sort((a, b) => a.name.localeCompare(b.name));
    grid.innerHTML = filtered.slice(0, limit).map(packCard).join('') || '<p class="notice">No matching packs.</p>';
    more.hidden = limit >= filtered.length;
    document.querySelector('#pack-count').textContent = `${Math.min(limit, filtered.length)} of ${filtered.length} packs`;
  }
  document.querySelectorAll("[data-range]").forEach(tab => tab.onclick = () => {
    priceRange = Number(tab.dataset.range);
    document.querySelectorAll("[data-range]").forEach(node => node.setAttribute("aria-pressed", String(node === tab)));
    limit = 24; update();
  });
  [search, sort].forEach(node => node.addEventListener('input', () => { limit = 24; update(); }));
  more.addEventListener('click', () => { limit += 24; update(); grid.children[limit - 24]?.focus({ preventScroll: true }); });
  update();
}

function dropTone(chance) {
  if (chance < 0.005) return 'gold';
  if (chance < 0.03) return 'red';
  if (chance < 0.15) return 'blue';
  return 'base';
}

function makeReel(candidates, target, horizontal = false, travel = 0) {
  const start = horizontal ? 0 : 3;
  const last = horizontal ? 22 : start + travel;
  let mass = 0;
  const marks = candidates.map(item => (mass += horizontal ? 1 : (item.weight || 1)));
  const run = Array.from({ length: last + 5 }, () => {
    const roll = Math.random() * mass;
    return candidates[marks.findIndex(mark => mark > roll)] ?? target;
  });
  run[last] = target;
  return `<div class="reel ${horizontal ? 'horizontal' : ''}" data-start="${start}" data-stop="${last}" aria-hidden="true">
    <span class="marker"></span><div class="reel-track">${run.map((item, index) => {
      const landed = index === last;
      const tone = landed && !horizontal ? ` data-tone="${dropTone(item.chance)}"` : '';
      return `<div class="reel-item${landed ? ' landed-item' : ''}"${tone}>${art(item.image, '', 'eager')}</div>`;
    }).join('')}</div>
  </div>`;
}

function spinReels(parent, duration) {
  const time = reducedMotion.matches ? 60 : duration;
  return Promise.all([...parent.querySelectorAll('.reel')].map(node => {
    const track = node.querySelector('.reel-track');
    const stop = Number(node.dataset.stop);
    const distance = track.children[stop].offsetLeft - track.firstElementChild.offsetLeft;
    return track.animate([{ transform: 'translateX(0)' }, { transform: `translateX(-${distance}px)` }], {
      duration: time, easing: 'cubic-bezier(.14,.7,.16,1)', fill: 'forwards',
    }).finished;
  }));
}

function spinBattleReels(parent, duration, sound) {
  return Promise.all([...parent.querySelectorAll('.reel')].map(async (reel, seat) => {
    const track = reel.querySelector('.reel-track');
    const start = Number(reel.dataset.start);
    const stop = Number(reel.dataset.stop);
    // Track-relative offsets keep the selected item centered when the viewport changes.
    const at = slot => `translateY(-${slot / track.children.length * 100}%)`;
    const still = reducedMotion.matches;
    const animation = track.animate([
      { transform: at(still ? stop : start) }, { transform: at(stop) },
    ], { duration: still ? 60 : duration, easing: reelBrake, fill: 'both' });
    if (!seat && !still) {
      sound.follow(animation, () => {
        const position = getComputedStyle(track).transform;
        const offset = position === 'none' ? 0 : new DOMMatrix(position).m42;
        return Math.round(-offset / track.offsetHeight * track.children.length);
      });
    }
    await animation.finished;
    reel.classList.add('is-settled');
  }));
}

function popConfetti(container, tone) {
  const hit = Boolean(tone);
  const stage = document.createElement('div');
  stage.className = 'winner-celebration' + (hit ? ' hit-celebration' : '');
  stage.setAttribute('aria-hidden', 'true');
  if (hit) stage.dataset.hit = tone;
  container.append(stage);

  const colors = tone === 'gold' ? ['#ffcf70', '#fff2ad', '#e6a44a', '#fff8de']
    : hit ? ['#f399e4', '#ff9aab', '#cbb2ff', '#ffe4f7']
    : ['#4ed5f5', '#ffcf70', '#ec90d8', '#b29bff', '#6ce3ba', '#eaf5ff'];
  const width = Math.min(stage.clientWidth, 880);
  for (const side of ['left', 'right']) {
    const popper = document.createElement('div');
    popper.className = 'winner-popper ' + side;
    stage.append(popper);
    const inward = side === 'left' ? 1 : -1;
    for (let index = 0; index < (hit ? 12 : 28); index++) {
      const piece = document.createElement('i');
      piece.style.backgroundColor = colors[index % colors.length];
      const drift = inward * width * (Math.random() * .39 - .08);
      const rise = hit ? 23 + Math.random() * 70 : 44 + Math.random() * 155;
      const turn = inward * (180 + Math.random() * 400);
      popper.append(piece);
      piece.animate([
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 0, easing: 'cubic-bezier(.16,.64,.37,1)' },
        { transform: `translate(${drift * .64}px, ${-rise}px) rotate(${turn * .45}deg)`, opacity: 1, offset: .39, easing: 'ease-in' },
        { transform: `translate(${drift}px, ${42 + Math.random() * 96}px) rotate(${turn}deg)`, opacity: 0 },
      ], { duration: hit ? 600 + Math.random() * 160 : 950 + Math.random() * 520, delay: index % 7 * 12, fill: 'both' });
    }
  }
  setTimeout(() => stage.remove(), hit ? 850 : 1650);
}

async function packDetail(id) {
  const pack = await request('/api/packs/' + id);
  const signedIn = document.documentElement.hasAttribute('data-td-account');
  const { rewardKind, rewardLevel, rewardState, rewardLabel } = app.dataset;
  const reward = Boolean(rewardKind);
  const welcome = rewardKind === 'welcome';
  const heading = reward ? (welcome ? 'Welcome reward' : 'Level ' + rewardLevel + ' reward') : 'Pack opening';
  const packActions = reward
    ? (rewardState === 'ready'
      ? `<button class="button primary" id="open-pack">${escape(rewardLabel)}</button>`
      : rewardState === 'guest'
        ? '<a class="button primary" href="/en/account" data-auth-open="signin">Sign in to open</a>'
        : `<span class="muted">${escape(rewardLabel)}</span>`)
    : `${signedIn
      ? `<button class="button primary" id="open-pack">Open pack · ${money(pack.cents)}</button>`
      : '<a class="button primary" href="/en/account" data-auth-open="signin">Sign in to open</a>'}
      <button class="button secondary" id="preview-pack">Preview opening</button>
      <a class="button secondary" href="/en/case-battles/create?pack=${id}">Use in battle</a>`;
  const rows = pack.drops.slice().sort((a, b) => b.cents - a.cents);
  app.innerHTML = `
    ${reward ? back('/en/raffles', 'Rewards') : back('/en/mystery-boxes', 'All packs')}
    <section class="detail">
      <div class="detail-art" id="opening-stage">${art(pack.cover, '', 'eager')}</div>
      <div class="detail-copy"><p class="eyebrow"><i></i> ${heading}</p><h1>${escape(pack.name)}</h1>
        <p class="muted">${pack.drops.length} possible drops${reward ? ` · ${money(pack.cents)} pack value` : ''}</p>
        <div class="actions">${packActions}</div>
        <div id="open-result" class="opening-result" role="status"></div>
      </div>
    </section>
    <section class="spaced"><div class="section-head"><h2>Possible drops</h2></div>
      <div class="item-grid">${rows.map(item => `<div class="item-card">${art(item.image)}<h3>${escape(item.name)}</h3><div><strong>${money(item.cents)}</strong><span>${percent(item.weight / pack.weight)}</span></div></div>`).join('')}</div>
    </section>`;
  const button = document.querySelector('#open-pack');
  const previewButton = document.querySelector('#preview-pack');
  const result = document.querySelector('#open-result');
  const stage = document.querySelector('#opening-stage');
  let pendingOpen = '';
  let claimed = false;
  async function openPack(preview) {
    if (button) button.disabled = true;
    if (previewButton) previewButton.disabled = true;
    result.textContent = welcome ? 'Opening 3 packs…' : 'Opening pack…';
    try {
      if (!preview && !pendingOpen) pendingOpen = crypto.randomUUID();
      const opening = reward
        ? await request('/api/account/rewards', { method: 'POST', headers: { Accept: 'application/json', 'X-Open-Request': pendingOpen },
          body: new URLSearchParams({ action: rewardKind, level: rewardLevel }) })
        : await request('/api/packs/' + id + '/open' + (preview ? '?preview=1' : ''), {
          method: 'POST', ...(preview ? {} : { headers: { 'X-Open-Request': pendingOpen } })
        });
      if (!preview) {
        pendingOpen = '';
        if (Number.isSafeInteger(opening.balanceCents)) window.parent.dispatchEvent(new CustomEvent('td:game-balance', { detail: opening.balanceCents }));
      }
      const items = reward ? opening.items : [opening];
      if (reward) {
        claimed = true;
        button.textContent = welcome ? 'Welcome packs opened' : 'Daily pack opened';
      }
      stage.classList.toggle('multi-pack-opening', items.length > 1);
      stage.innerHTML = items.map(item => makeReel(pack.drops, item, true)).join('');
      await spinReels(stage, 5800);
      result.innerHTML = items.map(item => `<div><span>${preview ? 'Preview · ' : ''}${escape(item.name)}</span><strong>${money(item.cents)}</strong></div>`).join('');
    } catch (error) { showError(result, error); }
    finally {
      if (button) button.disabled = claimed;
      if (previewButton) previewButton.disabled = false;
    }
  }
  if (button) button.onclick = () => openPack(false);
  if (previewButton) previewButton.onclick = () => openPack(true);
}

async function upgrader() {
  const [catalog, wallet] = await Promise.all([
    request('/api/upgrader/items'),
    request('/api/upgrader/balance'),
  ]);
  const items = new Map(catalog.map(item => [item.id, item]));
  const minCents = Number(app.dataset.upgradeMin);
  const maxCents = Number(app.dataset.upgradeMax);
  const maxChance = Number(app.dataset.upgradeMaxChance);
  let balanceCents = wallet.balanceCents;
  let selected, page = 0, busy = false, pointerAngle = 0;
  let demo = false;
  let demoSession, demoBalanceCents, demoAttempt, cashAttempt;
  let clockwise = readSaved('upgrade-clockwise', true) !== false;
  let turbo = readSaved('upgrade-turbo', false) === true;
  const pageSize = 16;
  app.classList.add('upgrader');
  app.innerHTML = `
    <header class="upgrader-heading"><h1>Item Upgrader</h1></header>
    <div class="upgrader-layout">
      <section class="upgrader-board" aria-label="Upgrade controls">
        <div class="upgrade-wheel">
          <div class="upgrade-dial" aria-hidden="true"></div>
          <div class="upgrade-pointer" aria-hidden="true"></div>
          <div class="upgrade-wheel-center" id="upgrade-target"></div>
        </div>
        <fieldset id="upgrade-controls">
          <div class="upgrade-actions">
            <button type="button" id="upgrade-item" class="upgrade-primary">Upgrade</button>
          </div>
          <div class="upgrade-stake-heading">
            <label for="upgrade-stake">Stake amount</label>
            <span id="upgrade-balance-row" hidden>Demo balance <strong id="upgrade-balance" aria-live="polite"></strong></span>
          </div>
          <div class="upgrade-stake-entry">
            <span aria-hidden="true">$</span>
            <input id="upgrade-stake" type="number" min="0.01" max="${maxCents / 100}" step="0.01" inputmode="decimal" placeholder="0.00">
          </div>
          <div class="upgrade-presets" aria-label="Stake percentage of this item">
            ${[10, 25, 50, maxChance].map(value => `<button type="button" data-preset="${value}" title="${value === maxChance ? 'Maximum stake for this item' : value + '% of target price'}">${value === maxChance ? 'Max' : value + '%'}</button>`).join('')}
          </div>
          <div class="upgrade-settings">
            <div class="upgrade-chances"><span>Success <strong id="upgrade-chance">—</strong></span><span>Miss <strong id="upgrade-miss-chance">—</strong></span></div>
            <button type="button" id="upgrade-turbo" title="Toggle Turbo spin">Turbo</button>
            <button type="button" id="upgrade-sound" class="upgrade-icon" aria-label="Upgrader sounds">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 9v6h4l5 4V5L7 9H3Z"/><path class="upgrade-sound-on" d="M16 9a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/><path class="upgrade-sound-off" d="m16 10 5 5m0-5-5 5"/>
              </svg>
            </button>
            <button type="button" id="upgrade-direction" class="upgrade-icon">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M20 4v5h-5M20 9a8 8 0 1 0 .25 5"/>
              </svg>
            </button>
          </div>
          <p id="upgrade-validation" class="upgrade-muted"></p>
          <p id="upgrade-result" role="status" aria-live="polite"></p>
          ${gameDemoSwitch('upgrade-demo')}
        </fieldset>
      </section>
      <section class="upgrader-catalog" aria-label="Target items">
        <fieldset id="upgrade-filters">
          <label>Search items <input id="upgrade-search" type="search" placeholder="Name"></label>
          <div class="upgrade-price-filters">
            <label>Min price <input id="upgrade-min" type="number" min="${minCents / 100}" max="${maxCents / 100}" step="0.01" inputmode="decimal" placeholder="$1"></label>
            <label>Max price <input id="upgrade-max" type="number" min="${minCents / 100}" max="${maxCents / 100}" step="0.01" inputmode="decimal" placeholder="$100,000"></label>
            <label>Sort by <select id="upgrade-sort"><option value="high">Price: high to low</option><option value="low">Price: low to high</option></select></label>
          </div>
          <div class="upgrade-grid" id="upgrade-grid"></div>
          <div class="upgrade-pages">
            <button type="button" id="upgrade-prev">Previous</button><span id="upgrade-page" aria-live="polite"></span>
            <button type="button" id="upgrade-next">Next</button>
          </div>
        </fieldset>
      </section>
    </div>`;
  const get = id => document.getElementById(id);
  const controls = get('upgrade-controls');
  const filters = get('upgrade-filters');
  const stakeInput = get('upgrade-stake');
  const grid = get('upgrade-grid');
  const message = get('upgrade-result');
  const upgradeButton = get('upgrade-item');
  const demoButton = get('upgrade-demo');
  const turboButton = get('upgrade-turbo');
  const presets = controls.querySelectorAll('[data-preset]');
  const prev = get('upgrade-prev');
  const next = get('upgrade-next');
  const wheel = app.querySelector('.upgrade-wheel');
  const dial = app.querySelector('.upgrade-dial');
  const pointer = app.querySelector('.upgrade-pointer');
  const showcase = get('upgrade-target');
  const direction = get('upgrade-direction');
  const sound = bindBattleSound(get('upgrade-sound'), 'upgrader');
  const stakeCents = () => stakeInput.validity.valid ? Math.round(Number(stakeInput.value) * 100) : 0;
  const canAfford = stake => demo
    ? stake <= demoBalanceCents || (demoAttempt?.target === selected?.id && demoAttempt?.stake === stake)
    : stake <= balanceCents;
  const upgradeTerms = (target, stake) => window.tdOriginals.upgradeTerms(target, stake, maxChance);
  const canSpin = stake => Boolean(selected && stake > 0 && stake <= upgradeTerms(selected.cents, stake).maxStake);
  const chanceFor = (stake, target) => {
    const { winningTickets, rollRange } = upgradeTerms(target, stake);
    return winningTickets / rollRange;
  };
  const presetStake = percent => selected ? Math.min(
    percent === maxChance ? Infinity : Math.round(selected.cents * percent / 100),
    upgradeTerms(selected.cents, 0).maxStake) : 0;
  const setStake = cents => { stakeInput.value = cents ? (cents / 100).toFixed(2) : ''; };
  const showChance = chance => {
    if (chance === null) return '—';
    if (chance > 0 && chance < .000001) return '<0.0001%';
    if (chance < 1 && chance > .999999) return '>99.9999%';
    return percent(chance);
  };

  function showDirection() {
    const value = clockwise ? 'Clockwise' : 'Counterclockwise';
    direction.dataset.direction = value.toLowerCase();
    direction.setAttribute('aria-label', 'Spin direction: ' + value);
    direction.title = value + ' · Click to reverse';
  }

  function showOdds(chance) {
    const start = chance === null ? 0 : 180 - 180 * chance;
    dial.style.setProperty('--success', (chance ?? 0) * 100 + '%');
    dial.style.setProperty('--arc-start', start + 'deg');
    get('upgrade-chance').textContent = showChance(chance);
    get('upgrade-miss-chance').textContent = showChance(chance === null ? null : 1 - chance);
    return start;
  }

  function refreshSelection(preserveWheel = false) {
    const stake = stakeCents();
    const valid = canSpin(stake);
    upgradeButton.disabled = !valid || !canAfford(stake);
    upgradeButton.textContent = demo ? 'Demo spin' : 'Upgrade';
    get('upgrade-balance-row').hidden = !demo;
    get('upgrade-balance').textContent = demo ? money(demoBalanceCents) : '';
    for (const button of presets) {
      button.disabled = !selected;
      button.setAttribute('aria-pressed', String(valid && stake === presetStake(Number(button.dataset.preset))));
    }
    const selectedId = selected?.id ?? '';
    if (showcase.dataset.item !== selectedId) {
      showcase.dataset.item = selectedId;
      wheel.dataset.rarity = selected?.rarity ?? 'common';
      showcase.innerHTML = selected
        ? `<div class="upgrade-artwork upgrade-prize-art">
            <span class="upgrade-result-hexagons" aria-hidden="true">${'<i></i>'.repeat(7)}</span>
            ${art(selected.image, '', 'eager')}
          </div>
          <strong title="${escape(selected.name)}">${escape(selected.name)}</strong>
          <div class="upgrade-prize-meta"><span class="upgrade-price">${money(selected.cents)}</span><span class="upgrade-rarity">${escape(selected.rarity)}</span></div>`
        : '<p>Select an item</p>';
    }
    const validation = get('upgrade-validation');
    if (!selected) validation.textContent = '';
    else if (stake < 1) validation.textContent = 'Enter a stake in dollars and cents.';
    else if (!valid) validation.textContent = 'Maximum stake for this item is ' + money(upgradeTerms(selected.cents, stake).maxStake) + '.';
    else if (!canAfford(stake)) validation.textContent = demo ? 'Insufficient demo balance for Upgrade.' : 'Insufficient balance for Upgrade.';
    else validation.textContent = '';
    if (!preserveWheel) {
      showOdds(valid ? chanceFor(stake, selected.cents) : null);
      pointer.style.transform = '';
      pointerAngle = 0;
      delete wheel.dataset.result;
      wheel.querySelector('.winner-celebration')?.remove();
    }
    for (const button of grid.querySelectorAll('[data-target]')) {
      button.setAttribute('aria-pressed', String(button.dataset.target === selected?.id));
    }
  }

  function renderTargets() {
    const name = get('upgrade-search').value.trim().toLowerCase();
    const min = Math.max(minCents, Math.round(Number(get('upgrade-min').value) * 100));
    const max = get('upgrade-max').value === '' ? maxCents : Math.min(maxCents, Math.round(Number(get('upgrade-max').value) * 100));
    const ascending = get('upgrade-sort').value === 'low';
    const results = catalog.filter(item => item.cents >= min && item.cents <= max && item.name.toLowerCase().includes(name))
      .sort((a, b) => ascending ? a.cents - b.cents : b.cents - a.cents);
    const pages = Math.max(1, Math.ceil(results.length / pageSize));
    page = Math.min(page, pages - 1);
    grid.innerHTML = results.slice(page * pageSize, (page + 1) * pageSize).map(item => `
      <button class="upgrade-card" type="button" data-target="${item.id}" data-rarity="${escape(item.rarity)}" aria-pressed="${item.id === selected?.id}" title="${escape(item.name)}">
        <span class="upgrade-artwork">${art(item.image)}</span>
        <span class="upgrade-card-copy"><span>${escape(item.name)}</span>
          <strong class="upgrade-price">${money(item.cents)}</strong><small class="upgrade-rarity">${escape(item.rarity)}</small></span>
      </button>`).join('')
      || '<p class="upgrade-muted">No items match these filters.</p>';
    get('upgrade-page').textContent = `${results.length} items · Page ${page + 1} of ${pages}`;
    prev.disabled = page === 0;
    next.disabled = page + 1 >= pages;
  }

  function selectTarget(item) {
    selected = item;
    setStake(presetStake(50));
    message.textContent = '';
    refreshSelection();
  }

  async function roll(mode) {
    const stake = stakeCents();
    const useBalance = mode === 'balance';
    if (busy || !canSpin(stake) || !canAfford(stake)) return;
    sound.unlock();
    delete wheel.dataset.result;
    wheel.querySelector('.winner-celebration')?.remove();
    busy = controls.disabled = filters.disabled = true;
    get('upgrade-validation').textContent = '';
    message.textContent = useBalance ? 'Upgrading…' : 'Spinning demo…';
    try {
      const fields = new URLSearchParams({ target: selected.id, stake, mode });
      if (useBalance) {
        if (cashAttempt?.stake !== stake || cashAttempt?.target !== selected.id) {
          cashAttempt = { target: selected.id, stake, id: crypto.randomUUID() };
        }
        fields.set('id', cashAttempt.id);
      } else {
        if (demoAttempt?.stake !== stake || demoAttempt?.target !== selected.id) {
          demoAttempt = { target: selected.id, stake, id: crypto.randomUUID() };
        }
        fields.set('demoSession', demoSession);
        fields.set('id', demoAttempt.id);
      }
      const result = await request('/api/upgrader/roll', {
        method: 'POST', body: fields
      });
      if (useBalance) {
        cashAttempt = undefined;
        balanceCents = result.balanceCents;
        publishBalance(balanceCents);
      } else {
        demoBalanceCents = result.balanceCents;
        demoAttempt = undefined;
      }
      const arcStart = showOdds(result.winningTickets / result.rollRange);
      const stop = (arcStart + (result.ticket + .5) / result.rollRange * 360) % 360;
      const spinDirection = clockwise ? 1 : -1;
      const distance = ((stop - pointerAngle) * spinDirection + 360) % 360;
      const travel = (turbo ? 1080 : 1800) + distance;
      const rotation = pointerAngle + spinDirection * travel;
      if (!reducedMotion.matches) {
        const animation = pointer.animate([{ transform: `rotate(${pointerAngle}deg)` }, { transform: `rotate(${rotation}deg)` }],
          { duration: turbo ? 1200 : 3800, easing: reelBrake });
        sound.follow(animation, () => {
          const progress = animation.effect.getComputedTiming().progress ?? 0;
          return Math.floor(travel * progress / 15);
        });
        await animation.finished.catch(() => {});
      }
      pointer.style.transform = `rotate(${stop}deg)`;
      pointerAngle = stop;
      wheel.dataset.result = result.won ? 'win' : 'miss';
      if (result.won && !reducedMotion.matches) popConfetti(wheel, 'gold');
      sound.play(result.won ? 'celebration' : 'miss');
      if (!useBalance) message.textContent = result.won ? `Demo win · ${result.target.name}` : 'Demo miss.';
      else if (result.won && Number.isSafeInteger(result.cashPayout)) {
        message.textContent = `Upgrade successful · ${money(result.cashPayout)} cash · ${money(result.promoPayout)} play credit`;
      } else if (result.won) message.textContent = `Upgrade successful. ${money(result.target.cents)} credited to your wallet.`;
      else message.textContent = `Upgrade missed. ${money(stake)} was used.`;
    } catch (error) {
      if (useBalance) {
        try { balanceCents = (await request('/api/upgrader/balance')).balanceCents; } catch {}
      } else {
        try { demoBalanceCents = (await request('/api/upgrader/balance?demoSession=' + demoSession)).balanceCents; } catch {}
      }
      showError(message, error);
    } finally {
      busy = controls.disabled = filters.disabled = false;
      refreshSelection(Boolean(wheel.dataset.result));
    }
  }

  for (const id of ['upgrade-search','upgrade-min','upgrade-max','upgrade-sort']) get(id).addEventListener('input', () => {
    page = 0;
    renderTargets();
  });
  stakeInput.addEventListener('input', () => {
    message.textContent = '';
    refreshSelection();
  });
  for (const button of presets) {
    button.onclick = () => {
      setStake(presetStake(Number(button.dataset.preset)));
      message.textContent = '';
      refreshSelection();
    };
  }
  grid.addEventListener('click', event => {
    const button = event.target.closest('button[data-target]');
    if (button) selectTarget(items.get(button.dataset.target));
  });
  prev.onclick = () => { page--; renderTargets(); };
  next.onclick = () => { page++; renderTargets(); };
  direction.onclick = () => {
    clockwise = !clockwise;
    try { save('upgrade-clockwise', clockwise); } catch {}
    showDirection();
  };
  turboButton.onclick = () => {
    turbo = !turbo;
    try { save('upgrade-turbo', turbo); } catch {}
    turboButton.setAttribute('aria-pressed', String(turbo));
  };
  upgradeButton.onclick = () => roll(demo ? 'demo' : 'balance');
  demoButton.onclick = () => {
    if (busy) return;
    demo = !demo;
    if (demo) {
      demoSession = crypto.randomUUID();
      demoBalanceCents = wallet.demoStartingBalanceCents;
      demoAttempt = undefined;
    }
    demoButton.setAttribute('aria-checked', String(demo));
    message.textContent = '';
    refreshSelection();
  };
  window.addEventListener('td:wallet-balance', event => {
    balanceCents = event.detail;
    if (!busy) refreshSelection(Boolean(wheel.dataset.result));
  });
  window.addEventListener('focus', async () => {
    if (busy) return;
    try {
      const activeWallet = await request('/api/upgrader/balance');
      if (busy || balanceCents === activeWallet.balanceCents) return;
      balanceCents = activeWallet.balanceCents;
      publishBalance(balanceCents);
      refreshSelection(Boolean(wheel.dataset.result));
    } catch {}
  });
  turboButton.setAttribute('aria-pressed', String(turbo));
  showDirection();
  refreshSelection();
  renderTargets();
}

function battleList() {
  const battles = readSaved('battle-index', []);
  const drops = readSaved('inventory', []);
  app.innerHTML = `<div class="lobby"><section><div class="section-head"><h1>Case Battles</h1><a class="button primary" href="/battles/create">+ Create Battle</a></div>
    <div class="battle-list">${battles.map(entry => {
      const saved = readSaved('battle:' + entry.id, null);
      if (!saved) return '';
      const lineup = saved.config.ids.map(id => packById.get(id)).filter(Boolean);
      return `<a href="/battles/${entry.id}"><span><strong>${entry.mode} · ${entry.format}</strong><small>${entry.rounds} rounds · ${money(lineup.reduce((sum,x)=>sum+x.cents,0))}</small></span>
      <div class="battle-covers">${lineup.slice(0,5).map(x=>art(x.cover)).join('')}</div><b>${entry.complete?'Replay':'View battle'} →</b></a>`;
    }).join('') || '<p class="notice">Create your first battle to fill the seats and start opening packs.</p>'}</div></section>
    <aside><h2>Recent drops</h2>${drops.slice(0,6).map(item=>`<div class="recent-drop">${art(item.image)}<b>${escape(item.name)}</b><strong>${money(item.cents)}</strong></div>`).join('') || '<p class="notice">Your pack openings appear here.</p>'}</aside></div>`;

}

function battleCreate() {
  const preselected = Number(new URLSearchParams(location.search).get('pack'));
  const lineup = packById.has(preselected) ? [preselected] : [];
  const choices = values => values.map(value => `<label class="chip"><input type="radio" name="format" value="${value}" ${value==='Solo 2'?'checked':''}><span>${value.startsWith('Solo') ? value.slice(5)+' Players' : value}</span></label>`).join('');
  app.innerHTML = `<h1 class="create-title">Create Battle</h1><form id="builder">
    <h3>Select game mode</h3><div class="mode-choices">${modes.map((mode,i)=>`<label class="mode-option"><input type="radio" name="mode" value="${mode}" ${i===0?'checked':''}><span><b>${mode}</b><small>${modeDescriptions[mode]}</small></span></label>`).join('')}</div>
    <div class="setup-row"><section><h3>Solo play</h3>${choices(Object.keys(formats).filter(x=>x.startsWith('Solo')))}</section><section><h3>Team play</h3>${choices(Object.keys(formats).filter(x=>!x.startsWith('Solo')))}</section>
    <section><h3>Extra options</h3><select name="speed" aria-label="Spin speed">${speeds.map(x=>`<option value="${x}">${x} speed</option>`).join('')}</select> <label class="option"><input type="checkbox" name="lastChance"> Last Chance</label> <label class="option"><input type="checkbox" name="inverted"> Crazy</label></section></div>
    <h3>Add/reorder packs</h3><div class="sortbar"><button type="button" data-sort="low">Price ascending</button><button type="button" data-sort="high">Price descending</button><button type="button" data-sort="random">Randomize</button><button type="button" id="clear-lineup">Clear selection</button></div>
    <div class="lineup"><button type="button" id="choose"><b>+</b>Add pack</button><ol id="lineup-list"></ol></div>
    <div class="checkout"><button class="button primary" id="create-battle">Create battle · <span id="battle-price"></span></button><span hidden id="round-count"></span><p id="builder-error" role="status"></p></div></form>
    <dialog id="pack-dialog"><div class="dialog-head"><h2>Add packs</h2><strong id="summary"></strong><button type="button" id="done">Done</button></div><div class="filters"><input type="search" id="picker-search" aria-label="Search packs to add" placeholder="Search packs"><select id="order" aria-label="Sort packs"><option>Catalog order</option><option>Price ascending</option><option>Price descending</option></select></div><div class="picker" id="picker"></div></dialog>`;
  const form = document.querySelector('#builder');
  const picker = document.querySelector('#picker');
  const search = document.querySelector('#picker-search');
  const list = document.querySelector('#lineup-list');
  const button = document.querySelector('#create-battle');
  const clear = document.querySelector('#clear-lineup');

  const dialog = document.querySelector('#pack-dialog');
  document.querySelector('#choose').onclick = () => { dialog.showModal(); search.focus(); };
  document.querySelector('#done').onclick = () => dialog.close();
  document.querySelector('#order').onchange = updatePicker;
  document.querySelectorAll('[data-sort]').forEach(control => control.onclick = () => {
    if(control.dataset.sort==='random') {
      for(let i=lineup.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[lineup[i],lineup[j]]=[lineup[j],lineup[i]];}
    } else lineup.sort((a,b)=>(packById.get(a).cents-packById.get(b).cents)*(control.dataset.sort==='low'?1:-1));
    updateLineup();
  });
  function updatePicker() {
    const query = search.value.trim().toLowerCase();
    const sort = document.querySelector('#order').selectedIndex;
    picker.innerHTML = packs.slice().sort((a,b)=>sort?(a.cents-b.cents)*(sort===1?1:-1):0).filter(pack => pack.name.toLowerCase().includes(query)).map(pack => `
      <button type="button" data-add="${pack.id}" aria-label="Add ${escape(pack.name)}">
        ${art(pack.cover)}<span><strong>${escape(pack.name)}</strong><small>${money(pack.cents)}</small></span><b aria-hidden="true">+</b>
      </button>`).join('') || '<p class="notice">No matching packs.</p>';
  }
  function updateLineup() {
    document.querySelector('#round-count').textContent = lineup.length;
    document.querySelector('#battle-price').textContent = money(lineup.reduce((sum, id) => sum + packById.get(id).cents, 0));
    document.querySelector('#summary').textContent = lineup.length + ' rounds · ' + document.querySelector('#battle-price').textContent;
    clear.disabled = !lineup.length;
    button.disabled = !lineup.length;
    list.innerHTML = lineup.map((id,index) => {
      const pack = packById.get(id);
      return `<li>${art(pack.cover)}<span><strong>${escape(pack.name)}</strong><small>${money(pack.cents)}</small></span>
        <div class="lineup-controls"><button type="button" data-index="${index}" data-action="up" aria-label="Move ${escape(pack.name)} up" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" data-index="${index}" data-action="down" aria-label="Move ${escape(pack.name)} down" ${index === lineup.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" data-index="${index}" data-action="remove" aria-label="Remove ${escape(pack.name)}">×</button></div></li>`;
    }).join('') || '';
  }
  picker.onclick = event => {
    const add = event.target.closest('[data-add]');
    if (!add) return;
    if (lineup.length === 100) {
      document.querySelector('#builder-error').textContent = 'The lineup is limited to 100 rounds.';
      return;
    }
    lineup.push(Number(add.dataset.add));
    updateLineup();
  };
  list.onclick = event => {
    const control = event.target.closest('[data-action]');
    if (!control) return;
    const index = Number(control.dataset.index);
    const action = control.dataset.action;
    const target = action === 'up' ? index - 1 : index + 1;
    if (action === 'remove') lineup.splice(index, 1);
    else [lineup[index], lineup[target]] = [lineup[target], lineup[index]];
    updateLineup();
    const row = list.children[Math.min(action === 'remove' ? index : target, lineup.length - 1)];
    (row?.querySelector(`[data-action="${action}"]:enabled`) ?? row?.querySelector('button:enabled') ?? search).focus();
  };
  clear.onclick = () => { lineup.length = 0; updateLineup(); document.querySelector("#choose").focus(); };
  form.onsubmit = event => {
    event.preventDefault();
    if (!lineup.length) return;
    const { mode, format, speed } = Object.fromEntries(new FormData(form));
    const id = crypto.randomUUID();
    try {
      saveBattle(id, { config: { mode, format, speed, ids: lineup, inverted: form.inverted.checked, lastChance: form.lastChance.checked } });
      location.href = '/battles/' + id;
    } catch (error) { showError(document.querySelector('#builder-error'), error); }
  };
  search.oninput = updatePicker;
  updatePicker();
  updateLineup();
}

function saveBattle(id, battle) {
  const { mode, format, ids } = battle.config;
  const history = readSaved('battle-index', []);
  const others = history.filter(entry => entry.id !== id);
  save('battle:' + id, battle);
  save('battle-index', [{ id, mode, format, rounds: ids.length, complete: Boolean(battle.result) }, ...others].slice(0, 40));
  others.slice(39).forEach(entry => localStorage.removeItem('thunderdraw:battle:' + entry.id));
}

function createBattleCue(context, seconds, pitches) {
  const rate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.round(rate * seconds), rate);
  const samples = buffer.getChannelData(0);
  for (const [note, pitch] of pitches.entries()) {
    const start = Math.round(note * .075 * rate);
    for (let sample = start; sample < samples.length; sample++) {
      const elapsed = (sample - start) / rate;
      const phase = 2 * Math.PI * pitch * elapsed;
      const envelope = Math.min(1, elapsed * 450, (samples.length - 1 - sample) / (.03 * rate)) * Math.exp(-17 * elapsed);
      samples[sample] += .42 * envelope * (Math.sin(phase) + .2 * Math.sin(phase * 2));
    }
  }
  return buffer;
}

function bindBattleSound(toggle, feature = 'battle') {
  const setting = feature + '-sound';
  const files = { tick: 'tick.wav', open: 'open.mp3' };
  const clips = new Map();
  const load = async path => {
    const response = await fetch(path);
    if (!response.ok) throw Error('Sound unavailable');
    return response.arrayBuffer();
  };
  const celebrationAudio = load('/_local/battle-celebration.wav').catch(() => null);
  let enabled = readSaved(setting, true) !== false;
  let context, volume;
  let cueVersion = 0;
  function unlock() {
    if (!enabled || !window.AudioContext) return;
    if (!context) {
      context = new AudioContext();
      volume = context.createGain();
      volume.connect(context.destination);
      // The landing and winner cues are ready even if a captured audio file loads late.
      clips.set('land', createBattleCue(context, .19, [465, 620]));
      clips.set('celebration', createBattleCue(context, .53, [523.25, 659.25, 783.99, 1046.5]));
      if (feature === 'battle') {
        clips.set('countdown', createBattleCue(context, .12, [360]));
        clips.set('launch', createBattleCue(context, .29, [440, 660, 880]));
      }
      if (feature === 'upgrader' || feature === 'coinflip') {
        clips.set('tick', createBattleCue(context, .024, [980]));
        clips.set('miss', createBattleCue(context, .32, [392, 311.13, 246.94]));
      }
      for (const [cue, file] of Object.entries(files)) {
        load('/music/' + file).then(bytes => context.decodeAudioData(bytes))
          .then(buffer => clips.set(cue, buffer)).catch(() => {});
      }
      celebrationAudio.then(bytes => bytes && context.decodeAudioData(bytes))
        .then(buffer => { if (buffer) clips.set('celebration', buffer); }).catch(() => {});
    }
    volume.gain.value = .44;
    context.resume().catch(() => {});
  }
  function playClip(clip) {
    if (!enabled || !clip || context?.state !== 'running') return;
    const source = context.createBufferSource();
    source.buffer = clip;
    source.connect(volume);
    source.start();
  }
  function play(cue) {
    if (!enabled || !context) return;
    if (cue === 'tick' || cue === 'open') {
      if (!document.hidden) playClip(clips.get(cue));
      return;
    }
    const version = ++cueVersion;
    if (context.state === 'running') playClip(clips.get(cue));
    else void context.resume().then(() => {
      if (version === cueVersion) playClip(clips.get(cue));
    }).catch(() => {});
  }
  function follow(animation, marker) {
    let previous = marker();
    let lastTick = -Infinity;
    function frame(now) {
      if (animation.playState === 'finished' || animation.playState === 'idle') return;
      requestAnimationFrame(frame);
      if (!enabled || document.hidden) return;
      const next = marker();
      if (next !== previous && now - lastTick >= 28) {
        previous = next;
        lastTick = now;
        play('tick');
      }
    }
    requestAnimationFrame(frame);
  }
  const update = () => {
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.title = (enabled ? 'Mute ' : 'Enable ') + feature + ' sounds';
  };
  toggle.onclick = () => {
    enabled = !enabled;
    try { save(setting, enabled); } catch {}
    update();
    if (enabled) unlock();
    else {
      cueVersion++;
      if (volume) volume.gain.value = 0;
    }
  };
  update();
  return { unlock, play, follow };
}

async function coinflip() {
  const names = { lightning: 'Lightning', rain: 'Rain' };
  const faceArt = side => side === 'lightning'
    ? '<img class="cf-bolt" src="/_local/coinflip-bolt.webp" alt="" draggable="false">'
    : '<img class="cf-rain" src="/_local/coinflip-rain.webp" alt="" draggable="false">';
  let state = await request('/api/coinflip');
  const demoStartingBalanceCents = state.demoStartingBalanceCents;
  const { levels, legacyLevels = levels, priorLevels = levels, maxStake, multiplierScale } = state.settings;
  const multiplierLabel = value => window.tdOriginals.multiplierLabel(value / multiplierScale);
  const levelsFor = round => {
    if (!round) return levels;
    if (!round.oddsVersion) return legacyLevels;
    return round.oddsVersion === 2 ? priorLevels : levels;
  };
  const ladderMarkup = list => list.map((level, index) => `<li data-level="${index + 1}">
    <span>Flip ${index + 1}</span><b>${multiplierLabel(level.multiplier)}</b>
  </li>`).join('');
  let shownLevels = levelsFor(state.active);
  let demoActive = null;
  const demoOnly = Boolean(document.documentElement?.hasAttribute?.('data-td-demo-only'));
  let demoSession = demoOnly ? crypto.randomUUID() : undefined;
  let demoBalanceCents = demoOnly ? demoStartingBalanceCents : undefined;
  let demoMode = demoOnly;
  let pending = null;
  let busy = false;
  app.innerHTML = `
    <header class="cf-heading">
      <h1>Coinflip</h1>
    </header>
    <div class="cf-game">
      <section class="cf-stage" aria-label="Coinflip result">
        <div class="cf-visual">
          <button type="button" class="cf-sound" id="cf-sound" aria-label="Coinflip sound"><span aria-hidden="true">♪</span></button>
          <div class="cf-scene" aria-hidden="true">
            <div class="cf-shadow"></div>
            <div class="cf-toss">
              <div class="cf-disc" data-side="lightning">
                <div class="cf-edge"></div>
                <div class="cf-face cf-front">${faceArt('lightning')}</div>
                <div class="cf-face cf-back">${faceArt('rain')}</div>
              </div>
            </div>
          </div>
        </div>
        <div id="cf-verdict" class="cf-verdict" role="status">
          <strong id="cf-result">Choose a side</strong>
          <span id="cf-detail"></span>
        </div>
      </section>
      <form class="cf-controls td-bet-panel" id="cf-form" novalidate aria-labelledby="td-bet-title">
        <div class="td-bet-header"><h2 id="td-bet-title">Bet</h2>${gameDemoSwitch('cf-demo')}</div>
        <div class="cf-balance" id="cf-balance-row" hidden><span>Demo balance</span><strong id="cf-balance"></strong></div>
        <fieldset id="cf-inputs">
          <fieldset class="cf-sides">
            <legend>Pick your side</legend>
            ${Object.entries(names).map(([side, name]) => `<label>
              <input type="radio" name="side" value="${side}" ${side === 'lightning' ? 'checked' : ''}>
              <span class="cf-choice">${faceArt(side)}<b>${name}</b></span>
            </label>`).join('')}
          </fieldset>
          <fieldset id="cf-stake-controls">
            <label class="cf-stake-label" for="cf-stake">Stake</label>
            <div class="cf-stake">
              <span aria-hidden="true">$</span>
              <input id="cf-stake" inputmode="decimal" value="1.00" autocomplete="off" aria-describedby="cf-note">
              <button type="button" data-stake="half" aria-label="Half stake">½</button>
              <button type="button" data-stake="double" aria-label="Double stake">2×</button>
              <button type="button" data-stake="max" aria-label="Maximum stake">Max</button>
            </div>
          </fieldset>
        </fieldset>
        <dl class="cf-payout">
          <dt>Next win payout</dt><dd id="cf-payout"></dd>
        </dl>
        <p class="cf-note" id="cf-note"></p>
        <div class="cf-actions">
          <button type="submit" value="balance" class="cf-primary" id="cf-flip">Flip coin</button>
          <button type="submit" value="cashout" class="cf-cashout" id="cf-cashout" hidden>Cash out</button>
        </div>
      </form>
      <section class="cf-ladder" aria-labelledby="cf-ladder-title">
        <h2 id="cf-ladder-title">Payout ladder</h2>
        <ol id="cf-levels">
          ${ladderMarkup(shownLevels)}
        </ol>
      </section>
    </div>`;
  const get = id => document.getElementById(id);
  const form = get('cf-form');
  window.tdFairness?.mountLauncher?.(form);
  const stakeInput = get('cf-stake');
  const disc = app.querySelector('.cf-disc');
  const toss = app.querySelector('.cf-toss');
  const shadow = app.querySelector('.cf-shadow');
  const stage = app.querySelector('.cf-visual');
  const payoutPopup = window.tdPayoutPopup(stage);
  const sound = bindBattleSound(get('cf-sound'), 'coinflip');
  const note = get('cf-note');
  const verdict = get('cf-verdict');
  const demoSwitch = get('cf-demo');
  const active = () => demoMode ? demoActive : state.active;
  const spendableBalance = () => demoMode ? demoBalanceCents : state.balanceCents;

  function stakeCents() {
    const raw = stakeInput.value.trim();
    if (!/^\d{1,6}(?:\.\d{0,2})?$|^\.\d{1,2}$/.test(raw)) return 0;
    const [whole, fraction = ''] = raw.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    return cents <= maxStake ? cents : 0;
  }

  function updateControls() {
    const stake = stakeCents();
    const round = active();
    const hits = round?.hits ?? 0;
    const schedule = levelsFor(round);
    if (schedule !== shownLevels) {
      shownLevels = schedule;
      get('cf-levels').innerHTML = ladderMarkup(schedule);
    }
    const next = shownLevels[hits];
    const previewStake = round?.stakeCents ?? stake;
    get('cf-balance-row').hidden = !demoMode;
    get('cf-balance').textContent = demoMode ? money(demoBalanceCents) : '';
    const payout = money(Math.floor(previewStake * next.multiplier / multiplierScale));
    get('cf-payout').textContent = previewStake ? `${multiplierLabel(next.multiplier)} · ${payout}` : multiplierLabel(next.multiplier);
    get('cf-inputs').disabled = busy || Boolean(pending);
    get('cf-stake-controls').disabled = Boolean(round);
    get('cf-flip').disabled = busy || (!pending && !round && (!stake || stake > spendableBalance()));
    demoSwitch.disabled = demoOnly || busy || Boolean(pending);
    get('cf-cashout').hidden = !round;
    get('cf-cashout').disabled = busy || Boolean(pending);
    if (round) get('cf-cashout').textContent = `Cash out ${money(round.payoutCents)}`;
    get('cf-flip').textContent = busy ? (pending?.action === 'cashout' ? 'Cashing out…' : 'Flipping…') :
      pending ? 'Retry round' : round ? 'Continue' : demoMode ? 'Demo flip' : 'Flip coin';
    note.textContent = busy ? '' : pending ? 'Connection interrupted. Retry this round.' :
      round ? 'Continuing risks your current payout.' :
      !stake ? `Enter a stake from ${money(1)} to ${money(maxStake)}.` :
      stake > spendableBalance() ? (demoMode ? 'Insufficient demo balance.' : 'Insufficient play balance.') :
      demoMode ? '' :
      ['practice', 'claim'].includes(state.fundingMode) ? 'These credits do not count toward cash wagering.' : '30% of your cash stake counts toward wagering.';
    for (const level of get('cf-levels').children) {
      const step = Number(level.dataset.level);
      level.toggleAttribute('data-completed', step <= hits);
      if (step === hits + 1) level.setAttribute('aria-current', 'step');
      else level.removeAttribute('aria-current');
    }
  }

  function showRound(round, demo) {
    disc.dataset.side = round.landed;
    verdict.dataset.won = String(round.status !== 'lost');
    const label = demo ? 'Demo · ' : '';
    get('cf-result').textContent = round.status === 'paid'
      ? round.hits === levelsFor(round).length ? 'Maximum payout' : 'Cashed out'
      : names[round.landed] + ' landed';
    if (round.status === 'active') get('cf-detail').textContent = label + `Streak ${round.hits} · ${multiplierLabel(round.multiplier)}`;
    else if (round.status === 'paid' && round.funding) get('cf-detail').textContent = `${money(round.cashPayout)} cash · ${money(round.promoPayout)} play credit`;
    else if (round.status === 'paid') get('cf-detail').textContent = label + `${multiplierLabel(round.multiplier)} · ${money(round.payoutCents)} total payout`;
    else get('cf-detail').textContent = label + `Streak ended · −${money(round.stakeCents)}`;
  }

  function restoreRound() {
    const round = active();
    if (!round) return;
    stakeInput.value = (round.stakeCents / 100).toFixed(2);
    form.querySelector(`input[name="side"][value="${round.side}"]`).checked = true;
    showRound(round, demoMode);
  }

  async function animateFlip(landed) {
    if (reducedMotion.matches) return;
    // Presentation varies independently of the server's settled face.
    const start = disc.dataset.side === 'rain' ? 180 : 0;
    const revolutions = 5 + Math.floor(Math.random() * 3);
    const direction = Math.random() < .5 ? -1 : 1;
    const travel = 360 * revolutions + (disc.dataset.side === landed ? 0 : 180);
    const end = start + direction * travel;
    const apex = Math.round(toss.offsetWidth * .29);
    const duration = 2500 + Math.round(Math.random() * 300);
    const rotation = disc.animate(
      [{ transform: `rotateY(${start}deg)` }, { transform: `rotateY(${end}deg)` }],
      { duration, easing: 'cubic-bezier(.14,.68,.29,1)', fill: 'both' });
    const jump = toss.animate([
      { transform: 'translateY(0) rotateZ(0deg) scale(1)', easing: 'cubic-bezier(.18,.74,.3,1)' },
      { transform: `translateY(-${apex}px) rotateZ(${direction * 12}deg) scale(.96)`, offset: .34, easing: 'ease-in' },
      { transform: `translateY(0) rotateZ(${direction * -3}deg) scale(1)`, offset: .88, easing: 'ease-out' },
      { transform: 'translateY(-4px) rotateZ(1deg) scale(1)', offset: .94 },
      { transform: 'translateY(0) rotateZ(0deg) scale(1)' },
    ], { duration });
    const shadowPulse = shadow.animate([
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(.60)', opacity: .35, offset: .34 },
      { transform: 'scale(1)', opacity: 1 },
    ], { duration, easing: 'ease-in-out' });
    stage.dataset.spinning = '';
    sound.follow(rotation, () => Math.floor(travel * (rotation.effect.getComputedTiming().progress ?? 0) / 180));
    await Promise.allSettled([rotation.finished, jump.finished, shadowPulse.finished]);
    disc.dataset.side = landed;
    rotation.cancel();
    delete stage.dataset.spinning;
  }

  form.querySelectorAll('[data-stake]').forEach(button => {
    button.onclick = () => {
      const current = stakeCents();
      const preset = button.dataset.stake;
      const next = preset === 'max' ? spendableBalance() : preset === 'half' ? Math.floor(current / 2) : current * 2;
      stakeInput.value = (Math.max(1, Math.min(maxStake, next)) / 100).toFixed(2);
      updateControls();
    };
  });
  stakeInput.addEventListener('input', updateControls);
  demoSwitch.onclick = () => {
    if (demoOnly || busy || pending) return;
    demoMode = !demoMode;
    if (demoMode) {
      demoSession = crypto.randomUUID();
      demoBalanceCents = demoStartingBalanceCents;
      demoActive = null;
    }
    payoutPopup.close();
    demoSwitch.setAttribute('aria-checked', String(demoMode));
    verdict.removeAttribute('data-won');
    get('cf-result').textContent = 'Choose a side';
    get('cf-detail').textContent = '';
    disc.dataset.side = 'lightning';
    restoreRound();
    updateControls();
  };

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const mode = demoMode ? 'demo' : 'balance';
    const round = active();
    const stake = round?.stakeCents ?? stakeCents();
    if (busy || (!pending && !round && (!stake || stake > spendableBalance()))) return;
    if (!pending) {
      const id = crypto.randomUUID();
      const action = round ? event.submitter?.value === 'cashout' ? 'cashout' : 'continue' : 'start';
      pending = {
        id, action, stake, roundId: round?.id ?? id, step: round?.hits ?? 0,
        side: new FormData(form).get('side'),
        mode,
      };
      if (demoMode) pending.demoSession = demoSession;
    }
    const cashingOut = pending.action === 'cashout';
    const demo = pending.mode === 'demo';
    payoutPopup.close();
    sound.unlock();
    busy = true;
    verdict.removeAttribute('data-won');
    get('cf-result').textContent = cashingOut ? 'Cashing out…' : 'Flipping…';
    get('cf-detail').textContent = demo ? 'Demo flip' : names[pending.side] + ' selected';
    updateControls();
    try {
      const response = await (window.tdFairness?.request || fetch)('/api/coinflip', { method: 'POST', body: new URLSearchParams(pending) });
      if (response.status >= 500) throw new Error('Coinflip is temporarily unavailable.');
      const result = await response.json();
      pending = null;
      if (!response.ok) {
        if (demo) {
          try {
            const practice = await request('/api/coinflip?demoSession=' + demoSession);
            demoActive = practice.active;
            demoBalanceCents = practice.balanceCents;
          } catch {}
        } else state = await request('/api/coinflip').catch(() => state);
        throw new Error(result.message);
      }
      const displayed = result.replayed
        ? result.active ?? result.history.find(item => item.id === result.round.id) ?? result.round
        : result.round;
      if (demo) {
        demoActive = result.active;
        demoBalanceCents = result.balanceCents;
      } else {
        state = result;
        publishBalance(state.balanceCents);
      }
      if (!cashingOut) await animateFlip(displayed.landed);
      showRound(displayed, demo);
      sound.play(displayed.status === 'lost' ? 'miss' : displayed.status === 'paid' ? 'celebration' : 'land');
      if (displayed.status === 'paid' && displayed.payoutCents > 0) {
        payoutPopup.show({ label: cashingOut ? 'Cashed out' : 'Win', amount: money(displayed.payoutCents),
          multiplier: multiplierLabel(displayed.multiplier), demo });
      }
    } catch (error) {
      get('cf-result').textContent = 'Flip interrupted';
      showError(get('cf-detail'), pending ? new Error('Retry to recover your result.') : error);
    } finally {
      busy = false;
      updateControls();
    }
  });

  demoSwitch.setAttribute('aria-checked', String(demoMode));
  window.addEventListener('td:wallet-balance', event => {
    state.balanceCents = event.detail;
    if (!busy) updateControls();
  });
  restoreRound();
  updateControls();
}

async function battleRoom(id) {
  const battle = await request('/_local/battle/' + id);
  const { config, art: packArt, seatGroups, avatars, canStart, preview } = battle;
  let result = battle.result;
  let releaseAt = battle.releaseAt;
  let serverOffset = (battle.serverNow ?? Date.now()) - Date.now();
  const serverTime = () => Date.now() + serverOffset;
  const liveResult = Boolean(result && releaseAt > serverTime());
  let funding = battle.funding;
  let borrowing = battle.borrowing;
  let commissionPaid = battle.commissionPaid;
  let calledBots = new Set(battle.bots);
  const lineup = config.ids.map(packId => ({ id: packId, ...packArt[packId] }));
  const teams = seatGroups.flatMap((seats, team) => Array(seats).fill(team));
  const seatCount = teams.length;
  const sponsorship = battle.sponsorship;
  const freeBattle = battle.freeBattle;
  const hasHostSeat = !sponsorship && (!freeBattle || freeBattle.hostSeat);
  const lobbyHref = freeBattle ? '/en/case-battles?category=free' : '/en/case-battles';
  let joinedPlayers = new Map((battle.joinedSeats ?? []).map(({ seat, name }) => [seat, name]));
  const occupied = seat => joinedPlayers.has(seat) || Boolean(result) || (seat === 0 && hasHostSeat) || calledBots.has(seat);
  const nameOf = seat => seat === 0 && sponsorship && !result ? 'Funded seat'
    : seat === 0 && hasHostSeat ? battle.creatorName ?? freeBattle?.hostName ?? 'Player'
    : result?.players[seat] ?? joinedPlayers.get(seat) ?? (occupied(seat) ? 'Bot ' + seat : 'Open seat');
  const teamName = team => seatGroups[team] === 1 ? nameOf(teams.indexOf(team)) : 'Team ' + (team + 1);
  const seatStyle = seat => `--seat-color:${accents[teams[seat]]}`;
  const weightedDraw = config.mode === 'Jackpot';
  const modes = [config.mode, config.inverted && 'Crazy', config.lastChance && config.mode !== 'Terminal' && 'Last Chance'].filter(Boolean);
  const entryCost = lineup.reduce((sum, pack) => sum + pack.cents, 0);
  const borrow = battle.borrow ?? 0;
  const cashEntry = freeBattle ? 0 : sponsorship?.contribution ?? Math.ceil(entryCost * (100 - borrow) / 100);
  const restricted = ['private', 'referrals'].includes(battle.audience);
  const audienceLabel = battle.audience === 'referrals' ? 'Players under the creator’s code' : 'Private link';
  const avatar = seat => {
    if (!occupied(seat)) {
      return '<span class="battle-avatar empty-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="8" r="3"/><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/></svg></span>';
    }
    return `<span class="battle-avatar">${art(avatars[seat], '', 'eager')}</span>`;
  };

  app.classList.add('arena');
  app.innerHTML = `
    <header class="room-header">
      <div class="arena-width room-header-inner">
        <div class="room-heading">
          ${back(lobbyHref, 'Back')}
          <h1 class="battle-sr">${config.mode} battle</h1>
          <div class="mode-tags">${modes.map(mode => `<span data-mode="${mode}">${mode}</span>`).join('')}</div>
        </div>
        <div class="round-heading">
          <h2 id="round-status" aria-live="polite" tabindex="-1"></h2>
          <div class="round-meta"><span id="round-kicker"></span><strong id="active-pack-price"></strong></div>
        </div>
        <div class="pack-carousel">
          <button type="button" class="carousel-arrow" id="previous-pack" aria-label="Previous packs">‹</button>
          <ol class="round-thumbs" id="round-thumbs" aria-label="Battle packs">${lineup.map((pack, index) =>
            `<li><button type="button" data-pack-index="${index}" aria-haspopup="dialog" title="${escape(pack.name)} · ${money(pack.cents)}" aria-label="Pack ${index + 1}: View ${escape(pack.name)} drops">
              ${art(pack.cover)}</button></li>`).join('')}</ol>
          <button type="button" class="carousel-arrow" id="next-pack" aria-label="Next packs">›</button>
        </div>
        <div class="round-tools"><div class="entry-cost"><span>${preview ? 'Preview battle' : borrow ? 'Your entry · ' + borrow + '% borrowed' : 'Battle entry'}</span><b>${money(cashEntry)}</b></div>
        <button type="button" class="sound-toggle" aria-label="Battle sounds" aria-pressed="false">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M11 5 6 9H3v6h3l5 4Z"/><path class="sound-on" d="M15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12"/><path class="sound-off" d="m15 9 6 6m0-6-6 6"/>
          </svg>
        </button></div>
      </div>
    </header>
    <section class="arena-board" aria-label="Battle arena">
      <div class="arena-width arena-stage-wrap">
        <div class="lobby-heading">
          <h2>${config.mode} battle</h2>
          <span>${config.format} <span aria-hidden="true">·</span> ${lineup.length} ${lineup.length === 1 ? 'round' : 'rounds'}</span>
        </div>
        <div class="arena-stage-top${weightedDraw ? ' has-jackpot' : ''}">
          <div class="lobby-status" role="status">
            <strong id="lobby-status-label">Waiting for players</strong><span id="ready-count"></span>
            <div class="lobby-ready-meter" aria-hidden="true" style="--seats:${seatCount}">${teams.map(() => '<i></i>').join('')}</div>
          </div>
          ${weightedDraw ? '<div class="arena-pot"><img src="/bolt.webp" alt=""><small>Jackpot</small><strong id="pool-total">$0.00</strong></div>' : ''}
        </div>
        <div class="arena-scroll" id="stage-scroll" role="region" aria-label="Player lanes" data-seat-count="${seatCount}" style="--seats:${seatCount}"><div class="room-stage seats" id="room-stage"></div></div>
        <div class="arena-controls">
          <button class="arena-primary recreate-battle" id="recreate-battle" type="button"${sponsorship || freeBattle ? ' hidden style="display:none"' : ''}>Recreate ${money(cashEntry)}</button>
          <button class="arena-primary" id="play" type="button">Start with bots</button>
          ${battle.requiresSignIn ? '<a class="td-battle-suggest-trigger" href="/en/account?auth=signin" data-auth-open="signin">Sign in to join</a>' : ''}
          ${canStart && !preview && !restricted ? `<button class="td-battle-suggest-trigger" data-battle-share="${escape(id)}" type="button" hidden>Share win in chat</button>` : ''}
          ${sponsorship || restricted || freeBattle ? '<button class="td-battle-suggest-trigger" id="copy-battle-link" type="button">Copy battle link</button>' : ''}
          ${battle.canCancel ? `<button class="td-battle-suggest-trigger" data-battle-seat-action="cancel" type="button">${sponsorship ? 'Cancel and refund' : 'Cancel battle'}</button>` : ''}
          ${battle.canJoin ? '<button class="td-battle-suggest-trigger" data-battle-seat-action="join" type="button">Join battle · ' + money(cashEntry) + '</button>' : ''}
          ${battle.canLeave ? '<button class="td-battle-suggest-trigger" data-battle-seat-action="leave" type="button">Leave battle</button>' : ''}
        </div>
        ${freeBattle ? `<p class="td-battle-agreement">Free entry${freeBattle.minDeposit ? ' · Requires ' + money(freeBattle.minDeposit) + ' in approved deposits in the past 24 hours' : ''}</p>` : ''}
        ${sponsorship ? `<p class="td-battle-agreement">${escape(sponsorship.sponsor)} funded ${sponsorship.percent}% · ${money(sponsorship.covered)} covered · Player pays ${money(cashEntry)}</p>` : ''}
        ${restricted ? `<p class="td-battle-agreement">${audienceLabel}</p>` : ''}
        ${borrow ? `<p class="td-battle-agreement">Full entry ${money(entryCost)} · You keep ${100 - borrow}% of any payout before commission</p>` : ''}
        ${battle.agreement ? `<p class="td-battle-agreement">Suggested by ${escape(battle.agreement.caller)} · ${battle.agreement.commission
          ? `${battle.agreement.commission}% of positive net profit goes to the caller` : 'No commission'}</p>` : ''}
        <div class="arena-launch" hidden>
          <span class="arena-launch-label" aria-hidden="true">Battle starting</span>
          <strong class="arena-launch-count" aria-hidden="true"></strong>
        </div>
        <p id="room-message" class="room-message" role="status"></p>
      </div>
    </section>
    <section class="arena-ledger arena-width" aria-labelledby="battle-drops-title">
      <div class="ledger-heading"><h2 id="battle-drops-title">Battle drops</h2><span id="rounds-opened">0 / ${lineup.length} rounds opened</span></div>
      <p class="lobby-no-drops">Drops appear here as each pack opens.</p>
      <div class="arena-scroll" id="ledger-scroll" role="region" aria-label="Player totals and opened items">
        <div class="seat-ledger seats" style="--seats:${seatCount}">${teams.map((_, index) => `
          <section class="ledger-seat" aria-label="${escape(nameOf(index))}" style="${seatStyle(index)}">
            <div class="seat-info"></div>
            <p class="no-drops">No drops yet</p>
            <ol class="seat-drops" aria-label="Opened items"></ol>
          </section>`).join('')}</div>
      </div>
    </section>
    <dialog class="pack-drops-dialog" aria-labelledby="pack-drops-title">
      <header class="pack-drops-header">
        <div class="pack-drops-cover"></div>
        <div class="pack-drops-heading"><h2 id="pack-drops-title"></h2><p class="pack-drops-meta"></p></div>
        <button type="button" class="pack-drops-close" autofocus>Close</button>
      </header>
      <div class="pack-drops-content">
        <p class="pack-drops-status" role="status"></p>
        <ul class="pack-drops-grid" aria-label="Possible drops"></ul>
      </div>
    </dialog>`;

  const stage = app.querySelector('#room-stage');
  const stageScroll = app.querySelector('#stage-scroll');
  const ledgerScroll = app.querySelector('#ledger-scroll');
  const thumbs = app.querySelector('#round-thumbs');
  const previousPack = app.querySelector('#previous-pack');
  const nextPack = app.querySelector('#next-pack');
  const status = app.querySelector('#round-status');
  const roundHeading = app.querySelector('.round-heading');
  const kicker = app.querySelector('#round-kicker');
  const activePrice = app.querySelector('#active-pack-price');
  const message = app.querySelector('#room-message');
  const button = app.querySelector('#play');
  const lobbyStatus = app.querySelector('#lobby-status-label');
  const readyCount = app.querySelector('#ready-count');
  const readySlots = app.querySelectorAll('.lobby-ready-meter i');
  const launch = app.querySelector('.arena-launch');
  const launchCount = launch.querySelector('.arena-launch-count');
  const poolTotal = app.querySelector('#pool-total');
  const roundsOpened = app.querySelector('#rounds-opened');
  const ledgerSeats = [...app.querySelectorAll('.ledger-seat')];
  const bins = ledgerSeats.map(seat => seat.querySelector('.seat-drops'));
  let scores, odds;
  const sound = bindBattleSound(app.querySelector('.sound-toggle'));
  const recreate = app.querySelector('#recreate-battle');
  const duration = spinTime[config.speed];
  let total = Array(seatCount).fill(0);
  let winnerProbs = null;
  document.title = config.mode + ' battle | ThunderDraw';

  const packDialog = app.querySelector('.pack-drops-dialog');
  const previewTitle = packDialog.querySelector('#pack-drops-title');
  const previewMeta = packDialog.querySelector('.pack-drops-meta');
  const previewStatus = packDialog.querySelector('.pack-drops-status');
  const previewItems = packDialog.querySelector('.pack-drops-grid');
  let previewRequest;
  packDialog.querySelector('.pack-drops-close').onclick = () => packDialog.close();
  packDialog.addEventListener('click', event => {
    if (event.target === packDialog) packDialog.close();
  });
  packDialog.addEventListener('close', () => {
    if (!packDialog.open) previewRequest?.abort();
  });
  thumbs.addEventListener('click', async event => {
    const icon = event.target.closest('button[data-pack-index]');
    if (!icon) return;
    const pack = lineup[Number(icon.dataset.packIndex)];
    previewRequest?.abort();
    const { signal } = previewRequest = new AbortController();
    previewTitle.textContent = pack.name;
    previewMeta.textContent = money(pack.cents) + ' per pack';
    packDialog.querySelector('.pack-drops-cover').innerHTML = art(pack.cover, '', 'eager');
    previewItems.replaceChildren();
    previewStatus.textContent = 'Loading drops…';
    packDialog.showModal();
    try {
      const details = await request('/api/packs/' + pack.id, { signal });
      if (signal.aborted || !packDialog.open) return;
      const drops = details.drops.slice().sort((a, b) => b.cents - a.cents);
      previewStatus.textContent = drops.length ? '' : 'No drops available.';
      previewMeta.textContent = money(details.cents) + ' per pack · ' + drops.length + ' possible drops';
      previewItems.innerHTML = drops.map(drop => {
        const chance = drop.weight / details.weight;
        const tone = dropTone(chance);
        return `<li class="pack-preview-drop" data-tone="${tone}">
          ${art(drop.image)}<h3>${escape(drop.name)}</h3>
          <div><strong>${money(drop.cents)}</strong><span aria-label="Drop chance ${percent(chance)}">${percent(chance)}</span></div>
        </li>`;
      }).join('');
    } catch (error) {
      if (!signal.aborted && packDialog.open) showError(previewStatus, error);
    }
  });

  for (const [source, target] of [[stageScroll, ledgerScroll], [ledgerScroll, stageScroll]]) {
    const updateFocus = () => { source.tabIndex = source.scrollWidth > source.clientWidth ? 0 : -1; };
    const observer = new ResizeObserver(updateFocus);
    observer.observe(source);
    observer.observe(source.firstElementChild);
    source.addEventListener('scroll', () => {
      if (source.scrollWidth > source.clientWidth && target.scrollWidth > target.clientWidth) {
        target.scrollLeft = source.scrollLeft;
      }
    }, { passive: true });
  }

  function updateCarousel() {
    previousPack.disabled = thumbs.scrollLeft < 1;
    nextPack.disabled = thumbs.scrollWidth - thumbs.clientWidth - thumbs.scrollLeft < 2;
  }
  function browsePacks(direction) {
    const item = thumbs.firstElementChild;
    const gap = parseFloat(getComputedStyle(thumbs).columnGap);
    thumbs.scrollBy({ left: direction * (item.offsetWidth + gap), behavior: reducedMotion.matches ? 'instant' : 'smooth' });
  }
  previousPack.onclick = () => browsePacks(-1);
  nextPack.onclick = () => browsePacks(1);
  thumbs.addEventListener('scroll', updateCarousel, { passive: true });
  new ResizeObserver(updateCarousel).observe(thumbs);

  function updateRound(index, label) {
    const pack = lineup[index];
    const switching = app.dataset.phase === 'live' && status.textContent !== label && !reducedMotion.matches;
    status.textContent = label;
    kicker.textContent = pack?.name ?? lineup.length + (lineup.length === 1 ? ' pack' : ' packs');
    kicker.title = kicker.textContent;
    activePrice.hidden = !pack;
    activePrice.textContent = pack ? money(pack.cents) : '';
    [...thumbs.children].forEach((thumb, position) => {
      const icon = thumb.firstElementChild;
      if (position === index) icon.setAttribute('aria-current', 'step');
      else icon.removeAttribute('aria-current');
    });
    if (pack) {
      const thumb = thumbs.children[index];
      thumbs.scrollTo({
        left: thumb.offsetLeft - (thumbs.clientWidth - thumb.offsetWidth) / 2,
        behavior: switching ? 'smooth' : 'instant',
      });
    }
    if (switching) {
      roundHeading.animate([
        { opacity: .48, transform: 'translateY(5px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ], { duration: 250, easing: 'ease-out' });
    }
    updateCarousel();
  }

  function updateRoster() {
    ledgerSeats.forEach((seat, index) => {
      const name = nameOf(index);
      const team = seatGroups[teams[index]] > 1 ? ' · T' + (teams[index] + 1) : '';
      seat.setAttribute('aria-label', name + team);
      seat.classList.toggle('is-open', !occupied(index));
      seat.querySelector('.seat-info').innerHTML = `${avatar(index)}<div class="seat-score"><h2>${escape(name)}${team}</h2><strong>$0.00</strong></div>
        ${weightedDraw ? '<span class="seat-odds" hidden></span>' : ''}`;
    });
    scores = ledgerSeats.map(seat => seat.querySelector('.seat-score strong'));
    odds = ledgerSeats.map(seat => seat.querySelector('.seat-odds'));
  }

  function updateTotals(winningTeams = []) {
    if (poolTotal) poolTotal.textContent = money(total.reduce((sum, amount) => sum + amount, 0));
    scores.forEach((score, index) => {
      score.textContent = money(total[index]);
      ledgerSeats[index].classList.toggle('winning-seat', winningTeams.includes(teams[index]));
      if (odds[index]) {
        odds[index].hidden = !winnerProbs;
        if (winnerProbs) {
          const chance = percent(winnerProbs[teams[index]]);
          odds[index].textContent = chance;
          odds[index].setAttribute('aria-label', 'Win chance ' + chance);
        }
      }
    });
  }

  function recordRound(round, index) {
    round.draws.forEach((item, seat) => {
      const tone = dropTone(item.chance);
      bins[seat].insertAdjacentHTML('afterbegin', `<li class="drop-tile" data-tone="${tone}" aria-label="Round ${index + 1}, ${escape(round.name)}">
        <span class="drop-art">${art(item.image)}</span>
        <div class="drop-details">
          <span class="drop-meta"><span>R${index + 1}</span><span class="drop-rarity">${dropRarity[tone]}</span></span>
          <b title="${escape(item.name)}">${escape(item.name)}</b>
          <strong>${money(item.cents)}</strong>
        </div></li>`);
    });
    roundsOpened.textContent = `${bins[0].childElementCount} / ${lineup.length} rounds opened`;
  }

  function showWaiting(joinedSeats = [], phase = 'waiting') {
    app.classList.add('is-lobby');
    app.dataset.phase = phase;
    updateRound(0, 'Pack lineup');
    const ready = result ? seatCount : calledBots.size + joinedPlayers.size + Number(hasHostSeat);
    lobbyStatus.textContent = battle.cancelled ? 'Battle cancelled' : phase === 'launching' ? 'Battle starting'
      : sponsorship ? 'Funded seat available' : ready === seatCount ? 'All seats ready' : 'Waiting for players';
    readyCount.textContent = ready + ' / ' + seatCount + ' ready';
    readySlots.forEach((slot, index) => slot.classList.toggle('is-ready', index < ready));
    stage.innerHTML = teams.map((team, index) => {
      const ready = occupied(index);
      const teamLabel = seatGroups[team] > 1 ? `Team ${team + 1}` : '';
      return `<div class="seat-wait${ready ? ' seat-ready' : ''}${joinedSeats.includes(index) ? ' seat-joined' : ''}" style="${seatStyle(index)}">
        <div class="lobby-avatar">${avatar(index)}</div>
        <div class="seat-wait-label">
          <strong tabindex="-1">${escape(nameOf(index))}</strong>
          ${teamLabel ? `<small class="lobby-team">${teamLabel}</small>` : ''}
          ${ready
            ? '<small class="seat-ready-label"><span class="ready-dot"></span>Ready</small>'
            : canStart && !sponsorship && !freeBattle ? `<button class="call-bot" type="button" data-seat="${index}" aria-label="Call bot for seat ${index + 1}"><span aria-hidden="true">+</span> Call bot</button>` : ''}
        </div>
      </div>`;
    }).join('');
    updateRoster();
    button.textContent = sponsorship ? `Join and start · ${money(cashEntry)}` : ready === seatCount ? 'Start battle' : freeBattle ? 'Waiting for players' : 'Start with bots';
    if (freeBattle) button.disabled = !canStart || ready !== seatCount;
  }

  function showResult(animate = false) {
    for (const control of app.querySelectorAll('[data-battle-seat-action]')) control.hidden = true;
    app.classList.remove('is-lobby');
    app.dataset.phase = 'complete';
    app.classList.toggle('winner-reveal', animate && !reducedMotion.matches);
    total = result.total;
    winnerProbs = result.chances;
    updateRoster();
    updateTotals(result.winningTeams);
    updateRound(lineup.length - 1, 'Pack ' + lineup.length + ' of ' + lineup.length);
    const winners = result.winningTeams.flatMap(team => result.teams[team]);
    const heading = weightedDraw ? 'Jackpot won' : winners.length > 1 ? 'Battle winners' : 'Battle winner';
    const share = app.querySelector('[data-battle-share]');
    if (share) share.hidden = !winners.includes(0);
    const paid = (borrowing?.payout ?? result.payouts[battle.viewerSeat ?? 0]) - (commissionPaid ?? 0);
    stage.innerHTML = `<section class="winner"><h2 role="status">${heading}</h2><div class="winner-payouts">
      ${winners.map((index, position) => `<div class="winner-seat" style="${seatStyle(index)};--reveal-order:${position}">${avatar(index)}
        <b>${escape(nameOf(index))}</b><strong>+${money(index === battle.viewerSeat ? paid : result.payouts[index])}</strong><small>Winner</small></div>`).join('')}</div>
      ${funding ? `<p class="td-funded-battle-result">Your payout · ${money(funding.cashPayout)} cash · ${money(funding.promoPayout)} play credit</p>` : ''}
      ${borrow && battle.viewerSeat !== null && winners.includes(battle.viewerSeat) ? `<p class="td-funded-battle-result">Full payout ${money(result.payouts[battle.viewerSeat ?? 0])} · ${borrow}% borrowed</p>` : ''}
      ${commissionPaid > 0 ? `<p class="td-funded-battle-result">Caller received ${money(commissionPaid)}</p>` : ''}</section>`;
    button.textContent = 'Replay';
    if (animate && !reducedMotion.matches) popConfetti(stage.firstElementChild);
  }

  async function drawJackpot() {
    app.dataset.phase = 'drawing';
    updateRound(-1, 'Drawing the winner');
    const winning = result.winningTeams[0];
    const chances = result.chances;
    // Older replays only saved the winning segment, so they use a stable point within it.
    const fraction = result.jackpotPosition ?? parseInt(id.slice(-8), 16) / 0x100000000;
    const revolutions = Math.round(duration / 750);
    const strip = chances.map((chance, team) => chance > 0 ? `
      <div class="jackpot-segment" data-team="${team}" style="--chance:${chance * 100}%;--seat-color:${accents[team]}">
        ${avatar(teams.indexOf(team))}<b>${escape(teamName(team))}</b><small>${percent(chance)}</small>
      </div>` : '').join('');
    const cycle = `<div class="jackpot-cycle">${strip}</div>`;
    stage.innerHTML = `<div class="jackpot-draw"><div class="jackpot-aperture"><div class="jackpot-window">
      <div class="jackpot-track" aria-hidden="true">${cycle.repeat(revolutions + 2)}</div></div>
      <span class="jackpot-pin" aria-hidden="true"></span></div></div>`;
    const track = stage.querySelector('.jackpot-track');
    const segments = [...track.querySelectorAll('.jackpot-segment')];
    const target = track.children[revolutions].querySelector(`[data-team="${winning}"]`);
    const still = reducedMotion.matches;
    let edges;
    function keyframes() {
      const origin = track.getBoundingClientRect();
      const segment = target.getBoundingClientRect();
      const inset = Math.min(1, segment.width / 4);
      const stop = segment.left - origin.left + inset + fraction * (segment.width - 2 * inset) - origin.width / 2;
      edges = segments.map(tile => tile.getBoundingClientRect().right - origin.left);
      const landing = `translateX(${-stop}px)`;
      return [{ transform: still ? landing : 'translateX(0)' }, { transform: landing }];
    }
    const animation = track.animate(keyframes(), { duration: still ? 60 : duration, easing: reelBrake, fill: 'both' });
    const resize = new ResizeObserver(() => animation.effect.setKeyframes(keyframes()));
    resize.observe(track);
    if (!still) sound.follow(animation, () => {
      const rendered = getComputedStyle(track).transform;
      const offset = rendered === 'none' ? 0 : -new DOMMatrix(rendered).m41;
      const pointer = offset + track.offsetWidth / 2;
      return edges.findIndex(edge => edge > pointer);
    });
    try {
      await animation.finished;
      track.classList.add('jackpot-settled');
      target.classList.add('jackpot-hit');
      sound.play('land');
      await pause(1250);
    } finally { resize.disconnect(); }
  }

  if (Number.isSafeInteger(battle.balanceCents) && (!result || liveResult)) publishBalance(battle.balanceCents);
  if (result && !liveResult) {
    result.rounds.forEach(recordRound);
    showResult();
  } else showWaiting();
  const copyBattleLink = app.querySelector('#copy-battle-link');
  if (copyBattleLink) copyBattleLink.onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      message.textContent = 'Battle link copied.';
    } catch {
      message.textContent = 'Copy this link from your address bar.';
    }
  };
  let changingSeat = false;
  for (const control of app.querySelectorAll('[data-battle-seat-action]')) {
    control.onclick = async () => {
      changingSeat = true;
      control.disabled = true;
      try {
        await request('/_local/battle/' + id + '/' + control.dataset.battleSeatAction, { method: 'POST' });
        if (control.dataset.battleSeatAction === 'cancel') location.assign(lobbyHref);
        else location.reload();
      } catch (error) {
        showError(message, error);
        control.disabled = false;
        changingSeat = false;
      }
    };
  }
  if (battle.joinable) {
    async function refreshSeats() {
      try {
        if (!document.hidden && !changingSeat && (!canStart || !button.disabled || freeBattle) && app.dataset.phase === 'waiting') {
          const current = await request('/_local/battle/' + id);
          if (current.result || current.cancelled ||
              JSON.stringify([current.joinedSeats, current.bots]) !== JSON.stringify([battle.joinedSeats, battle.bots])) {
            location.reload();
            return;
          }
        }
      } catch {}
      if (!result && app.dataset.phase === 'waiting') setTimeout(refreshSeats, 3000);
    }
    // The host's start button and the spectator's disabled button are managed separately.
    setTimeout(refreshSeats, 3000);
  }

  let recreateRequestId;
  recreate.onclick = async () => {
    recreate.disabled = true;
    button.disabled = true;
    message.textContent = '';
    try {
      recreateRequestId ||= crypto.randomUUID();
      const next = await request('/_local/battle/' + id + '/recreate', { method: 'POST', headers: { 'X-Local-Battle-Request': recreateRequestId } });
      location.assign('/en/case-battles/' + next.id);
    } catch (error) {
      showError(message, error);
      recreate.disabled = false;
      button.disabled = false;
    }
  };

  function lockWaitingControls(locked) {
    button.disabled = locked || Boolean(freeBattle && (!canStart || joinedPlayers.size + Number(hasHostSeat) !== seatCount));
    stage.querySelectorAll('.call-bot').forEach(action => { action.disabled = locked; });
  }

  stage.addEventListener('click', async event => {
    const call = event.target.closest('.call-bot');
    if (!call || call.disabled || app.dataset.phase !== 'waiting') return;
    const seat = Number(call.dataset.seat);
    if (calledBots.size + joinedPlayers.size + 2 === seatCount) sound.unlock();
    lockWaitingControls(true);
    message.textContent = '';
    call.textContent = 'Calling…';
    try {
      const updated = await request('/_local/battle/' + id + '/bots/' + seat, { method: 'POST' });
      calledBots = new Set(updated.bots);
      joinedPlayers = new Map((updated.joinedSeats ?? []).map(({ seat, name }) => [seat, name]));
      if (updated.result) {
        result = updated.result;
        funding = updated.funding;
        borrowing = updated.borrowing;
        commissionPaid = updated.commissionPaid;
        releaseAt = updated.releaseAt;
        serverOffset = (updated.serverNow ?? Date.now()) - Date.now();
        if (!releaseAt && Number.isSafeInteger(updated.balanceCents)) publishBalance(updated.balanceCents);
        return await playBattle(event, [seat]);
      }
      showWaiting([seat]);
      if (event.detail === 0) (stage.children[seat]?.querySelector('strong[tabindex]') ?? button).focus();
    } catch (error) {
      call.textContent = 'Call bot';
      showError(message, error);
    } finally { lockWaitingControls(false); }
  });

  async function playBattle(event, joinedSeats = []) {
    const starting = app.dataset.phase === 'waiting';
    const keyboard = event?.detail === 0;
    sound.unlock();
    app.classList.remove('winner-reveal');
    lockWaitingControls(true);
    message.textContent = '';
    try {
      if (!result) {
        joinedSeats = teams.flatMap((_, seat) => occupied(seat) ? [] : [seat]);
        const updated = await request('/_local/battle/' + id, { method: 'POST' });
        result = updated.result;
        funding = updated.funding;
        borrowing = updated.borrowing;
        commissionPaid = updated.commissionPaid;
        releaseAt = updated.releaseAt;
        serverOffset = (updated.serverNow ?? Date.now()) - Date.now();
        if (!releaseAt && Number.isSafeInteger(updated.balanceCents)) publishBalance(updated.balanceCents);
      }
      if (starting && !reducedMotion.matches && !document.hidden) {
        showWaiting(joinedSeats, 'launching');
        if (keyboard) status.focus({ preventScroll: true });
        launch.hidden = false;
        for (const step of ['3', '2', '1', 'GO']) {
          if (document.hidden || reducedMotion.matches) break;
          launchCount.textContent = step;
          launchCount.animate([
            { opacity: 0, transform: 'scale(.72)' },
            { opacity: 1, transform: 'scale(1.06)', offset: .32 },
            { opacity: 1, transform: 'scale(1)' },
          ], { duration: 350, easing: 'ease-out' });
          sound.play(step === 'GO' ? 'launch' : 'countdown');
          await pause(350);
        }
        launch.hidden = true;
      }
      app.classList.remove('is-lobby');
      app.dataset.phase = 'live';
      if (keyboard) status.focus({ preventScroll: true });
      total = Array(seatCount).fill(0);
      winnerProbs = weightedDraw ? seatGroups.map(() => 1 / seatGroups.length) : null;
      bins.forEach(bin => bin.replaceChildren());
      roundsOpened.textContent = `0 / ${lineup.length} rounds opened`;
      updateRoster();
      updateTotals();
      for (const [index, round] of result.rounds.entries()) {
        updateRound(index, `Pack ${index + 1} of ${result.rounds.length}`);
        const pack = lineup[index];
        const previews = pack.reel.filter(item => item.image);
        const previewWeight = previews.reduce((sum, item) => sum + item.weight, 0);
        // The lightning mark is reel decoration. The server-selected drop always occupies the stop slot.
        const fillers = [...previews, { image: '/bolt.webp', weight: previewWeight * .29 }];
        stage.innerHTML = round.draws.map((item, seat) => {
          const boundary = seat < seatCount - 1 && teams[seat] !== teams[seat + 1];
          return `<div class="seat-spin${boundary ? ' team-boundary' : ''}" style="${seatStyle(seat)}">${makeReel(fillers, item, false, duration / 1000 * 11)}</div>`;
        }).join('');
        sound.play('open');
        await spinBattleReels(stage, duration, sound);
        const tones = round.draws.map(item => dropTone(item.chance));
        round.draws.forEach((item, seat) => {
          total[seat] += item.cents;
          const lane = stage.children[seat];
          lane.insertAdjacentHTML('beforeend',
            `<div class="landed-label"><b title="${escape(item.name)}">${escape(item.name)}</b><strong>${money(item.cents)}</strong></div>`);
          if (!reducedMotion.matches && isCelebrationHit(tones[seat])) popConfetti(lane, tones[seat]);
        });
        if (weightedDraw) winnerProbs = round.chances;
        recordRound(round, index);
        updateTotals();
        sound.play(tones.some(isCelebrationHit) ? 'celebration' : 'land');
        await pause(config.speed === 'Normal' ? 1450 : 850);
      }
      if (weightedDraw) await drawJackpot();
      showResult(true);
      sound.play('celebration');
      if (battle.viewerSeat !== null && !preview) {
        // The authoritative ledger releases funds at the server's completion time.
        // Do not publish a start-response balance as a winnings update.
        if (releaseAt > serverTime()) await new Promise(resolve => setTimeout(resolve, releaseAt - serverTime() + 1100));
        try {
          const completed = await request('/_local/battle/' + id);
          if (Number.isSafeInteger(completed.balanceCents)) publishBalance(completed.balanceCents);
        } catch {}
      }
    } catch (error) {
      launch.hidden = true;
      if (result) {
        bins.forEach(bin => bin.replaceChildren());
        result.rounds.forEach(recordRound);
        showResult();
      } else showWaiting();
      showError(message, error);
    } finally { lockWaitingControls(false); }
  }

  button.toggleAttribute('data-td-spectator', !canStart);
  button.onclick = playBattle;
  if (liveResult) void playBattle();
  else if (canStart && !sponsorship && !freeBattle && !result && calledBots.size + 1 === seatCount) void playBattle();
}

async function start() {
  if (/^\/en\/case-battles\/[a-f0-9-]{36}$/.test(path)) return battleRoom(path.split('/').pop());
  if (path === '/en/item-upgrader') return upgrader();
  if (path === '/en/coinflip') return coinflip();
  if (app.dataset.rewardKind) return packDetail(Number(app.dataset.packId));
  const pack = path.match(/^\/(?:en\/mystery-boxes|_local\/opening)\/(\d+)(?:\/open)?$/);
  if (pack) return packDetail(Number(pack[1]));
  location.replace('/en/wallet');
}

document.addEventListener('click',e=>{const a=e.target.closest('a');if(a&&window.parent!==window&&a.origin===location.origin)a.target='_top'});
start().catch(error => {
  app.innerHTML = '<p class="notice" role="alert"></p>';
  showError(app.firstChild, error);
});
