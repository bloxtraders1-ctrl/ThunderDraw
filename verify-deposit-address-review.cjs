'use strict';
const assert = require('node:assert/strict');
const { generateKeyPairSync } = require('node:crypto');
const review = require('./deposit-address-review.cjs');
const { activeDepositAddresses } = require('./deposit-settings.cjs');
function fixture() {
  const bytes = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  let n = BigInt('0x' + bytes.toString('hex')), s = '';
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  while (n) { s = alphabet[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; s = '1' + s; }
  return s;
}
const old = fixture(), proposed = fixture();
const settings = { overrides: { 'SOL:Solana': old } };
const before = JSON.stringify(settings);
const active = activeDepositAddresses(settings);
assert.equal(active.SOL.Solana, old);
const records = new Map(), audit = [];
const ledger = { runtimeSetting: k => records.get(k), setRuntimeSetting(k,v,a,r) { records.set(k,v); audit.push({k,v,a,r}); } };
const fields = extra => new URLSearchParams({ currency:'SOL', network:'Solana', previous:old, address:proposed, reason:'Wallet rotation review', ...extra });
assert.ok(review.record(ledger,fields({address:'invalid'}),'admin',active).error);
assert.ok(review.record(ledger,fields({previous:''}),'admin',active).error);
assert.ok(review.record(ledger,fields({network:'Ethereum'}),'admin',active).error);
assert.ok(review.record(ledger,fields({reason:''}),'admin',active).error);
assert.equal(audit.length,0);
assert.equal(review.record(ledger,fields({}),'admin',active,123).saved,true);
assert.equal(review.requests(ledger)['SOL:Solana'].status,'review-only');
assert.equal(review.requests(ledger)['SOL:Solana'].address,proposed);
assert.equal(audit.length,1);
assert.equal(JSON.stringify(settings),before);
assert.equal(activeDepositAddresses(settings).SOL.Solana,old);
console.log('PASS: validation, stale-address guard, review record and unchanged live destination (mock ledger).');
