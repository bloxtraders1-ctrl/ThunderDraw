'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID, randomBytes } = require('node:crypto');
const policy = require('./wager-policy.cjs');
const vip = require('./vip.cjs');
const { quoteOffer } = require('./deposit-offer.cjs');
const levels = require('./levels.cjs');
const { withdrawBalance, decideWithdrawal } = require('./cart-engine.cjs');
const { createAccounts } = require('./accounts.cjs');
const { recoverTip, transferTip } = require('./tip-transfers.cjs');
const { currencies, depositAddresses } = require('./wallet-deposit.cjs');
const load = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
const fields = values => new URLSearchParams(values);
const now = Date.UTC(2026, 11, 5);
const currency = 'ETH';
const network = currencies.ETH[0];
const address = depositAddresses.ETH[network];
const terms = { asset: currency + '|' + network, address };

function unit() {
  const starts = { Bronze: 1000, Silver: 10000, Gold: 30000, Platinum: 150000,
    Diamond: 800000, Overlord: 2000000, Obsidian: 5000000 };
  const rankNames = Object.keys(starts)
    .flatMap(family => Array.from({ length: 5 }, (_, step) => family + ' ' + (step + 1))).concat('Maxed');
  assert.deepEqual(levels.rankSteps.map(rank => rank.name), rankNames);
  assert.equal(new Set(levels.rankSteps.map(rank => rank.packSlot)).size, 36);
  for (const [index, rank] of levels.rankSteps.entries()) {
    if (rank.step === 1) assert.equal(rank.target, BigInt(starts[rank.name.split(' ')[0]]) * 100n);
    if (index === 35) assert.equal(rank.target, 1000000000n);
    const at = levels.rankProgress(rank.target);
    assert.equal(at.rank.name, rank.name);
    const approaching = levels.rankProgress(rank.target - 1n);
    assert.equal(approaching.next.name, rank.name);
    assert.equal(approaching.remaining, 1n);
    assert.equal(at.progress, index === 35 ? 10000 : 0);
  }
  assert.equal(quoteOffer(999, false), null);
  assert.equal(quoteOffer(999, true), null);
  assert.deepEqual(quoteOffer(1000, false), { rate: 10, wagering: 200, cents: 100, requiredCents: 2000 });
  assert.deepEqual(quoteOffer(1000, true), { rate: 20, wagering: 200, cents: 200, requiredCents: 2000 });
  assert.deepEqual(quoteOffer(9999, true), { rate: 20, wagering: 200, cents: 1999, requiredCents: 19998 });
  assert.deepEqual(quoteOffer(10000, true), { rate: 50, wagering: 1250, cents: 5000, requiredCents: 125000 });
  assert.deepEqual(quoteOffer(24999, true), { rate: 50, wagering: 1250, cents: 12499, requiredCents: 312488 });
  assert.deepEqual(quoteOffer(25000, true), { rate: 100, wagering: 2500, cents: 25000, requiredCents: 625000 });
  assert.deepEqual(quoteOffer(1200000, true), { rate: 100, wagering: 2500, cents: 1000000, requiredCents: 30000000 });
  const { weekLength, weekStart, trackRaceStake, decideRacePrize, prizes } = require('./weekly-race.cjs');
  const epoch = weekStart(now) - weekLength * 2;
  const raceWallet = { balanceCents: 0 };
  trackRaceStake(raceWallet, 10000, epoch + 2, epoch);
  const winners = [{ id: 'fixture-winner', name: 'Fixture Winner', wallet: raceWallet }];
  const journal = {};
  const decision = { week: epoch, member: winners[0].id, operation: 'pay-race-prize', epoch, formatWeek: epoch,
    now, actor: 'admin', loadEntries: () => winners, readJournal: () => journal,
    saveJournal() {}, updateWallet: (_id, update) => update(raceWallet) };
  assert.deepEqual(decideRacePrize(decision), {});
  assert.equal(policy.remaining(raceWallet), BigInt(prizes[0]) * 5n);
  assert.equal(decideRacePrize(decision).replayed, true);
  assert.equal(policy.wagerCredit('limbo', 10000, 105), 100);
  assert.equal(policy.wagerCredit('upgrader', 10000, 110), 400);
  assert.equal(policy.wagerCredit('keno', 10000, 120), 1000);
  assert.equal(policy.wagerCredit('towers', 10000, 194), 7500);
  assert.equal(policy.wagerCredit('towers', 10000, 195), 10000);
  assert.equal(policy.wagerCredit('blackjack', 10000), 1300);
  assert.equal(policy.wagerCredit('coinflip', 10000), 3000);
  const wallet = { balanceCents: 10000, prizes: [] };
  policy.requireWager(wallet, 'deposit', 5000);
  policy.requireWager(wallet, 'tip', 100);
  policy.requireWager(wallet, 'reward', 1000);
  assert.equal(policy.remaining(wallet), 10200n);
  assert.deepEqual(policy.withdrawalProgress(wallet), {
    left: '$102.00', hasRemaining: true, basisPoints: 0,
    bySource: { deposit: '$50.00', tip: '$2.00', reward: '$50.00' }
  });
  const legacy = { turnover: { deposit: '7000' } };
  assert.equal(policy.withdrawalProgress(legacy).basisPoints, 0);
  policy.advanceWager(legacy, 3500);
  assert.equal(policy.withdrawalProgress(legacy).basisPoints, 5000);
  policy.requireWager(legacy, 'tip', 500);
  assert.deepEqual(policy.withdrawalProgress(legacy).bySource, { deposit: '$35.00', tip: '$10.00' });
  policy.advanceWager(legacy, 10000);
  assert.equal(policy.withdrawalProgress(legacy).basisPoints, 10000);
  policy.requireWager(legacy, 'deposit', 800);
  assert.equal(policy.withdrawalProgress(legacy).basisPoints, 0);
  assert.equal(withdrawBalance(wallet, fields({ ...terms, id: randomUUID(), amount: '15.00' }), now, 'cash-balance').status, 409);
  policy.advanceWager(wallet, 5200);
  assert.equal(wallet.turnover.tip, '0');
  assert.equal(policy.remaining(wallet), 5000n);
  policy.advanceWager(wallet, 5000);
  assert.equal(policy.remaining(wallet), 0n);
  assert.equal(withdrawBalance(wallet, fields({ ...terms, id: randomUUID(), amount: '14.99' }), now, 'cash-balance').status, 400);
  const id = randomUUID();
  const withdrawal = fields({ ...terms, id, amount: '15.00' });
  assert.equal(withdrawBalance(wallet, withdrawal, now, 'cash-balance').cents, 1500);
  assert.equal(withdrawBalance(wallet, withdrawal, now, 'cash-balance').replayed, true);
  assert.equal(wallet.balanceCents, 8500);
  assert.deepEqual(decideWithdrawal(wallet, fields({ operation: 'reject-withdrawal', withdrawal: id }), 'admin', now, () => false), {});
  assert.equal(wallet.balanceCents, 10000);

  const member = { controls: { role: 'vip-user' }, balanceCents: 0, deposits: [{ cents: 149999 }, { cents: 100 }] };
  assert.equal(vip.eligible(member), false);
  member.deposits.push({ cents: 150000 });
  assert.equal(vip.eligible(member), true);
  assert.equal(vip.adminVip(member, fields({ operation: 'vip-settings', lossback: 21, depositBonus: 100 }), 'admin', now).status, 400);
  member.vip = { settings: { lossback: 0, depositBonus: 25 } };
  assert.deepEqual(vip.adminVip(member, fields({ operation: 'vip-settings', lossback: 20 }), 'admin', now), {});
  vip.recordVip(member, 5000000, 5000, 0, Date.UTC(2026, 10, 29));
  assert.equal(member.balanceCents, 10000);
  vip.recordVip(member, 5000000, 7000, 2000, Date.UTC(2026, 10, 30));
  assert.equal(member.balanceCents, 30000);
  assert.equal(vip.milestones.length, 9);
  const top = { balanceCents: 0, controls: { role: 'vip-user' }, vip: { months: {
    '2026-12': { qualified: '699999999', net: '0', rate: 0,
      milestones: Object.fromEntries(vip.milestones.slice(0, -1).map(row => [row.target, now - 1])) }
  } } };
  vip.recordVip(top, 1, 100, 95, now);
  assert.equal(top.balanceCents, 1000000);
  assert.equal(policy.remaining(top), 5000000n);
  vip.recordVip(top, 1, 100, 95, now);
  assert.equal(top.balanceCents, 1000000);
  vip.claimLossback(member, now);
  assert.equal(member.balanceCents, 32000);
  assert.equal(vip.claimLossback(member, now).status, 409);
  vip.approveVipDeposit(member, 200, now);
  assert.equal(member.balanceCents, 32050);
  const bounty = fields({ operation: 'vip-bounty', requestId: randomUUID(), bounty: '10000.00' });
  vip.adminVip(member, bounty, 'admin', now);
  assert.equal(vip.adminVip(member, bounty, 'admin', now).replayed, true);
  assert.equal(policy.remaining(member), 5160250n);
  assert.deepEqual(vip.bountyTiers.at(-1), { target: 2_000_000_000, reward: 10_000_000 });
  assert.equal(vip.milestones.at(-1).reward, 1_000_000);
  const challengeWallet = { controls: { role: 'vip-user' }, balanceCents: 0, vip: {
    wagered: '700000000', milestones: Object.fromEntries(vip.milestones.map(tier => [tier.target, now]))
  } };
  const challenge = fields({ operation: 'vip-bounty-start', requestId: randomUUID(), target: '2000000000' });
  assert.deepEqual(vip.adminVip(challengeWallet, challenge, 'admin', now), {});
  assert.equal(vip.adminVip(challengeWallet, challenge, 'admin', now).replayed, true);
  assert.equal(vip.adminVip(challengeWallet, fields({ ...Object.fromEntries(challenge), requestId: randomUUID() }),
    'admin', now).status, 409);
  assert.equal(vip.adminVip(challengeWallet, fields({ ...Object.fromEntries(challenge), target: '2500000000' }),
    'admin', now).status, 400);
  assert.equal(vip.currentBounty(challengeWallet, now).wagered, 0);
  vip.recordVip(challengeWallet, 1_999_999_999, 100, 0, now + 1);
  assert.equal(challengeWallet.balanceCents, 0);
  vip.recordVip(challengeWallet, 1, 1, 0, now + 2);
  vip.recordVip(challengeWallet, 500, 1000, 0, now + 3);
  assert.equal(challengeWallet.balanceCents, 10_000_000);
  assert.equal(challengeWallet.turnover.reward, '50000000');
  assert.equal(vip.currentBounty(challengeWallet, now + 3).status, 'credited');
  assert.equal(Object.keys(challengeWallet.vip.milestones).length, 9);

  const monthEnd = Date.UTC(2027, 0, 1);
  assert.equal(vip.currentBounty(challengeWallet, now).endsAt, monthEnd);
  assert.equal(vip.currentBounty(challengeWallet, monthEnd).wagered, 0);
  assert.equal(vip.currentBounty(challengeWallet, monthEnd).status, 'active');
  assert.equal(vip.monthlyMilestones(challengeWallet, monthEnd).wagered, 0n);
  assert.deepEqual(vip.monthlyMilestones(challengeWallet, monthEnd).credited, {});
  assert.equal(vip.currentBounty(challengeWallet, monthEnd - 1).status, 'credited');

  const rolling = { controls: { role: 'vip-user' }, balanceCents: 0 };
  vip.adminVip(rolling, fields({ ...Object.fromEntries(challenge), target: '25000000' }), 'admin', now);
  vip.recordVip(rolling, 24_999_999, 100, 0, monthEnd - 1);
  assert.equal(vip.currentBounty(rolling, monthEnd - 1).wagered, 24_999_999);
  assert.equal(vip.currentBounty(rolling, monthEnd).wagered, 0);
  vip.recordVip(rolling, 25_000_000, 100, 0, monthEnd);
  assert.equal(vip.currentBounty(rolling, monthEnd).status, 'credited');
  assert.equal(vip.monthlyMilestones(rolling, monthEnd).wagered, 25_000_000n);
  assert.equal(rolling.vip.months['2026-12'].bounty.wagered, 24_999_999);
  assert.equal(vip.monthlyMilestones(rolling, monthEnd).credited[5_000_000], monthEnd);
  assert.equal(vip.monthlyMilestones(rolling, Date.UTC(2028, 1, 29)).endsAt, Date.UTC(2028, 2, 1));

  const legacyVip = { controls: { role: 'vip-user' }, balanceCents: 0, vip: {
    wagered: '700000000', milestones: { '5000000': now - 1 },
    bountyOfferId: 'legacy', bountyOffers: { legacy: { target: 25_000_000, reward: 125_000,
      startedAt: now - 1, endsAt: monthEnd + 500, wagered: 250 } }
  } };
  assert.equal(vip.monthlyMilestones(legacyVip, now).wagered, 0n);
  assert.equal(vip.monthlyMilestones(legacyVip, now).credited[5_000_000], now - 1);
  assert.equal(vip.currentBounty(legacyVip, now).wagered, 250);
  assert.equal(vip.currentBounty(legacyVip, monthEnd).wagered, 0);
  const rewardWallet = { balanceCents: 0, wageredExactCents: '100000', controls: { role: 'vip-user' } };
  assert.equal(levels.awardLevelBonuses(rewardWallet, now).cents, 400);
  assert.equal(policy.remaining(rewardWallet), 2000n);
  console.log('PASS unit: contribution brackets, turnover buckets, withdrawal minimum/retry/refund, VIP rate bounds, milestones, lossback, bonus and bounty');
}

async function integration() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thunderdraw-vip-test-'));
  let server;
  try {
    for (const file of fs.readdirSync('.').filter(name => name.endsWith('.cjs') || name.endsWith('.json'))) fs.copyFileSync(file, path.join(dir, file));
    for (const asset of ['product', 'mirror', 'browser']) fs.symlinkSync(path.resolve(asset), path.join(dir, asset), 'dir');
    const accountDir = path.join(dir, '.td-accounts');
    const profiles = createAccounts(accountDir);
    const password = 'test-only-long-password';
    const admin = await profiles.signUp(fields({ name: 'Fixture Admin', email: 'admin@example.test', password, acceptTerms: '1', termsVersion: require('./terms-version.cjs').termsVersion }));
    const player = await profiles.signUp(fields({ name: 'Fixture VIP', email: 'vip@example.test', password, acceptTerms: '1', termsVersion: require('./terms-version.cjs').termsVersion }));
    const friend = await profiles.signUp(fields({ name: 'Fixture Friend', email: 'friend@example.test', password, acceptTerms: '1', termsVersion: require('./terms-version.cjs').termsVersion }));
    const ownerCode = /const adminAccountCode = '([A-F0-9]+)'/.exec(fs.readFileSync('admin-page.cjs', 'utf8'))[1].toLowerCase();
    write(path.join(accountDir, 'rewards-start.json'), { startedAt: 1 });
    const profileFile = path.join(accountDir, 'profiles.json');
    const fixtureProfiles = load(profileFile);
    fixtureProfiles.find(x => x.id === admin.id).id = ownerCode + randomBytes(26).toString('hex');
    write(profileFile, fixtureProfiles);
    const f = id => path.join(accountDir, id + '.json');
    write(f(player.id), { balanceCents: 50000, prizes: [] });
    write(f(friend.id), { balanceCents: 50000, prizes: [] });

    server = spawn(process.execPath, ['replay.cjs'], { cwd: dir, env: { ...process.env, THUNDERDRAW_PORT: '0' } });
    server.stderr.on('data', data => process.stderr.write(data));
    const [chunk] = await once(server.stdout, 'data');
    const origin = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const call = (route, method, cookie, body, extra = {}) => fetch(origin + route, {
      method, redirect: 'manual', headers: { Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...extra },
      ...(body ? { body: fields(body) } : {})
    });
    const get = (route, cookie) => call(route, 'GET', cookie);
    const post = (route, body, cookie, extra = {}) => call(route, 'POST', cookie, body, extra);
    const login = async email => {
      const response = await post('/auth/signin', { email, password });
      assert.equal(response.status, 303);
      return response.headers.get('set-cookie').split(';')[0];
    };
    const staff = await login('admin@example.test');
    const receiver = await login('vip@example.test');
    const sender = await login('friend@example.test');
    const sendTip = (amount, id = randomUUID()) => post('/auth/tip', { id, username: 'fixture vip', amount }, sender);
    assert.equal((await sendTip('.99')).status, 400);
    const tipId = randomUUID();
    assert.equal((await sendTip('3.00', tipId)).status, 303);
    assert.equal((await sendTip('3.00', tipId)).status, 303);
    assert.equal(load(f(friend.id)).balanceCents, 49700);
    assert.equal(load(f(player.id)).balanceCents, 50300);
    assert.equal(load(f(player.id)).turnover.tip, '600');
    assert.equal((await post('/auth/withdraw-cash', { ...terms, id: randomUUID(), amount: '15.00' }, receiver)).status, 409);
    const transfer = wallet => ({ username: 'Fixture Friend', amount: '1.00', id: randomUUID() });
    assert.equal((await post('/auth/tip', transfer(), receiver)).status, 409);

    const deposit = amount => post('/auth/deposit', { currency, network, amount,
      reference: '0x' + randomBytes(32).toString('hex'), receivingAddress: address }, receiver, { Accept: 'application/json' });
    assert.equal((await deposit('4.99')).status, 400);
    const qualify = await deposit('1500.00');
    assert.equal(qualify.status, 200);
    const { id: claim } = await qualify.json();
    const vipRole = { operation: 'controls', member: player.id, accountRole: 'vip-user', accountStatus: 'active' };
    assert.equal((await post('/noope-admin/action', vipRole, staff)).status, 409);
    assert.equal((await post('/noope-admin/action', { operation: 'approve', member: player.id, claim }, staff)).status, 303);
    assert.equal(load(f(player.id)).turnover.deposit, '150000');
    assert.equal((await post('/noope-admin/action', vipRole, staff)).status, 303);
    assert.equal((await post('/noope-admin/action', { operation: 'vip-settings', member: player.id, lossback: '18', depositBonus: '50' }, sender)).status, 404);
    assert.equal((await post('/noope-admin/action', { operation: 'vip-settings', member: player.id, lossback: '18', depositBonus: '50' }, staff)).status, 303);
    const started = { id: randomUUID(), action: 'start', stake: 1000, mines: 1 };
    const start = await post('/api/mines', started, receiver);
    assert.equal(start.status, 200);
    assert.equal(load(f(player.id)).turnover.deposit, '150000');
    const limbo = await post('/api/limbo', { id: randomUUID(), action: 'roll', stake: 10000, target: 105 }, receiver);
    assert.equal(limbo.status, 200);
    assert.equal(load(f(player.id)).turnover.deposit, '149900');
    assert.equal(load(f(player.id)).vip.wagered, '100');
    const reward = await post('/api/account/rewards', { action: 'welcome' }, receiver,
      { Accept: 'application/json', 'X-Open-Request': randomUUID() });
    const rewardBody = await reward.json();
    assert.equal(reward.status, 200, JSON.stringify(rewardBody));
    const prizes = rewardBody.items;
    assert.equal(prizes.length, 6);
    assert.equal(BigInt(load(f(player.id)).turnover.reward), BigInt(prizes.reduce((sum, item) => sum + item.cents, 0) * 5));

    assert.equal((await get('/vip', receiver)).headers.get('location'), '/en/vip');
    const vipHtml = await (await get('/en/vip', receiver)).text();
    assert.match(vipHtml, /<h3>Monthly lossback<\/h3><p>Claim eligible net cash losses[^<]*<\/p><\/div><strong>18%<\/strong>/);
    assert.match(vipHtml, /td-vip-ladder/);
    const hero = await get('/_local/vip-monthly.webp', receiver);
    assert.equal(hero.status, 200);
    assert.match(hero.headers.get('content-type'), /image\/webp/);
    assert.deepEqual(Buffer.from(await hero.arrayBuffer()), fs.readFileSync('product/vip-monthly.webp'));
    const walletHtml = await (await get('/en/wallet?tab=withdraw', receiver)).text();
    assert.match(walletHtml, /aria-label="Open wallet">\s*\$<span/);
    assert.doesNotMatch(walletHtml, /td-wallet-shortcut|td-wallet-deposit-label/);
    assert.match(walletHtml, /data-wallet-tab="deposit"[\s\S]*data-wallet-tab="withdraw"[\s\S]*data-wallet-tab="tip"/);
    assert.match(walletHtml, /data-wallet-progress aria-label="Qualifying wagering progress"/);
    assert.match(walletHtml, /Request withdrawal<\/button>[\s\S]*?<summary>How withdrawals work<\/summary>/);
    const wallet = await (await get('/api/account/wallet', receiver)).json();
    assert.deepEqual(wallet.withdrawal, { ...policy.withdrawalProgress(load(f(player.id))), allowed: false });
    const racePack = require('./catalog.json').find(pack => pack.name === 'Podcast Studio');
    const details = await (await get('/api/packs/' + racePack.id, receiver)).json();
    assert.ok(details.drops.some(drop => drop.weight / details.weight < .005));
    assert.ok(details.drops.some(drop => drop.weight / details.weight >= .15));
    const app = fs.readFileSync('product/app.js', 'utf8');
    const preview = app.slice(app.indexOf("previewItems.innerHTML = drops.map"), app.indexOf("for (const [source, target]", app.indexOf("previewItems.innerHTML = drops.map")));
    assert.match(preview, /const tone = dropTone\(chance\)/);
    assert.match(preview, /class="pack-preview-drop" data-tone=/);
    assert.match(vipHtml, /\$3,500,000/);
    for (const [url, text] of [['/en/wallet?tab=tip', 'Username or #account code'], ['/en/race', 'How wagering counts'],
      ['/en/raffles', 'doubles daily packs'], ['/en/account', 'VIP Club'], ['/_local/vip.css', '.td-vip-hero']]) {
      const response = await get(url, receiver);
      assert.equal(response.status, 200, url);
      assert.ok((await response.text()).includes(text), url);
    }
    const captured = await get('/_next/static/immutable/chunks/0-0imsx8lq7-f.js');
    assert.equal(captured.status, 200);
    assert.ok((await captured.text()).includes('tdClaimed?"Pack opened":td.label'));
    const earned = load(f(player.id));
    earned.wageredExactCents = '100000';
    write(f(player.id), earned);
    const rankedProfile = await (await get('/en/account', receiver)).text();
    assert.match(rankedProfile, /<strong>Bronze 1<\/strong>/);
    const rankedRewards = await (await get('/en/raffles', receiver)).text();
    assert.equal((rankedRewards.match(/class="td-daily-pack"/g) || []).length, 36);
    assert.equal((rankedRewards.match(/<details class="td-rank-badge"/g) || []).length, 36);
    assert.match(rankedRewards, /<strong>Overlord 5<\/strong>/);
    assert.match(rankedRewards, /<strong>Maxed<\/strong>/);
    assert.match(vipHtml, /data-vip-target="\$7,000,000" data-vip-reward="\$10,000"/);
    assert.equal((await get('/_local/rewards-wide.webp')).headers.get('content-type'), 'image/webp');
    assert.equal((await get('/_local/vip.js')).status, 200);
    const daily = await post('/api/account/rewards', { action: 'daily', level: 1 }, receiver,
      { Accept: 'application/json', 'X-Open-Request': randomUUID() });
    assert.equal(daily.status, 200);
    assert.equal((await daily.json()).items.length, 2);
    const silver = levels.rankSteps.find(rank => rank.name === 'Silver 1');
    const silverRequest = { action: 'daily', level: silver.packSlot };
    const rewardHeaders = { Accept: 'application/json', 'X-Open-Request': randomUUID() };
    assert.equal((await post('/api/account/rewards', silverRequest, receiver, rewardHeaders)).status, 403);
    assert.equal((await post('/api/account/rewards', { action: 'daily', level: 2 }, receiver, rewardHeaders)).status, 400);
    const silverWallet = load(f(player.id));
    silverWallet.wageredExactCents = String(silver.target);
    silverWallet.dailyPackClaims[silver.packSlot] = { date: Date.now(), requestId: randomUUID(), items: [] };
    write(f(player.id), silverWallet);
    assert.match(await (await get('/en/account', receiver)).text(), /<strong>Silver 1<\/strong>/);
    const silverRewards = await (await get('/en/raffles', receiver)).text();
    assert.match(silverRewards, /id="td-packs-unlocked"[\s\S]*?<strong>Silver 1<\/strong>/);
    assert.match(silverRewards, new RegExp('id="reward-level-' + silver.packSlot + '" data-reward-state="cooldown"'));
    assert.equal((await post('/api/account/rewards', silverRequest, receiver, rewardHeaders)).status, 409);
    const withdrawalId = randomUUID();
    const payout = await post('/auth/withdraw-cash', { ...terms, id: withdrawalId, amount: '15.00' }, sender);
    assert.equal(payout.status, 303);
    const friendWallet = await (await get('/api/account/wallet', sender)).json();
    assert.deepEqual(friendWallet.withdrawal, {
      left: '$0.00', hasRemaining: false, basisPoints: 10000, bySource: {}, allowed: true
    });
    assert.equal(load(f(friend.id)).balanceCents, 48200);
    assert.equal(load(f(friend.id)).cartTransactions[0].status, 'pending');
    const refund = await post('/noope-admin/action', { operation: 'reject-withdrawal', member: friend.id, withdrawal: withdrawalId }, staff);
    assert.equal(refund.status, 303);
    assert.equal(load(f(friend.id)).balanceCents, 49700);
    const saved = load(f(friend.id));
    const journal = path.join(accountDir, '.tip-journal');
    write(journal, [{ id: friend.id, wallet: { ...saved, balanceCents: 49700 } }]);
    recoverTip(accountDir);
    assert.equal(fs.existsSync(journal), false);
    assert.equal(load(f(friend.id)).balanceCents, 49700);
    const bonusRequest = (account, amount, depositType = 'bonus', reference = '0x' + randomBytes(32).toString('hex')) => post('/auth/deposit', {
      currency, network, amount, receivingAddress: address, reference, depositType,
      bonusCents: '99999999', rate: '1000'
    }, account, { Accept: 'application/json' });
    assert.equal((await bonusRequest(sender, '9.99')).status, 400);
    const bonusTx = '0x' + randomBytes(32).toString('hex');
    const regular = await bonusRequest(sender, '10.00', 'bonus', bonusTx);
    assert.equal(regular.status, 200);
    const regularClaim = await regular.json();
    assert.deepEqual(regularClaim.bonus, { rate: 10, wagering: 200, cents: 100, requiredCents: 2000 });
    assert.equal(load(f(friend.id)).balanceCents, 49700);
    assert.equal((await bonusRequest(sender, '10.00', 'standard', bonusTx)).status, 409);
    const approve = (member, claim) => post('/noope-admin/action', { operation: 'approve', member, claim }, staff);
    assert.equal((await approve(friend.id, regularClaim.id)).status, 303);
    assert.equal((await approve(friend.id, regularClaim.id)).status, 303);
    assert.equal(load(f(friend.id)).balanceCents, 50800);
    assert.equal(load(f(friend.id)).turnover.depositBonus, '2000');
    assert.equal(load(f(friend.id)).turnover.deposit, undefined);
    assert.match((await (await get('/en/account/payments', sender)).text()), /\$1\.00 credited/);
    const beforeVipBonus = load(f(player.id));
    for (const [amount, bonus, wager] of [[10, 200, 2000], [100.01, 5000, 125013], [250, 25000, 625000], [12000, 1000000, 30000000]]) {
      const res = await bonusRequest(receiver, amount.toFixed(2));
      assert.equal(res.status, 200);
      const claim = await res.json();
      assert.equal(claim.bonus.cents, bonus);
      assert.equal(claim.bonus.requiredCents, wager);
      const before = load(f(player.id));
      assert.equal((await approve(player.id, claim.id)).status, 303);
      const after = load(f(player.id));
      assert.equal(after.balanceCents, before.balanceCents + Math.round(amount * 100) + bonus);
      assert.equal(BigInt(after.turnover.depositBonus), BigInt(before.turnover.depositBonus ?? 0) + BigInt(wager));
    }
    const plain = await bonusRequest(receiver, '10.00', 'standard');
    assert.equal(plain.status, 200);
    const plainClaim = await plain.json();
    assert.equal(plainClaim.bonus, undefined);
    const beforePlain = load(f(player.id));
    assert.equal((await approve(player.id, plainClaim.id)).status, 303);
    const afterPlain = load(f(player.id));
    assert.equal(afterPlain.balanceCents, beforePlain.balanceCents + 1000);
    assert.equal(afterPlain.turnover.deposit, String(Number(beforeVipBonus.turnover.deposit) + 1000));
    const progress = await (await get('/api/account/wallet', receiver)).json();
    assert.equal(progress.withdrawal.bySource.depositBonus, policy.dollars(afterPlain.turnover.depositBonus));
    const rewardsHero = await get('/_local/rewards-editorial.webp', receiver);
    assert.equal(rewardsHero.status, 200);
    assert.deepEqual(Buffer.from(await rewardsHero.arrayBuffer()), fs.readFileSync('product/rewards-editorial.webp'));
    assert.match((await (await get('/en/vip', receiver)).text()), /data-vip-target="\$7,000,000"/);
    assert.match((await (await get('/en/wallet', receiver)).text()), /\$100\.00–\$249\.99/);
    assert.match((await (await get('/en/wallet', sender)).text()), /10% bonus · 2× wagering/);
    const bountyPage = await post('/Noope-admin/action', {
      operation: 'vip-bounty', member: player.id, requestId: randomUUID(), bounty: '123.45'
    }, staff);
    assert.equal(bountyPage.status, 303);
    for (const tab of ['', '?tab=activity', '?tab=cashier', '?tab=users', '?tab=streamers',
      '?tab=deposit-addresses', '?tab=flags', '?tab=race']) {
      const dashboard = await get('/Noope-admin' + tab, staff);
      const html = await dashboard.text();
      assert.equal(dashboard.status, 200, tab + ': ' + html.slice(0, 180));
      if (!tab || tab === '?tab=activity') assert.match(html, /VIP wager bounty<\/td>\s*<td>\$123\.45/);
    }
    assert.equal((await get('/Noope-admin', sender)).status, 404);
    assert.equal((await get('/Noope-admin')).status, 404);
    const startOffer = {
      operation: 'vip-bounty-start', member: player.id, requestId: randomUUID(), target: '25000000'
    };
    assert.equal((await post('/Noope-admin/action', startOffer, sender)).status, 404);
    assert.equal((await post('/Noope-admin/action', startOffer, staff)).status, 303);
    const vipResponse = await get('/en/vip', receiver);
    assert.match(vipResponse.headers.get('content-security-policy'), /form-action 'self'/);
    const bountyHtml = await vipResponse.text();
    assert.match(bountyHtml, /Assigned bounty/);
    assert.match(bountyHtml, /Wagering milestones/);
    assert.match(bountyHtml, /Resets <time[^>]*>[^<]+ at 00:00 UTC<\/time>/);
    assert.match(bountyHtml, /data-amount="\$20M" data-reward="\$100,000"/);
    const header = bountyHtml.match(/<nav class="td-site-nav"[\s\S]*?<\/nav>/)[0];
    assert.match(header, /href="\/en\/raffles"[\s\S]*?<span>Rewards<\/span><\/a><a href="\/en\/vip" aria-current="page"/);
    const vipBody = bountyHtml.match(/<main class="td-vip">[\s\S]*?<\/main>/)[0];
    assert.doesNotMatch(vipBody, /(?:^|\s)5[×x]\s+.*wager/i);
    const sections = ['class="td-vip-hero"', 'class="td-vip-overview"', 'id="vip-ranks"', 'id="vip-bounty"',
      'id="vip-milestones"', 'id="vip-perks"', 'id="vip-weighting"', 'id="vip-guide"', 'id="vip-faq-title"'];
    let previous = -1;
    for (const section of sections) {
      const index = vipBody.indexOf(section);
      assert.ok(index > previous, section + ' is missing or out of order');
      previous = index;
    }
    assert.match(vipBody, /id="td-vip-bounty-target" type="range"/);
    assert.match(vipBody, /id="td-vip-target" type="range"/);
    assert.match(vipBody, /value="36" data-family="maxed"\s+data-target="\$10,000,000" data-pack-slot="100"[^>]*>Maxed/);
    assert.match(vipBody, /data-vip-weight-credit="\$130\|\$1,300\|\$13,000"/);
    for (const rank of levels.rankSteps) {
      assert.ok(vipBody.includes(require('./rank-emblems.cjs').rankEmblem(rank, 'stage')), rank.name);
    }
    assert.doesNotMatch(vipBody, /30.day|lifetime wagering/i);
    assert.doesNotMatch(bountyHtml, /\$25M|\$125,000/);
    const offerWallet = load(f(player.id));
    offerWallet.vip.months[new Date().toISOString().slice(0, 7)].bounty.wagered = 24_999_950;
    write(f(player.id), offerWallet);
    const bountyBet = { id: randomUUID(), action: 'roll', stake: 100, target: 200 };
    assert.equal((await post('/api/limbo', bountyBet, receiver)).status, 200);
    assert.equal(vip.currentBounty(load(f(player.id)), Date.now()).status, 'credited');
    const credit = load(f(player.id)).accountActivity.filter(row => row.name === 'VIP wager bounty credited');
    assert.equal(credit.length, 1);
    assert.equal(credit[0].cents, 125000);
    console.log('PASS monthly bounty assignment, UTC resets, tracked progress and independent single credits.');
    console.log('PASS admin dashboard and all tabs after granting a VIP bounty.');
    console.log('PASS HTTP bonus deposits: opt-in, server quote, every VIP bracket, rounding, cap, pending approval, idempotent credit and progress.');
    console.log('PASS HTTP fixture: two-wallet tipping plus duplicate/lock, deposit min and admin approval, VIP eligibility/rates, settled low targets, doubled welcome packs, routes and captured pack adapter');
  } finally {
    if (server && server.exitCode === null) { server.kill(); await once(server, 'exit'); }
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

unit();
integration().catch(error => { console.error(error); process.exitCode = 1; });
