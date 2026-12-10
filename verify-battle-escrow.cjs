'use strict';
// Run against a temporary database only; does not touch production balances.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { openCashLedger, gameReserveAccount: treasury } = require('./cash-ledger.cjs');
const localBattles = require('./local-battles.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'td-battle-test-'));
const file = path.join(dir,'cash.sqlite');
const a = 'a'.repeat(64), b = 'b'.repeat(64), operator = 'c'.repeat(64);
let time = 1800000000000;
let ledger = openCashLedger(file, { now: () => time });
const bal = account => ledger.balance(account).available;
const fund = (account, cents, suffix) => {
  const id = randomUUID();
  ledger.submitManual({id,account,kind:'deposit',asset:'USDC',network:'Ethereum (ERC20)',address:'0x'+'d'.repeat(40),reference:'0x'+suffix.repeat(64),cents});
  ledger.decideManual({id, actor:'e'.repeat(64),operation:'approve'});
};
const reserve = (id,account,stake) => ledger.reserveBattleEntry({id,account,stake});
try {
  fund(a,10000,'1'); fund(b,10000,'2'); fund(operator,50000,'3');
  ledger.moveGameReserve({id:randomUUID(),operator,direction:'fund',cents:40000});
  const initial = bal(treasury);
  // Creation retries and cancellation refunds must be idempotent.
  let id = randomUUID();
  assert.equal(reserve(id,a,500).replayed,false);
  assert.equal(bal(a),9500);
  assert.equal(ledger.balance(a).reserved,0);
  assert.equal(reserve(id,a,500).replayed,true);
  assert.equal(bal(a),9500);
  assert.throws(()=>reserve(id,a,501),/price changed/);
  assert.throws(()=>reserve(randomUUID(),a,10000),/cannot cover/);
  assert.equal(ledger.refundBattleEntry(id,a),true);
  assert.equal(ledger.refundBattleEntry(id,a),false);
  assert.equal(bal(a),10000);
  // Solo paid battle: no second charge; release on server time, survives restart.
  id = randomUUID(); reserve(id,a,500);
  const solo = {account:a,treasury,id,game:'battle',signature:'solo',requireBattleEntry:true,battleReleaseDelayMs:10000};
  const result = ledger.playGame(solo,()=>({stake:500,maximum:2000}),()=>({result:{result:{winner:'a'}},payout:1200,qualifying:500}));
  assert.equal(result.releaseAt,time+10000);
  assert.equal(bal(a),9500); assert.equal(bal(treasury),initial-700);
  assert.equal(ledger.refundBattleEntry(id,a),false);
  assert.equal(ledger.listBattleEntries().length,0);
  assert.equal(ledger.playGame(solo,()=>assert.fail('repeat quoted'),()=>assert.fail('repeat drawn')).replayed,true);
  ledger.close(); ledger=openCashLedger(file,{now:()=>time});
  assert.equal(ledger.battleSettlement(a,id).releaseAt,time+10000);
  time+=9999; ledger.releaseBattlePayouts(); assert.equal(bal(a),9500);
  time++; ledger.releaseBattlePayouts(); ledger.releaseBattlePayouts(); assert.equal(bal(a),10700);
  // Two paid entries, including leave and rejoin, with exact-once payouts.
  id=randomUUID(); reserve(id,a,300); reserve(id,b,300); ledger.refundBattleEntry(id,b); reserve(id,b,300);
  const opts={id,treasury,players:[{account:a,requireBattleEntry:true},{account:b,requireBattleEntry:true}],stake:300,maximum:1600,signature:'two',battleReleaseDelayMs:5000};
  const beforeA=bal(a), beforeB=bal(b), beforeT=bal(treasury);
  assert.throws(()=>ledger.playMultiplayerBattle({...opts,maximum:beforeT+601},()=>assert.fail('low reserve drew')),/reserve/);
  assert.equal(ledger.listBattleEntries().length,2);
  const settled=ledger.playMultiplayerBattle(opts,()=>({result:{result:{winner:'b'}},payouts:[0,1600]}));
  assert.equal(settled.releaseAt,time+5000);
  assert.equal(bal(a),beforeA);assert.equal(bal(b),beforeB);assert.equal(bal(treasury),beforeT-1000);
  ledger.playMultiplayerBattle(opts,()=>assert.fail('duplicate draw'));
  time+=5000; ledger.releaseBattlePayouts(); ledger.releaseBattlePayouts();
  assert.equal(bal(a),beforeA);assert.equal(bal(b),beforeB+1600);
  assert.equal(ledger.listBattleEntries().length,0);
  // Free battle: no fee, exactly-once delayed win.
  id=randomUUID();const freeBeforeA=bal(a),freeBeforeB=bal(b);
  const free={id,treasury,players:[{account:a},{account:b}],stake:0,maximum:600,signature:'free',free:true,battleReleaseDelayMs:1000};
  ledger.playMultiplayerBattle(free,()=>({result:{result:{winner:'a'}},payouts:[600,0]}));
  assert.equal(bal(a),freeBeforeA);assert.equal(bal(b),freeBeforeB);
  time+=1000;ledger.releaseBattlePayouts();assert.equal(bal(a),freeBeforeA+600);assert.equal(bal(b),freeBeforeB);
  // Existing paid rooms with no reservation continue their prior settlement route.
  id=randomUUID(); const legacyBefore=bal(a);
  ledger.playGame({account:a,treasury,id,game:'battle',signature:'legacy'},()=>({stake:100,maximum:0}),()=>({result:{},payout:0}));
  assert.equal(bal(a),legacyBefore-100);
  // Room persistence, creator labels and release timestamps.
  const catalog=[{id:1,name:'Fixture',cents:100,cover:'fixture',weight:1,drops:[{name:'Fixture drop',cents:100,image:'fixture',weight:1}]}];
  const roomFile=path.join(dir,'rooms.json');
  const rooms=localBattles(catalog,new Map(),roomFile);
  const config={ids:[1],format:'Solo 2',mode:'Normal',speed:'Turbo',inverted:false,lastChance:false};
  const room=rooms.save({...rooms.fromSetup(rooms.quote(config),a,'public'),cashPlay:true,cashEntryReserved:true,ownerName:'Creator'});
  const named=rooms.start({...room,seats:[{account:b,seat:1,name:'Guest'}]},(_,draw)=>({...draw(),releaseAt:time+1000}),room.id);
  assert.deepEqual(named.result.players,['Creator','Guest']);
  assert.equal(localBattles(catalog,new Map(),roomFile).find(room.id).releaseAt,time+1000);
  assert.equal(rooms.view(named).cashEntryReserved,undefined);
  const freeRoom=rooms.save({...rooms.fromSetup(rooms.quote(config),a),cashPlay:true,freeBattle:{hostSeat:true,hostName:'Creator'}});
  assert.match(rooms.start(freeRoom,()=>assert.fail('unfilled free room started')).error,/Fill every/);
  assert.ok(rooms.start({...freeRoom,seats:[{account:b,seat:1,name:'Guest'}]},(_,draw)=>draw(),freeRoom.id).result);
  console.log('PASS: entry reservation, retry, refund, insufficient balance, solo and multiplayer settlement, delayed release, restart, free battle, legacy room, creator names and room persistence.');
} finally {ledger.close();fs.rmSync(dir,{recursive:true,force:true});}
