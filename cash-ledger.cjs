'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { normalizedQuote, verifyCashTransfer, rails } = require('./cash-chain.cjs');
const { transactionReference } = require('./crypto-details.cjs');
const { minDeposit, minWithdrawal } = require('./wager-policy.cjs');

const accountPattern = /^[a-f0-9]{64}$/;
const orderPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const kinds = new Set(['deposit', 'withdrawal', 'creator-cashout']);

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function openCashLedger(file, { verify = verifyCashTransfer, now = Date.now } = {}) {
  ensure(path.isAbsolute(file), 'Set an absolute path for the cash ledger.');
  fs.closeSync(fs.openSync(file, 'a', 0o600));
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS cash_balances (
      account TEXT PRIMARY KEY,
      available INTEGER NOT NULL CHECK(available BETWEEN 0 AND 9007199254740991),
      reserved INTEGER NOT NULL CHECK(reserved BETWEEN 0 AND 9007199254740991)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_orders (
      id TEXT PRIMARY KEY,
      account TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('deposit','withdrawal','creator-cashout')),
      status TEXT NOT NULL CHECK(status IN ('pending','confirmed','cancelled')),
      cents INTEGER NOT NULL CHECK(cents > 0),
      asset TEXT NOT NULL,
      destination TEXT NOT NULL,
      destination_key TEXT NOT NULL,
      source TEXT NOT NULL,
      atomic_amount TEXT NOT NULL,
      starts_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      reference TEXT,
      chain_key TEXT UNIQUE,
      confirmed_at INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS cash_deposit_amounts
      ON cash_orders (asset, destination_key, atomic_amount) WHERE kind = 'deposit';
    CREATE TABLE IF NOT EXISTS cash_journal (
      sequence INTEGER PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES cash_orders(id),
      account TEXT NOT NULL,
      event TEXT NOT NULL CHECK(event IN ('deposit','reserve','payout','release')),
      available_delta INTEGER NOT NULL,
      reserved_delta INTEGER NOT NULL,
      external_delta INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK(available_delta + reserved_delta + external_delta = 0),
      UNIQUE(order_id, event)
    ) STRICT;
    PRAGMA foreign_keys = ON;
  `);
  const selectBalance = db.prepare('SELECT available, reserved FROM cash_balances WHERE account = ?');
  const writeBalance = db.prepare(`INSERT INTO cash_balances VALUES (?, ?, ?)
    ON CONFLICT(account) DO UPDATE SET available=excluded.available, reserved=excluded.reserved`);
  const selectOrder = db.prepare('SELECT * FROM cash_orders WHERE id = ?');
  const selectChainKey = db.prepare('SELECT id FROM cash_orders WHERE chain_key = ?');
  const selectDepositAmount = db.prepare(`SELECT id FROM cash_orders
    WHERE kind = 'deposit' AND asset = ? AND destination_key = ? AND atomic_amount = ?`);
  const writeOrder = db.prepare(`INSERT INTO cash_orders
    (id, account, kind, status, cents, asset, destination, destination_key, source, atomic_amount, starts_at, ends_at)
    VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`);
  const confirmOrder = db.prepare(`UPDATE cash_orders SET status = 'confirmed', reference = ?, chain_key = ?, confirmed_at = ?
    WHERE id = ?`);
  const cancelOrder = db.prepare("UPDATE cash_orders SET status = 'cancelled' WHERE id = ?");
  const writeJournal = db.prepare(`INSERT INTO cash_journal
    (order_id,account,event,available_delta,reserved_delta,external_delta,created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);

  function atomic(update) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = update();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function balance(account) {
    ensure(typeof account === 'string' && accountPattern.test(account), 'Invalid cash account ID.');
    return selectBalance.get(account) || { available: 0, reserved: 0 };
  }

  function post(row, event, availableDelta, reservedDelta) {
    const prior = balance(row.account);
    const available = prior.available + availableDelta;
    const reserved = prior.reserved + reservedDelta;
    ensure(Number.isSafeInteger(available) && Number.isSafeInteger(reserved) && available >= 0 && reserved >= 0,
      'Insufficient available cash or balance limit reached.');
    writeBalance.run(row.account, available, reserved);
    writeJournal.run(row.id, row.account, event, availableDelta, reservedDelta, -availableDelta - reservedDelta, now());
  }

  function issue({ id, account, kind, cents, asset, address, source = '', atomicAmount, until }) {
    ensure(typeof id === 'string' && orderPattern.test(id), 'An idempotent UUID order ID is required.');
    ensure(kinds.has(kind), 'Invalid cash order type.');
    ensure(Number.isSafeInteger(cents) && cents >= (kind === 'deposit' ? minDeposit : minWithdrawal), 'Cash order is below the minimum or invalid.');
    ensure(kind === 'deposit' || source, 'Payouts require the source wallet address.');
    balance(account);
    // An exact deposit amount is assigned at most once to a receiving address.
    return atomic(() => {
      const prior = selectOrder.get(id);
      if (prior) {
        ensure(prior.account === account && prior.kind === kind && prior.cents === cents && prior.asset === asset &&
          prior.destination === address && prior.source === source && prior.atomic_amount === atomicAmount &&
          prior.ends_at === until, 'The order ID is already in use.');
        return prior;
      }
      const from = Math.floor(now() / 1000) * 1000 + 1000;
      const expected = normalizedQuote({ asset, address, source, atomicAmount, from, until });
      if (kind === 'deposit') {
        ensure(!selectDepositAmount.get(asset, expected.address, atomicAmount), 'That exact deposit amount has already been assigned.');
      }
      writeOrder.run(id, account, kind, cents, asset, address, expected.address, source, atomicAmount, from, until);
      const row = selectOrder.get(id);
      if (kind !== 'deposit') post(row, 'reserve', -cents, cents);
      return row;
    });
  }

  async function confirm(id, reference) {
    const order = selectOrder.get(id);
    ensure(order && order.status !== 'cancelled', 'This cash order is unavailable.');
    ensure(typeof reference === 'string', 'Invalid chain transaction reference.');
    const tx = transactionReference(rails[order.asset].network, reference);
    ensure(tx, 'Invalid chain transaction reference.');
    if (order.status === 'confirmed') {
      ensure(tx.key === order.chain_key, 'This cash order was already confirmed.');
      return order;
    }
    const result = await verify({
      asset: order.asset, address: order.destination, source: order.source, atomicAmount: order.atomic_amount,
      from: order.starts_at, until: order.ends_at,
    }, tx.reference);
    ensure(result.key === tx.key && result.asset === order.asset && result.atomicAmount === order.atomic_amount &&
      Number.isSafeInteger(result.timestamp) && result.timestamp >= order.starts_at && result.timestamp <= order.ends_at,
      'Verification did not match the order.');
    return atomic(() => {
      const current = selectOrder.get(id);
      if (current.status === 'confirmed') {
        ensure(current.chain_key === result.key, 'This cash order was already confirmed.');
        return current;
      }
      ensure(current.status === 'pending', 'This cash order is unavailable.');
      ensure(!selectChainKey.get(result.key), 'This chain transaction has already been used.');
      if (current.kind === 'deposit') post(current, 'deposit', current.cents, 0);
      else post(current, 'payout', 0, -current.cents);
      confirmOrder.run(result.reference, result.key, result.timestamp, id);
      return selectOrder.get(id);
    });
  }

  function cancel(id, payoutWasNeverSent = false) {
    return atomic(() => {
      const order = selectOrder.get(id);
      ensure(order, 'This cash order is unavailable.');
      if (order.status === 'cancelled') return order;
      ensure(order.status === 'pending', 'Confirmed settlements cannot be cancelled.');
      if (order.kind !== 'deposit') {
        ensure(payoutWasNeverSent === true, 'Confirm that the payout was never sent before releasing reserved funds.');
        post(order, 'release', order.cents, -order.cents);
      }
      cancelOrder.run(id);
      return selectOrder.get(id);
    });
  }

  return { issue, confirm, cancel, balance, order: id => selectOrder.get(id), close: () => db.close() };
}

module.exports = { openCashLedger };
