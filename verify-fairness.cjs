'use strict';

const assert = require('node:assert/strict');
const { createHash, createHmac, randomUUID, webcrypto } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runInNewContext } = require('node:vm');
const { createAccounts } = require('./accounts.cjs');
const { rewardPackLadder } = require('./levels.cjs');
const { withFreePackOdds, openingReelChunk } = require('./pack-opening.cjs');
const catalog = require('./catalog.json');

function checkProof(proof, ticket, seed) {
  assert.equal(proof.precommitted, true);
  assert.equal(proof.id, ticket.id);
  assert.equal(proof.game, ticket.game);
  assert.equal(proof.clientSeed, seed);
  const key = Buffer.from(proof.serverSeed, 'hex');
  assert.equal(createHash('sha256').update(key).digest('hex'), ticket.commitment);
  assert.ok(proof.draws.length);
  for (const [index, entry] of proof.draws.entries()) {
    const mac = retry => createHmac('sha256', key).update(JSON.stringify([proof.game, proof.id, seed, index, retry])).digest();
    if (entry.hex !== undefined) {
      assert.equal(mac(0).toString('hex').slice(0, 16), entry.hex);
    } else {
      let ticketValue;
      let retry = 0;
      do { ticketValue = mac(retry++).readUIntBE(0, 6); } while (ticketValue >= 2 ** 48 - (2 ** 48 % entry.range));
      assert.equal(ticketValue % entry.range, entry.value);
    }
  }
}

function browserVerifier() {
  const dummy = { setAttribute() {}, querySelector() { return dummy; }, append() {} };
  const window = {};
  runInNewContext(fs.readFileSync('product/fairness.js', 'utf8'), {
    document: { createElement: () => dummy, body: dummy },
    window, TextEncoder, Uint8Array, crypto: webcrypto,
    location: { pathname: '/en/limbo', search: '' }, URLSearchParams
  });
  return window.tdFairness.verify;
}

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-fairness-'));
  let server;
  try {
    for (const file of fs.readdirSync('.').filter(name => /\.(cjs|json)$/.test(name))) fs.copyFileSync(file, path.join(dir, file));
    for (const item of ['product', 'mirror', 'browser']) fs.symlinkSync(path.resolve(item), path.join(dir, item), 'dir');
    const accountDir = path.join(dir, '.td-accounts');
    const accounts = createAccounts(accountDir);
    const login = { email: 'fair-fixture@example.test', password: 'fixture-only-password' };
    const account = await accounts.signUp(new URLSearchParams({ ...login, name: 'Fairness Test', acceptTerms: '1', termsVersion: require('./terms-version.cjs').termsVersion }));
    fs.writeFileSync(path.join(accountDir, account.id + '.json'), JSON.stringify({ balanceCents: 200000, prizes: [], wageredExactCents: '100000' }));
    fs.writeFileSync(path.join(accountDir, 'rewards-start.json'), '{"startedAt":1}');
    server = spawn(process.execPath, ['replay.cjs'], { cwd: dir, env: { ...process.env, THUNDERDRAW_PORT: '0' } });
    server.stderr.on('data', data => process.stderr.write(data));
    const [chunk] = await once(server.stdout, 'data');
    const origin = chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    let cookie;
    const req = (route, method = 'GET', data, headers = {}, authorized = true) => fetch(origin + route, {
      method, redirect: 'manual', headers: { Origin: origin, ...(authorized && cookie ? { Cookie: cookie } : {}), ...headers },
      body: data && new URLSearchParams(data)
    });
    const session = await req('/auth/signin', 'POST', login);
    assert.equal(session.status, 303);
    cookie = session.headers.get('set-cookie').split(';')[0];
    const json = async response => {
      response = await response;
      const body = await response.json();
      assert.equal(response.status, 200, JSON.stringify(body));
      return body;
    };
    const seed = 'player-selected-seed';
    async function prepare(game) {
      const ticket = await json(await req('/api/fairness/commit?game=' + game, 'POST'));
      assert.equal(ticket.serverSeed, undefined);
      return { ticket, headers: { 'X-TD-Fair-Commitment': ticket.id, 'X-TD-Client-Seed': seed } };
    }
    const release = async (game, fields, finish) => {
      const { ticket, headers } = await prepare(game);
      const id = randomUUID();
      let result = await json(await req('/api/' + game, 'POST', { id, ...fields }, headers));
      if (result.round.status === 'active') {
        assert.equal(result.fairness.commitment, ticket.commitment);
        assert.equal(result.fairness.serverSeed, undefined);
        assert.equal(result.fairness.draws, undefined);
        const current = await json(await req('/api/' + game));
        assert.equal(current.fairness.serverSeed, undefined);
        result = await finish(result.round);
      }
      checkProof(result.fairness, ticket, seed);
      return result.fairness;
    };
    const limbo = await release('limbo', { action: 'roll', stake: 100, target: 200 });
    const verify = browserVerifier();
    assert.equal(await verify(limbo), true);
    assert.equal(await verify({ ...limbo, draws: [{ hex: '0'.repeat(16) }] }), false);
    await release('keno', { action: 'start', stake: 100, risk: 'classic', picks: '1,2,3' });
    await release('blackjack', { action: 'deal', stake: 100 }, round =>
      json(req('/api/blackjack', 'POST', { action: 'stand', id: randomUUID(), roundId: round.id, revision: round.revision })));
    for (const [game, options] of [['mines', { mines: 3 }], ['towers', { difficulty: 'easy' }]]) {
      await release(game, { action: 'start', stake: 100, ...options }, async round => {
        const reveal = await json(await req('/api/' + game, 'POST', { action: 'reveal', id: randomUUID(),
          roundId: round.id, revision: round.revision, tile: 0 }));
        if (reveal.round.status === 'finished') return reveal;
        assert.equal(reveal.fairness.serverSeed, undefined);
        return json(await req('/api/' + game, 'POST', { action: 'cashout', id: randomUUID(),
          roundId: round.id, revision: reveal.round.revision }));
      });
    }
    const flip = await prepare('coinflip');
    const flipId = randomUUID();
    const flipped = await json(await req('/api/coinflip', 'POST', { action: 'start', mode: 'balance',
      stake: 100, step: 0, side: 'rain', id: flipId, roundId: flipId }, flip.headers));
    checkProof(flipped.round.fairness, flip.ticket, seed);

    const base = rewardPackLadder(catalog)[0];
    const weighted = withFreePackOdds(base);
    const minimum = Math.min(...weighted.drops.map(item => item.cents));
    assert.equal(weighted.drops.filter(item => item.cents === minimum).reduce((sum, item) => sum + item.weight, 0), weighted.weight * .9);
    const freeOdds = await json(await req('/api/fairness/pack?id=' + base.id + '&reward=welcome'));
    assert.deepEqual(freeOdds.drops.map(item => item.weight), weighted.drops.map(item => item.weight));
    const cashOdds = await json(await req('/api/fairness/pack?id=' + base.id));
    assert.deepEqual(cashOdds.drops.map(item => item.weight), base.drops.map(item => item.weight));

    const beforeOpen = (await json(await req('/api/account/wallet'))).cashBalanceCents;
    const ready = await prepare('packs');
    const wrongSession = await req('/api/packs/' + base.id + '/open?preview=1', 'POST', undefined, ready.headers, false);
    assert.equal(wrongSession.status, 409);
    const opened = await json(await req('/api/packs/' + base.id + '/open', 'POST', undefined, { ...ready.headers, 'X-Open-Request': randomUUID() }));
    checkProof(opened.fairness, ready.ticket, seed);
    assert.equal(opened.balanceCents, beforeOpen - base.cents + opened.cents);
    assert.equal(opened.accountSaved, false);
    assert.equal(opened.cashPayout, opened.cents);
    assert.deepEqual((await json(await req('/api/fairness/latest?game=packs&id=' + base.id))).fairness, opened.fairness);
    const walletFile = path.join(accountDir, account.id + '.json');
    const readWallet = () => JSON.parse(fs.readFileSync(walletFile, 'utf8'));
    const borrowedPack = catalog.find(pack => pack.id === 3);
    for (const percent of [20, 50, 80]) {
      const before = readWallet();
      const commit = await prepare('packs');
      const headers = { ...commit.headers, 'X-Open-Request': randomUUID() };
      const route = '/api/packs/' + borrowedPack.id + '/open?borrow=' + percent;
      const borrowed = await json(await req(route, 'POST', undefined, headers));
      checkProof(borrowed.fairness, commit.ticket, seed);
      assert.equal(borrowed.borrowing.stake, Math.ceil(borrowedPack.cents * (100 - percent) / 100));
      assert.equal(borrowed.borrowing.payout, Math.floor(borrowed.cents * (100 - percent) / 100));
      assert.equal(borrowed.balanceCents, before.balanceCents - borrowed.borrowing.stake + borrowed.borrowing.payout);
      assert.equal(borrowed.accountSaved, false);
      assert.deepEqual(readWallet().prizes, before.prizes);

      const restored = await json(await req(route, 'POST', undefined, headers));
      assert.equal(restored.replayed, true);
      assert.deepEqual(restored.borrowing, borrowed.borrowing);
      assert.equal(restored.balanceCents, borrowed.balanceCents);
    }
    for (const query of ['borrow=19', 'borrow=81', 'borrow=50&preview=1', 'borrow=50&streamer=1']) {
      assert.equal((await req('/api/packs/3/open?' + query, 'POST')).status, 400, query);
    }
    const opening = await req('/en/mystery-boxes/3');
    assert.match(await opening.text(), /<link rel="stylesheet" href="\/_local\/pack-opening\.css">/);
    const reel = await req(openingReelChunk);
    assert.equal(reel.status, 200);
    assert.match(await reel.text(), /sideBlurEnabled:!packReel/);
    const claimed = await prepare('rewards');
    const rewardHeaders = { ...claimed.headers, Accept: 'application/json', 'X-Open-Request': randomUUID() };
    const reward = await json(await req('/api/account/rewards', 'POST', { action: 'welcome' }, rewardHeaders));
    assert.equal(reward.items.length, 3);
    assert.equal(reward.fairness.draws.length, 3);
    checkProof(reward.fairness, claimed.ticket, seed);
    const retried = await json(await req('/api/account/rewards', 'POST', { action: 'welcome' }, rewardHeaders));
    assert.deepEqual(retried.fairness, reward.fairness);

    const created = await req('/_saved/apiv1.sharkdraw.com/api/fight/save', 'POST', {
      'boxs[0]': base.id, 'boxs[1]': base.id, num: 2, person_team: 0, mode: 3, fast: 0, type: 0, finally: 0
    });
    const roomPath = created.headers.get('x-local-battle-location');
    assert.ok(roomPath);
    const api = roomPath.replace('/en/case-battles/', '/_local/battle/');
    const waiting = await json(await req(api));
    assert.equal(waiting.fairness.serverSeed, undefined);
    assert.equal(waiting.fairnessTicket, undefined);
    const settled = await json(await req(api, 'POST', undefined, { 'X-TD-Client-Seed': seed }));
    checkProof(settled.fairness, waiting.fairness, seed);
    assert.equal(settled.fairness.draws.length, 5);
    for (const route of ['/en/coinflip', '/en/mines', '/en/towers', '/en/blackjack', '/en/keno', '/en/limbo',
      '/en/raffles', '/en/mystery-boxes/' + base.id, roomPath]) {
      const page = await req(route);
      assert.equal(page.status, 200, route);
      assert.match(await page.text(), /src="\/_local\/fairness\.js"/, route);
    }
    assert.equal((await req('/_local/fairness.js')).status, 200);
    assert.equal((await req('/_local/fairness.css')).status, 200);
    console.log('PASS commitment, browser verifier, active secret protection, all six Originals, paid and free packs, Borrow settlement and retries, and Jackpot battle proof.');
  } finally {
    if (server && server.exitCode === null) { server.kill(); await once(server, 'exit'); }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
