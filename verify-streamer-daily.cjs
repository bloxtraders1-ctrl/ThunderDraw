'use strict';
const assert=require('node:assert/strict'), fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {randomUUID}=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const {openCashLedger,gameReserveAccount}=require('./cash-ledger.cjs');
const {streamerAction,dailyClaimState}=require('./streamer.cjs'),{streamerPage}=require('./streamer-page.cjs');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'td-daily-')),file=path.join(tmp,'test.sqlite');
let clock=Date.UTC(2026,11,10),ledger=openCashLedger(file,{now:()=>clock});
const account='a'.repeat(64),id=randomUUID(),draw=()=>({id:randomUUID(),items:[{name:'Fixture',cents:100}],date:clock,packId:3,fairness:{id:'fixture'}});
function seed(cents){const db=new DatabaseSync(file);try{db.prepare('INSERT INTO cash_balances VALUES(?,?,0) ON CONFLICT(account) DO UPDATE SET available=excluded.available').run(gameReserveAccount,cents);}finally{db.close();}}
try{
 seed(10000);let options={account,level:1,requestId:id,maxPayout:200};
 const first=ledger.claimDailyPack(options,draw);assert.equal(first.balanceCents,100);assert.equal(ledger.bonusRemaining(account),500);assert.equal(ledger.balance(gameReserveAccount).available,9900);
 assert.equal(ledger.claimDailyPack(options,()=>assert.fail('retry drew again')).id,first.id);
 assert.throws(()=>ledger.claimDailyPack({...options,requestId:randomUUID()},draw),/cooldown/);
 ledger.close();ledger=openCashLedger(file,{now:()=>clock});assert.equal(ledger.dailyPackClaims(account)[1].id,first.id);
 clock+=86400000; const next=ledger.claimDailyPack({...options,requestId:randomUUID()},draw);assert.notEqual(next.id,first.id);assert.equal(ledger.balance(account).available,200);
 assert.equal(ledger.claimDailyPack(options,()=>assert.fail('old retry drew again')).id,first.id);
 const legacy={id:randomUUID(),date:clock,items:[],requestId:randomUUID()};assert.throws(()=>ledger.claimDailyPack({...options,level:2,requestId:randomUUID(),legacyClaim:legacy},draw),/cooldown/);
 seed(0);assert.throws(()=>ledger.claimDailyPack({...options,level:3,requestId:randomUUID()},draw),/reserve/);assert.equal(ledger.dailyPackClaims(account)[3],undefined);assert.equal(ledger.balance(account).available,200);
 const wallet={balanceCents:0,controls:{role:'streamer'},streamer:{terms:{dailyCents:500,minimumMinutes:2}}};
 const act=(action,at,link='')=>streamerAction(wallet,new URLSearchParams({action,link}),{accountId:account,now:at});
 assert.deepEqual(act('start',clock),{});assert.equal(act('start',clock+1000).replayed,true);assert.equal(dailyClaimState(wallet,clock+60000).kind,'waiting');assert.equal(dailyClaimState(wallet,clock+120000).kind,'ready');
 assert.equal(act('end',clock+120000,'http://example.invalid').status,400);assert.deepEqual(act('end',clock+120000,'https://example.invalid/stream'),{});assert.equal(wallet.streamer.sessions.length,1);assert.equal(wallet.streamer.session,undefined);
 const html=streamerPage({id:account,name:'Fixture'},wallet,{referrals:[],staked:0,earned:0},{local:'https://fixture.invalid',params:new URLSearchParams(),now:clock,packs:[],balancePlayAvailable:false,hostedCashBalance:12345});assert.ok(html.includes('$123.45'));assert.ok(html.includes('Daily claims are paused'));assert.ok(html.includes('Start session'));
 console.log('PASS: daily pack atomic credit, reserve debit, turnover, 24-hour cooldown, legacy cooldown, retry after restart and after expiry, reserve shortage; session start/end, duration and hosted dashboard display.');
}finally{ledger.close();fs.rmSync(tmp,{recursive:true,force:true});}
