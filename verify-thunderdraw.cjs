'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const vm = require('node:vm');

const read = path => readFileSync(path, 'utf8');

async function checkServer() {
  const child = spawn(process.execPath, ['replay.cjs'], {
    env: { ...process.env, THUNDERDRAW_PORT: '0', THUNDERDRAW_COINFLIP: '1' },
    stdio: ['ignore', 'pipe', 'inherit']
  });
  try {
    const origin = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Replay startup timed out')), 6000);
      child.once('error', reject);
      child.once('exit', code => reject(new Error('Replay exited: ' + code)));
      child.stdout.on('data', data => {
        const match = String(data).match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) {
          clearTimeout(timeout);
          resolve(match[0]);
        }
      });
    });
    await Promise.all(['mines', 'coinflip', 'limbo', 'keno', 'towers', 'blackjack'].map(async game => {
      const res = await fetch(origin + '/en/' + game);
      assert.equal(res.status, 200, game);
      const body = await res.text();
      assert.match(body, /<title>[^<]+\| ThunderDraw<\/title>/);
      assert.ok(body.includes('href="/_local/payout-popup.css"'), game);
      assert.ok(body.includes('src="/_local/payout-popup.js"'), game);
      if (game === 'keno') {
        assert.equal([...body.matchAll(/data-tile="\d+"/g)].length, 40);
        assert.ok(body.includes('href="/_local/board-games.css"'));
      }
    }));
    // The captured provider's battle stream must stay disabled in the localhost replay.
    for (const chunk of ['08qthn9vq48sa', '2s_t36a_2al3o']) {
      const response = await fetch(origin + '/_next/static/immutable/chunks/' + chunk + '.js');
      assert.equal(response.status, 200);
      assert.match(await response.text(), /"BATTLE_LIST_WS_URL",0,""/);
    }
    assert.equal((await fetch(origin + '/en/item-upgrader')).status, 404);
    assert.equal((await fetch(origin + '/api/upgrader/balance')).status, 404);
    for (const name of ['board-games.css', 'payout-popup.css']) {
      const res = await fetch(origin + '/_local/' + name);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/css/);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(await res.text(), read('product/' + name));
    }
    const url = origin + '/api/keno?mode=demo&session=' + randomUUID();
    const initial = await fetch(url);
    assert.equal(initial.status, 200);
    const { balanceCents } = await initial.json();
    const roundResponse = await fetch(url, {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ id: randomUUID(), action: 'start', stake: '100', picks: '1,2,3,4,5', risk: 'classic' })
    });
    assert.equal(roundResponse.status, 200);
    const result = await roundResponse.json();
    assert.equal(result.round.drawn.length, 10);
    assert.equal(new Set(result.round.drawn).size, 10);
    assert.equal(result.balanceCents, balanceCents - 100 + result.round.payoutCents);
    console.log('PASS replay.cjs HTTP: six available Originals, disabled Upgrader, both patched CSS assets, Keno demo draw and balance accounting');
  } finally {
    child.kill();
  }
}

function makeNode() {
  const attributes = new Map();
  const listeners = new Map();
  return {
    children: [], dataset: {}, textContent: '', hidden: false, disabled: false,
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    addEventListener(name, handler) { listeners.set(name, handler); },
    emit(name, event = {}) { listeners.get(name)?.(event); },
    setAttribute(name, value) { attributes.set(name, value); },
    removeAttribute(name) { attributes.delete(name); },
    hasAttribute(name) { return attributes.has(name); },
    toggleAttribute(name, on) { if (on) attributes.set(name, ''); else attributes.delete(name); },
    focus() {}
  };
}

async function checkClientInNode() {
  const table = makeNode();
  table.querySelectorAll = () => table.children;
  const grid = makeNode();
  grid.children = Array.from({ length: 40 }, (_, index) => {
    const tile = makeNode();
    tile.dataset.tile = String(index);
    tile.closest = () => tile;
    return tile;
  });
  grid.querySelectorAll = () => grid.children;
  grid.querySelector = selector => grid.children[Number(selector.match(/="(\d+)"/)?.[1])];
  const tray = makeNode();
  tray.children = Array.from({ length: 10 }, makeNode);
  const stake = { value: '1.00', min: '1', validity: { valid: true } };
  const form = Object.assign(makeNode(), { elements: { stake, setting: { value: 'classic' } }, checkValidity: () => true });
  const stage = makeNode();
  const nodes = new Map([
    ['[data-keno-draw]', tray], ['[data-board-grid]', grid], ['[data-house-bet]', form],
    ['[data-board-paytable]', table], ['.td-board-stage', stage]
  ]);
  const page = Object.assign(makeNode(), {
    querySelector(selector) {
      if (!nodes.has(selector)) nodes.set(selector, makeNode());
      return nodes.get(selector);
    },
    querySelectorAll: () => []
  });
  page.dataset.boardGame = 'keno';

  const sounds = [];
  const round = {
    id: 'example', revision: 1, status: 'finished', result: 'win',
    risk: 'classic', stakeCents: 100, picks: [1, 2], hits: 1, drawn: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20],
    payoutCents: 128, multiplier: 12800
  };
  const window = {
    matchMedia: () => ({ matches: false }),
    addEventListener() {},
    tdHouseSound: () => ({ unlock() {}, finish() {}, kenoSelect() {}, kenoDraw: (...args) => sounds.push(args) })
  };
  const document = {
    hidden: false,
    querySelector: () => page,
    createElement: () => {
      const el = makeNode();
      const parts = new Map();
      el.querySelector = selector => {
        assert.ok(el.innerHTML?.includes(selector === 'button' ? '<button' : selector.slice(1, -1)));
        if (!parts.has(selector)) parts.set(selector, makeNode());
        return parts.get(selector);
      };
      return el;
    }
  };
  const timers = new Map();
  let timerId = 0;
  const context = vm.createContext({
    window, document, URLSearchParams, Intl, crypto,
    fetch: async (_url, init) => {
      const data = init.method === 'POST' ? { balanceCents: 10028, round } : { balanceCents: 10000 };
      if (init.method === 'POST') assert.equal(init.body.get('picks'), '1,2');
      return { ok: true, json: async () => data };
    },
    setTimeout: (callback, delay) => {
      if (delay < 300) return setImmediate(callback);
      timers.set(++timerId, callback);
      return timerId;
    },
    clearTimeout: id => timers.delete(id)
  });
  for (const name of ['originals-odds.js', 'board-odds.js', 'payout-popup.js', 'board-games.js']) {
    vm.runInContext(read('product/' + name), context, { filename: name });
  }
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  for (const tile of grid.children.slice(0, 2)) grid.emit('click', { target: tile, detail: 1 });
  form.emit('submit', { preventDefault() {} });
  for (let i = 0; i < 25 && !stage.children.length; i++) await flush();
  assert.deepEqual(grid.children.slice(0, 4).map(tile => tile.dataset.tileState), ['picked', 'match', 'covered', 'drawn']);
  assert.equal(grid.children[3].disabled, false);
  assert.deepEqual(tray.children.map(chip => chip.textContent), round.drawn);
  assert.deepEqual(tray.children.map(chip => chip.dataset.drawState), ['match', ...Array(9).fill('drawn')]);
  assert.deepEqual(sounds, round.drawn.map((number, index) => [number === 2, index]));
  const layer = stage.children[0];
  assert.equal(layer.hidden, false);
  assert.equal(layer.querySelector('[data-payout-heading]').textContent, 'Demo · Win');
  assert.equal(layer.querySelector('[data-payout-multiple]').textContent, '1.28×');
  assert.equal(layer.querySelector('[data-payout-value]').textContent, '$1.28');
  layer.querySelector('button').emit('click');
  assert.equal(layer.hidden, true);
  console.log('PASS Node DOM simulation: Keno picks and ordered reveal, all grid and tray states, hit/miss sound calls, formatted win and close button');

  const popupStage = makeNode();
  const popup = window.tdPayoutPopup(popupStage);
  popup.show({ label: 'Payout', amount: '$8.46', multiplier: '84.65×', demo: true, compact: true });
  const compact = popupStage.children[0];
  assert.equal(compact.hasAttribute('data-compact'), true);
  assert.equal(compact.hasAttribute('data-return'), true);
  assert.equal(compact.querySelector('[data-payout-multiple]').textContent, '84.65×');
  assert.equal(compact.querySelector('[data-payout-heading]').textContent, 'Demo · Payout');
  let propagationStopped = false;
  compact.emit('keydown', { key: 'Escape', stopPropagation() { propagationStopped = true; } });
  assert.equal(compact.hidden, true);
  assert.equal(propagationStopped, true);
  popup.show({ label: 'Cashed out', amount: '$5.26', multiplier: '5.26×', item: 'Demo prize', delay: 440 });
  assert.equal(compact.hidden, true);
  assert.equal(compact.hasAttribute('data-compact'), false);
  assert.equal(compact.hasAttribute('data-return'), false);
  assert.equal(compact.querySelector('[data-payout-detail]').hidden, false);
  [...timers.values()][0]();
  assert.equal(compact.hidden, false);
  assert.equal(compact.querySelector('[data-payout-heading]').textContent, 'Cashed out');
  popup.close();
  assert.equal(compact.hidden, true);
  console.log('PASS Node DOM simulation: regular and compact popup flags, outcome labels, optional detail, delayed reveal and Escape dismissal');
}

(async () => {
  await checkServer();
  await checkClientInNode();
})().catch(error => { console.error(error); process.exitCode = 1; });
