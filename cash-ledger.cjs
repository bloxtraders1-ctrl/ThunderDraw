'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { normalizedQuote, verifyCashTransfer, rails } = require('./cash-chain.cjs');
const { validPaymentNetwork } = require('./wallet-deposit.cjs');
const { transactionReference, validDestination } = require('./crypto-details.cjs');
const { minDeposit, minWithdrawal } = require('./wager-policy.cjs');

const accountPattern = /^[a-f0-9]{64}$/;
const orderPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const kinds = new Set(['deposit', 'withdrawal', 'creator-cashout']);

class CashLedgerError extends Error {}

function ensure(condition, message) {
  if (!condition) throw new CashLedgerError(message);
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
    CREATE TABLE IF NOT EXISTS cash_manual (
      id TEXT PRIMARY KEY,
      account TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('deposit','withdrawal')),
      status TEXT NOT NULL CHECK(status IN ('pending','approved','sent','rejected')),
      cents INTEGER NOT NULL CHECK(cents > 0),
      asset TEXT NOT NULL,
      network TEXT NOT NULL,
      address TEXT NOT NULL,
      reference TEXT,
      chain_key TEXT,
      actor TEXT,
      created_at INTEGER NOT NULL,
      decided_at INTEGER
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS cash_manual_settled_chain_key ON cash_manual(chain_key)
      WHERE status IN ('approved','sent') AND chain_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS cash_manual_account_pending_key ON cash_manual(account, chain_key)
      WHERE status = 'pending' AND chain_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS cash_manual_queue ON cash_manual(status, created_at);
    CREATE INDEX IF NOT EXISTS cash_manual_account ON cash_manual(account, created_at);
    CREATE TABLE IF NOT EXISTS cash_manual_journal (
      sequence INTEGER PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES cash_manual(id),
      account TEXT NOT NULL,
      event TEXT NOT NULL CHECK(event IN ('deposit','reserve','payout','release')),
      available_delta INTEGER NOT NULL,
      reserved_delta INTEGER NOT NULL,
      external_delta INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      CHECK(available_delta + reserved_delta + external_delta = 0),
      UNIQUE(order_id, event)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_plays (
      account TEXT NOT NULL,
      id TEXT NOT NULL,
      game TEXT NOT NULL CHECK(game IN ('limbo','packs')),
      treasury TEXT NOT NULL,
      stake INTEGER NOT NULL CHECK(stake > 0),
      payout INTEGER NOT NULL CHECK(payout >= 0 AND payout <= max_payout),
      max_payout INTEGER NOT NULL CHECK(max_payout >= 0),
      signature TEXT NOT NULL,
      result TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY(account, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cash_plays_history ON cash_plays(account, game, created_at);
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

  const getManual = db.prepare('SELECT * FROM cash_manual WHERE id = ?');
  const getSettledReference = db.prepare(`SELECT id FROM cash_manual WHERE chain_key = ? AND status IN ('approved','sent')`);
  const pendingReference = db.prepare("SELECT id FROM cash_manual WHERE account = ? AND chain_key = ? AND status = 'pending'");
  const listManual = db.prepare('SELECT * FROM cash_manual WHERE account = ? ORDER BY created_at DESC, id DESC LIMIT 50');
  const manualQueue = db.prepare(`SELECT r.*, EXISTS (
    SELECT 1 FROM cash_manual d WHERE d.chain_key = r.chain_key AND d.id <> r.id AND d.status IN ('pending','approved','sent')
  ) AS duplicate_reference FROM cash_manual r WHERE r.status = 'pending' ORDER BY r.created_at, r.id LIMIT 100`);
  const countManual = db.prepare("SELECT count(*) AS total FROM cash_manual WHERE account = ? AND kind = ? AND status = 'pending'");
  const addManual = db.prepare(`INSERT INTO cash_manual
    (id, account, kind, status, cents, asset, network, address, reference, chain_key, created_at)
    VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`);
  const closeManual = db.prepare('UPDATE cash_manual SET status = ?, reference = ?, chain_key = ?, actor = ?, decided_at = ? WHERE id = ?');
  const manualJournal = db.prepare(`INSERT INTO cash_manual_journal
    (order_id,account,event,available_delta,reserved_delta,external_delta,created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);

  const getPlay = db.prepare('SELECT * FROM cash_plays WHERE account = ? AND id = ?');
  const listPlays = db.prepare('SELECT result, created_at FROM cash_plays WHERE account = ? AND game = ? ORDER BY created_at DESC, rowid DESC LIMIT 12');
  const dailyPlays = db.prepare('SELECT stake FROM cash_plays WHERE account = ? AND created_at >= ?');
  const addPlay = db.prepare(`INSERT INTO cash_plays
    (account, id, game, treasury, stake, payout, max_payout, signature, result, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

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

  function post(row, event, availableDelta, reservedDelta, journal = writeJournal) {
    const prior = balance(row.account);
    const available = prior.available + availableDelta;
    const reserved = prior.reserved + reservedDelta;
    ensure(Number.isSafeInteger(available) && Number.isSafeInteger(reserved) && available >= 0 && reserved >= 0,
      'Insufficient available cash or balance limit reached.');
    writeBalance.run(row.account, available, reserved);
    journal.run(row.id, row.account, event, availableDelta, reservedDelta, -availableDelta - reservedDelta, now());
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
      ensure(!selectChainKey.get(result.key) && !getSettledReference.get(result.key), 'This chain transaction has already been used.');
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

  function submitManual({ id, account, kind, cents, asset, network, address, reference, requireFullBalance = false }) {
    ensure(typeof id === 'string' && orderPattern.test(id), 'Invalid request ID.');
    ensure(kind === 'deposit' || kind === 'withdrawal', 'Invalid cash request.');
    ensure(Number.isSafeInteger(cents) && cents >= (kind === 'deposit' ? minDeposit : minWithdrawal), 'Amount is below the minimum.');
    ensure(typeof address === 'string' && validPaymentNetwork(asset, network) &&
      validDestination(network, address), 'Invalid asset, network or address.');
    const deposit = kind === 'deposit';
    const tx = deposit && typeof reference === 'string' ? transactionReference(network, reference) : null;
    ensure(!deposit || tx, 'Enter a valid transaction ID.');
    return atomic(() => {
      const funds = balance(account);
      const old = getManual.get(id);
      if (old) {
        ensure(old.account === account && old.kind === kind && old.cents === cents && old.asset === asset &&
          old.network === network && old.address === address && (!deposit || old.chain_key === tx.key), 'That request ID is already in use.');
        return old;
      }
      ensure(countManual.get(account, kind).total < 10, 'Finish existing requests before submitting another.');
      if (deposit) ensure(!pendingReference.get(account, tx.key) && !getSettledReference.get(tx.key) && !selectChainKey.get(tx.key), 'This transaction has already been submitted.');
      if (!deposit && requireFullBalance) ensure(funds.available === cents, 'Your available cash changed. Review the amount and submit again.');
      addManual.run(id, account, kind, cents, asset, network, address, tx?.reference ?? null, tx?.key ?? null, now());
      const row = getManual.get(id);
      if (!deposit) post(row, 'reserve', -cents, cents, manualJournal);
      return row;
    });
  }

  function decideManual({ id, actor, operation, reference }) {
    ensure(typeof actor === 'string' && accountPattern.test(actor), 'Invalid cashier account.');
    return atomic(() => {
      const row = getManual.get(id);
      ensure(row, 'This cash request could not be found.');
      const deposit = row.kind === 'deposit';
      ensure(operation === 'reject' || (deposit ? operation === 'approve' : operation === 'sent'), 'Invalid cashier action.');
      const status = ({ approve: 'approved', reject: 'rejected', sent: 'sent' })[operation];
      const tx = status === 'sent' && typeof reference === 'string' ? transactionReference(row.network, reference) : null;
      ensure(status !== 'sent' || tx, 'Enter the payout transaction ID.');
      if (row.status === status && (!tx || row.chain_key === tx.key)) return row;
      ensure(row.status === 'pending', 'This cash request has already been decided.');
      ensure(row.account !== actor, 'Another cashier must review your own cash request.');
      if (status === 'approved') {
        ensure(!getSettledReference.get(row.chain_key) && !selectChainKey.get(row.chain_key), 'This transaction has already been credited.');
        post(row, 'deposit', row.cents, 0, manualJournal);
      } else if (status === 'sent') {
        ensure(!getSettledReference.get(tx.key) && !selectChainKey.get(tx.key), 'This payout transaction is already recorded.');
        post(row, 'payout', 0, -row.cents, manualJournal);
      } else if (!deposit) {
        post(row, 'release', row.cents, -row.cents, manualJournal);
      }
      closeManual.run(status, tx?.reference ?? row.reference, tx?.key ?? row.chain_key, actor, now(), id);
      return getManual.get(id);
    });
  }

  function playInstant({ account, treasury, id, game, stake, maxPayout, signature, maxStake, dailyStake }, draw) {
    ensure(account !== treasury, 'The game reserve account cannot place cash stakes.');
    ensure(typeof id === 'string' && orderPattern.test(id), 'A valid cash play ID is required.');
    ensure(['limbo', 'packs'].includes(game), 'Cash play is unavailable for this game.');
    ensure(Number.isSafeInteger(stake) && stake > 0 && Number.isSafeInteger(maxPayout) && maxPayout >= 0,
      'Invalid stake or payout.');
    ensure(typeof signature === 'string' && signature.length <= 1024, 'Invalid cash play settings.');
    return atomic(() => {
      const funds = balance(account);
      const previous = getPlay.get(account, id);
      if (previous) {
        ensure(previous.game === game && previous.signature === signature, 'This play ID was already used.');
        return { ...JSON.parse(previous.result), balanceCents: funds.available, replayed: true };
      }
      const reserve = balance(treasury);
      ensure(maxStake == null || stake <= maxStake, 'The stake is above your account limit.');
      const date = now();
      if (dailyStake != null) {
        const start = Math.floor(date / 86400000) * 86400000;
        const total = dailyPlays.all(account, start).reduce((sum, play) => sum + BigInt(play.stake), BigInt(stake));
        ensure(total <= BigInt(dailyStake), 'This play would exceed your daily stake limit.');
      }
      ensure(funds.available >= stake, 'Insufficient available cash.');
      const availableAfterStake = funds.available - stake;
      const treasuryAfterStake = reserve.available + stake;
      ensure(Number.isSafeInteger(treasuryAfterStake) && treasuryAfterStake >= maxPayout,
        'The game reserve cannot cover the maximum payout for this stake.');
      ensure(Number.isSafeInteger(availableAfterStake + maxPayout), 'The maximum payout would exceed the wallet limit.');
      // All balance and liability checks occur before drawing an outcome.
      const { result, payout } = draw(date);
      ensure(Number.isSafeInteger(payout) && payout >= 0 && payout <= maxPayout, 'Invalid payout.');
      const playerAfter = availableAfterStake + payout;
      writeBalance.run(account, playerAfter, funds.reserved);
      writeBalance.run(treasury, treasuryAfterStake - payout, reserve.reserved);
      addPlay.run(account, id, game, treasury, stake, payout, maxPayout, signature, JSON.stringify(result), date);
      return { ...result, balanceCents: playerAfter };
    });
  }

  return { issue, confirm, cancel, balance, order: id => selectOrder.get(id),
    submitManual, decideManual, manualHistory: account => listManual.all(account),
    pendingManual: () => manualQueue.all(), playInstant,
    gameHistory: (account, game) => listPlays.all(account, game).map(row => ({
      ...JSON.parse(row.result), date: row.created_at,
    })), close: () => db.close() };
}

module.exports = { openCashLedger, CashLedgerError };
