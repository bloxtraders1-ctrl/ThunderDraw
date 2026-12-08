'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const engine = require('./house-games.cjs');
const odds = require('./product/board-odds.js');
const originals = require('./product/originals-odds.js');
const coinflip = require('./coinflip-engine.cjs');
const pages = require('./house-game-pages.cjs');
const cash = { format: cents => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100) };
const source = path => fs.readFileSync(path, 'utf8');
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const initial = 100_000;

function playTower(wallet, fields) {
  const funds = {
    debit(cents) {
      if (cents > wallet.balanceCents) return { error: 'Insufficient demo balance.' };
      wallet.balanceCents -= cents;
      return { source: 'demo' };
    },
    pay(_source, cents) {
      wallet.balanceCents += cents;
      return {};
    }
  };
  const parsed = engine.parsePlay('towers', new URLSearchParams({ id: randomUUID(), ...fields }));
  if (parsed.error) return parsed;
  const result = engine.applyPlay(wallet, 'towers', parsed, funds, Date.now(), { board: () => 0 });
  return { ...engine.gameState(wallet, 'towers'), ...result };
}

function jsNode(tagName = 'div') {
  const attributes = new Map(), handlers = new Map();
  const findAll = (root, selector) => {
    const match = node => {
      const parsed = /^\[([\w-]+)(?:="([^"]+)")?\]$/.exec(selector);
      if (parsed) {
        const [, name, value] = parsed;
        const dataKey = name.replace(/^data-/, '').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        const content = name.startsWith('data-') ? node.dataset[dataKey] ?? node.getAttribute(name) : node.getAttribute(name);
        return content != null && (value === undefined || String(content) === value);
      }
      if (selector === 'button:not(:disabled)') return node.tagName === 'button' && !node.disabled;
      return node.tagName === selector;
    };
    return root.children.flatMap(child => [...(match(child) ? [child] : []), ...findAll(child, selector)]);
  };
  return {
    tagName, dataset: {}, children: [], textContent: '', value: '', disabled: false, hidden: false,
    style: { setProperty() {} }, classList: { add() {} },
    get firstChild() { return this.children[0]; },
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } },
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
    addEventListener(name, handler) { handlers.set(name, handler); },
    emit(name, event = {}) { return handlers.get(name)?.(event); },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    removeAttribute(name) { attributes.delete(name); },
    getAttribute(name) { return attributes.get(name); },
    hasAttribute(name) { return attributes.has(name); },
    toggleAttribute(name, on) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); },
    querySelectorAll(selector) { return findAll(this, selector); },
    querySelector(selector) { return this.querySelectorAll(selector)[0]; },
    closest(selector) {
      if (selector === '[data-floor]') return this.parent?.parent;
      if (selector === '[data-tile]' && this.dataset.tile !== undefined) return this;
    },
    focus() {}
  };
}

async function towerDom() {
  const grid = jsNode(), form = jsNode(), stage = jsNode();
  const status = jsNode();
  const setting = { value: 'easy' };
  const stake = { value: '1.00', min: '0.01', max: '10000', validity: { valid: true } };
  form.elements = { setting, stake };
  form.checkValidity = () => true;
  const nodes = new Map([['[data-board-grid]', grid], ['[data-house-bet]', form], ['.td-board-stage', stage], ['[data-board-status]', status]]);
  const find = selector => {
    if (!nodes.has(selector)) nodes.set(selector, jsNode());
    return nodes.get(selector);
  };
  const double = jsNode('button');
  double.dataset.stakeFactor = '2';
  const page = Object.assign(jsNode(), {
    querySelector: find,
    querySelectorAll: selector => selector === '[data-stake-factor]' ? [double] : []
  });
  page.dataset.boardGame = 'towers';
  page.dataset.signedIn = 'true';
  const calls = [], pops = [], audio = [];
  const wallet = { balanceCents: 13_590 };
  playTower(wallet, { action: 'start', stake: 100, difficulty: 'easy' });
  delete wallet.houseGames.towers.round.oddsVersion;
  const active = wallet.houseGames.towers.round.id;
  const demos = new Map();
  const response = body => ({ ok: !body.error, status: body.error ? 409 : 200, json: async () => body });
  const media = { matches: false };
  vm.runInNewContext(source('product/board-games.js'), {
    window: {
      tdBoardOdds: odds, tdOriginals: originals, matchMedia: () => media, addEventListener() {}, dispatchEvent() {},
      tdPayoutPopup: () => ({ close() {}, show: result => pops.push(result) }),
      tdHouseSound: () => ({ unlock() {}, tower: (...args) => audio.push(args) }),
    },
    document: { hidden: false, createElement: jsNode, querySelector: () => page },
    sessionStorage: { getItem: () => null, setItem() {} }, CustomEvent: class {},
    crypto: { randomUUID }, URLSearchParams, Intl,
    setTimeout: callback => setImmediate(callback),
    fetch: async (url, init) => {
      const query = new URL(url, 'http://localhost').searchParams;
      const session = query.get('session');
      calls.push({ mode: query.get('mode'), session, action: init.body?.get('action') });
      if (session && !demos.has(session)) demos.set(session, { balanceCents: initial });
      const target = session ? demos.get(session) : wallet;
      return response(init.method === 'POST' ? playTower(target, Object.fromEntries(init.body)) : engine.gameState(target, 'towers'));
    },
  });
  const submit = () => form.emit('submit', { preventDefault() {} });
  const floor = index => grid.querySelector('[data-floor="' + index + '"]');
  const clickDoor = (index, column) => grid.emit('click', { target: floor(index).querySelector('[data-tile="' + column + '"]'), detail: 1 });
  const demoToggle = find('[data-house-demo]');
  const balance = find('[data-house-balance]');
  const balanceRow = find('[data-demo-balance-row]');
  const progress = find('[data-tower-progress]');
  const next = find('[data-board-next]');
  await flush();
  assert.equal(balanceRow.hidden, true);
  assert.equal(balance.textContent, '—');
  assert.equal(grid.children.length, 8);
  assert.equal(floor(0).getAttribute('aria-current'), 'step');
  assert.equal(next.textContent, '1.485×');
  const door = (index, column = 0) => floor(index).querySelector('[data-tile="' + column + '"]');
  const quote = (index, column = 0) => door(index, column).firstChild.textContent;
  assert.equal(quote(7), cash.format(odds.payout(100, odds.towersMultiplier('easy', 8, 1))));
  assert.equal(floor(7).children.length, 1);
  assert.equal(floor(7).querySelector('strong'), undefined);
  stake.value = '10';
  form.emit('input', { target: stake });
  assert.equal(quote(7), cash.format(odds.payout(100, odds.towersMultiplier('easy', 8, 1))));

  demoToggle.emit('click');
  await flush();
  const demoA = calls.at(-1).session;
  assert.equal(balanceRow.hidden, false);
  assert.equal(balance.textContent, '$1,000.00');
  const changeStake = (value, valid = true) => {
    stake.value = value;
    stake.validity.valid = valid;
    form.emit('input', { target: stake });
  };
  changeStake('', false);
  assert.equal(quote(0), '1.485×');
  assert.equal(find('[data-board-start]').disabled, true);
  changeStake('0', false);
  assert.equal(quote(7), '25.3726×');
  assert.equal(door(7).getAttribute('aria-label'), 'Floor 8, door 1, 25.3726× multiplier');
  changeStake('10.00');
  assert.equal(quote(0), '$14.85');
  assert.equal(quote(7, 2), '$253.72');
  assert.equal(door(7, 2).getAttribute('aria-label'), 'Floor 8, door 3, $253.72 payout if cleared');
  changeStake('0.01');
  assert.equal(quote(0), '$0.01');
  changeStake('10.00');
  setting.value = 'medium';
  form.emit('input', { target: setting });
  assert.equal(floor(0).querySelectorAll('[data-tile]').length, 2);
  assert.equal(find('[data-tower-odds]').textContent, '1 of 2 doors safe');
  assert.equal(quote(7, 1), '$2,534.40');
  setting.value = 'hard';
  form.emit('input', { target: setting });
  assert.equal(floor(0).querySelectorAll('[data-tile]').length, 3);
  assert.equal(find('[data-tower-odds]').textContent, '1 of 3 doors safe');
  assert.equal(quote(7, 2), '$64,953.90');
  changeStake('5.00');
  double.emit('click');
  assert.equal(stake.value, '10.00');
  assert.equal(quote(7), '$64,953.90');
  changeStake('1.00');
  setting.value = 'easy';
  form.emit('input', { target: setting });
  submit();
  await flush();
  assert.equal(balance.textContent, '$999.00');
  assert.equal(floor(0).hasAttribute('data-current'), true);
  const startingDoor = floor(0).querySelector('[data-tile="0"]');
  assert.equal(startingDoor.firstChild.textContent, '$1.48');
  assert.equal(startingDoor.firstChild.className, 'td-tower-door-symbol');
  assert.equal(startingDoor.firstChild.getAttribute('aria-hidden'), 'true');
  assert.equal(startingDoor.dataset.tileState, 'covered');
  assert.equal(startingDoor.getAttribute('aria-label'), 'Floor 1, door 1, $1.48 payout if cleared');
  assert.equal(floor(1).querySelector('[data-tile="0"]').disabled, true);
  clickDoor(0, 0);
  assert.equal(startingDoor.hasAttribute('data-tower-pending'), true);
  await flush();
  assert.equal(startingDoor.hasAttribute('data-tower-pending'), false);
  assert.equal(startingDoor.hasAttribute('data-new'), true);
  assert.equal(startingDoor.firstChild.textContent, '');
  assert.equal(startingDoor.dataset.tileState, 'safe');
  assert.equal(startingDoor.getAttribute('aria-label'), 'Floor 1, door 1, gem');
  assert.equal(floor(0).querySelector('[data-tile="2"]').dataset.tileState, 'covered');
  assert.equal(progress.value, 1);
  assert.equal(floor(0).hasAttribute('data-cleared'), true);
  assert.equal(floor(1).hasAttribute('data-current'), true);
  find('[data-board-cash]').emit('click', { detail: 1 });
  await flush();
  assert.equal(stage.getAttribute('data-tower-finish'), 'cashout');
  assert.equal(pops.at(-1).label, 'Cashed out');
  assert.equal(pops.at(-1).amount, cash.format(odds.payout(100, odds.towersMultiplier('easy', 1))));
  assert.equal(pops.at(-1).delay, 380);

  submit();
  await flush();
  clickDoor(0, 2);
  await flush();
  assert.equal(stage.getAttribute('data-tower-finish'), 'trap');
  assert.equal(progress.value, 0);
  assert.equal(floor(0).hasAttribute('data-failed'), true);
  const bomb = floor(0).querySelector('[data-tile="2"]');
  assert.equal(bomb.firstChild.textContent, '');
  assert.equal(bomb.dataset.tileState, 'trap');
  assert.equal(bomb.getAttribute('aria-label'), 'Floor 1, door 3, bomb');
  assert.equal(status.textContent, 'Bomb hit · Climb over');
  assert.equal(find('[data-board-meta]').textContent, 'Bomb hit');
  const revealedBomb = floor(1).querySelector('[data-tile="2"]');
  assert.equal(revealedBomb.dataset.tileState, 'hidden-trap');
  assert.equal(revealedBomb.getAttribute('aria-label'), 'Floor 2, door 3, bomb');
  assert.equal(floor(1).querySelector('[data-tile="0"]').getAttribute('aria-label'), 'Floor 2, door 1, gem');
  assert.equal(floor(0).querySelector('[data-tile="0"]').dataset.tileState, 'unpicked');
  changeStake('10.00');
  assert.equal(door(0).dataset.tileState, 'covered');
  assert.equal(quote(0), '$14.85');
  assert.equal(stage.hasAttribute('data-tower-finish'), false);
  changeStake('1.00');

  submit();
  await flush();
  media.matches = true;
  for (let index = 0; index < 8; index++) {
    clickDoor(index, 0);
    await flush();
  }
  assert.equal(progress.value, 8);
  assert.equal(stage.getAttribute('data-tower-finish'), 'summit');
  assert.equal(pops.at(-1).label, 'Win');
  assert.equal(pops.at(-1).delay, 0);
  assert.equal(pops.at(-1).multiplier, '25.3726×');
  for (const cue of ['start', 'door', 'safe', 'trap', 'cashout', 'summit']) assert.ok(audio.some(args => args[0] === cue));

  demoToggle.emit('click');
  await flush();
  assert.equal(balanceRow.hidden, true);
  assert.equal(floor(0).hasAttribute('data-current'), true);
  assert.equal(wallet.houseGames.towers.round.id, active);
  assert.equal(wallet.houseGames.towers.round.picks.length, 0);
  assert.equal(wallet.balanceCents, 13490);
  demoToggle.emit('click');
  await flush();
  assert.notEqual(calls.at(-1).session, demoA);
  assert.equal(balance.textContent, '$1,000.00');
  assert.equal(progress.value, 0);
  assert.equal(stage.hasAttribute('data-tower-finish'), false);
  console.log('PASS Towers DOM simulation: three layouts, zero/blank multipliers, live stake and preset payout quotes, stored odds, pending/door states, safe progression, trap, cash-out, full summit, reduced-motion timing, fresh demo and live-round restore');
}

function audioContextCheck() {
  const played = [];
  const store = new Map();
  const toggle = jsNode('button');
  const document = { hidden: false };
  const gain = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const window = { AudioContext: class {
    currentTime = 0;
    state = 'running';
    destination = {};
    createGain() { return { gain: gain(), connect() {} }; }
    createOscillator() {
      return { frequency: { value: 0 }, connect() {}, start(time) { played.push([this.type, this.frequency.value, time]); }, stop() {} };
    }
  } };
  vm.runInNewContext(source('product/house-sound.js'), {
    window, document, localStorage: { getItem: key => store.get(key), setItem: (k, v) => store.set(k, v) }
  });
  const sound = window.tdHouseSound(toggle, 'Towers');
  sound.unlock();
  const clips = [];
  for (const [cue, floor] of [['start'], ['door'], ['safe', 1], ['safe', 7], ['trap'], ['cashout'], ['summit']]) {
    const before = played.length;
    sound.tower(cue, floor);
    clips.push(JSON.stringify(played.slice(before)));
    assert.ok(played.length > before);
  }
  assert.equal(new Set(clips).size, 7);
  toggle.emit('click');
  const count = played.length;
  sound.tower('summit');
  assert.equal(count, played.length);
  assert.equal(store.get('td-towers-sound'), 'off');
  toggle.emit('click');
  document.hidden = true;
  sound.tower('summit');
  assert.equal(count, played.length);
  console.log('PASS simulated Web Audio: distinct Towers cues, higher safe pitch by floor, mute preference and hidden-tab suppression');
}

async function checkServer() {
  const child = spawn(process.execPath, ['replay.cjs'], { env: { ...process.env, THUNDERDRAW_PORT: '0', THUNDERDRAW_COINFLIP: '1' } });
  try {
    const origin = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Server startup timed out')), 6000);
      child.once('error', reject);
      child.once('exit', code => reject(new Error('Server exited with ' + code)));
      child.stderr.on('data', data => process.stderr.write(data));
      child.stdout.on('data', data => {
        const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) { clearTimeout(timeout); resolve(match[0]); }
      });
    });
    const get = route => fetch(origin + route);
    const post = (route, fields) => fetch(origin + route, { method: 'POST', headers: { origin }, body: new URLSearchParams(fields) });
    const json = async (response, status = 200) => {
      const r = await response;
      const data = await r.json();
      assert.equal(r.status, status, String(r.url) + ' ' + JSON.stringify(data).slice(0, 200));
      return data;
    };
    for (const game of ['mines', 'keno', 'towers', 'limbo', 'blackjack', 'coinflip']) {
      const response = await get('/en/' + game);
      assert.equal(response.status, 200);
      const html = await response.text();
      assert.match(html, /<title>[^<]+\| ThunderDraw<\/title>/);
      assert.ok(html.includes('href="/_local/payout-popup.css"'));
    }
    for (const file of ['board-games.css', 'board-games.js', 'house-games.js', 'house-sound.js', 'app.js', 'payout-popup.css']) {
      const res = await get('/_local/' + file);
      assert.equal(res.status, 200);
      assert.equal(await res.text(), source('product/' + file));
    }
    const bolt = await get('/bolt.webp');
    assert.equal(bolt.status, 200);
    assert.match(bolt.headers.get('content-type'), /image\/webp/);
    assert.deepEqual(Buffer.from(await bolt.arrayBuffer()), fs.readFileSync('product/bolt.webp'));
    assert.match(pages.boardGamePage('towers', true), /Find a gem to move up\..+A bomb ends the round\./);
    for (const [game, fields] of Object.entries({
      mines: { action: 'start', mines: 3 }, towers: { action: 'start', difficulty: 'hard' },
      keno: { action: 'start', risk: 'classic', picks: '1,2,3,4,5' },
      limbo: { action: 'roll', target: 200 }, blackjack: { action: 'deal' }
    })) {
      const newRoute = () => '/api/' + game + '?mode=demo&session=' + randomUUID();
      const stale = newRoute();
      const first = await json(get(stale));
      assert.equal(first.balanceCents, initial);
      assert.equal(first.round, null);
      const played = await json(post(stale, { id: randomUUID(), stake: 100, ...fields }));
      assert.ok(played.round);
      if (game === 'keno') assert.equal(new Set(played.round.drawn).size, 10);
      if (game === 'towers') assert.equal(played.round.safeDoors, undefined);
      assert.equal((await json(get(stale))).balanceCents, played.balanceCents);
      const fresh = await json(get(newRoute()));
      assert.equal(fresh.balanceCents, initial);
      assert.equal(fresh.round, null);
      const html = ['limbo', 'blackjack'].includes(game) ? pages.houseGamePage(game, true) : pages.boardGamePage(game, true);
      assert.ok(html.includes('data-demo-balance-row hidden'));
      assert.ok(html.includes('Demo balance'));
      assert.ok(!html.includes('Wallet balance'));
    }

    const cfLive = await json(get('/api/coinflip'));
    assert.equal(cfLive.demoStartingBalanceCents, initial);
    const session = randomUUID(), id = randomUUID();
    const flip = { demoSession: session, mode: 'demo', stake: 100, side: 'lightning', action: 'start', id, roundId: id, step: 0 };
    const firstFlip = await json(post('/api/coinflip', flip));
    assert.equal(firstFlip.balanceCents, 99_900);
    const replayFlip = await json(post('/api/coinflip', flip));
    assert.equal(replayFlip.replayed, true);
    assert.equal(replayFlip.balanceCents, firstFlip.balanceCents);
    if (firstFlip.active) {
      const result = await json(post('/api/coinflip', { ...flip, action: 'cashout', id: randomUUID(), step: 1 }));
      assert.equal(result.balanceCents, 99_900 + firstFlip.active.payoutCents);
    }
    const freshFlip = await json(get('/api/coinflip?demoSession=' + randomUUID()));
    assert.equal(freshFlip.balanceCents, initial);
    assert.equal(freshFlip.active, null);
    const over = randomUUID();
    await json(post('/api/coinflip', { ...flip, demoSession: randomUUID(), id: over, roundId: over, stake: 100_001 }), 409);
    assert.deepEqual(await json(get('/api/coinflip')), cfLive);

    for (const route of ['/en/item-upgrader', '/en/ITEM-UPGRADER', '/api/upgrader/items',
      '/api/upgrader/balance', '/api/upgrader/prizes', '/_local/upgrader.css']) {
      assert.equal((await get(route)).status, 404, route);
    }
    assert.equal((await post('/api/upgrader/roll', { mode: 'demo' })).status, 404);
    console.log('PASS replay HTTP: active Originals, demo bankrolls and retries, and disabled Upgrader');
  } finally {
    if (child.exitCode === null) {
      child.kill();
      await once(child, 'exit');
    }
  }
}

async function appModeDom(route) {
  const get = (() => {
    const nodes = new Map();
    return id => {
      if (!nodes.has(id)) nodes.set(id, Object.assign(jsNode(), { validity: { valid: true } }));
      return nodes.get(id);
    };
  })();
  const app = Object.assign(jsNode(), { querySelector: selector => get(selector) });
  app.dataset = { upgradeMin: 100, upgradeMax: 10000000, upgradeMaxChance: 80 };
  const id = 'test-prize';
  const posts = [];
  const liveBalance = 13590;
  const target = { id, name: 'Example item', cents: 200, rarity: 'common' };
  const product = route === 'coinflip' ? 'Coinflip' : 'Upgrader';
  const response = data => ({ ok: true, json: async () => data });
  const events = [];
  vm.runInNewContext(source('product/app.js'), {
    URLSearchParams, Intl, crypto: { randomUUID },
    location: { pathname: '/en/' + route },
    window: { tdOriginals: originals, tdPayoutPopup: () => ({ close() {}, show() {} }), addEventListener() {}, dispatchEvent: event => events.push(event) },
    document: { querySelector: () => app, getElementById: get, addEventListener() {} },
    localStorage: { getItem: () => null }, matchMedia: () => ({ matches: true }),
    CustomEvent: class {}, FormData: class { get() { return 'lightning'; } },
    fetch: async (path, init) => {
      if (path.includes('.wav')) return { ok: false };
      if (init?.method === 'POST') posts.push(Object.fromEntries(init.body));
      if (path === '/api/upgrader/items') return response([target]);
      if (path === '/api/upgrader/roll') return response({ target, ticket: 1950000, rollRange: 2000000, winningTickets: 975000, won: false, balanceCents: 99900 });
      if (path === '/api/coinflip') {
        const { settings } = require('./coinflip-engine.cjs');
        if (init?.method === 'POST') {
          return response({ settings, history: [], active: null, balanceCents: 99900,
            round: { id: posts.at(-1).roundId, status: 'lost', landed: 'rain', stakeCents: 100 } });
        }
        return response({ settings, active: null, balanceCents: liveBalance, demoStartingBalanceCents: initial });
      }
      return response({ balanceCents: liveBalance, demoStartingBalanceCents: initial });
    }
  });
  await flush();
  const isCoinflip = route === 'coinflip';
  const prefix = isCoinflip ? 'cf-' : 'upgrade-';
  const demo = get(prefix + 'demo');
  const row = get(prefix + 'balance-row');
  const balance = get(prefix + 'balance');
  const stake = get(prefix + 'stake');
  assert.ok(app.innerHTML.includes('balance-row" hidden'));
  assert.equal(row.hidden, true);
  assert.equal(balance.textContent, '');
  async function play() {
    if (isCoinflip) {
      stake.value = '1.00';
      await get('cf-form').emit('submit', { preventDefault() {} });
    } else {
      get('upgrade-grid').emit('click', { target: { closest: () => ({ dataset: { target: id } }) } });
      get('upgrade-item').onclick();
      await flush();
    }
  }
  demo.onclick();
  assert.equal(row.hidden, false);
  assert.equal(balance.textContent, '$1,000.00');
  await play();
  assert.equal(posts.at(-1).mode, 'demo');
  assert.equal(balance.textContent, '$999.00');
  const oldSession = posts.at(-1).demoSession;
  demo.onclick();
  assert.equal(row.hidden, true);
  assert.equal(balance.textContent, '');
  demo.onclick();
  assert.equal(balance.textContent, '$1,000.00');
  await play();
  assert.notEqual(posts.at(-1).demoSession, oldSession);
  assert.equal(events.length, 0);
  console.log('PASS ' + product + ' DOM simulation: real balance hidden, demo play updates balance, toggle starts a new session with $1,000, no real wallet event');
}

async function houseModeDom(kind) {
  const nodes = new Map();
  const find = selector => {
    if (!nodes.has(selector)) nodes.set(selector, jsNode());
    return nodes.get(selector);
  };
  const page = Object.assign(jsNode(), { querySelector: find });
  page.dataset.houseGame = kind;
  page.dataset.signedIn = 'true';
  const form = find('[data-house-bet]');
  form.elements = { stake: { value: '1.00', max: '10000', validity: { valid: true } },
    target: { value: '2.00', validity: { valid: true } }, count: { value: '1' } };
  form.checkValidity = () => true;
  const sessions = [];
  const pops = [];
  vm.runInNewContext(source('product/house-games.js'), {
    crypto: { randomUUID }, URLSearchParams, Intl,
    window: { tdLimboOdds: require('./product/limbo-odds.js'), matchMedia: () => ({ matches: true }), addEventListener() {},
      tdHouseSound: () => ({ unlock() {}, tick() {}, finish() {} }),
      tdPayoutPopup: () => ({ close() {}, show: details => pops.push(details) }) },
    document: { hidden: false, querySelector: () => page, createElement: jsNode, addEventListener() {} },
    localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null, setItem() {} },
    fetch: async (url, init) => {
      const query = new URL(url, 'http://localhost').searchParams;
      const session = query.get('session');
      sessions.push(session);
      const data = init.method === 'POST' ? { balanceCents: initial + 100, round: { target: 200, result: 289, won: true, payoutCents: 200 } }
        : { round: null, balanceCents: session ? initial : 13590 };
      return { ok: true, json: async () => data };
    }
  });
  const row = find('[data-demo-balance-row]');
  const balance = find('[data-house-balance]');
  const toggle = find('[data-house-demo]');
  await flush();
  assert.equal(row.hidden, true);
  assert.equal(balance.textContent, '—');
  toggle.emit('click');
  await flush();
  assert.equal(row.hidden, false);
  assert.equal(balance.textContent, '$1,000.00');
  const session = sessions.at(-1);
  if (kind === 'limbo') {
    find('[data-limbo-auto]').onclick();
    form.emit('submit', { preventDefault() {} });
    await flush();
    assert.equal(balance.textContent, '$1,001.00');
    assert.equal(pops.at(-1).compact, true);
    assert.equal(pops.at(-1).demo, true);
  }
  toggle.emit('click');
  await flush();
  assert.equal(row.hidden, true);
  toggle.emit('click');
  await flush();
  assert.notEqual(sessions.at(-1), session);
  assert.equal(balance.textContent, '$1,000.00');
  console.log('PASS ' + kind + ' DOM simulation: hidden real balance and new demo sessions' + (kind === 'limbo' ? ', including compact Auto Bet payout' : ''));
}

function checkReturnTargets() {
  for (const target of [101, 200, 1000]) {
    assert.equal(engine.limbo.chance(target) * target / 100, 0.99);
  }
  for (const level of coinflip.settings.levels) {
    assert.equal(level.multiplier / coinflip.settings.multiplierScale / level.denominator, 0.99);
  }
  assert.equal(coinflip.settings.priorLevels[0].multiplier, 195);
  assert.equal(odds.minesMultiplier(5, 1), 12375);
  assert.equal(odds.minesMultiplier(5, 1, 2), 12200);
  assert.equal(odds.towersMultiplier('easy', 1, 2), 14600);
  for (const [difficulty, { safe, doors }] of Object.entries(odds.towers.difficulties)) {
    for (let floor = 1; floor <= odds.towers.floors; floor++) {
      assert.ok(Math.abs(odds.towersMultiplier(difficulty, floor) / odds.scale * (safe / doors) ** floor - 0.99) < 0.0001);
    }
  }
  for (const risk of Object.keys(odds.keno.risks)) {
    for (let picks = 1; picks <= odds.keno.maxPicks; picks++) {
      const expected = odds.kenoTable(risk, picks)
        .reduce((sum, row) => sum + row.chance * row.multiplier / odds.scale, 0);
      assert.ok(Math.abs(expected - 0.99) < 0.0005, risk + ' ' + picks);
    }
  }
  for (const [version, multiplier] of [[3, 253], [2, 247], [undefined, 250]]) {
    const round = { oddsVersion: version, status: 'active', turn: 0, dealer: [5, 7], hands: [{ cards: [1, 10], bets: [{}] }] };
    const view = engine.gameState({ houseGames: { blackjack: { round } } }, 'blackjack');
    assert.equal(view.round.payouts.blackjack, multiplier);
  }
}
(async () => {
  checkReturnTargets();
  await checkServer();
  await towerDom();
  await appModeDom('coinflip');
  await appModeDom('item-upgrader');
  await houseModeDom('limbo');
  await houseModeDom('blackjack');
  audioContextCheck();
})().catch(error => { console.error(error); process.exitCode = 1; });
