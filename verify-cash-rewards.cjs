'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { openCashLedger, gameReserveAccount } = require('./cash-ledger.cjs');
const rewards = require('./cash-rewards.cjs');
const vip = require('./vip.cjs');
const { cashActivityView } = require('./cash-activity-view.cjs');
const { wagerCredit } = require('./wager-policy.cjs');
const { houseQualifying } = require('./cash-games.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-rewards-test-'));
const file = path.join(dir, 'ledger.sqlite');
const account = 'a'.repeat(64), guest = 'b'.repeat(64), pending = 'c'.repeat(64);
let now = Date.UTC(2026, 11, 20, 10);
let ledger = openCashLedger(file, { now: () => now });
const original = now;
const wallet = { controls: { role: 'vip-user' }, levelBonusesThrough: 100, adminAudit: [{ action: 'Account controls updated', date: now - 2000, before: { role:'user' }, after:{ role:'vip-user' } }] };
const fields = (target = vip.bountyTiers[0].target, id = randomUUID()) => new URLSearchParams({target:String(target),requestId:id});
function seed(id, cents) {
  const db = new DatabaseSync(file);
  try { db.prepare('INSERT INTO cash_balances VALUES (?, ?, 0) ON CONFLICT(account) DO UPDATE SET available=excluded.available').run(id,cents); }
  finally { db.close(); }
}
function bets(id) {
  const result = [];
  cashActivityView(ledger.activityRows(id), wagerCredit, houseQualifying, () => {}, 0, 0, 0, b=>result.push(b));
  return result;
}
function sync(id,w=wallet) { return ledger.updateRewards(id,(state,credit)=> {
  const total = rewards.calculate(state,w,bets(id),now,credit);
  return rewards.view(w,state,total,now);
}); }
function choose(id,f,w=wallet) { return ledger.updateRewards(id,(state,credit)=>rewards.select(state,w,bets(id),f,now,credit)); }
function play(id,stake,requestId=randomUUID()) {
  return ledger.playInstant({ account:id, treasury:gameReserveAccount, id:requestId, game:'packs', stake, maxPayout:stake, signature:'{}' }, () => ({result:{}, payout:stake}));
}
try {
  seed(gameReserveAccount,100000000); seed(account,50000000); seed(guest,500000); seed(pending,50000000);
  // Earlier settled play counts towards monthly milestones, not the new bounty.
  now -= 1000; play(account,5000000); now=original;
  assert.equal(choose(guest,fields(),{}).status,403);
  const selected=fields(); assert.deepEqual(choose(account,selected),{});
  assert.equal(choose(account,selected).replayed,true);
  assert.equal(choose(account,fields(vip.bountyTiers[1].target)).status,409);
  assert.equal(sync(account).cashBounty.wagered,0);
  assert.equal(vip.monthlyMilestones(sync(account),now).wagered,5000000n);
  const pre = ledger.balance(account).available;
  now += 1; const req = randomUUID(); play(account,10000000,req); sync(account);
  assert.equal(sync(account).cashBounty.wagered,10000000);
  const afterFirst = ledger.balance(account).available;
  play(account,10000000,req); sync(account);
  assert.equal(ledger.balance(account).available,afterFirst);
  // Crossing a calendar month does not reset the selected bounty.
  now=Date.UTC(2027,0,2); play(account,15000000); const done=sync(account);
  assert.equal(done.cashBounty.status,'credited'); assert.equal(done.cashBounty.wagered,25000000);
  assert.equal(vip.monthlyMilestones(done,now).wagered,15000000n);
  assert.equal(done.wageredExactCents,'30000000');
  assert.equal(choose(account,fields()).status,409);
  const paid=ledger.balance(account).available; assert.ok(paid>pre);
  ledger.close(); ledger=openCashLedger(file,{now:()=>now}); sync(account); assert.equal(ledger.balance(account).available,paid);
  now=original+rewards.duration; assert.deepEqual(choose(account,fields()),{});
  assert.equal(sync(account).cashBounty.wagered,0);
  // Non-VIP level reward is credited once and has existing 5x turnover.
  const ordinary={controls:{role:'user'}}; play(guest,100000); const beforeGuest=ledger.balance(guest).available; const g=sync(guest,ordinary);
  assert.equal(g.levelBonusesThrough,1); assert.equal(ledger.balance(guest).available,beforeGuest+200);
  assert.equal(ledger.bonusRemaining(guest),1000); sync(guest,ordinary); assert.equal(ledger.balance(guest).available,beforeGuest+200);
  // Reserve shortage retains earned bounty; allows a fresh target after 30 days.
  const started=now; assert.deepEqual(choose(pending,fields()),{}); now++;
  play(pending,25000000); seed(gameReserveAccount,0); const wait=sync(pending);
  assert.equal(wait.cashBounty.status,'earned'); const beforePending=ledger.balance(pending).available;
  now=started+rewards.duration; assert.deepEqual(choose(pending,fields()),{}); assert.equal(sync(pending).cashPendingBounties,1);
  seed(gameReserveAccount,100000000); assert.equal(sync(pending).cashPendingBounties,0);
  assert.ok(ledger.balance(pending).available>=beforePending+vip.bountyTiers[0].reward);
  const paidPending=ledger.balance(pending).available; sync(pending); assert.equal(ledger.balance(pending).available,paidPending);
  assert.equal(rewards.referralSince({createdAt:10,referredAt:20},{referralEvents:[{date:15}]}),20);
  assert.equal(rewards.referralSince({createdAt:10},{referralEvents:[{date:30},{date:25}]}),25);
  assert.equal(rewards.referralSince({createdAt:10},{}),10);
  assert.deepEqual(rewards.referralEvents([{date:10,credit:100},{date:20,credit:50},{date:21,credit:0},{date:22,credit:undefined}],20),[{date:20,cents:50}]);
  const { vipPage } = require('./vip-page.cjs');
  const preview = vipPage({id:account}, {...wallet, cashBounty:null}, {now});
  assert.ok(preview.includes('action="/auth/vip-bounty"'));
  assert.ok(preview.includes('Confirm the 30-day lock'));
  const locked = vipPage({id:account}, sync(account), {now});
  // Account's first challenge has expired in this fixture; check a current challenge instead.
  const current = vipPage({id:pending}, sync(pending), {now});
  assert.ok(current.includes('class="td-vip-bounty-picks" hidden disabled'));
  assert.ok(!current.includes('action="/auth/vip-bounty"'));
  console.log('PASS: affiliate cutoffs and filtering; VIP selector and lock rendering.');
  console.log('PASS: settled cash receipts, VIP eligibility, monthly progress, 30-day lock, replay, cross-month, restart, level rewards, turnover, pending payout and expiry.');
} finally { ledger.close(); fs.rmSync(dir,{recursive:true,force:true}); }
