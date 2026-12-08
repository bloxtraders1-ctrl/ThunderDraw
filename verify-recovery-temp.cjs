'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { generateKeyPairSync, randomUUID, sign } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { newSecret, recoveryCodes } = require('./profile-security.cjs');
const { termsVersion } = require('./terms-version.cjs');

const renderHost = 'thunderdraw-fixture.onrender.com';
const customOrigin = 'https://thunderdraw.example.invalid';
const googleClientId = 'fixture.apps.googleusercontent.com';
const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'thunderdraw-render-'));
const credentials = { email: 'render-fixture@example.invalid', password: randomUUID() };
const env = {
  ...process.env, NODE_ENV: 'production', RENDER: 'true',
  RENDER_EXTERNAL_URL: 'https://' + renderHost,
  THUNDERDRAW_DATA_DIR: dataDirectory,
  THUNDERDRAW_CASH_PLAY_ENABLED: '0',
  THUNDERDRAW_RESET_ACTIVITY: '0', ENABLE_REAL_MONEY: 'true',
  ENABLE_CRYPTO_DEPOSITS: 'true', ENABLE_WITHDRAWALS: 'true', ENABLE_CREATOR_CASHOUTS: 'true', ENABLE_MANUAL_CASHIER: 'true',
  THUNDERDRAW_GOOGLE_CLIENT_ID: googleClientId, THUNDERDRAW_GOOGLE_CLIENT_SECRET: randomUUID(),
};
let child;
let port;
let origin;
let cookie;

function verifyPackBalanceDisplay() {
  const fields = [{ textContent: '0.00' }, { textContent: '0.00' }];
  const events = [];
  const result = { cashBalanceCents: 12345, balanceCents: 100, cashPayout: 500, borrowing: { payout: 500, percent: 20 } };
  const document = {
    getElementById: id => id === 'td-pack-context' ? { textContent: JSON.stringify({ packId: 3 }) } : null,
    querySelectorAll: selector => selector === '[data-wallet-balance]' ? fields : [],
    createElement() { assert.fail('A cash payout should not spawn a bottom notice.'); },
  };
  const window = { dispatchEvent: event => events.push(event) };
  vm.runInNewContext(fs.readFileSync('product/pack-opening.js', 'utf8'), {
    window, document, Intl, URLSearchParams, crypto: { randomUUID },
    CustomEvent: class { constructor(type, { detail }) { Object.assign(this, { type, detail }); } },
    fetch: async () => ({ ok: true, json: async () => result }),
  });
  return window.thunderDrawOpening.open().then(() => {
    window.thunderDrawOpening.presentPayout();
    assert.deepEqual(fields.map(field => field.textContent), ['123.45', '123.45']);
    assert.equal(events[0].type, 'td:wallet-balance');
    assert.equal(events[0].detail, 12345);
  });
}

function verifyWalletPopup() {
  const handlers = new Map();
  const views = ['deposit', 'withdraw', 'history'].map(walletView => ({ dataset: { walletView } }));
  const dialog = {
    open: false,
    querySelectorAll: selector => selector === '[data-wallet-view]' ? views : [],
    querySelector: () => null,
    showModal() { this.open = true; },
  };
  const document = {
    getElementById: () => dialog,
    querySelector: () => null,
    addEventListener: (name, handler, capture) => handlers.set(name, { handler, capture }),
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'product/wallet.js'), 'utf8'),
    { document, window: { addEventListener() {} } });
  const opener = { dataset: { openDeposit: 'history' } };
  const { handler, capture } = handlers.get('click');
  assert.equal(capture, true);
  let cancelled = false;
  handler({ target: { closest: selector => selector === '[data-open-deposit]' ? opener : null },
    preventDefault() { cancelled = true; }, stopImmediatePropagation() {} });
  assert.equal(dialog.open, true);
  assert.equal(cancelled, true);
  assert.deepEqual(views.map(view => view.hidden), [true, true, false]);
}

async function start(serviceOrigin) {
  origin = serviceOrigin;
  const socket = net.createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const testPort = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  child = spawn(process.execPath, ['replay.cjs'], {
    env: { ...env, PORT: String(testPort), THUNDERDRAW_PUBLIC_ORIGIN: serviceOrigin }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  port = await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('Render service did not start')), 7000);
    let buffer = '';
    child.once('exit', code => {
      clearTimeout(deadline);
      reject(new Error('Render service exited: ' + code));
    });
    child.stdout.on('data', chunk => {
      buffer += chunk;
      const match = buffer.match(/Server running on port (\d+)/);
      if (!match) return;
      clearTimeout(deadline);
      resolve(Number(match[1]));
    });
  });
}

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child, 'exit');
  child.kill();
  await closed;
}

function send(route, options = {}) {
  const { body, headers, eventStream = false } = options;
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: route,
      method: body === undefined ? 'GET' : 'POST',
      headers: { host: new URL(origin).host, origin, accept: 'application/json',
        ...(cookie && { cookie }), ...headers } }, res => {
      let text = '';
      const result = () => ({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
      res.setEncoding('utf8');
      res.on('error', reject);
      res.on('data', data => {
        text += data;
        if (eventStream && text.includes('event: room')) {
          res.destroy();
          resolve(result());
        }
      });
      res.on('end', () => resolve(result()));
    });
    req.on('error', reject);
    req.setTimeout(5000, () => req.destroy(new Error('Timed out: ' + route)));
    req.end(body === undefined ? undefined : new URLSearchParams(body).toString());
  });
}

async function verifyGoogleCallback() {
  const { createAccounts } = require('./accounts.cjs');
  const { createGoogleAuth } = require('./google-auth.cjs');
  const directory = path.join(dataDirectory, 'google-test');
  const profiles = createAccounts(directory);
  const auth = createGoogleAuth(profiles, undefined, undefined, {
    secureCookies: true, clientId: googleClientId, clientSecret: 'disposable-client-secret',
  });
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture', use: 'sig', alg: 'RS256' };
  const actualFetch = global.fetch;
  const subject = 'google-fixture-subject';
  let destination;
  let email = 'google-profile@example.invalid';
  let emailVerified = true;
  let subjectForToken = subject;
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const response = () => ({
    cookies: [],
    appendHeader(name, value) { assert.equal(name, 'Set-Cookie'); this.cookies.push(value.split(';')[0]); },
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body) { this.body = body; },
  });
  global.fetch = async (url, init) => {
    if (url === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [key] });
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    assert.equal(init.body.get('redirect_uri'), customOrigin + '/auth/google/callback');
    const payload = encode({
      aud: googleClientId, iss: 'https://accounts.google.com', sub: subjectForToken,
      exp: Math.floor(Date.now() / 1000) + 600, nonce: destination.searchParams.get('nonce'),
      email_verified: emailVerified, email, name: 'Google Fixture',
    });
    const encoded = encode({ keyType: 'RSA', alg: 'RS256', kid: 'fixture' }) + '.' + payload;
    return Response.json({ id_token: encoded + '.' + sign('RSA-SHA256', Buffer.from(encoded), privateKey).toString('base64url') });
  };
  async function oauth(signup) {
    const started = response();
    auth.start({ headers: {} }, started, customOrigin,
      new URLSearchParams({ acceptTerms: '1', termsVersion, mode: 'signup' }), signup);
    destination = new URL(signup ? JSON.parse(started.body).location : started.headers.Location);
    const completed = response();
    const req = { headers: { cookie: started.cookies[0] } };
    const params = new URLSearchParams({ code: 'test-code', state: destination.searchParams.get('state') });
    await auth.finish(req, completed, customOrigin, params);
    const replay = response();
    await auth.finish(req, replay, customOrigin, params);
    assert.match(replay.headers.Location, /status=expired/);
    return completed;
  }
  try {
    assert.match((await oauth(false)).headers.Location, /status=googleAccountRequired/);
    assert.equal(profiles.list().length, 0);
    const created = await oauth(true);
    const profile = auth.session({ headers: { cookie: created.cookies.find(value => value.startsWith('__Host-td_session=')) } });
    assert.equal(profile.email, email);
    assert.equal(profile.consent.termsVersion, termsVersion);
    assert.equal(profile.consent.ageSelfAttested, true);
    assert.equal((await oauth(false)).headers.Location, '/en/account');
    subjectForToken = 'new-subject-same-email';
    assert.match((await oauth(true)).headers.Location, /status=duplicate/);
    email = 'unverified@example.invalid';
    emailVerified = false;
    assert.match((await oauth(true)).headers.Location, /status=googleEmail/);
    assert.equal(profiles.list().length, 1);
  } finally {
    global.fetch = actualFetch;
  }
}

async function run() {
  await verifyPackBalanceDisplay();
  const vip = require('./vip.cjs');
  const { vipPage } = require('./vip-page.cjs');
  const end = Date.UTC(2026, 11, 16);
  assert.equal(vip.minimumVipDeposit(Date.UTC(2026, 11, 6, 23, 59)), 150000);
  assert.equal(vip.minimumVipDeposit(Date.UTC(2026, 11, 7)), 75000);
  assert.equal(vip.minimumVipDeposit(end - 1), 75000);
  assert.equal(vip.minimumVipDeposit(end), 150000);
  const eligibilityFixture = { deposits: [{ cents: 75000 }] };
  assert.equal(vip.eligible(eligibilityFixture, end - 1), true);
  assert.equal(vip.eligible(eligibilityFixture, end), false);
  assert.deepEqual(vip.bountyTiers.slice(0, 2), [{ target: 25000000, reward: 125000 }, { target: 50000000, reward: 250000 }]);
  assert.match(vipPage(null, {}, { now: end - 1 }), /VIP offer through 15 December/);
  assert.doesNotMatch(vipPage(null, {}, { now: end }), /VIP offer through 15 December/);
  verifyWalletPopup();
  await verifyGoogleCallback();
  const unsafe = spawnSync(process.execPath, ['replay.cjs'], {
    env: { ...env, THUNDERDRAW_PUBLIC_ORIGIN: 'http://invalid.example' }, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(unsafe.status, 1);
  assert.match(unsafe.stderr, /THUNDERDRAW_PUBLIC_ORIGIN/);

  await start('https://' + renderHost);
  const health = await send('/healthz');
  assert.deepEqual(health.json(), { status: 'ok', environment: 'render', paymentsEnabled: false });
  assert.equal((await send('/en', { headers: { host: 'unrecognized.invalid' } })).status, 403);
  const homepage = await send('/en');
  assert.equal(homepage.status, 200);
  assert.match(homepage.text, /Continue with Google/);
  const oauth = await send('/auth/google/start');
  assert.equal(oauth.status, 303);
  const consent = new URL(oauth.headers.location);
  assert.equal(consent.origin, 'https://accounts.google.com');
  assert.equal(consent.searchParams.get('client_id'), googleClientId);
  assert.equal(consent.searchParams.get('redirect_uri'), origin + '/auth/google/callback');
  assert.equal(consent.searchParams.get('code_challenge_method'), 'S256');
  assert.match(oauth.headers['set-cookie'][0], /^__Host-td_google_flow=.*; SameSite=Lax; Secure$/);
  const callback = await send('/auth/google/callback?state=unrecognized');
  assert.equal(callback.headers.location, '/en/account?status=expired');
  const consentFields = { acceptTerms: '1', termsVersion, returnTo: '/en/mystery-boxes' };
  assert.match(homepage.text, /data-google-signup-form/);
  assert.match(homepage.text, /data-google-signup-form>[\s\S]*?<button class="td-google-button" type="submit">Continue with Google/);
  assert.doesNotMatch(homepage.text, /<summary>Sign up with Google<\/summary>/);
  const missingConsent = await send('/auth/google/signup', { body: {} });
  assert.equal(missingConsent.status, 400);
  assert.equal(missingConsent.headers['set-cookie'], undefined);
  assert.equal((await send('/auth/google/signup', { body: consentFields, headers: { origin: 'https://outside.invalid' } })).status, 403);
  const googleSignup = await send('/auth/google/signup', { body: consentFields });
  assert.equal(googleSignup.status, 200);
  assert.equal(new URL(googleSignup.json().location).searchParams.get('redirect_uri'), origin + '/auth/google/callback');
  assert.match(googleSignup.headers['set-cookie'][0], /^__Host-td_google_flow=/);


  const signup = await send('/auth/signup', { body: {
    ...credentials, name: 'Hosted Fixture', acceptTerms: '1', termsVersion,
  } });
  assert.equal(signup.status, 200, signup.text);
  assert.match(signup.headers['set-cookie'][0], /^__Host-td_session=.*; HttpOnly; SameSite=Lax; Secure$/);
  cookie = signup.headers['set-cookie'][0].split(';')[0];
  for (const route of ['/auth/deposit', '/auth/withdraw-cash', '/auth/withdraw-affiliate', '/auth/google/start']) {
    assert.equal((await send(route, { body: { amount: '20' } })).status, 403, route);
  }
  const recipientPassword = randomUUID();
  const recipientSignup = await send('/auth/signup', { headers: { cookie: '' }, body: {
    email: 'recipient@example.invalid', password: recipientPassword, name: 'Tip Receiver', acceptTerms: '1', termsVersion,
  } });
  assert.equal(recipientSignup.status, 200, recipientSignup.text);
  const recipientCookie = recipientSignup.headers['set-cookie'][0].split(';')[0];
  const wallet = await send('/en/wallet');
  assert.equal(wallet.status, 200, wallet.headers.location);
  assert.match(wallet.text, /Cash wallet is currently unavailable/);
  assert.doesNotMatch(wallet.text, /Virtual balance|Send a tip|1,000\.00/);
  assert.equal((await send('/auth/tip', { body: { username: 'Tip Receiver', amount: '12.50', id: randomUUID() } })).status, 403);
  assert.equal((await send('/api/account/wallet')).status, 503);
  const accountsPath = path.join(dataDirectory, '.td-accounts');
  const profiles = JSON.parse(fs.readFileSync(path.join(accountsPath, 'profiles.json'), 'utf8'));
  const fixture = profiles.find(profile => profile.email === credentials.email);
  const fixturePath = path.join(accountsPath, fixture.id + '.json');
  const tester = fs.existsSync(fixturePath) ? JSON.parse(fs.readFileSync(fixturePath, 'utf8')) : {};
  tester.balanceCents = 100000;
  tester.wageredExactCents = '20000';
  tester.controls = { limits: {}, ...(tester.controls || {}), role: 'tester' };
  fs.writeFileSync(fixturePath, JSON.stringify(tester));

  const creator = profiles.find(profile => profile.email === 'recipient@example.invalid');
  const creatorPath = path.join(accountsPath, creator.id + '.json');
  const creatorWallet = fs.existsSync(creatorPath) ? JSON.parse(fs.readFileSync(creatorPath, 'utf8')) : {};
  creatorWallet.balanceCents = 100000;
  creatorWallet.controls = { limits: {}, role: 'streamer' };
  fs.writeFileSync(creatorPath, JSON.stringify(creatorWallet));
  for (const action of ['withdraw-balance', 'cashout']) {
    const response = await send('/api/streamer/action', { body: { action }, headers: { cookie: recipientCookie } });
    assert.equal(response.status, 403, action);
    assert.match(response.json().message, /cashouts are unavailable/);
  }

  const rules = async (game, cookieOverride) => {
    const result = await send('/api/fairness/rules?game=' + game, { headers: { cookie: cookieOverride } });
    assert.equal(result.status, 200);
    return result.json();
  };
  for (const game of ['coinflip', 'upgrader', 'limbo', 'keno']) {
    assert.deepEqual(await rules(game, cookie), await rules(game, recipientCookie), game);
  }
  const pack = (await send('/api/packs/3')).json();
  const preview = await send('/api/packs/3/open?preview=1', { body: {} });
  assert.equal(preview.status, 200, preview.text);
  const previewItem = preview.json();
  assert.equal(previewItem.fairness.draws.length, 1);
  let ticket = previewItem.fairness.draws[0].value;
  const expectedDrop = pack.drops.find(drop => (ticket -= drop.weight) < 0);
  assert.equal(previewItem.name, expectedDrop.name);
  assert.equal(previewItem.cents, expectedDrop.cents);
  for (const endpoint of ['limbo', 'mines', 'blackjack', 'keno', 'towers']) {
    assert.equal((await send('/api/' + endpoint)).status, 403, endpoint);
    const demo = await send('/api/' + endpoint + '?mode=demo&session=' + randomUUID());
    assert.equal(demo.status, 200, endpoint);
    assert.equal(demo.json().balanceCents, 100000, endpoint);
  }
  const flipId = randomUUID();
  const flip = { id: flipId, roundId: flipId, side: 'lightning', stake: '100', step: '0', action: 'start' };
  assert.equal((await send('/api/coinflip', { body: { ...flip, mode: 'balance' } })).status, 403);
  const coinDemo = await send('/api/coinflip', { body: { ...flip, mode: 'demo', demoSession: randomUUID() } });
  assert.equal(coinDemo.status, 200, coinDemo.text);
  const limboPage = await send('/en/limbo');
  assert.match(limboPage.text, /<html data-td-demo-only/);
  const roll = { action: 'roll', stake: '20000', target: '200', id: randomUUID() };
  assert.equal((await send('/api/limbo', { body: roll })).status, 403);
  assert.equal((await send('/api/packs/3/open', { body: {} })).status, 403);
  assert.equal((await send('/api/account/rewards', { body: { action: 'welcome' } })).status, 403);
  const limboDemo = '/api/limbo?mode=demo&session=' + randomUUID();
  const demoWallet = await send(limboDemo);
  assert.equal(demoWallet.json().balanceCents, 100000);
  const round = await send(limboDemo, { body: roll });
  assert.equal(round.status, 200, round.text);
  assert.ok(Number.isSafeInteger(round.json().balanceCents));
  assert.equal(JSON.parse(fs.readFileSync(fixturePath, 'utf8')).balanceCents, 100000);
  const message = 'Hello from the Render test.';
  assert.equal((await send('/api/live-chat', { body: { message } })).status, 200);
  const battle = await send('/_saved/apiv1.sharkdraw.com/api/fight/save', {
    body: { 'boxs[0]': 3, num: 2, person_team: 0, mode: 0, fast: 0, type: 0, finally: 0 },
  });
  assert.equal(battle.status, 200, battle.text);
  const battlePath = battle.headers['x-local-battle-location'];
  await stop();

  env.THUNDERDRAW_ADMIN_IDS = fixture.id;
  env.THUNDERDRAW_STAGING_ADMIN_ID = creator.id;
  await start(customOrigin);
  const alternate = await send('/auth/google/start', { headers: { host: renderHost } });
  assert.equal(alternate.headers.location, customOrigin + '/auth/google/start');
  const login = await send('/auth/signin', { body: credentials });
  assert.equal(login.status, 200, login.text);
  cookie = login.headers['set-cookie'][0].split(';')[0];
  assert.equal((await send('/api/account/wallet')).status, 503);
  assert.equal((await send(limboDemo)).json().balanceCents, 100000);
  const resumedBattle = await send('/_local/battle/' + battlePath.split('/').pop());
  assert.equal(resumedBattle.status, 200);
  assert.equal(resumedBattle.json().preview, true);
  assert.equal((await send('/_local/battle/' + battlePath.split('/').pop(), { body: {} })).status, 200);
  assert.equal(JSON.parse(fs.readFileSync(fixturePath, 'utf8')).balanceCents, 100000);
  assert.equal((await send(battlePath)).status, 200);
  const adminUrl = '/Noope-admin';
  const creatorLogin = await send('/auth/signin', { body: { email: 'recipient@example.invalid', password: recipientPassword }, headers: { cookie: '' } });
  const creatorSession = creatorLogin.headers['set-cookie'].find(value => value.startsWith('__Host-td_session=')).split(';')[0];
  assert.equal((await send(adminUrl, { headers: { cookie: creatorSession } })).status, 404, 'staging admin grant is ignored on Render');
  const adminGate = await send(adminUrl);
  assert.equal(adminGate.status, 403);
  assert.match(adminGate.text, /Verify administrator access/);
  assert.ok((await send('/en/account/security')).text.includes(fixture.id));
  const persisted = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const factor = { secret: newSecret() };
  const [recoveryCode, cashierRecoveryCode, reserveRecoveryCode] = recoveryCodes(factor);
  persisted.profileSecurity = { totp: factor };
  fs.writeFileSync(fixturePath, JSON.stringify(persisted));
  assert.equal((await send(adminUrl)).status, 403, 'a password session cannot inherit MFA privileges');
  const challenge = await send('/auth/signin', { body: credentials });
  assert.equal(challenge.json().location, '/en/account/verify');
  cookie = challenge.headers['set-cookie'].find(value => value.startsWith('__Host-td_factor=')).split(';')[0];
  const verify = await send('/en/account/verify');
  assert.match(verify.text, /class="td-profile-page td-factor-layout"/);
  assert.match(verify.text, />Continue<\/button>/);
  const completion = await send('/auth/factor', { body: { code: recoveryCode } });
  assert.equal(completion.headers.location, '/en/account');
  cookie = completion.headers['set-cookie'].find(value => value.startsWith('__Host-td_session=')).split(';')[0];
  assert.equal((await send(adminUrl)).status, 200);
  assert.equal((await send(adminUrl + '/action', { body: { operation: 'controls' }, headers: { origin: 'https://outside.invalid' } })).status, 403);
  for (const operation of ['approve', 'mark-sent', 'save-deposit-address', 'creator-cashout-pay']) {
    const response = await send('/Noope-admin/action', { body: { operation } });
    assert.equal(response.status, 403, operation);
    assert.match(response.json().message, /Cashier approvals and payouts are unavailable/);
  }
  const stream = await send('/api/live-chat/events', { eventStream: true });
  assert.equal(stream.status, 200);
  assert.match(stream.headers['content-type'], /^text\/event-stream/);
  assert.ok(stream.text.includes(message));
  assert.equal((await send('/auth/signin', { body: credentials, headers: { origin: 'https://outside.invalid' } })).status, 403);

  await stop();
  env.THUNDERDRAW_CASHIER_ENABLED = '1';
  env.DEPOSIT_USDT_ERC20_ADDRESS = '0x' + '1'.repeat(40);
  env.THUNDERDRAW_ADMIN_IDS = '';
  await start(customOrigin);
  assert.equal((await send('/en')).status, 200, 'incomplete cashier settings do not take the site offline');
  assert.equal((await send('/healthz')).json().paymentsEnabled, false);
  assert.equal((await send('/auth/deposit', { body: {} })).status, 403);
  assert.ok(!fs.existsSync(path.join(dataDirectory, 'cash.sqlite')), 'no ledger is created before configuration passes');
  await stop();
  env.THUNDERDRAW_ADMIN_IDS = fixture.id;
  await start(customOrigin);
  assert.deepEqual((await send('/healthz')).json(),
    { status: 'ok', environment: 'render', paymentsEnabled: true, cashPlayEnabled: false });
  const cashPlayer = await send('/auth/signin', { headers: { cookie: '' },
    body: { email: 'recipient@example.invalid', password: recipientPassword } });
  const playerCookie = cashPlayer.headers['set-cookie'].find(line => line.startsWith('__Host-td_session=')).split(';')[0];
  const adminLogin = await send('/auth/signin', { headers: { cookie: '' }, body: credentials });
  const adminFactor = adminLogin.headers['set-cookie'].find(line => line.startsWith('__Host-td_factor=')).split(';')[0];
  const adminSession = await send('/auth/factor', { headers: { cookie: adminFactor }, body: { code: cashierRecoveryCode } });
  const adminCookie = adminSession.headers['set-cookie'].find(line => line.startsWith('__Host-td_session=')).split(';')[0];
  const playerHeaders = { cookie: playerCookie };
  const adminHeaders = { cookie: adminCookie };
  const cashWallet = (tab = 'deposit') => send('/en/wallet?tab=' + tab, { headers: playerHeaders });
  const depositRoute = '/auth/deposit';
  const withdrawalRoute = '/auth/withdraw-cash';
  const act = (operation, record, reference = '') => send('/Noope-admin/action', {
    headers: adminHeaders, body: { operation, record, reference },
  });
  const withdrawal = { method: 'USDT:Ethereum (ERC20)', address: '0x' + '2'.repeat(40), balance: '2500' };
  const form = { id: randomUUID(), currency: 'USDT', network: 'Ethereum (ERC20)',
    receivingAddress: env.DEPOSIT_USDT_ERC20_ADDRESS, amount: '25', reference: '0x' + 'a'.repeat(64) };
  assert.match((await cashWallet()).text, /data-deposit-currency/);
  assert.match((await cashWallet()).text, /data-wallet-balance>0\.00/);
  const withdrawWithoutDeposit = async () => {
    const response = await send(withdrawalRoute, { headers: playerHeaders, body: { ...withdrawal, id: randomUUID() } });
    assert.equal(response.status, 409);
    assert.match(response.json().message, /An approved deposit is required/);
    const page = await cashWallet('withdraw');
    assert.match(page.text, /data-wallet-deposit-required>An approved deposit/);
    assert.match(page.text, /type="submit" disabled>Request withdrawal/);
  };
  await withdrawWithoutDeposit();
  assert.equal((await send(depositRoute, { headers: { ...playerHeaders, origin: 'https://outside.invalid' }, body: form })).status, 403);
  const rejectedDeposit = { ...form, id: randomUUID(), reference: '0x' + 'c'.repeat(64) };
  assert.equal((await send(depositRoute, { headers: playerHeaders, body: rejectedDeposit })).json().status, 'pending');
  assert.equal((await act('cash-reject', rejectedDeposit.id)).json().status, 'rejected');
  await withdrawWithoutDeposit();
  assert.equal((await send(depositRoute, { headers: playerHeaders, body: form })).json().status, 'pending');
  await withdrawWithoutDeposit();
  assert.equal((await send(depositRoute, { headers: playerHeaders, body: { ...form, id: randomUUID() } })).status, 409);
  assert.match((await cashWallet()).text, /data-wallet-balance>0\.00/);
  const duplicateForm = { ...form, id: randomUUID() };
  assert.equal((await send(depositRoute, { headers: adminHeaders, body: duplicateForm })).json().status, 'pending');
  const cashierPage = await send('/Noope-admin?tab=cashier', { headers: adminHeaders });
  assert.match(cashierPage.text, /Approve deposit/);
  assert.match(cashierPage.text, /Another request uses this transaction ID/);
  assert.equal((await act('cash-approve', duplicateForm.id)).status, 409, 'cashiers cannot approve their own claims');

  assert.equal((await send('/Noope-admin/action', { headers: playerHeaders, body: { operation: 'cash-approve', record: form.id } })).status, 404);
  assert.equal((await act('cash-approve', form.id)).json().status, 'approved');
  assert.equal((await act('cash-approve', form.id)).json().status, 'approved');
  assert.match((await cashWallet('withdraw')).text, /data-wallet-balance>25\.00/);
  assert.deepEqual((await send('/api/account/wallet', { headers: playerHeaders })).json(),
    { balanceCents: 2500, cashBalanceCents: 2500, reservedCents: 0, hasApprovedDeposit: true });
  const firstWithdrawal = randomUUID();
  assert.deepEqual((await send(withdrawalRoute, { headers: playerHeaders, body: { ...withdrawal, id: firstWithdrawal } })).json(),
    { id: firstWithdrawal, status: 'pending', available: 0, reserved: 2500 });
  assert.match((await cashWallet('withdraw')).text, /data-wallet-reserved>25\.00/);
  assert.equal((await act('cash-reject', firstWithdrawal)).json().status, 'rejected');
  assert.match((await cashWallet('withdraw')).text, /data-wallet-balance>25\.00/);
  const secondWithdrawal = randomUUID();
  assert.equal((await send(withdrawalRoute, { headers: playerHeaders, body: { ...withdrawal, id: secondWithdrawal } })).json().status, 'pending');
  assert.equal((await act('cash-sent', secondWithdrawal, form.reference)).status, 409);
  assert.equal((await act('cash-sent', secondWithdrawal, '0x' + 'b'.repeat(64))).json().status, 'sent');
  assert.match((await cashWallet('withdraw')).text, /data-wallet-reserved>0\.00/);
  const historyPage = await cashWallet('history');
  assert.match(historyPage.text, /data-wallet-view="history">/);
  assert.match(historyPage.text, /class="td-cash-record" data-status="sent"/);
  assert.match(historyPage.text, /<summary>Transaction ID<\/summary>/);
  const restoredWallet = await cashWallet();
  assert.match(restoredWallet.text, /<dialog id="td-deposit"/);
  assert.match(restoredWallet.text, /<button type="button" class="td-wallet-entry" data-open-deposit/);
  assert.match(restoredWallet.text, /data-cash-history/);
  assert.match(restoredWallet.text, /action-buttons\.css/);
  assert.doesNotMatch(restoredWallet.text, /class="td-staging-notice"/);

  const reserveEmail = 'reserve@example.invalid';
  const reservePassword = randomUUID();
  const reserveSignup = await send('/auth/signup', { headers: { cookie: '' }, body: {
    email: reserveEmail, password: reservePassword, name: 'Reserve Fixture', acceptTerms: '1', termsVersion,
  } });
  assert.equal(reserveSignup.status, 200, reserveSignup.text);
  const reserveProfile = JSON.parse(fs.readFileSync(path.join(accountsPath, 'profiles.json'), 'utf8'))
    .find(profile => profile.email === reserveEmail);
  const reserveId = reserveProfile.id;
  const reserveDeposit = randomUUID();
  await stop();
  const { openCashLedger, gameReserveAccount } = require('./cash-ledger.cjs');
  const reserveTotp = { secret: newSecret() };
  const [operatorRecovery, launchRecovery, restartRecovery] = recoveryCodes(reserveTotp);
  fs.writeFileSync(path.join(accountsPath, reserveId + '.json'), JSON.stringify({ profileSecurity: { totp: reserveTotp } }));
  const restored = openCashLedger(path.join(dataDirectory, 'cash.sqlite'));
  try {
    assert.equal(restored.manualHistory(creator.id).find(row => row.id === secondWithdrawal).status, 'sent');
    assert.equal(restored.balance(creator.id).available, 0);
    const playerDeposit = randomUUID();
    for (const [id, account, cents, digit] of [[reserveDeposit, reserveId, 100000000, 'c'], [playerDeposit, creator.id, 10000, 'd']]) {
      restored.submitManual({ id, account, cents, kind: 'deposit', asset: form.currency, network: form.network,
        address: form.receivingAddress, reference: '0x' + digit.repeat(64) });
    }
    restored.decideManual({ id: playerDeposit, actor: fixture.id, operation: 'approve' });
  } finally { restored.close(); }
  console.log('PASS manual cashier HTTP: pending claims, authorized one-click approval, replay protection, isolated cash, payout reservation and release, and disk persistence.');

  delete env.THUNDERDRAW_CASH_PLAY_ENABLED;
  env.THUNDERDRAW_CASH_TREASURY_ID = reserveId;
  env.THUNDERDRAW_ADMIN_IDS = fixture.id + ',' + reserveId;
  await start(customOrigin);
  const cashLogin = await send('/auth/signin', { headers: { cookie: '' },
    body: { email: 'recipient@example.invalid', password: recipientPassword } });
  const cashHeaders = { cookie: cashLogin.headers['set-cookie'].find(line => line.startsWith('__Host-td_session=')).split(';')[0] };
  const cashBalance = async () => (await send('/api/account/wallet', { headers: cashHeaders })).json().cashBalanceCents;
  const committed = async (game, headers = cashHeaders) => {
    const response = await send('/api/fairness/commit?game=' + game, { headers, body: {} });
    assert.equal(response.status, 200, response.text);
    return { ...headers, 'x-td-fair-commitment': response.json().id, 'x-td-client-seed': 'fixture-seed' };
  };
  const testRoll = { action: 'roll', stake: '100', target: '200', id: randomUUID() };
  assert.equal((await send('/healthz')).json().cashPlayEnabled, true);
  const unfundedRoll = await send('/api/limbo', { headers: await committed('limbo'), body: testRoll });
  assert.equal(unfundedRoll.status, 409);
  assert.match(unfundedRoll.json().message, /reserve cannot cover/);
  assert.equal(await cashBalance(), 10000);
  const reserveChallenge = await send('/auth/signin', { headers: { cookie: '' }, body: credentials });
  const reserveFactor = reserveChallenge.headers['set-cookie'].find(line => line.startsWith('__Host-td_factor=')).split(';')[0];
  const reserveSession = await send('/auth/factor', { headers: { cookie: reserveFactor }, body: { code: reserveRecoveryCode } });
  const reserveCashier = reserveSession.headers['set-cookie'].find(line => line.startsWith('__Host-td_session=')).split(';')[0];
  const approvedReserve = await send('/Noope-admin/action', { headers: { cookie: reserveCashier },
    body: { operation: 'cash-approve', record: reserveDeposit } });
  assert.equal(approvedReserve.status, 200, approvedReserve.text);
  assert.equal(approvedReserve.json().status, 'approved');
  const operatorChallenge = await send('/auth/signin', { headers: { cookie: '' }, body: { email: reserveEmail, password: reservePassword } });
  const operatorFactor = operatorChallenge.headers['set-cookie'].find(line => line.startsWith('__Host-td_factor=')).split(';')[0];
  const operatorSession = await send('/auth/factor', { headers: { cookie: operatorFactor }, body: { code: operatorRecovery } });
  const operatorHeaders = { cookie: operatorSession.headers['set-cookie'].find(line => line.startsWith('__Host-td_session=')).split(';')[0] };
  assert.match((await send('/Noope-admin?tab=cashier', { headers: operatorHeaders })).text, />Fund game reserve</);
  const allocation = { id: randomUUID(), operation: 'reserve-fund', amount: '900000' };
  assert.equal((await send('/Noope-admin/action', { headers: { cookie: reserveCashier }, body: allocation })).status, 403);
  assert.equal((await send('/Noope-admin/action', { headers: operatorHeaders, body: allocation })).json().replayed, false);
  assert.equal((await send('/Noope-admin/action', { headers: operatorHeaders, body: allocation })).json().replayed, true);
  const operatorOpening = await send('/api/packs/3/open', {
    headers: { ...await committed('packs', operatorHeaders), 'x-open-request': randomUUID() }, body: {},
  });
  assert.equal(operatorOpening.status, 200, operatorOpening.text);
  assert.equal((await send('/api/account/wallet', { headers: operatorHeaders })).json().cashBalanceCents,
    10000000 - pack.cents + operatorOpening.json().cashPayout);
  const operatorBonus = await send(depositRoute, { headers: operatorHeaders, body: {
    ...form, id: randomUUID(), amount: '10', depositType: 'bonus', reference: '0x' + '8'.repeat(64),
  } });
  assert.equal(operatorBonus.status, 200, operatorBonus.text);
  assert.equal(operatorBonus.json().bonus.cents, 100);
  assert.equal((await send('/healthz')).json().cashPlayEnabled, true);
  assert.doesNotMatch((await send('/en/limbo', { headers: cashHeaders })).text, /<html data-td-demo-only/);
  assert.equal((await send('/api/towers', { headers: cashHeaders })).status, 200);
  assert.equal((await send('/api/limbo', { headers: cashHeaders, body: testRoll })).status, 409);
  assert.equal(await cashBalance(), 10000);
  const rolled = await send('/api/limbo', { headers: await committed('limbo'), body: testRoll });
  assert.equal(rolled.status, 200, rolled.text);
  const cashRound = rolled.json();
  assert.equal(cashRound.fairness.precommitted, true);
  assert.equal(cashRound.cashBalanceCents, 9900 + cashRound.round.payoutCents);
  const retry = await send('/api/limbo', { headers: cashHeaders, body: testRoll });
  assert.equal(retry.json().replayed, true);
  assert.equal(await cashBalance(), cashRound.cashBalanceCents);
  const openHeaders = { ...await committed('packs'), 'x-open-request': randomUUID() };
  const opened = await send('/api/packs/3/open?borrow=20', { headers: openHeaders, body: {} });
  assert.equal(opened.status, 200, opened.text);
  const drop = opened.json();
  assert.equal(drop.fairness.precommitted, true);
  assert.equal(drop.cashPayout, Math.floor(drop.cents * 80 / 100));
  assert.equal(drop.cashBalanceCents, cashRound.cashBalanceCents - drop.borrowing.stake + drop.cashPayout);
  const packRetry = await send('/api/packs/3/open?borrow=20', { headers: openHeaders, body: {} });
  assert.equal(packRetry.json().replayed, true);
  assert.equal((await send('/api/packs/3/open?borrow=30', { headers: openHeaders, body: {} })).status, 409);
  assert.equal((await send('/api/packs/3/open?preview=1', { headers: cashHeaders, body: {} })).json().previewOnly, true);
  const demoRoll = await send('/api/limbo?mode=demo&session=' + randomUUID(), { headers: cashHeaders, body: testRoll });
  assert.equal(demoRoll.status, 200, demoRoll.text);
  assert.equal(await cashBalance(), drop.cashBalanceCents);

  const checked = async (route, options) => {
    const response = await send(route, options);
    assert.equal(response.status, 200, response.text);
    return response.json();
  };
  const postCash = (game, body, draw = false, route = '/api/' + game) => (draw ? committed(game) : Promise.resolve(cashHeaders))
    .then(headers => checked(route, { headers, body }));
  for (const game of ['keno', 'mines', 'towers', 'blackjack', 'coinflip', 'item-upgrader']) {
    const page = await send('/en/' + game, { headers: cashHeaders });
    assert.equal(page.status, 200, game);
    assert.doesNotMatch(page.text, /<html data-td-demo-only/, game);
  }

  const kenoBefore = await cashBalance();
  const kenoAction = { id: randomUUID(), action: 'start', stake: 100, risk: 'classic', picks: '1,2,3' };
  const keno = await postCash('keno', kenoAction, true);
  assert.equal(keno.cashBalanceCents, kenoBefore - 100 + keno.round.payoutCents);
  assert.equal((await postCash('keno', kenoAction)).replayed, true);

  for (const [game, terms] of [['mines', { mines: 3 }], ['towers', { difficulty: 'easy' }], ['blackjack', {}]]) {
    const prior = await cashBalance();
    const action = { ...terms, id: randomUUID(), action: game === 'blackjack' ? 'deal' : 'start', stake: 100 };
    let state = await postCash(game, action, true);
    assert.equal(state.fairness.precommitted, true, game);
    if (state.round.status === 'active') {
      assert.equal(state.fairness.serverSeed, undefined);
      assert.equal(state.cashBalanceCents, prior - 100);
      assert.equal((await checked('/api/' + game, { headers: cashHeaders })).round.id, action.id);
      const move = { id: randomUUID(), action: game === 'blackjack' ? 'stand' : 'reveal',
        roundId: state.round.id, revision: state.round.revision, tile: 0 };
      state = await postCash(game, move);
      assert.equal((await postCash(game, move)).replayed, true);
      if (state.round.status === 'active') state = await postCash(game, { id: randomUUID(),
        action: 'cashout', roundId: state.round.id, revision: state.round.revision });
    }
    assert.equal(state.round.status, 'finished', game);
    assert.equal(state.cashBalanceCents, prior - 100 + state.round.payoutCents, game);
  }

  const coinBefore = await cashBalance();
  const cashFlipId = randomUUID();
  const cashFlip = { id: cashFlipId, roundId: cashFlipId, action: 'start', mode: 'balance', side: 'lightning', stake: 100, step: 0 };
  let flipped = await postCash('coinflip', cashFlip, true);
  if (flipped.active) {
    assert.equal(flipped.balanceCents, coinBefore - 100);
    flipped = await postCash('coinflip', { ...cashFlip, id: randomUUID(), action: 'cashout', step: flipped.active.hits });
  }
  assert.equal(flipped.cashBalanceCents, coinBefore - 100 + flipped.round.payoutCents);
  assert.equal((await postCash('coinflip', cashFlip)).replayed, true);

  const upgradeBefore = await cashBalance();
  const target = (await checked('/api/upgrader/items', { headers: cashHeaders })).find(item => item.cents > 100 && item.cents < 10000);
  const upgraded = await postCash('upgrader', { id: randomUUID(), mode: 'balance', target: target.id, stake: 50 }, true, '/api/upgrader/roll');
  assert.equal(upgraded.cashBalanceCents, upgradeBefore - 50 + (upgraded.won ? target.cents : 0));

  const battleBefore = await cashBalance();
  const cashBattle = await checked('/_saved/apiv1.sharkdraw.com/api/fight/save', { headers: cashHeaders,
    body: { 'boxs[0]': 3, num: 2, person_team: 0, mode: 0, fast: 0, type: 0, finally: 0, borrow: 20 } });
  const cashRoom = '/_local/battle/' + cashBattle.data.uuid;
  const fighting = await checked(cashRoom, { headers: cashHeaders });
  assert.equal(fighting.preview, false);
  const fought = await checked(cashRoom, { headers: { ...cashHeaders, 'x-td-client-seed': 'cash-battle-fixture' }, body: {} });
  assert.equal(fought.result.fairness.precommitted, true);
  assert.equal(fought.cashBalanceCents, battleBefore - fought.borrowing.stake + fought.borrowing.payout);
  assert.equal((await checked(cashRoom, { headers: cashHeaders, body: {} })).cashBalanceCents, fought.cashBalanceCents);

  const newPlayerPassword = randomUUID();
  const newPlayer = await send('/auth/signup', { headers: { cookie: '' }, body: {
    name: 'New cash player', email: 'new-cash@example.invalid', password: newPlayerPassword, acceptTerms: '1', termsVersion,
  } });
  assert.equal(newPlayer.status, 200, newPlayer.text);
  const newHeaders = { cookie: newPlayer.headers['set-cookie'][0].split(';')[0] };
  assert.deepEqual(await checked('/api/account/wallet', { headers: newHeaders }),
    { balanceCents: 0, cashBalanceCents: 0, reservedCents: 0, hasApprovedDeposit: false });
  assert.equal((await checked('/api/keno?mode=demo&session=' + randomUUID(), { headers: newHeaders })).balanceCents, 100000);
  assert.equal((await checked('/api/account/wallet', { headers: newHeaders })).balanceCents, 0);
  assert.equal((await send('/api/live-chat', { headers: newHeaders, body: { message: 'Hello before wagering' } })).status, 200);
  const suggestion = { action: 'suggest-draft', 'boxs[0]': 3, num: 2, person_team: 0, mode: 0, fast: 0,
    type: 0, finally: 0, commission: '10' };
  const deniedSuggestion = await send('/api/live-chat', { headers: newHeaders, body: suggestion });
  assert.equal(deniedSuggestion.status, 403);
  assert.match(deniedSuggestion.json().message, /\$125 in the past 7 days/);
  const qualifyingRoll = { action: 'roll', stake: 12500, target: 200, id: randomUUID() };
  await checked('/api/limbo', { headers: await committed('limbo', operatorHeaders), body: qualifyingRoll });
  const suggested = (await checked('/api/live-chat', { headers: operatorHeaders, body: suggestion })).suggestion;
  const accepted = await checked('/api/live-chat', { headers: cashHeaders, body: { action: 'accept-battle', id: suggested.id,
    commission: String(suggested.commission), stake: String(suggested.stake), borrow: '0' } });
  assert.equal((await checked('/_local/battle/' + accepted.id, { headers: cashHeaders })).cashPlay, true);

  const promoAdmin = { cookie: reserveCashier };
  const promoAdminHtml = await send('/Noope-admin?tab=promo-codes', { headers: promoAdmin });
  assert.match(promoAdminHtml.text, /aria-current="page">Promo codes/);
  assert.match(promoAdminHtml.text, /Create a promo code/);
  assert.doesNotMatch((await send('/Noope-admin?tab=cashier', { headers: promoAdmin })).text, /Create a promo code/);
  const promoWallet = await send('/en/wallet?tab=promo', { headers: newHeaders });
  assert.match(promoWallet.text, /Deposit with bonus[\s\S]*?Promo Codes[\s\S]*?Claim code/);
  const checkPromo = code => send('/auth/promo-code', { headers: newHeaders, body: { code } });
  const promoSettings = { operation: 'promo-create', code: 'fixture-welcome', amount: '0.50', limit: '1' };
  assert.equal((await send('/Noope-admin/action', { headers: newHeaders, body: promoSettings })).status, 404);
  await checked('/Noope-admin/action', { headers: promoAdmin, body: promoSettings });
  await checked('/Noope-admin/action', { headers: promoAdmin,
    body: { operation: 'promo-create', code: 'fixture-deposit', amount: '0.25', recentDeposit: '1' } });
  assert.equal((await checkPromo('fixture-deposit')).status, 409);
  assert.equal((await checkPromo(' fixture-welcome ')).json().balanceCents, 50);
  assert.equal((await checkPromo('FIXTURE-WELCOME')).json().replayed, true);
  assert.equal((await send('/auth/promo-code', { headers: cashHeaders, body: { code: 'fixture-welcome' } })).status, 409);
  const belowMinimum = await send(depositRoute, { headers: newHeaders, body: {
    ...form, id: randomUUID(), amount: '4.99', reference: '0x' + '7'.repeat(64),
  } });
  assert.equal(belowMinimum.status, 409);
  assert.match(belowMinimum.json().message, /below the minimum/);
  const newDepositId = randomUUID();
  await checked(depositRoute, { headers: newHeaders, body: {
    ...form, id: newDepositId, amount: '5', reference: '0x' + '7'.repeat(64),
  } });
  await checked('/Noope-admin/action', { headers: { cookie: reserveCashier },
    body: { operation: 'cash-approve', record: newDepositId } });
  assert.equal((await checkPromo('fixture-deposit')).json().balanceCents, 575);
  assert.equal((await checked('/api/account/wallet', { headers: newHeaders })).bonusRemaining, 375);
  await checked('/Noope-admin/action', { headers: promoAdmin,
    body: { operation: 'promo-disable', code: 'fixture-deposit' } });
  assert.equal((await send('/auth/promo-code', { headers: cashHeaders, body: { code: 'fixture-deposit' } })).status, 409);
  assert.match((await send('/en/wallet?tab=history', { headers: newHeaders })).text, /FIXTURE-WELCOME/);
  const newRoll = await checked('/api/limbo', { headers: await committed('limbo', newHeaders),
    body: { action: 'roll', id: randomUUID(), stake: 100, target: 200 } });
  assert.equal(newRoll.cashBalanceCents, 475 + newRoll.round.payoutCents);
  const newId = JSON.parse(fs.readFileSync(path.join(accountsPath, 'profiles.json'), 'utf8'))
    .find(profile => profile.email === 'new-cash@example.invalid').id;

  const offerPage = await send('/en/wallet', { headers: cashHeaders });
  assert.match(offerPage.text, /Deposit with bonus/);
  assert.doesNotMatch(offerPage.text, /Demo balance|Virtual balance/);
  const bonusRequest = { ...form, id: randomUUID(), amount: '10', depositType: 'bonus', reference: '0x' + '9'.repeat(64) };
  const bonusBefore = await cashBalance();
  const pendingBonus = await checked(depositRoute, { headers: cashHeaders, body: bonusRequest });
  assert.equal(pendingBonus.bonus.cents, 100);
  assert.equal(pendingBonus.bonus.requiredCents, 2000);
  assert.equal(await cashBalance(), bonusBefore);
  for (let approval = 0; approval < 2; approval++) {
    await checked('/Noope-admin/action', { headers: { cookie: reserveCashier },
      body: { operation: 'cash-approve', record: bonusRequest.id } });
    assert.equal(await cashBalance(), bonusBefore + 1100);
  }
  const blockedBonusWithdraw = await send(withdrawalRoute, { headers: cashHeaders,
    body: { ...withdrawal, balance: bonusBefore + 1100, id: randomUUID() } });
  assert.equal(blockedBonusWithdraw.status, 409);
  assert.match(blockedBonusWithdraw.json().message, /\$20\.00 in qualifying wagers/);
  const cleared = await postCash('limbo', { action: 'roll', id: randomUUID(), stake: 5000, target: 200 }, true);
  assert.equal((await send('/en/wallet?tab=withdraw', { headers: cashHeaders })).text.includes('in qualifying wagers left before withdrawal.'), false);
  const partialId = randomUUID();
  const partial = await checked(withdrawalRoute, { headers: cashHeaders,
    body: { method: withdrawal.method, address: withdrawal.address, amount: '15.00', id: partialId } });
  assert.equal(partial.available, cleared.cashBalanceCents - 1500);
  assert.equal(partial.reserved, 1500);
  await checked('/Noope-admin/action', { headers: { cookie: reserveCashier },
    body: { operation: 'cash-reject', record: partialId } });
  assert.equal(await cashBalance(), cleared.cashBalanceCents);

  const vipOfferPage = await send('/en/vip', { headers: newHeaders });
  assert.match(vipOfferPage.text, /A \$100 VIP bonus deposit adds a \$50 cash bonus and requires \$1,250/);
  const tipPage = await send('/en/wallet?tab=tip', { headers: newHeaders });
  assert.match(tipPage.text, /Received tips require 5× qualifying wagers/);
  const recipientBeforeTip = await checked('/api/account/wallet', { headers: newHeaders });
  const tip = { id: randomUUID(), username: 'New cash player', amount: '20.00' };
  const sentTip = await checked('/auth/tip', { headers: cashHeaders, body: tip });
  assert.equal(sentTip.balanceCents, cleared.cashBalanceCents - 2000);
  assert.equal((await checked('/auth/tip', { headers: cashHeaders, body: tip })).replayed, true);
  assert.equal((await send('/auth/tip', { headers: cashHeaders, body: { ...tip, amount: '21.00' } })).status, 409);
  const recipientAfterTip = await checked('/api/account/wallet', { headers: newHeaders });
  assert.equal(recipientAfterTip.balanceCents, recipientBeforeTip.balanceCents + 2000);
  assert.equal(recipientAfterTip.bonusRemaining, recipientBeforeTip.bonusRemaining + 10000);
  const blockedTipWithdrawal = await send(withdrawalRoute, { headers: newHeaders,
    body: { method: withdrawal.method, address: withdrawal.address, amount: '15.00', id: randomUUID() } });
  assert.equal(blockedTipWithdrawal.status, 409);
  assert.match(blockedTipWithdrawal.json().message, /in qualifying wagers remains before withdrawal/);
  assert.match((await send('/en/wallet?tab=history', { headers: newHeaders })).text, /Tip received/);
  assert.match((await send('/en/wallet?tab=history', { headers: cashHeaders })).text, /Tip sent/);
  const rewardLanding = await send('/en/raffles', { headers: newHeaders });
  assert.match(rewardLanding.text, /td-rewards-hero[\s\S]*?<\/header>\s*<section class="td-reward-spotlight td-welcome-banner"[\s\S]*?Claim welcome packs[\s\S]*?td-rewards-progress/);
  const openingHref = rewardLanding.text.match(/href="(\/en\/mystery-boxes\/\d+\?reward=welcome)"/)[1];
  assert.doesNotMatch((await send(openingHref, { headers: newHeaders })).text.match(/id="td-pack-context">(.*?)<\/script>/)[1], /"demoOnly":true/);
  const welcomeHeaders = { ...await committed('rewards', newHeaders), 'x-open-request': randomUUID() };
  const welcomePost = { action: 'welcome', level: 1 };
  const claimedWelcome = await checked('/api/account/rewards', { headers: welcomeHeaders, body: welcomePost });
  assert.equal(claimedWelcome.items.length, 3);
  assert.equal(claimedWelcome.cashBalanceCents, recipientAfterTip.balanceCents + claimedWelcome.cashPayout);
  const welcomeRetry = await checked('/api/account/rewards', { headers: welcomeHeaders, body: welcomePost });
  assert.equal(welcomeRetry.replayed, true);
  assert.deepEqual(welcomeRetry.items, claimedWelcome.items);
  assert.equal((await send('/api/account/rewards', {
    headers: { ...newHeaders, 'x-open-request': randomUUID() }, body: welcomePost,
  })).status, 409);
  const afterWelcome = await checked('/api/account/wallet', { headers: newHeaders });
  assert.equal(afterWelcome.bonusRemaining, recipientAfterTip.bonusRemaining + claimedWelcome.cashPayout * 5);
  assert.deepEqual((await checked('/api/fairness/latest?game=rewards&reward=welcome', { headers: newHeaders })).items, claimedWelcome.items);
  const suggestionPlayerBefore = await cashBalance();
  const suggestionCallerBefore = (await checked('/api/account/wallet', { headers: operatorHeaders })).cashBalanceCents;
  const suggestionResult = await checked('/_local/battle/' + accepted.id, { headers: cashHeaders, body: {} });
  const expectedCallerFee = Math.floor(Math.max(0, suggestionResult.result.payouts[0] - suggested.stake) * 0.1);
  assert.equal(suggestionResult.commissionPaid, expectedCallerFee);
  assert.equal(suggestionResult.balanceCents,
    suggestionPlayerBefore - suggested.stake + suggestionResult.result.payouts[0] - expectedCallerFee);
  assert.equal((await checked('/api/account/wallet', { headers: operatorHeaders })).cashBalanceCents,
    suggestionCallerBefore + expectedCallerFee);
  await stop();
  const played = openCashLedger(path.join(dataDirectory, 'cash.sqlite'));
  try {
    assert.equal(played.balance(creator.id).available, suggestionResult.balanceCents);
    assert.equal(played.bonusRemaining(newId), afterWelcome.bonusRemaining);
    assert.equal(played.bonusRemaining(creator.id), 0);
    assert.equal([creator.id, reserveId, newId, gameReserveAccount]
      .reduce((sum, id) => sum + played.balance(id).available, 0), 100011500);
  } finally { played.close(); }
  // Simulate upgrading an existing service that has no launch marker yet.
  assert.equal(fs.existsSync(path.join(accountsPath, 'launch-history-start.json')), true);
  fs.unlinkSync(path.join(accountsPath, 'launch-history-start.json'));
  await start(customOrigin);
  const signInFixture = async (email, password, recovery) => {
    let response = await send('/auth/signin', { headers: { cookie: '' }, body: { email, password } });
    assert.equal(response.status, 200, response.text);
    if (recovery) {
      const factor = response.headers['set-cookie'].find(line => line.startsWith('__Host-td_factor=')).split(';')[0];
      response = await send('/auth/factor', { headers: { cookie: factor }, body: { code: recovery } });
      assert.equal(response.status, 303, response.text);
    }
    return response.headers['set-cookie'].find(line => line.startsWith('__Host-td_session=')).split(';')[0];
  };
  cashHeaders.cookie = await signInFixture('recipient@example.invalid', recipientPassword);
  newHeaders.cookie = await signInFixture('new-cash@example.invalid', newPlayerPassword);
  operatorHeaders.cookie = await signInFixture(reserveEmail, reservePassword, launchRecovery);
  const lobbyRoute = '/_saved/apiv1.sharkdraw.com/api/fight/list';
  const lobby = await checked(lobbyRoute + '?page=1', { headers: { cookie: '' } });
  assert.deepEqual(lobby.data.data, []);
  assert.equal(lobby.data.total, 0);
  assert.deepEqual((await checked(lobbyRoute + '?page=2', { headers: { cookie: '' } })).data.data, []);
  assert.equal((await send('/en/case-battles/d662f1ea-a506-4b35-b2fd-e0095df84022', { headers: { cookie: '' } })).status, 404);
  const chatScript = await send('/_local/live-chat.js');
  assert.doesNotMatch(chatScript.text, /td-chat-time|time\.format\(message\.timestamp\)/);
  assert.match(chatScript.text, /row\.dataset\.timestamp = String\(message\.timestamp\)/);
  for (const endpoint of ['/api/box/record2', '/api/fight/bestRecord']) {
    assert.deepEqual((await checked('/_saved/apiv1.sharkdraw.com' + endpoint, { headers: { cookie: '' } })).data, []);
  }
  assert.equal((await send(cashRoom, { headers: { cookie: '' } })).status, 404);
  assert.equal((await checked(cashRoom, { headers: cashHeaders })).result.fairness.precommitted, true);
  assert.equal((await send('/api/live-chat/battle/' + suggested.id, { headers: cashHeaders })).status, 404);
  const clearedProfile = await send('/en/account/battles', { headers: cashHeaders });
  assert.match(clearedProfile.text, /No records here yet/);
  assert.deepEqual(await checked('/api/fairness/latest?game=packs&id=3', { headers: operatorHeaders }), {});
  assert.deepEqual(await checked('/api/fairness/latest?game=rewards&reward=welcome', { headers: newHeaders }), {});
  for (const game of ['limbo', 'coinflip', 'blackjack', 'mines', 'keno', 'towers']) {
    const view = await checked('/api/' + game, { headers: cashHeaders });
    assert.deepEqual(view.history, [], game);
    assert.ok(!view.round, game + ' should not show the previous settled round');
  }
  assert.equal(await cashBalance(), suggestionResult.balanceCents);
  assert.equal((await checked('/api/account/wallet', { headers: newHeaders })).bonusRemaining, afterWelcome.bonusRemaining);
  assert.match((await send('/en/wallet?tab=history', { headers: cashHeaders })).text, /Tip sent/);

  const newLaunchRoll = { action: 'roll', stake: 100, target: 200, id: randomUUID() };
  await checked('/api/limbo', { headers: await committed('limbo', operatorHeaders), body: newLaunchRoll });
  const newLaunchBattle = await checked('/_saved/apiv1.sharkdraw.com/api/fight/save', { headers: operatorHeaders,
    body: { 'boxs[0]': 3, num: 2, person_team: 0, mode: 0, fast: 0, type: 0, finally: 0 } });
  await stop();
  await start(customOrigin);
  operatorHeaders.cookie = await signInFixture(reserveEmail, reservePassword, restartRecovery);
  const current = await checked('/api/limbo', { headers: operatorHeaders });
  assert.deepEqual(current.history.map(row => row.id), [newLaunchRoll.id]);
  const currentLobby = await checked(lobbyRoute + '?page=1', { headers: { cookie: '' } });
  assert.deepEqual(currentLobby.data.data.map(room => room.uuid), [newLaunchBattle.data.uuid]);
  console.log('PASS launch history: old views cleared, new play survives restart, underlying ledger and receipts retained.');
  console.log('PASS hosted cash play: all Originals, Item Upgrader, packs, Case Battles, isolated demos, conserved cash, and cashier-funded deposit bonuses.');
  console.log('PASS hosted service: HTTPS host and cookies, Google consent, signed callback and duplicate-email protection, standard Tester odds, cash-only Wallet, isolated game demos, restart persistence, administrator MFA and authorization, and live chat.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await stop();
  fs.rmSync(dataDirectory, { recursive: true, force: true });
});
