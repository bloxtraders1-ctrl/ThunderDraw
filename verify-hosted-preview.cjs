'use strict';

const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { termsVersion } = require('./terms-version.cjs');

const renderHost = 'thunderdraw-fixture.onrender.com';
const customOrigin = 'https://thunderdraw.example.invalid';
const googleClientId = 'fixture.apps.googleusercontent.com';
const dataDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'thunderdraw-render-'));
const password = randomUUID();
const authorization = 'Basic ' + Buffer.from('preview:' + password).toString('base64');
const credentials = { email: 'render-fixture@example.invalid', password: randomUUID() };
const env = {
  ...process.env, NODE_ENV: 'production', PORT: '0', RENDER: '',
  RENDER_EXTERNAL_URL: 'https://' + renderHost, THUNDERDRAW_RENDER_PREVIEW: '1',
  THUNDERDRAW_PREVIEW_PASSWORD: password, THUNDERDRAW_DATA_DIR: dataDirectory,
  THUNDERDRAW_PUBLIC: '0', THUNDERDRAW_RESET_ACTIVITY: '0',
  THUNDERDRAW_GOOGLE_CLIENT_ID: googleClientId, THUNDERDRAW_GOOGLE_CLIENT_SECRET: randomUUID(),
};
let child;
let port;
let origin;
let cookie;

async function start(serviceOrigin) {
  origin = serviceOrigin;
  child = spawn(process.execPath, ['replay.cjs'], {
    env: { ...env, THUNDERDRAW_PREVIEW_ORIGIN: serviceOrigin }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  port = await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error('Preview did not start')), 7000);
    let buffer = '';
    child.once('exit', code => {
      clearTimeout(deadline);
      reject(new Error('Preview exited: ' + code));
    });
    child.stdout.on('data', chunk => {
      buffer += chunk;
      const match = buffer.match(/preview listening on port (\d+)/);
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
      headers: { host: new URL(origin).host, origin, authorization, accept: 'application/json',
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

async function run() {
  const unsafe = spawnSync(process.execPath, ['replay.cjs'], {
    env: { ...env, THUNDERDRAW_PREVIEW_PASSWORD: '' }, encoding: 'utf8', timeout: 5000,
  });
  assert.equal(unsafe.status, 1);
  assert.match(unsafe.stderr, /THUNDERDRAW_PREVIEW_PASSWORD/);

  await start('https://' + renderHost);
  const health = await send('/healthz', { headers: { authorization: '' } });
  assert.deepEqual(health.json(), { status: 'ok', environment: 'hosted-preview', paymentsEnabled: false });
  const locked = await send('/en', { headers: { authorization: '' } });
  assert.equal(locked.status, 401);
  assert.match(locked.headers['www-authenticate'], /ThunderDraw private preview/);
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

  const signup = await send('/auth/signup', { body: {
    ...credentials, name: 'Hosted Fixture', acceptTerms: '1', termsVersion,
  } });
  assert.equal(signup.status, 200, signup.text);
  assert.match(signup.headers['set-cookie'][0], /^__Host-td_session=.*; HttpOnly; SameSite=Lax; Secure$/);
  cookie = signup.headers['set-cookie'][0].split(';')[0];
  for (const route of ['/auth/deposit', '/auth/withdraw-cash', '/auth/google/start']) {
    assert.equal((await send(route, { body: { amount: '20' } })).status, 403, route);
  }
  const recipientSignup = await send('/auth/signup', { headers: { cookie: '' }, body: {
    email: 'recipient@example.invalid', password: randomUUID(), name: 'Tip Receiver', acceptTerms: '1', termsVersion,
  } });
  assert.equal(recipientSignup.status, 200, recipientSignup.text);
  const recipientCookie = recipientSignup.headers['set-cookie'][0].split(';')[0];
  const wallet = await send('/en/wallet');
  const tipId = wallet.text.match(/name="id" value="([a-f0-9-]{36})"/)?.[1];
  assert.equal(wallet.status, 200, wallet.headers.location);
  assert.ok(tipId, wallet.text.match(/.{0,80}Send a tip.{0,240}/g)?.join("\n") || "Tip form missing");
  const tip = { username: 'Tip Receiver', amount: '12.50', id: tipId };
  assert.equal((await send('/auth/tip', { body: tip, headers: { origin: 'https://outside.invalid' } })).status, 403);
  assert.equal((await send('/auth/tip', { body: tip })).headers.location, '/en/wallet?tab=tip&status=sent');
  assert.equal((await send('/auth/tip', { body: tip })).status, 303);
  assert.equal((await send('/api/account/wallet')).json().balanceCents, 98750);
  assert.equal((await send('/api/account/wallet', { headers: { cookie: recipientCookie } })).json().balanceCents, 101250);
  assert.match((await send('/en/wallet?tab=tip&status=sent')).text, /Your tip was sent/);
  const round = await send('/api/limbo', {
    body: { action: 'roll', stake: '20000', target: '200', id: randomUUID() },
  });
  assert.equal(round.status, 200, round.text);
  const message = 'Hello from the hosted preview test.';
  assert.equal((await send('/api/live-chat', { body: { message } })).status, 200);
  const battle = await send('/_saved/apiv1.sharkdraw.com/api/fight/save', {
    body: { 'boxs[0]': 3, num: 2, person_team: 0, mode: 0, fast: 0, type: 0, finally: 0 },
  });
  assert.equal(battle.status, 200, battle.text);
  const battlePath = battle.headers['x-local-battle-location'];
  await stop();

  await start(customOrigin);
  const alternate = await send('/auth/google/start', { headers: { host: renderHost } });
  assert.equal(alternate.headers.location, customOrigin + '/auth/google/start');
  const login = await send('/auth/signin', { body: credentials });
  assert.equal(login.status, 200, login.text);
  cookie = login.headers['set-cookie'][0].split(';')[0];
  assert.equal((await send('/api/account/wallet')).json().balanceCents, round.json().balanceCents);
  assert.equal((await send(battlePath)).status, 200);
  const stream = await send('/api/live-chat/events', { eventStream: true });
  assert.equal(stream.status, 200);
  assert.match(stream.headers['content-type'], /^text\/event-stream/);
  assert.ok(stream.text.includes(message));
  assert.equal((await send('/auth/signin', { body: credentials, headers: { origin: 'https://outside.invalid' } })).status, 403);

  console.log('PASS hosted service: HTTPS host and cookies, Google redirect and state, virtual tips and retries, restart persistence, live chat, and blocked cashier.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  await stop();
  fs.rmSync(dataDirectory, { recursive: true, force: true });
});
