'use strict';
const assert = require('node:assert/strict');
const {spawn, spawnSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { depositAddresses, depositAddress } = require('./wallet-deposit.cjs');
const { activeDepositAddresses, receivingAddress } = require('./deposit-settings.cjs');
const { validDestination } = require('./crypto-details.cjs');
const { transferTip } = require('./tip-transfers.cjs');
const { parseTipAmount, advanceWager, withdrawalHold } = require('./wager-policy.cjs');
const base = process.env.THUNDERDRAW_STAGING_TEST_ORIGIN;

function checkPaymentConfiguration() {
 const methods = Object.entries(depositAddresses).flatMap(([currency, networks]) =>
  Object.entries(networks).map(([network, address]) => ({ currency, network, address })));
 const expected = [
  ['SOL', 'Solana', 'DEPOSIT_SOL_ADDRESS'],
  ['USDT', 'TRON (TRC20)', 'DEPOSIT_USDT_TRC20_ADDRESS'],
  ['USDT', 'Ethereum (ERC20)', 'DEPOSIT_USDT_ERC20_ADDRESS'],
  ['USDT', 'BSC (BEP20)', 'DEPOSIT_USDT_BEP20_ADDRESS'],
  ['USDC', 'Ethereum (ERC20)', 'DEPOSIT_USDC_ERC20_ADDRESS'],
  ['LTC', 'Litecoin', 'DEPOSIT_LTC_ADDRESS'],
  ['ETH', 'Ethereum', 'DEPOSIT_ETH_ADDRESS'],
  ['BNB', 'BNB Smart Chain', 'DEPOSIT_BNB_ADDRESS'],
  ['TRX', 'TRON', 'DEPOSIT_TRX_ADDRESS'],
  ['BTC', 'Bitcoin', 'DEPOSIT_BTC_ADDRESS'],
  ['DOGE', 'Dogecoin', 'DEPOSIT_DOGE_ADDRESS'],
 ];
 assert.deepEqual(methods.map(({ currency, network }) => [currency, network]),
  expected.map(([currency, network]) => [currency, network]));
 const fixture = Object.fromEntries(expected.map(([, , envKey], idx) => [envKey, 'fixture-' + idx]));
 const read = spawnSync(process.execPath, ['-e', "console.log(JSON.stringify(require('./wallet-deposit.cjs').depositAddresses))"],
  { env: { ...process.env, ...fixture }, encoding: 'utf8', timeout: 5000 });
 assert.equal(read.status, 0, read.stderr);
 const configured = JSON.parse(read.stdout);
 for (const [currency, network, envKey] of expected) {
  assert.equal(configured[currency][network], fixture[envKey], envKey);
 }
 assert.equal(activeDepositAddresses({ overrides: { 'ETH:Ethereum': 'untrusted' } }).ETH.Ethereum, undefined);
 for (const { currency, network, address } of methods.filter(method => method.address)) {
  assert.equal(depositAddress(currency, network), address);
  assert.equal(receivingAddress({}, currency, network, address), validDestination(network, address) ? address : '');
 }
 return methods;
}

function checkTipWagering() {
 const cents = parseTipAmount('1000001.23');
 assert.equal(cents, 100000123);
 assert.equal(parseTipAmount('90071992547409.91'), Number.MAX_SAFE_INTEGER);
 assert.equal(parseTipAmount('90071992547409.92'), null);
 const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'thunderdraw-tip-'));
 const sender = { id: 'a'.repeat(64), name: 'Sender' };
 const recipient = { id: 'b'.repeat(64), name: 'Recipient' };
 try {
  for (const role of ['user', 'streamer', 'vip-user', 'tester']) {
   const from = { balanceCents: cents, controls: { role, limits: {} } };
   const to = { balanceCents: 0, turnover: { tip: '200' } };
   const requestId = randomUUID();
   const sendTip = () => transferTip(directory, sender, recipient, from, to, requestId, cents, Date.now());
   assert.deepEqual(sendTip(), {});
   assert.deepEqual(sendTip(), { replayed: true });
   assert.equal(from.balanceCents, 0);
   assert.equal(to.balanceCents, cents);
   assert.equal(to.turnover.tip, String(cents * 5 + 200));
   advanceWager(to, cents * 5 + 199);
   assert.equal(withdrawalHold(to).status, 409);
   advanceWager(to, 1);
   assert.equal(withdrawalHold(to), null);
  }
 } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

async function run() {
 const methods = checkPaymentConfiguration();
 checkTipWagering();
 const child = base ? null : spawn(process.execPath,['replay.cjs'],{env:{...process.env,THUNDERDRAW_PORT:'0'},stdio:['ignore','pipe','inherit']});
 let testId;
 try {
  const origin = base || await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('Startup timeout')),10000);child.once('exit',code=>reject(Error('Exited '+code)));child.stdout.on('data',buf=>{const m=String(buf).match(/http:\/\/127\.0\.0\.1:\d+/);if(m){clearTimeout(timeout);resolve(m[0]);}});});
  const health=await fetch(origin+'/healthz'); assert.deepEqual(await health.json(),{status:'ok',environment:'staging',paymentsEnabled:false});assert.equal(health.headers.get('x-content-type-options'),'nosniff');assert.equal(health.headers.get('x-frame-options'),'DENY');
  for(const endpoint of ['/auth/deposit','/auth/withdraw-cash','/auth/withdraw-affiliate','/auth/tip','/auth/google/start']) {const r=await fetch(origin+endpoint,{method:'POST',headers:{origin},body:new URLSearchParams({amount:'100'})});assert.equal(r.status,403,endpoint);}
  const email='qa-'+randomUUID()+'@example.invalid';
  const termsVersion=require('./terms-version.cjs').termsVersion;
  const credentials={name:'Staging QA',email,password:crypto.randomBytes(24).toString('hex')};
  const register=body=>fetch(origin+'/auth/signup',{method:'POST',headers:{origin,accept:'application/json'},body:new URLSearchParams(body)});
  for(const consent of [{},{acceptTerms:'0',termsVersion},{acceptTerms:'1'},{acceptTerms:'1',termsVersion:'outdated'}]) {
    const refused=await register({...credentials,...consent}); assert.equal(refused.status,400); assert.match((await refused.json()).message,/confirm/i); assert.equal(refused.headers.get('set-cookie'),null);
  }
  const duplicateFields=new URLSearchParams({...credentials,acceptTerms:'1',termsVersion}); duplicateFields.append('acceptTerms','0');
  assert.equal((await register(duplicateFields)).status,400);
  if(fs.existsSync('.td-accounts/profiles.json')) assert(!JSON.parse(fs.readFileSync('.td-accounts/profiles.json','utf8')).some(x=>x.email===email));
  const join=await fetch(origin+'/en/join'); const html=await join.text(); assert.match(html,/type="checkbox" name="acceptTerms" value="1" required/); assert.doesNotMatch(html,/name="acceptTerms"[^>]*checked/); assert.match(html,/href="\/en\/policies\/tac" target="_blank"/); assert.match(html,/name="termsVersion"/);
  const terms=await fetch(origin+'/en/policies/tac'); assert.equal(terms.status,200); const policy=await terms.text(); assert.match(policy,/Account review and KYC verification/); assert.match(policy,/One account per person/); assert.match(policy,/invalid winnings/); assert.match(policy,/Terms version:/);
  const signup=await register({...credentials,acceptTerms:'1',termsVersion}); assert.equal(signup.status,200,await signup.text());
  const cookie=signup.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');assert.match(cookie,/td_session=/);
  const profiles=JSON.parse(fs.readFileSync('.td-accounts/profiles.json','utf8'));const profile=profiles.find(x=>x.email===email);testId=profile.id;
  assert.equal(profile.consent.termsVersion,termsVersion);assert.equal(profile.consent.ageSelfAttested,true);assert(Number.isSafeInteger(profile.consent.acceptedAt));
  const login=await fetch(origin+'/auth/signin',{method:'POST',headers:{origin,accept:'application/json'},body:new URLSearchParams({email,password:credentials.password})});assert.equal(login.status,200);
  const wallet=await fetch(origin+'/api/account/wallet',{headers:{cookie}});assert.equal(wallet.status,200);const balance=await wallet.json(); assert.equal(balance.balanceCents,100000,JSON.stringify(balance));
  const page=await fetch(origin+'/en/wallet',{headers:{cookie}});assert.equal(page.status,200);const body=await page.text();assert.match(body,/Cash play, deposits, and withdrawals are unavailable./);assert.match(body,/non-withdrawable virtual credits/);assert.doesNotMatch(body,/data-deposit-address/);
  const home=await fetch(origin+'/en'); assert.equal(home.status,200);
  const homeHtml=await home.text();
  assert.ok(homeHtml.includes('Explore mystery boxes.'), 'Homepage hero reflects current availability');
  assert.ok(homeHtml.includes('Open packs, play case battles, and explore Originals. Drop values go straight to your wallet.'), 'Homepage explains direct wallet credits');
  assert.ok(homeHtml.includes('Cash play, deposits, and withdrawals are unavailable.'), 'Homepage still displays payment status');
  assert.ok(homeHtml.includes(String.raw`\"children\":\"20,000\"}]]}],\" Monthly Race\"`), 'Homepage advertises the real configured monthly total');
  assert.ok(!homeHtml.includes('62,000'), 'The old race total is gone');
  const monthly = await fetch(origin + '/en/race?period=monthly');
  assert.equal(monthly.status, 200);
  assert.match(await monthly.text(), /\$20,000 Monthly Race/);
  for (const route of ['/en/inventory', '/en/cart', '/en/account/exchange']) {
    const legacy = await fetch(origin + route, { redirect: 'manual' });
    assert.equal(legacy.status, 303, route);
    assert.equal(legacy.headers.get('location'), '/en/wallet');
  }
  assert.equal((await fetch(origin + '/_local/cart.js')).status, 404);
  assert.equal((await fetch(origin + '/api/account/cart')).status, 410);

  for (const claim of ['Real prizes.', 'cash out instantly', 'ship it home or cash out its value in crypto']) {
    assert.ok(!homeHtml.includes(claim), 'Homepage must not promise ' + claim);
  }
  const paymentIcons=homeHtml.match(/<ul class="td-site-footer-payments"[^>]*>([\s\S]*?)<\/ul>/)?.[1];
  assert.ok(paymentIcons);
  assert.deepEqual([...paymentIcons.matchAll(/<span role="img" aria-label="([^"]+)"/g)].map(match=>match[1]),
    Object.entries(depositAddresses).map(([currency, networks]) => currency + ' · ' + Object.keys(networks).join(', ')));
  for (const { address } of methods) { if (address) { assert(!body.includes(address)); assert(!homeHtml.includes(address)); } }
  assert.equal((await fetch(origin+'/wallet-deposit.cjs')).status,404);
  for (const endpoint of ['/auth/deposit','/auth/withdraw-cash','/auth/withdraw-affiliate']) {const r=await fetch(origin+endpoint,{method:'POST',headers:{origin,cookie},body:new URLSearchParams({amount:'100'})});assert.equal(r.status,403,endpoint);}
  assert.equal((await fetch(origin+'/Noope-admin',{headers:{cookie}})).status,404);
  for(const route of ['/en','/en/mystery-boxes','/en/mystery-boxes/3','/en/case-battles','/en/case-battles/create','/en/limbo']) {const r=await fetch(origin+route,{headers:{cookie}}); assert.equal(r.status,200,route);const html=await r.text();assert.match(html,/Cash play, deposits, and withdrawals are unavailable./,route);assert.doesNotMatch(html,/PRIVATE STAGING/,route);}
  console.log('PASS: health, security headers, signup and sign-in, virtual wallet, all crypto methods and private addresses, staged payments and OAuth disabled, uncapped tips and 5× turnover, admin default-deny, six main page routes.');
 } finally {if(child) child.kill();if(testId){const file='.td-accounts/profiles.json';fs.writeFileSync(file,JSON.stringify(JSON.parse(fs.readFileSync(file,'utf8')).filter(x=>x.id!==testId)),{mode:0o600});fs.rmSync('.td-accounts/'+testId+'.json',{force:true});}}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
