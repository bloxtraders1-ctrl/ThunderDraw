'use strict';

const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verifyCashTransfer } = require('./cash-chain.cjs');
const { openCashLedger } = require('./cash-ledger.cjs');

const timestamp = 1760000000000;
const window = { from: timestamp - 1000, until: timestamp + 1000 };
const ethReference = '0x' + 'a'.repeat(64);
const shortRef = ethReference.slice(2);
const transfer = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const data = n => BigInt(n).toString(16).padStart(64, '0');
const ethDestination = '0x' + 'b'.repeat(40);
const ethSource = '0x' + 'c'.repeat(40);
const ethBlock = { hash: '0x' + 'd'.repeat(64), timestamp: '0x' + (timestamp / 1000).toString(16) };
const rpcOptions = {
  THUNDERDRAW_ETH_RPC_URL: 'https://ethereum.example.invalid',
  THUNDERDRAW_SOL_RPC_URL: 'https://solana.example.invalid',
  THUNDERDRAW_LTC_RPC_URL: 'https://litecoin.example.invalid',
  THUNDERDRAW_LTC_CONFIRMATIONS: '12',
};
const ethQuote = { ...window, asset: 'USDC', address: ethDestination, source: ethSource, atomicAmount: '9000000' };
const ethReceipt = { transactionHash: ethReference, status: '0x1', blockNumber: '0x2', blockHash: ethBlock.hash,
  logs: [{ address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    topics: [transfer, ethSource.slice(2).padStart(64, '0'), ethDestination.slice(2).padStart(64, '0')], data: data(9000000) }] };

function rpc(handlers) {
  return async (_url, request) => {
    const { id, method, params } = JSON.parse(request.body);
    assert.ok(Object.hasOwn(handlers, method), method);
    const handle = handlers[method];
    return Response.json({ id, result: typeof handle === 'function' ? handle(params) : handle });
  };
}

function ethereum(receipt = ethReceipt, finalized = '0x4', block = ethBlock) {
  return { env: rpcOptions, request: rpc({
    eth_chainId: '0x1',
    eth_getTransactionReceipt: receipt,
    eth_getBlockByNumber: ([height]) => height === 'finalized' ? { number: finalized } : block,
  }) };
}

function base58check(version, byte) {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const hash = value => createHash('sha256').update(value).digest();
  const payload = Buffer.concat([Buffer.of(version), Buffer.alloc(20, byte)]);
  let n = BigInt('0x' + Buffer.concat([payload, hash(hash(payload)).subarray(0, 4)]).toString('hex'));
  let address = '';
  while (n) {
    address = alphabet[Number(n % 58n)] + address;
    n /= 58n;
  }
  return address;
}

async function chains() {
  const verifyEth = (quote = ethQuote, options = ethereum()) => verifyCashTransfer(quote, ethReference, options);
  assert.equal((await verifyEth()).key, 'Ethereum:' + shortRef);
  await assert.rejects(verifyEth({ ...ethQuote, atomicAmount: '1000000' }), /exact amount/);
  await assert.rejects(verifyEth({ ...ethQuote, from: timestamp + 1 }), /time window/);
  await assert.rejects(verifyEth(ethQuote, ethereum({ ...ethReceipt, status: '0x0' })), /not finalized and successful/);
  await assert.rejects(verifyEth(ethQuote, ethereum(ethReceipt, '0x1')), /not finalized and successful/);
  await assert.rejects(verifyEth(ethQuote, ethereum(ethReceipt, '0x4', { ...ethBlock, hash: '0x1234' })), /canonical block/);
  await assert.rejects(verifyEth(ethQuote, ethereum({ ...ethReceipt, logs: [ethReceipt.logs[0], ethReceipt.logs[0]] })), /one matching transfer/);
  await assert.rejects(verifyEth(ethQuote, ethereum({ ...ethReceipt, logs: [{ ...ethReceipt.logs[0], address: ethDestination }] })), /required asset/);

  const tronAddress = base58check(65, 2);
  const tronQuote = { ...window, asset: 'USDT', address: tronAddress, atomicAmount: '12000000' };
  const tronReceipt = { id: shortRef, receipt: { result: 'SUCCESS' }, blockTimeStamp: timestamp,
    log: [{ address: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c',
      topics: [transfer, '0'.repeat(64), '02'.repeat(20).padStart(64, '0')], data: data(12000000) }] };
  const tronRPC = receipt => async (url, request) => {
    assert.equal(url, 'https://api.trongrid.io/walletsolidity/gettransactioninfobyid');
    assert.deepEqual(JSON.parse(request.body), { value: shortRef });
    return Response.json(receipt);
  };
  assert.equal((await verifyCashTransfer(tronQuote, shortRef, { request: tronRPC(tronReceipt) })).key, 'TRON:' + shortRef);
  await assert.rejects(verifyCashTransfer(tronQuote, shortRef, { request: tronRPC({ ...tronReceipt, result: 'FAILED' }) }), /not solidified/);

  const solSource = 'Vote111111111111111111111111111111111111111';
  const solAddress = 'So11111111111111111111111111111111111111112';
  const solRef = '1'.repeat(64);
  const solQuote = { ...window, asset: 'SOL', address: solAddress, source: solSource, atomicAmount: '123456789' };
  const solOptions = (err = null) => ({ env: rpcOptions, request: rpc({
    getGenesisHash: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d',
    getTransaction: ([ref, config]) => {
      assert.equal(ref, solRef);
      assert.equal(config.commitment, 'finalized');
      return { blockTime: timestamp / 1000, meta: { err }, transaction: { signatures: [solRef], message: { instructions: [{
        programId: '11111111111111111111111111111111',
        parsed: { type: 'transfer', info: { source: solSource, destination: solAddress, lamports: 123456789 } },
      }] } } };
    },
  }) });
  assert.equal((await verifyCashTransfer(solQuote, solRef, solOptions())).asset, 'SOL');
  await assert.rejects(verifyCashTransfer(solQuote, solRef, solOptions({ failed: true })), /not finalized and successful/);

  const ltcDestination = base58check(48, 3);
  const ltcSource = base58check(48, 4);
  const priorTx = 'e'.repeat(64);
  const ltcQuote = { ...window, asset: 'LTC', address: ltcDestination, source: ltcSource, atomicAmount: '12345678' };
  const ltcOptions = (confirmations, source = ltcSource) => ({ env: rpcOptions, request: rpc({
    getblockchaininfo: { chain: 'main', initialblockdownload: false },
    getrawtransaction: ([txid]) => txid === priorTx
      ? { txid, vout: [{ scriptPubKey: { address: source } }] }
      : { txid, confirmations, blockhash: 'c'.repeat(64), blocktime: timestamp / 1000,
        vout: [{ value: 0.12345678, scriptPubKey: { address: ltcDestination } }], vin: [{ txid: priorTx, vout: 0 }] },
  }) });
  assert.equal((await verifyCashTransfer(ltcQuote, shortRef, ltcOptions(12))).asset, 'LTC');
  await assert.rejects(verifyCashTransfer(ltcQuote, shortRef, ltcOptions(11)), /not sufficiently confirmed/);
  await assert.rejects(verifyCashTransfer(ltcQuote, shortRef, ltcOptions(12, ltcDestination)), /expected wallet/);
}

async function ledger() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'td-cash-'));
  const dbPath = path.join(directory, 'cash.sqlite');
  const account = 'a'.repeat(64);
  const other = 'b'.repeat(64);
  const order = { ...ethQuote, id: randomUUID(), account, cents: 3000, kind: 'deposit' };
  const now = () => timestamp - 2000;
  let book = openCashLedger(dbPath, { now, verify: (quote, ref) => verifyCashTransfer(quote, ref, ethereum()) });
  try {
    assert.equal(book.balance(account).available, 0);
    const issued = book.issue(order);
    assert.equal(issued.status, 'pending');
    assert.equal(issued.starts_at, timestamp - 1000);
    assert.throws(() => book.issue({ ...order, id: randomUUID(), until: timestamp - 4000 }), /time window/);
    assert.equal(book.issue(order).id, order.id);
    assert.throws(() => book.issue({ ...order, account: other }), /order ID/);
    assert.throws(() => book.issue({ ...order, id: randomUUID(), account: other }), /already been assigned/);
    const results = await Promise.all([book.confirm(order.id, ethReference), book.confirm(order.id, ethReference)]);
    assert.equal(results[0].chain_key, results[1].chain_key);
    assert.equal(book.balance(account).available, 3000);
    assert.equal(book.hasApprovedDeposit(account, 3000), true);
    assert.equal(book.hasApprovedDeposit(account, 3100), false);
    assert.equal(book.balance(other).available, 0);

    const payout = { ...ethQuote, id: randomUUID(), account, cents: 1800, kind: 'withdrawal' };
    assert.throws(() => book.issue({ ...payout, id: randomUUID(), account: other }), /An approved deposit is required/);
    assert.equal(book.issue(payout).status, 'pending');
    assert.equal(book.issue(payout).id, payout.id);
    assert.equal(book.balance(account).available, 1200);
    assert.equal(book.balance(account).reserved, 1800);
    assert.throws(() => book.issue({ ...payout, id: randomUUID(), kind: 'creator-cashout' }), /Insufficient/);
    await assert.rejects(book.confirm(payout.id, ethReference), /already been used/);
    assert.throws(() => book.cancel(payout.id), /never sent/);
    book.cancel(payout.id, true);
    book.cancel(payout.id, true);
    assert.equal(book.balance(account).available, 3000);
    assert.equal(book.balance(account).reserved, 0);
    assert.throws(() => book.cancel(order.id), /cannot be cancelled/);
    const cashout = { ...payout, id: randomUUID(), kind: 'creator-cashout', cents: 1500 };
    book.issue(cashout);
    book.close();
    const second = '0x' + 'f'.repeat(64);
    book = openCashLedger(dbPath, { now, verify: (quote, ref) => verifyCashTransfer(quote, ref, ethereum({ ...ethReceipt, transactionHash: second })) });
    assert.equal(book.balance(account).reserved, 1500);
    await book.confirm(cashout.id, second);
    assert.equal(book.balance(account).available, 1500);
    assert.equal(book.balance(account).reserved, 0);
    assert.equal(book.order(cashout.id).status, 'confirmed');
    const reserveDeposit = randomUUID();
    const operator = 'c'.repeat(64);
    book.submitManual({ id: reserveDeposit, account: other, kind: 'deposit', asset: 'USDC',
      network: 'Ethereum (ERC20)', address: ethDestination, reference: '0x' + '3'.repeat(64), cents: 4000 });
    book.decideManual({ id: reserveDeposit, actor: operator, operation: 'approve' });
    const play = { account, treasury: other, id: randomUUID(), game: 'limbo',
      stake: 100, maxPayout: 200, signature: 'fixture' };
    const shouldNotDraw = () => assert.fail('Rejected or replayed action drew a result');
    assert.throws(() => book.playInstant({ ...play, maxPayout: 4101 }, shouldNotDraw), /maximum payout/);
    assert.throws(() => book.playInstant({ ...play, dailyStake: 0 }, shouldNotDraw), /daily stake limit/);
    assert.throws(() => book.playInstant({ ...play, treasury: operator }, shouldNotDraw), /maximum payout/);
    assert.throws(() => book.playInstant(play, () => { throw new Error('interrupted'); }), /interrupted/);
    assert.equal(book.balance(account).available, 1500);
    assert.equal(book.balance(other).available, 4000);
    assert.deepEqual(book.playInstant(play, () => ({ payout: 200, result: { outcome: 'win' } })),
      { outcome: 'win', balanceCents: 1600 });
    assert.deepEqual(book.playInstant(play, shouldNotDraw),
      { outcome: 'win', balanceCents: 1600, replayed: true });
    assert.throws(() => book.playInstant({ ...play, signature: 'different' }, shouldNotDraw), /already used/);
    assert.equal(book.balance(other).available, 3900);
    assert.equal(book.gameHistory(account, 'limbo').length, 1);

    const open = { ...play, id: randomUUID(), game: 'blackjack', signature: 'private fixture' };
    const launched = book.playGame(open, () => ({ stake: 100, maximum: 700 }), state => {
      state.round = { privateCards: [9, 10] };
      return { result: { active: true }, payout: 0, liability: 700, remember: true };
    });
    assert.equal(launched.balanceCents, 1500);
    assert.equal(book.balance(other).available, 3300);
    assert.throws(() => book.playInstant({ ...play, id: randomUUID(), maxPayout: 3401 }, shouldNotDraw), /maximum payout/);
    book.close();
    book = openCashLedger(dbPath, { now });
    assert.deepEqual(book.gameState(account, 'blackjack'), { round: { privateCards: [9, 10] } });
    assert.equal(book.playGame(open, shouldNotDraw, shouldNotDraw).replayed, true);
    const finish = { ...open, id: randomUUID(), signature: 'finish fixture' };
    const settled = book.playGame(finish, (_, held) => {
      assert.equal(held, 700);
      return { stake: 0, maximum: held };
    }, state => {
      delete state.round;
      return { result: { active: false }, payout: 194, remember: true };
    });
    assert.equal(settled.balanceCents, 1694);
    assert.equal(book.balance(other).available, 3806);
    const bonusId = randomUUID();
    book.submitManual({ id: bonusId, account, kind: 'deposit', asset: 'USDC', network: 'Ethereum (ERC20)',
      address: ethDestination, reference: '0x' + '4'.repeat(64), cents: 1000, bonus: { cents: 100, requiredCents: 2000 } });
    assert.throws(() => book.decideManual({ id: bonusId, actor: other, operation: 'approve', treasury: operator }), /cannot cover/);
    assert.equal(book.balance(account).available, 1694, 'failed bonus approval must not post the deposit');
    assert.equal(book.manualHistory(account)[0].status, 'pending');
    const testDeposit = randomUUID();
    book.submitManual({ id: testDeposit, account: other, kind: 'deposit', asset: 'USDC', network: 'Ethereum (ERC20)',
      address: ethDestination, reference: '0x' + '5'.repeat(64), cents: 500 });
    assert.throws(() => book.decideManual({ id: testDeposit, actor: other, operation: 'approve' }), /Another cashier/);
    assert.equal(book.decideManual({ id: testDeposit, actor: other, operation: 'approve', operator: other }).status, 'approved');
    assert.equal(book.balance(other).available, 4306);
  } finally {
    book.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

(async () => {
  await chains();
  await ledger();
  console.log('PASS cash settlement: four chain fixtures, finality, transfer matching, duplicate protection, reservations, cancellations, and restart recovery.');
})().catch(error => { console.error(error); process.exitCode = 1; });
