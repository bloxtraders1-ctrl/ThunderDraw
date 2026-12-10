'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
const {adaptOpeningChunk, openingChunk} = require('./pack-opening.cjs');
const source = fs.readFileSync(path.join(__dirname, 'product/pack-opening.js'), 'utf8');
function fixture(state, results) {
  const fields = [{textContent:'100.00'}, {textContent:'100.00'}];
  const events = [];
  const requests = [];
  const window = {dispatchEvent: e => events.push(e)};
  const document = {getElementById: id => id === 'td-pack-context' ? {textContent:JSON.stringify(state)} : null,
    querySelectorAll: selector => selector === '[data-wallet-balance]' ? fields : [],
    createElement() {throw Error('Unexpected payout popup');}};
  vm.runInNewContext(source,{window,document,Intl,URLSearchParams,crypto:{randomUUID},
    CustomEvent: class {constructor(type, opts={}) {Object.assign(this,{type,detail:opts.detail});}},
    fetch: async (url) => { requests.push(url); const result=results.shift(); return {ok:!result.error,status:result.error?409:200,json:async()=>result}; }});
  return {opening:window.thunderDrawOpening,fields,events,requests,check(expected,count) {
    assert.deepEqual(fields.map(f=>f.textContent),[expected,expected]);assert.equal(events.length,count);
  }};
}
(async()=>{
  const f=fixture({packId:3},[
    {name:'drop A',cashBalanceCents:12500,balanceCents:1,cashPayout:3500},
    {name:'drop B',cashBalanceCents:11800,cashPayout:300},
    {name:'preview',balanceCents:1},
    {error:true,message:'Insufficient cash'},
    {name:'borrow drop',cashBalanceCents:13200,borrowing:{payout:1800},cashPayout:1800}
  ]);
  await f.opening.open();f.check('100.00',0);f.opening.presentPayout();f.check('125.00',2);
  assert.equal(f.events[0].type,'td:wallet-balance');assert.equal(f.events[0].detail,12500);assert.equal(f.events[1].type,'td:game-balance');
  f.opening.syncBalance();f.opening.presentPayout();f.check('125.00',2);
  await f.opening.open();f.check('125.00',2);f.opening.presentPayout();f.check('118.00',4);
  await f.opening.preview();f.opening.syncBalance();f.check('118.00',4);
  await assert.rejects(f.opening.open(),/Insufficient cash/);f.opening.syncBalance();f.check('118.00',4);
  await f.opening.open();f.opening.syncBalance();f.check('132.00',6);f.opening.presentPayout();f.check('132.00',6);
  const reward=fixture({packId:3,reward:'daily',level:1},[{items:[{name:'A'},{name:'B'}],balanceCents:15500}]);
  assert.equal((await reward.opening.open()).length,2);reward.check('100.00',0);reward.opening.presentPayout();reward.check('155.00',2);
  console.log('PASS: consecutive openings, reveal timing, cash balance priority, preview, rejected request, borrow receipt, interrupted reveal fallback, multi-item rewards and duplicate notification protection');
  const root=process.argv[2];
  if(root){const index=JSON.parse(fs.readFileSync(path.join(root,'browser/index.json'),'utf8'));const record=Object.entries(index).find(([k])=>k.startsWith('GET https://sharkdraw.com'+openingChunk+' '))[1];
    const adapted=adaptOpeningChunk(fs.readFileSync(path.join(root,'browser/responses',record.hash),'utf8'));
    assert.match(adapted,/spinToWinner\(i\[0\],\{fast:k\}\).*?td\?\.presentPayout\(\)\}catch\(error\)\{td\?\.notice\(error.message\)\}finally\{td\?\.syncBalance\?\.\(\)/s);
    new vm.Script(adapted);console.log('PASS: actual captured opening adapter, reveal callback, finally fallback and adapted script syntax');}
})().catch(error=>{console.error(error);process.exitCode=1;});
