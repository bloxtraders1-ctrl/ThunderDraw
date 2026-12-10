'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { normalizedQuote, verifyCashTransfer, rails } = require('./cash-chain.cjs');
const { validPaymentNetwork } = require('./wallet-deposit.cjs');
const { transactionReference, validDestination } = require('./crypto-details.cjs');
const { minDeposit, minWithdrawal, minTip, wagerCredit, adjustableWagerGames, wagerRateKeys, dollars, requirements } = require('./wager-policy.cjs');

const accountPattern = /^[a-f0-9]{64}$/;
const orderPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const gameReserveAccount = createHash('sha256').update('ThunderDraw internal game reserve v1').digest('hex');
const rainEscrowAccount = createHash('sha256').update('ThunderDraw internal rain tip escrow v1').digest('hex');
const promoCodePattern = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
const normalizePromoCode = code => String(code ?? '').trim().toUpperCase();
const sevenDays = 7 * 24 * 60 * 60 * 1000;
const kinds = new Set(['deposit', 'withdrawal', 'creator-cashout']);

class CashLedgerError extends Error {}

function ensure(condition, message) {
  if (!condition) throw new CashLedgerError(message);
}

function battleReserveMessage(maximum, playerEntries) {
  const required = Math.max(0, maximum - playerEntries);
  return 'This battle requires ' + dollars(required) + ' in available game reserve before entry fees.';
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
    CREATE TABLE IF NOT EXISTS admin_runtime_settings (
      key TEXT PRIMARY KEY, value TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS admin_runtime_audit (
      id INTEGER PRIMARY KEY, key TEXT NOT NULL, before TEXT, after TEXT NOT NULL,
      actor TEXT NOT NULL, reason TEXT NOT NULL, date INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_wager_rates (
      game TEXT PRIMARY KEY, rates TEXT NOT NULL, actor TEXT NOT NULL, updated_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_reserve_transfers (
      id TEXT PRIMARY KEY,
      operator TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('fund','release')),
      cents INTEGER NOT NULL CHECK(cents > 0),
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_admin_balance_adjustments (
      id TEXT PRIMARY KEY, actor TEXT NOT NULL, account TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('set', 'adjust')), amount INTEGER NOT NULL, reason TEXT NOT NULL,
      before_cents INTEGER NOT NULL, after_cents INTEGER NOT NULL, created_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cash_admin_balance_date ON cash_admin_balance_adjustments(created_at);
    CREATE TABLE IF NOT EXISTS cash_promo_codes (
      code TEXT PRIMARY KEY,
      cents INTEGER NOT NULL CHECK(cents > 0),
      recent_deposit INTEGER NOT NULL CHECK(recent_deposit IN (0, 1)),
      redemption_limit INTEGER CHECK(redemption_limit > 0),
      created_by TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      disabled_at INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_promo_claims (
      code TEXT NOT NULL REFERENCES cash_promo_codes(code),
      account TEXT NOT NULL,
      cents INTEGER NOT NULL CHECK(cents > 0),
      created_at INTEGER NOT NULL,
      PRIMARY KEY(code, account)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cash_promo_claims_account ON cash_promo_claims(account, created_at);
    CREATE TABLE IF NOT EXISTS cash_free_battle_entry (
      account TEXT PRIMARY KEY, battle_id TEXT NOT NULL, joined_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_rain_tips (
      id TEXT PRIMARY KEY, account TEXT NOT NULL, cents INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cash_rain_drops (timestamp INTEGER PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS cash_tips (
      sender TEXT NOT NULL,
      id TEXT NOT NULL,
      recipient TEXT NOT NULL,
      cents INTEGER NOT NULL CHECK(cents > 0),
      created_at INTEGER NOT NULL,
      PRIMARY KEY(sender, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cash_tips_recipient ON cash_tips(recipient, created_at);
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
    CREATE TABLE IF NOT EXISTS cash_deposit_bonuses (
      id TEXT PRIMARY KEY REFERENCES cash_manual(id),
      cents INTEGER NOT NULL CHECK(cents > 0),
      required INTEGER NOT NULL CHECK(required > 0),
      treasury TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_bonus_turnover (
      account TEXT PRIMARY KEY,
      remaining INTEGER NOT NULL CHECK(remaining BETWEEN 0 AND 9007199254740991)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_bonus_wager_cycles (
      account TEXT PRIMARY KEY,
      total INTEGER NOT NULL CHECK(total BETWEEN 0 AND 9007199254740991)
    ) STRICT;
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
    CREATE TABLE IF NOT EXISTS cash_battle_entries (
      battle_id TEXT NOT NULL, account TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents > 0),
      created_at INTEGER NOT NULL, PRIMARY KEY(battle_id, account)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_battle_payouts (
      battle_id TEXT NOT NULL, account TEXT NOT NULL, treasury TEXT NOT NULL,
      cents INTEGER NOT NULL CHECK(cents > 0), release_at INTEGER NOT NULL,
      PRIMARY KEY(battle_id, account)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cash_battle_payout_due ON cash_battle_payouts(release_at);
    CREATE TABLE IF NOT EXISTS cash_reward_state (
      account TEXT PRIMARY KEY, state TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_reward_credits (
      account TEXT NOT NULL, reward_key TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents > 0),
      created_at INTEGER NOT NULL, PRIMARY KEY(account, reward_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_welcome_claims (
      account TEXT PRIMARY KEY NOT NULL,
      request_id TEXT,
      result TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_daily_pack_claims (
      account TEXT NOT NULL, level INTEGER NOT NULL, claim_id TEXT NOT NULL,
      request_id TEXT, created_at INTEGER NOT NULL, result TEXT NOT NULL,
      PRIMARY KEY(account, level, claim_id), UNIQUE(account, level, request_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cash_daily_pack_latest ON cash_daily_pack_claims(account, level, created_at DESC);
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
    CREATE TABLE IF NOT EXISTS cash_game_state (
      account TEXT NOT NULL,
      game TEXT NOT NULL,
      treasury TEXT NOT NULL,
      liability INTEGER NOT NULL CHECK(liability BETWEEN 0 AND 9007199254740991),
      state TEXT NOT NULL,
      PRIMARY KEY(account, game)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS cash_game_actions (
      account TEXT NOT NULL,
      id TEXT NOT NULL,
      game TEXT NOT NULL,
      treasury TEXT NOT NULL,
      stake INTEGER NOT NULL CHECK(stake >= 0),
      payout INTEGER NOT NULL CHECK(payout >= 0),
      signature TEXT NOT NULL,
      result TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY(account, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS cash_plays_daily ON cash_plays(account, created_at);
    CREATE INDEX IF NOT EXISTS cash_game_actions_daily ON cash_game_actions(account, created_at);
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
  const selectRuntime = db.prepare('SELECT value FROM admin_runtime_settings WHERE key = ?');
  const writeRuntime = db.prepare(`INSERT INTO admin_runtime_settings VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
  const auditRuntime = db.prepare('INSERT INTO admin_runtime_audit (key, before, after, actor, reason, date) VALUES (?, ?, ?, ?, ?, ?)');
  const listRuntimeAudit = db.prepare('SELECT key, before, after, actor, reason, date FROM admin_runtime_audit ORDER BY id DESC LIMIT 100');
  const runtimeSetting = key => JSON.parse(selectRuntime.get(key)?.value ?? 'null');
  function saveRuntime(key, value, actor, reason, before = runtimeSetting(key), after = value) {
    writeRuntime.run(key, JSON.stringify(value));
    auditRuntime.run(key, JSON.stringify(before), JSON.stringify(after), actor, reason, now());
  }
  function setPlayerWager({ account, actor, cents, expected, reason }, rawWager) {
    return atomic(() => {
      const key = 'player-wager:' + account;
      const offset = BigInt(runtimeSetting(key) ?? 0);
      const raw = rawWager();
      const before = raw + offset;
      ensure(before.toString() === expected, 'The qualifying wager changed. Reload the player and try again.');
      saveRuntime(key, (BigInt(cents) - raw).toString(), actor, reason, before.toString(), String(cents));
      return { cents };
    });
  }
  const selectWagerRates = db.prepare('SELECT rates FROM cash_wager_rates WHERE game = ?');
  const listWagerRates = db.prepare('SELECT game, rates, actor, updated_at FROM cash_wager_rates');
  const writeWagerRates = db.prepare(`INSERT INTO cash_wager_rates VALUES (?, ?, ?, ?)
    ON CONFLICT(game) DO UPDATE SET rates=excluded.rates, actor=excluded.actor, updated_at=excluded.updated_at`);
  const getWagerRates = game => JSON.parse(selectWagerRates.get(game)?.rates ?? 'null');
  function setWagerRates({ game, actor, rates }) {
    ensure(Object.hasOwn(adjustableWagerGames, game) && accountPattern.test(actor), 'This game does not have editable wager rates.');
    const keys = wagerRateKeys(game);
    ensure(Object.keys(rates).length === keys.length && keys.every(key =>
      Object.hasOwn(rates, key) && (rates[key] === null || Number.isInteger(rates[key]) && rates[key] >= 0 && rates[key] <= 100)),
    'Enter a whole percentage from 0 to 100, or leave the field blank.');
    writeWagerRates.run(game, JSON.stringify(rates), actor, now());
    return rates;
  }
  const getReserveTransfer = db.prepare('SELECT * FROM cash_reserve_transfers WHERE id = ?');
  const addReserveTransfer = db.prepare('INSERT INTO cash_reserve_transfers VALUES (?, ?, ?, ?, ?)');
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
  const getBonus = db.prepare('SELECT * FROM cash_deposit_bonuses WHERE id = ?');
  const addBonus = db.prepare('INSERT INTO cash_deposit_bonuses (id, cents, required) VALUES (?, ?, ?)');
  const markBonus = db.prepare('UPDATE cash_deposit_bonuses SET treasury = ? WHERE id = ?');
  const getTurnover = db.prepare('SELECT remaining FROM cash_bonus_turnover WHERE account = ?');
  const writeTurnover = db.prepare(`INSERT INTO cash_bonus_turnover VALUES (?, ?)
    ON CONFLICT(account) DO UPDATE SET remaining=excluded.remaining`);
  const bonusRemaining = account => getTurnover.get(account)?.remaining ?? 0;
  const getBonusCycle = db.prepare('SELECT total FROM cash_bonus_wager_cycles WHERE account = ?');
  const writeBonusCycle = db.prepare(`INSERT INTO cash_bonus_wager_cycles VALUES (?, ?)
    ON CONFLICT(account) DO UPDATE SET total=excluded.total`);
  const approvedDeposit = db.prepare(`SELECT 1 FROM cash_manual
    WHERE account = ? AND kind = 'deposit' AND status = 'approved' AND cents >= ?
    UNION ALL SELECT 1 FROM cash_orders
    WHERE account = ? AND kind = 'deposit' AND status = 'confirmed' AND cents >= ?
    LIMIT 1`);
  const hasApprovedDeposit = (account, cents = 1) => Boolean(approvedDeposit.get(account, cents, account, cents));
  const checkWithdrawalDeposit = account => ensure(hasApprovedDeposit(account), 'An approved deposit is required before you can withdraw.');
  const recentDeposit = db.prepare(`SELECT 1 FROM cash_manual
    WHERE account = ? AND kind = 'deposit' AND status = 'approved' AND decided_at BETWEEN ? AND ?
    UNION ALL SELECT 1 FROM cash_orders
    WHERE account = ? AND kind = 'deposit' AND status = 'confirmed' AND confirmed_at BETWEEN ? AND ?
    LIMIT 1`);
  const depositsInWindow = db.prepare(`SELECT cents FROM cash_manual
    WHERE account = ? AND kind = 'deposit' AND status = 'approved' AND decided_at BETWEEN ? AND ?
    UNION ALL SELECT cents FROM cash_orders
    WHERE account = ? AND kind = 'deposit' AND status = 'confirmed' AND confirmed_at BETWEEN ? AND ?`);
  function meetsDepositRequirement(account, minimum, since, until) {
    return depositsInWindow.all(account, since, until, account, since, until)
      .reduce((total, row) => total + BigInt(row.cents), 0n) >= BigInt(minimum);
  }
  const recentFreeBattleEntry = db.prepare('SELECT battle_id, joined_at FROM cash_free_battle_entry WHERE account = ?');
  const saveFreeBattleEntry = db.prepare(`INSERT INTO cash_free_battle_entry VALUES (?, ?, ?)
    ON CONFLICT(account) DO UPDATE SET battle_id=excluded.battle_id, joined_at=excluded.joined_at`);
  function recordFreeBattleEntry(account, battleId) {
    return atomic(() => {
      const at = now();
      const prior = recentFreeBattleEntry.get(account);
      if (prior && at - prior.joined_at < 24 * 60 * 60 * 1000) return prior.battle_id === battleId;
      saveFreeBattleEntry.run(account, battleId, at);
      return true;
    });
  }
  const getBalanceAdjustment = db.prepare('SELECT * FROM cash_admin_balance_adjustments WHERE id = ?');
  const addBalanceAdjustment = db.prepare('INSERT INTO cash_admin_balance_adjustments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const listBalanceAdjustments = db.prepare('SELECT * FROM cash_admin_balance_adjustments ORDER BY created_at DESC, rowid DESC LIMIT 100');
  const getPromo = db.prepare('SELECT * FROM cash_promo_codes WHERE code = ?');
  const insertPromo = db.prepare('INSERT INTO cash_promo_codes VALUES (?, ?, ?, ?, ?, ?, NULL)');
  const disablePromo = db.prepare('UPDATE cash_promo_codes SET disabled_at = COALESCE(disabled_at, ?) WHERE code = ?');
  const getPromoClaim = db.prepare('SELECT * FROM cash_promo_claims WHERE code = ? AND account = ?');
  const addPromoClaim = db.prepare('INSERT INTO cash_promo_claims VALUES (?, ?, ?, ?)');
  const countPromoClaims = db.prepare('SELECT COUNT(*) AS total FROM cash_promo_claims WHERE code = ?');
  const listPromos = db.prepare(`SELECT p.*, (SELECT count(*) FROM cash_promo_claims c WHERE c.code=p.code) AS claims
    FROM cash_promo_codes p ORDER BY created_at DESC, code`);
  const listPromoClaims = db.prepare(`SELECT code, cents, created_at FROM cash_promo_claims
    WHERE account = ? ORDER BY created_at DESC LIMIT 50`);
  const getTip = db.prepare('SELECT * FROM cash_tips WHERE sender = ? AND id = ?');
  const addTip = db.prepare('INSERT INTO cash_tips VALUES (?, ?, ?, ?, ?)');
  const listTips = db.prepare(`SELECT cents, created_at, 'tip-sent' AS kind, 'sent' AS status FROM cash_tips WHERE sender = ?
    UNION ALL SELECT cents, created_at, 'tip-received' AS kind, 'credited' AS status FROM cash_tips WHERE recipient = ?
    ORDER BY created_at DESC LIMIT 50`);
  function bonusProgress(account) {
    const left = bonusRemaining(account);
    if (!left) return 100;
    const total = Math.max(getBonusCycle.get(account)?.total ?? 0, left);
    return Number(BigInt(total - left) * 100n / BigInt(total));
  }
  const listManual = db.prepare(`SELECT r.*, b.cents AS bonus_cents, b.required AS bonus_required
    FROM cash_manual r LEFT JOIN cash_deposit_bonuses b ON b.id=r.id
    WHERE r.account = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 50`);
  const manualQueue = db.prepare(`SELECT r.*, b.cents AS bonus_cents, b.required AS bonus_required, EXISTS (
    SELECT 1 FROM cash_manual d WHERE d.chain_key = r.chain_key AND d.id <> r.id AND d.status IN ('pending','approved','sent')
  ) AS duplicate_reference FROM cash_manual r LEFT JOIN cash_deposit_bonuses b ON b.id=r.id
    WHERE r.status = 'pending' ORDER BY r.created_at, r.id LIMIT 100`);
  const countManual = db.prepare("SELECT count(*) AS total FROM cash_manual WHERE account = ? AND kind = ? AND status = 'pending'");
  const addManual = db.prepare(`INSERT INTO cash_manual
    (id, account, kind, status, cents, asset, network, address, reference, chain_key, created_at)
    VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)`);
  const closeManual = db.prepare('UPDATE cash_manual SET status = ?, reference = ?, chain_key = ?, actor = ?, decided_at = ? WHERE id = ?');
  const manualJournal = db.prepare(`INSERT INTO cash_manual_journal
    (order_id,account,event,available_delta,reserved_delta,external_delta,created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);

  const getWelcomeClaim = db.prepare('SELECT request_id, result FROM cash_welcome_claims WHERE account = ?');
  const writeWelcomeClaim = db.prepare('INSERT INTO cash_welcome_claims VALUES (?, ?, ?)');
  const getDailyPackClaim = db.prepare('SELECT result FROM cash_daily_pack_claims WHERE account=? AND level=? ORDER BY created_at DESC,rowid DESC LIMIT 1');
  const getDailyPackRequest = db.prepare('SELECT result FROM cash_daily_pack_claims WHERE account=? AND level=? AND request_id=?');
  const listDailyPackClaims = db.prepare('SELECT level,result FROM (SELECT level,result,ROW_NUMBER() OVER (PARTITION BY level ORDER BY created_at DESC,rowid DESC) AS rn FROM cash_daily_pack_claims WHERE account=?) WHERE rn=1');
  const writeDailyPackClaim = db.prepare('INSERT INTO cash_daily_pack_claims VALUES (?, ?, ?, ?, ?, ?)');
  const recentWagers = db.prepare(`SELECT stake FROM cash_plays WHERE account = ? AND created_at BETWEEN ? AND ?
    UNION ALL SELECT stake FROM cash_game_actions WHERE account = ? AND created_at BETWEEN ? AND ? AND stake > 0`);
  const activityRows = db.prepare(`SELECT id, game, stake, payout, signature, result, created_at, 0 AS source, rowid AS seq
      FROM cash_plays WHERE account = ?
      UNION ALL SELECT id, game, stake, payout, signature, result, created_at, 1 AS source, rowid AS seq
      FROM cash_game_actions WHERE account = ?
      ORDER BY created_at, source, seq`);
  const paymentTotals = db.prepare(`SELECT COALESCE(SUM(CASE WHEN kind='deposit' THEN cents ELSE 0 END),0) AS deposits,
      COALESCE(SUM(CASE WHEN kind IN ('withdrawal','creator-cashout') THEN cents ELSE 0 END),0) AS withdrawals
      FROM (SELECT kind,cents FROM cash_manual WHERE account=? AND
        ((kind='deposit' AND status='approved') OR (kind='withdrawal' AND status='sent'))
      UNION ALL SELECT kind,cents FROM cash_orders WHERE account=? AND status='confirmed')`);
  const recentPackDrops = db.prepare(`SELECT account,id,stake,payout,result,created_at FROM cash_plays
      WHERE game='packs' AND created_at >= ? ORDER BY created_at DESC,rowid DESC LIMIT 30`);
  const reserveLiability = db.prepare('SELECT COALESCE(SUM(liability),0) AS held FROM cash_game_state WHERE treasury=?');
  const getPlay = db.prepare('SELECT * FROM cash_plays WHERE account = ? AND id = ?');
  const listPlays = db.prepare('SELECT result, created_at FROM cash_plays WHERE account = ? AND game = ? ORDER BY created_at DESC, rowid DESC LIMIT 12');
  const dailyPlays = db.prepare(`SELECT stake FROM cash_plays WHERE account = ? AND created_at >= ?
    UNION ALL SELECT stake FROM cash_game_actions WHERE account = ? AND created_at >= ? AND stake > 0`);
  const addPlay = db.prepare(`INSERT INTO cash_plays
    (account, id, game, treasury, stake, payout, max_payout, signature, result, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const getGameAction = db.prepare('SELECT * FROM cash_game_actions WHERE account = ? AND id = ?');
  const getGameState = db.prepare('SELECT * FROM cash_game_state WHERE account = ? AND game = ?');
  const writeGameState = db.prepare(`INSERT INTO cash_game_state VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(account, game) DO UPDATE SET treasury=excluded.treasury, liability=excluded.liability, state=excluded.state`);
  const getRainTip = db.prepare('SELECT account, cents FROM cash_rain_tips WHERE id = ?');
  const addRainTip = db.prepare('INSERT INTO cash_rain_tips VALUES (?, ?, ?)');
  const getRainDrop = db.prepare('SELECT timestamp FROM cash_rain_drops WHERE timestamp = ?');
  const addRainDrop = db.prepare('INSERT INTO cash_rain_drops VALUES (?)');
  const writeGameAction = db.prepare('INSERT INTO cash_game_actions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');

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

  function addTurnover(account, wager) {
    const prior = bonusRemaining(account);
    const total = (prior ? Math.max(prior, getBonusCycle.get(account)?.total ?? 0) : 0) + wager;
    ensure(Number.isSafeInteger(total), 'The wagering requirement exceeds the wallet limit.');
    writeTurnover.run(account, prior + wager);
    writeBonusCycle.run(account, total);
  }

  function creditPromotion(account, treasury, cents, wager, unavailable) {
    ensure(treasury && treasury !== account, 'Configure the payout reserve before crediting a promotion.');
    const funds = balance(account);
    const reserve = balance(treasury);
    ensure(reserve.available >= cents, unavailable);
    ensure(Number.isSafeInteger(funds.available + cents), 'The reward exceeds the wallet limit.');
    addTurnover(account, wager);
    writeBalance.run(treasury, reserve.available - cents, reserve.reserved);
    writeBalance.run(account, funds.available + cents, funds.reserved);
    return funds.available + cents;
  }

  const getRewardState = db.prepare('SELECT state FROM cash_reward_state WHERE account=?');
  const saveRewardState = db.prepare(`INSERT INTO cash_reward_state VALUES (?, ?) ON CONFLICT(account) DO UPDATE SET state=excluded.state`);
  const getRewardCredit = db.prepare('SELECT cents FROM cash_reward_credits WHERE account=? AND reward_key=?');
  const saveRewardCredit = db.prepare('INSERT INTO cash_reward_credits VALUES (?, ?, ?, ?)');
  // Reward state, reserve debit, player credit and turnover are one SQLite transaction.
  function updateRewards(account, update) {
    ensure(accountPattern.test(account) && account !== gameReserveAccount && account !== rainEscrowAccount, 'Invalid reward account.');
    return atomic(() => {
      const state = JSON.parse(getRewardState.get(account)?.state ?? '{}');
      const credit = (key, cents) => {
        ensure(typeof key === 'string' && key.length <= 160 && Number.isSafeInteger(cents) && cents > 0 &&
          Number.isSafeInteger(cents * requirements.reward), 'Invalid reward credit.');
        const prior = getRewardCredit.get(account, key);
        if (prior) { ensure(prior.cents === cents, 'Conflicting reward credit.'); return true; }
        const funds = balance(account);
        const reserve = balance(gameReserveAccount);
        const turnover = bonusRemaining(account);
        const cycle = turnover ? Math.max(turnover, getBonusCycle.get(account)?.total ?? 0) : 0;
        if (reserve.available < cents || !Number.isSafeInteger(funds.available + cents) ||
            !Number.isSafeInteger(cycle + cents * requirements.reward)) return false;
        creditPromotion(account, gameReserveAccount, cents, cents * requirements.reward, 'Reward reserve unavailable.');
        saveRewardCredit.run(account, key, cents, now());
        return true;
      };
      const result = update(state, credit);
      saveRewardState.run(account, JSON.stringify(state));
      return result;
    });
  }

  function debitRainTip({ account, id, cents }) {
    ensure(orderPattern.test(id || '') && Number.isSafeInteger(cents) && cents >= minTip &&
      account !== gameReserveAccount && account !== rainEscrowAccount, 'Invalid Rain tip.');
    return atomic(() => {
      const prior = getRainTip.get(id);
      if (prior) {
        ensure(prior.account === account && prior.cents === cents, 'This Rain tip ID was already used.');
        return { replayed: true };
      }
      const funds = balance(account);
      const escrow = balance(rainEscrowAccount);
      ensure(!bonusRemaining(account), 'Finish your required wagers before tipping Rain.');
      ensure(funds.available >= cents && Number.isSafeInteger(escrow.available + cents), 'Your wallet balance cannot cover this Rain tip.');
      writeBalance.run(account, funds.available - cents, funds.reserved);
      writeBalance.run(rainEscrowAccount, escrow.available + cents, escrow.reserved);
      addRainTip.run(id, account, cents);
      return {};
    });
  }

  function settleRainDrop(timestamp, recipients) {
    return atomic(() => {
      if (getRainDrop.get(timestamp)) return { replayed: true };
      for (const { id, cents, tips = 0 } of recipients) {
        ensure(Number.isSafeInteger(cents) && Number.isSafeInteger(tips) && tips >= 0 && tips <= cents &&
          Number.isSafeInteger(tips * requirements.tip) && id !== gameReserveAccount && id !== rainEscrowAccount, 'Invalid Rain payout.');
        const base = cents - tips;
        if (base) creditPromotion(id, gameReserveAccount, base, 0, 'The game reserve cannot cover Rain.');
        if (tips) creditPromotion(id, rainEscrowAccount, tips, tips * requirements.tip, 'The cash escrow cannot cover Rain tips.');
      }
      addRainDrop.run(timestamp);
      return {};
    });
  }

  function claimWelcome({ account, requestId, maxPayout }, draw) {
    return atomic(() => {
      const previous = getWelcomeClaim.get(account);
      if (previous) {
        ensure(!requestId || previous.request_id === requestId, 'Welcome packs already opened.');
        return { ...JSON.parse(previous.result), balanceCents: balance(account).available, replayed: true };
      }
      const treasury = gameReserveAccount;
      ensure(account !== treasury && balance(treasury).available >= maxPayout,
        'The game reserve cannot cover the welcome packs right now.');
      const claim = draw();
      const cashPayout = claim.items.reduce((total, item) => total + item.cents, 0);
      ensure(Number.isSafeInteger(cashPayout) && cashPayout >= 0 && cashPayout <= maxPayout &&
        Number.isSafeInteger(cashPayout * requirements.reward), 'Invalid welcome pack payout.');
      const balanceCents = cashPayout ? creditPromotion(account, treasury, cashPayout,
        cashPayout * requirements.reward, 'The game reserve cannot cover the welcome packs right now.')
        : balance(account).available;
      const result = { ...claim, cashPayout, promoPayout: 0 };
      writeWelcomeClaim.run(account, requestId ?? null, JSON.stringify(result));
      return { ...result, balanceCents };
    });
  }

  // Hosted daily reward packs: persist the receipt and payout atomically.
  // Never spend or credit the legacy JSON wallet for a hosted claim.
  function claimDailyPack({ account, level, requestId, maxPayout, legacyClaim }, draw) {
    ensure(accountPattern.test(account) && account !== gameReserveAccount && account !== rainEscrowAccount &&
      Number.isSafeInteger(level) && level >= 1 && level <= 100 &&
      (requestId === undefined || orderPattern.test(requestId)) && Number.isSafeInteger(maxPayout) && maxPayout >= 0,
      'Invalid daily reward pack request.');
    return atomic(() => {
      const replay = requestId && getDailyPackRequest.get(account, level, requestId);
      if (replay) return { ...JSON.parse(replay.result), balanceCents: balance(account).available, replayed: true };
      const stored = getDailyPackClaim.get(account, level);
      const current = stored && JSON.parse(stored.result);
      const previous = current && (!legacyClaim || current.date >= legacyClaim.date) ? current : legacyClaim;
      const date = now();
      if (previous && previous.date + 86400000 > date) {
        ensure(!requestId || previous.requestId === requestId, 'This pack is on its 24-hour cooldown.');
        return { ...previous, balanceCents: balance(account).available, replayed: true };
      }
      ensure(balance(gameReserveAccount).available >= maxPayout, 'The game reserve cannot cover the daily packs right now.');
      const claim = draw();
      ensure(orderPattern.test(claim.id) && Array.isArray(claim.items) && claim.items.length > 0 &&
        claim.items.every(item => Number.isSafeInteger(item.cents) && item.cents >= 0), 'Invalid daily pack payout.');
      const cashPayout = claim.items.reduce((sum, item) => sum + item.cents, 0);
      ensure(Number.isSafeInteger(cashPayout) && cashPayout <= maxPayout &&
        Number.isSafeInteger(cashPayout * requirements.reward), 'Invalid daily pack payout.');
      const balanceCents = cashPayout ? creditPromotion(account, gameReserveAccount, cashPayout,
        cashPayout * requirements.reward, 'The game reserve cannot cover the daily packs right now.') : balance(account).available;
      const result = { ...claim, date, requestId, cashPayout, promoPayout: 0 };
      writeDailyPackClaim.run(account, level, claim.id, requestId ?? null, date, JSON.stringify(result));
      return { ...result, balanceCents };
    });
  }

  function transferTip({ sender, recipient, id, cents }) {
    ensure(orderPattern.test(id || '') && Number.isSafeInteger(cents) &&
      cents >= minTip && Number.isSafeInteger(cents * requirements.tip), 'Enter a valid tip of at least ' + dollars(minTip) + '.');
    ensure(sender !== recipient && sender !== gameReserveAccount && recipient !== gameReserveAccount, 'Choose another player.');
    return atomic(() => {
      const from = balance(sender);
      const prior = getTip.get(sender, id);
      if (prior) {
        ensure(prior.recipient === recipient && prior.cents === cents, 'This tip request was already used.');
        return { balanceCents: from.available, replayed: true };
      }
      const remaining = bonusRemaining(sender);
      ensure(!remaining, remaining ? dollars(remaining) + ' in qualifying wagers remains before you can send tips.' : '');
      ensure(from.available >= cents, 'Your cash wallet balance is too low.');
      const to = balance(recipient);
      ensure(Number.isSafeInteger(to.available + cents), 'This tip exceeds the recipient’s wallet limit.');
      addTurnover(recipient, cents * requirements.tip);
      writeBalance.run(sender, from.available - cents, from.reserved);
      writeBalance.run(recipient, to.available + cents, to.reserved);
      addTip.run(sender, id, recipient, cents, now());
      return { balanceCents: from.available - cents, replayed: false };
    });
  }
  function managePromo({ code, actor, cents, requiresDeposit, limit, disable = false }) {
    code = normalizePromoCode(code);
    ensure(promoCodePattern.test(code), 'Use 3–32 letters, numbers, hyphens or underscores for the code.');
    ensure(accountPattern.test(actor || ''), 'Invalid administrator account.');
    return atomic(() => {
      const current = getPromo.get(code);
      if (disable) {
        ensure(current, 'This promo code does not exist.');
        disablePromo.run(now(), code);
        return getPromo.get(code);
      }
      ensure(Number.isSafeInteger(cents) && cents > 0 && Number.isSafeInteger(cents * requirements.reward),
        'Enter a valid promo amount.');
      ensure(limit == null || Number.isSafeInteger(limit) && limit > 0, 'Enter a valid redemption limit.');
      ensure(!current, 'This promo code already exists.');
      insertPromo.run(code, cents, Number(Boolean(requiresDeposit)), limit ?? null, actor, now());
      return getPromo.get(code);
    });
  }

  function redeemPromo(account, code) {
    code = normalizePromoCode(code);
    ensure(promoCodePattern.test(code), 'Enter a valid promo code.');
    return atomic(() => {
      const promo = getPromo.get(code);
      ensure(promo, 'This promo code is unavailable.');
      const previous = getPromoClaim.get(code, account);
      if (previous) return { cents: previous.cents, balanceCents: balance(account).available, replayed: true };
      ensure(promo.disabled_at === null, 'This promo code is unavailable.');
      ensure(!promo.redemption_limit || countPromoClaims.get(code).total < promo.redemption_limit, 'This promo code has reached its redemption limit.');
      const at = now();
      ensure(!promo.recent_deposit || recentDeposit.get(account, at - sevenDays, at, account, at - sevenDays, at),
        'This code requires an approved deposit within the past seven days.');
      const balanceCents = creditPromotion(account, gameReserveAccount, promo.cents, promo.cents * requirements.reward,
        'This promo code is temporarily unavailable.');
      addPromoClaim.run(code, account, promo.cents, at);
      return { cents: promo.cents, balanceCents, replayed: false };
    });
  }

  function adjustCashBalance({ id, actor, account, mode, amount, expected, reason }) {
    ensure(orderPattern.test(id || '') && accountPattern.test(actor || '') && accountPattern.test(account || '') &&
      account !== gameReserveAccount && account !== rainEscrowAccount, 'Choose an existing cash account and refresh the form.');
    ensure(Number.isSafeInteger(amount) && (mode === 'set' ? amount >= 0 : mode === 'adjust' && amount !== 0),
      'Enter a valid balance or a nonzero adjustment.');
    ensure(typeof reason === 'string' && reason.length >= 3 && reason.length <= 160, 'Add a reason between 3 and 160 characters.');
    return atomic(() => {
      const prior = getBalanceAdjustment.get(id);
      if (prior) {
        ensure(prior.actor === actor && prior.account === account && prior.mode === mode && prior.amount === amount &&
          prior.reason === reason, 'This request was already used. Reload the user page.');
        return { replayed: true };
      }
      const funds = balance(account);
      if (mode === 'set') ensure(funds.available === expected, 'The available balance changed. Review the new balance and try again.');
      const after = mode === 'set' ? amount : funds.available + amount;
      ensure(Number.isSafeInteger(after) && after >= 0, 'The adjustment would put the available balance out of range.');
      const reserve = balance(gameReserveAccount);
      const reserveAfter = reserve.available - (after - funds.available);
      ensure(Number.isSafeInteger(reserveAfter) && reserveAfter >= 0, 'The available game reserve cannot cover this adjustment.');
      writeBalance.run(account, after, funds.reserved);
      writeBalance.run(gameReserveAccount, reserveAfter, reserve.reserved);
      addBalanceAdjustment.run(id, actor, account, mode, amount, reason, funds.available, after, now());
      return { replayed: false };
    });
  }

  function moveGameReserve({ id, operator, direction, cents }) {
    ensure(orderPattern.test(id || '') && operator !== gameReserveAccount, 'Invalid reserve request.');
    ensure(['fund', 'release'].includes(direction) && Number.isSafeInteger(cents) && cents > 0, 'Enter a valid reserve amount.');
    return atomic(() => {
      const prior = getReserveTransfer.get(id);
      if (prior) {
        ensure(prior.operator === operator && prior.direction === direction && prior.cents === cents, 'This reserve request ID was already used.');
        return { replayed: true };
      }
      const funding = direction === 'fund';
      const source = funding ? operator : gameReserveAccount;
      const destination = funding ? gameReserveAccount : operator;
      const from = balance(source);
      const to = balance(destination);
      ensure(!funding || !bonusRemaining(operator), 'Finish your deposit bonus wagering before funding the reserve from your wallet.');
      ensure(from.available >= cents && Number.isSafeInteger(to.available + cents), 'The source cannot cover this amount from available cash.');
      writeBalance.run(source, from.available - cents, from.reserved);
      writeBalance.run(destination, to.available + cents, to.reserved);
      addReserveTransfer.run(id, operator, direction, cents, now());
      return { replayed: false };
    });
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
      if (kind === 'withdrawal') checkWithdrawalDeposit(account);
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

  function submitManual({ id, account, kind, cents, asset, network, address, reference, requireFullBalance = false, bonus }) {
    ensure(typeof id === 'string' && orderPattern.test(id), 'Invalid request ID.');
    ensure(kind === 'deposit' || kind === 'withdrawal', 'Invalid cash request.');
    ensure(Number.isSafeInteger(cents) && cents >= (kind === 'deposit' ? minDeposit : minWithdrawal), 'Amount is below the minimum.');
    ensure(typeof address === 'string' && validPaymentNetwork(asset, network) &&
      validDestination(network, address), 'Invalid asset, network or address.');
    const deposit = kind === 'deposit';
    ensure(!bonus || deposit && Number.isSafeInteger(bonus.cents) && bonus.cents > 0 &&
      Number.isSafeInteger(bonus.requiredCents) && bonus.requiredCents > 0, 'Invalid deposit offer.');
    const tx = deposit && typeof reference === 'string' ? transactionReference(network, reference) : null;
    ensure(!deposit || tx, 'Enter a valid transaction ID.');
    return atomic(() => {
      const funds = balance(account);
      const old = getManual.get(id);
      if (old) {
        const savedBonus = getBonus.get(id);
        ensure(old.account === account && old.kind === kind && old.cents === cents && old.asset === asset &&
          old.network === network && old.address === address && (!deposit || old.chain_key === tx.key) &&
          savedBonus?.cents === bonus?.cents && savedBonus?.required === bonus?.requiredCents, 'That request ID is already in use.');
        return old;
      }
      if (!deposit) checkWithdrawalDeposit(account);
      ensure(countManual.get(account, kind).total < 10, 'Finish existing requests before submitting another.');
      if (deposit) ensure(!pendingReference.get(account, tx.key) && !getSettledReference.get(tx.key) && !selectChainKey.get(tx.key), 'This transaction has already been submitted.');
      if (!deposit && requireFullBalance) ensure(funds.available === cents, 'Your available cash changed. Review the amount and submit again.');
      const remaining = !deposit && bonusRemaining(account);
      ensure(!remaining, remaining ? dollars(remaining) + ' in qualifying wagers remains before withdrawal.' : '');
      addManual.run(id, account, kind, cents, asset, network, address, tx?.reference ?? null, tx?.key ?? null, now());
      if (bonus) addBonus.run(id, bonus.cents, bonus.requiredCents);
      const row = getManual.get(id);
      if (!deposit) post(row, 'reserve', -cents, cents, manualJournal);
      return row;
    });
  }

  function decideManual({ id, actor, operation, reference, treasury, operator }) {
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
      ensure(row.account !== actor || actor === operator, 'Another cashier must review your own cash request.');
      if (status === 'approved') {
        ensure(!getSettledReference.get(row.chain_key) && !selectChainKey.get(row.chain_key), 'This transaction has already been credited.');
        post(row, 'deposit', row.cents, 0, manualJournal);
        const bonus = getBonus.get(id);
        if (bonus) {
          creditPromotion(row.account, treasury, bonus.cents, bonus.required, 'The reserve cannot cover this deposit bonus.');
          markBonus.run(treasury, id);
        }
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

  function playInstant({ account, treasury, id, game, stake, maxPayout, signature, maxStake, dailyStake, multiplier }, draw) {
    ensure(account !== treasury, 'The game reserve account cannot place cash stakes.');
    ensure(typeof id === 'string' && orderPattern.test(id), 'A valid cash play ID is required.');
    ensure(['limbo', 'packs'].includes(game), 'Cash play is unavailable for this game.');
    ensure(Number.isSafeInteger(stake) && stake > 0 && Number.isSafeInteger(maxPayout) && maxPayout >= 0,
      'Invalid stake or payout.');
    ensure(typeof signature === 'string' && signature.length <= 1024, 'Invalid cash play settings.');
    return atomic(() => {
      const funds = balance(account);
      const previous = getPlay.get(account, id) ?? getGameAction.get(account, id);
      if (previous) {
        ensure(previous.game === game && previous.signature === signature, 'This play ID was already used.');
        return { ...JSON.parse(previous.result), balanceCents: funds.available, replayed: true };
      }
      const reserve = balance(treasury);
      const date = now();
      checkStakeLimits(account, stake, maxStake, dailyStake, date);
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
      const qualifying = wagerCredit(game, stake, multiplier, { rates: getWagerRates(game) });
      advanceBonus(account, qualifying);
      const receipt = { ...result, qualifyingWagerCents: qualifying };
      addPlay.run(account, id, game, treasury, stake, payout, maxPayout, signature, JSON.stringify(receipt), date);
      return { ...receipt, balanceCents: playerAfter };
    });
  }

  function advanceBonus(account, credit) {
    const remaining = bonusRemaining(account);
    if (remaining && credit) writeTurnover.run(account, Math.max(0, remaining - credit));
  }

  function checkStakeLimits(account, stake, maxStake, dailyStake, date) {
    if (!stake) return;
    ensure(maxStake == null || stake <= maxStake, 'The stake is above your account limit.');
    if (dailyStake != null) {
      const start = Math.floor(date / 86400000) * 86400000;
      const total = dailyPlays.all(account, start, account, start).reduce((sum, play) => sum + BigInt(play.stake), BigInt(stake));
      ensure(total <= BigInt(dailyStake), 'This play would exceed your daily stake limit.');
    }
  }

  const getBattleEntry = db.prepare('SELECT * FROM cash_battle_entries WHERE battle_id=? AND account=?');
  const listBattleEntries = db.prepare('SELECT * FROM cash_battle_entries');
  const listAccountEntries = db.prepare('SELECT cents FROM cash_battle_entries WHERE account=?');
  const insertBattleEntry = db.prepare('INSERT INTO cash_battle_entries VALUES (?, ?, ?, ?)');
  const deleteBattleEntry = db.prepare('DELETE FROM cash_battle_entries WHERE battle_id=? AND account=?');
  const insertBattlePayout = db.prepare('INSERT INTO cash_battle_payouts VALUES (?, ?, ?, ?, ?)');
  const dueBattlePayouts = db.prepare('SELECT * FROM cash_battle_payouts WHERE release_at <= ? ORDER BY release_at');
  const getBattlePayout = db.prepare('SELECT * FROM cash_battle_payouts WHERE battle_id=? AND account=?');
  const pendingBattleLiability = db.prepare('SELECT COALESCE(SUM(cents),0) AS held FROM cash_battle_payouts WHERE treasury=?');
  const deleteBattlePayout = db.prepare('DELETE FROM cash_battle_payouts WHERE battle_id=? AND account=?');

  function reserveBattleEntry({ id, account, stake, maxStake, dailyStake }) {
    ensure(orderPattern.test(id) && account !== gameReserveAccount && Number.isSafeInteger(stake) && stake > 0, 'Invalid battle entry.');
    return atomic(() => {
      ensure(!getGameAction.get(account, id) && !getPlay.get(account, id), 'This battle was already settled.');
      const prior = getBattleEntry.get(id, account);
      if (prior) { ensure(prior.cents === stake, 'The reserved entry price changed.'); return { replayed: true }; }
      const date = now();
      checkStakeLimits(account, stake, maxStake, dailyStake, date);
      if (dailyStake != null) {
        const start = Math.floor(date / 86400000) * 86400000;
        const total = [...dailyPlays.all(account, start, account, start), ...listAccountEntries.all(account).map(row => ({stake: row.cents}))]
          .reduce((sum, row) => sum + BigInt(row.stake), BigInt(stake));
        ensure(total <= BigInt(dailyStake), 'This entry would exceed your daily stake limit.');
      }
      const funds = balance(account);
      ensure(funds.available >= stake, 'Your cash wallet cannot cover the battle entry.');
      // Keep entry escrow separate from pending withdrawal reserves.
      writeBalance.run(account, funds.available - stake, funds.reserved);
      insertBattleEntry.run(id, account, stake, date);
      return { replayed: false };
    });
  }

  function refundBattleEntry(id, account) {
    return atomic(() => {
      const prior = getBattleEntry.get(id, account);
      if (!prior) return false;
      const funds = balance(account);
      ensure(Number.isSafeInteger(funds.available + prior.cents), 'The reserved entry requires review.');
      writeBalance.run(account, funds.available + prior.cents, funds.reserved);
      deleteBattleEntry.run(id, account);
      return true;
    });
  }

  function battleEntry(id, account, stake, required, funds) {
    const prior = getBattleEntry.get(id, account);
    ensure(!required || prior, 'This battle entry has not been reserved.');
    ensure(!prior || prior.cents === stake, 'The reserved entry requires review.');
    return prior ? stake : 0;
  }

  function releaseBattlePayouts() {
    for (const due of dueBattlePayouts.all(now())) {
      atomic(() => {
        const row = getBattlePayout.get(due.battle_id, due.account);
        if (!row || row.release_at > now()) return;
        const funds = balance(row.account);
        // An administrative balance adjustment may temporarily make the credit too large.
        // Keep it pending rather than losing or duplicating the payout.
        if (!Number.isSafeInteger(funds.available + row.cents)) return;
        // The payout was already removed from the treasury's available funds
        // in the same transaction that inserted this escrow row.
        writeBalance.run(row.account, funds.available + row.cents, funds.reserved);
        deleteBattlePayout.run(row.battle_id, row.account);
      });
    }
  }

  function playGame({ account, treasury, id, game, signature, maxStake, dailyStake, requireBattleEntry = false, battleReleaseDelayMs = 0 }, quote, apply) {
    ensure(account !== treasury, 'The game reserve account cannot place cash stakes.');
    ensure(typeof id === 'string' && orderPattern.test(id), 'A valid cash play ID is required.');
    ensure(['keno', 'mines', 'towers', 'blackjack', 'coinflip', 'upgrader', 'battle'].includes(game), 'Cash play is unavailable for this game.');
    ensure(typeof signature === 'string' && signature.length <= 1024, 'Invalid cash play settings.');
    return atomic(() => {
      const funds = balance(account);
      const previous = getGameAction.get(account, id) ?? getPlay.get(account, id);
      if (previous) {
        ensure(previous.game === game && previous.signature === signature, 'This play ID was already used.');
        return { ...JSON.parse(previous.result), balanceCents: funds.available, replayed: true };
      }
      const saved = getGameState.get(account, game);
      const held = saved?.liability ?? 0;
      const reserveId = held ? saved.treasury : treasury;
      ensure(reserveId !== account, 'The game reserve account cannot place cash stakes.');
      const reserve = balance(reserveId);
      const state = saved ? JSON.parse(saved.state) : {};
      const { stake, maximum } = quote(state, held);
      const date = now();
      ensure(Number.isSafeInteger(stake) && stake >= 0 && Number.isSafeInteger(maximum) && maximum >= 0, 'Invalid stake or payout.');
      checkStakeLimits(account, stake, maxStake, dailyStake, date);
      const entry = game === 'battle' ? battleEntry(id, account, stake, requireBattleEntry, funds) : 0;
      ensure(funds.available >= stake - entry, 'Insufficient available cash.');
      const playerAfterStake = funds.available - stake + entry;
      const reserveWithHold = reserve.available + held + stake;
      if (!Number.isSafeInteger(reserveWithHold) || reserveWithHold < maximum) {
        throw new CashLedgerError(game === 'battle'
          ? battleReserveMessage(maximum, held + stake) : 'The game reserve cannot cover the maximum payout for this stake.');
      }
      ensure(Number.isSafeInteger(playerAfterStake + maximum), 'The maximum payout would exceed the wallet limit.');
      const { result, payout, liability = 0, remember = false, qualifying = 0, commission } =
        apply(state, { stake, held, maximum, date, balance: funds.available, rates: getWagerRates(game) });
      ensure(Number.isSafeInteger(payout) && payout >= 0 && Number.isSafeInteger(liability) && liability >= 0 &&
        payout + liability <= maximum, 'Invalid game settlement.');
      ensure(remember || liability === 0, 'An active game must retain its payout reserve.');
      const fee = commission?.cents ?? 0;
      ensure(Number.isSafeInteger(fee) && fee >= 0 && payout + fee + liability <= maximum, 'Invalid battle commission.');
      const delayed = game === 'battle' && battleReleaseDelayMs > 0;
      const releaseAt = delayed ? now() + battleReleaseDelayMs : undefined;
      if (fee) {
        ensure(commission.account !== account && commission.account !== reserveId, 'Invalid battle caller.');
        const caller = balance(commission.account);
        ensure(Number.isSafeInteger(caller.available + fee), 'The commission would exceed the caller’s wallet limit.');
        if (delayed) insertBattlePayout.run(id, commission.account, reserveId, fee, releaseAt);
        else writeBalance.run(commission.account, caller.available + fee, caller.reserved);
      }
      const playerAfter = playerAfterStake + (delayed ? 0 : payout);
      if (delayed && payout) insertBattlePayout.run(id, account, reserveId, payout, releaseAt);
      writeBalance.run(account, playerAfter, funds.reserved);
      if (entry) deleteBattleEntry.run(id, account);
      writeBalance.run(reserveId, reserveWithHold - payout - fee - liability, reserve.reserved);
      if (remember) writeGameState.run(account, game, reserveId, liability, JSON.stringify(state));
      advanceBonus(account, qualifying);
      const receipt = { ...result, ...(delayed && { releaseAt }), qualifyingWagerCents: qualifying };
      writeGameAction.run(account, id, game, reserveId, stake, payout, signature, JSON.stringify(receipt), date);
      return { ...result, ...(delayed && { releaseAt }), balanceCents: playerAfter };
    });
  }

  function playMultiplayerBattle({ id, treasury, players, stake, maximum, signature, free = false, battleReleaseDelayMs = 0 }, draw) {
    ensure(orderPattern.test(id) && Number.isSafeInteger(stake) && (free ? stake === 0 : stake > 0) &&
      Number.isSafeInteger(maximum) && maximum >= 0, 'Invalid battle stake or payout.');
    ensure(players.length >= 2 && new Set(players.map(player => player.account)).size === players.length &&
      players.every(player => player.account !== treasury), 'Invalid battle players.');
    return atomic(() => {
      const prior = getGameAction.get(players[0].account, id);
      if (prior) {
        ensure(prior.game === 'battle' && prior.signature === signature, 'This battle was already settled.');
        return JSON.parse(prior.result);
      }
      const date = now();
      const playerFunds = players.map(player => {
        ensure(!getGameAction.get(player.account, id) && !getPlay.get(player.account, id), 'This battle was already settled.');
        checkStakeLimits(player.account, stake, player.maxStake, player.dailyStake, date);
        const funds = balance(player.account);
        const entry = free ? 0 : battleEntry(id, player.account, stake, player.requireBattleEntry, funds);
        ensure(funds.available >= stake - entry, 'A player no longer has enough cash for the entry.');
        ensure(Number.isSafeInteger(funds.available - stake + entry + maximum), 'The maximum payout would exceed a wallet limit.');
        return { ...funds, entry };
      });
      const reserve = balance(treasury);
      const reserveAfterEntries = reserve.available + stake * players.length;
      if (!Number.isSafeInteger(reserveAfterEntries) || reserveAfterEntries < maximum) {
        throw new CashLedgerError(battleReserveMessage(maximum, stake * players.length));
      }
      const { result, payouts } = draw();
      const total = payouts.reduce((sum, cents) => sum + cents, 0);
      ensure(payouts.length === players.length && payouts.every(cents => Number.isSafeInteger(cents) && cents >= 0) &&
        total <= maximum, 'Invalid battle payout.');
      const delayed = battleReleaseDelayMs > 0;
      const releaseAt = delayed ? now() + battleReleaseDelayMs : undefined;
      const receipt = { ...result, ...(delayed && { releaseAt }) };
      for (const [index, player] of players.entries()) {
        const funds = playerFunds[index];
        if (delayed && payouts[index]) insertBattlePayout.run(id, player.account, treasury, payouts[index], releaseAt);
        writeBalance.run(player.account, funds.available - stake + funds.entry + (delayed ? 0 : payouts[index]), funds.reserved);
        if (funds.entry) deleteBattleEntry.run(id, player.account);
        const qualifying = wagerCredit('battles', stake);
        advanceBonus(player.account, qualifying);
        writeGameAction.run(player.account, id, 'battle', treasury, stake, payouts[index], signature, JSON.stringify({ ...receipt, qualifyingWagerCents: qualifying }), date);
      }
      writeBalance.run(treasury, reserveAfterEntries - total, reserve.reserved);
      return receipt;
    });
  }

  return { reserveBattleEntry, refundBattleEntry, listBattleEntries: () => listBattleEntries.all(), releaseBattlePayouts,
    battleSettlement: (account, id) => { const row = getGameAction.get(account, id); return row?.game === 'battle' ? JSON.parse(row.result) : null; },
    playMultiplayerBattle, hasBattleSettlement: (account, id) => getGameAction.get(account, id)?.game === 'battle',
    issue, confirm, cancel, balance, order: id => selectOrder.get(id),
    submitManual, decideManual, manualHistory: account => listManual.all(account), playGame,
    gameState: (account, game) => JSON.parse(getGameState.get(account, game)?.state ?? '{}'),
    pendingManual: () => manualQueue.all(), playInstant, bonusRemaining, bonusProgress, moveGameReserve, adjustCashBalance,
    runtimeSetting, setPlayerWager, runtimeAudit: () => listRuntimeAudit.all(),
    setRuntimeSetting: (key, value, actor, reason) => atomic(() => saveRuntime(key, value, actor, reason)),
    balanceAdjustments: () => listBalanceAdjustments.all(), setWagerRates,
    wagerRates: () => Object.fromEntries(listWagerRates.all().map(row =>
      [row.game, { ...row, rates: JSON.parse(row.rates) }])),
    managePromo, redeemPromo, debitRainTip, settleRainDrop, listPromos: () => listPromos.all(),
    promoHistory: account => listPromoClaims.all(account), transferTip,
    tipHistory: account => listTips.all(account, account),
    hasApprovedDeposit, meetsDepositRequirement, recordFreeBattleEntry, claimWelcome,
    welcomeClaim: account => JSON.parse(getWelcomeClaim.get(account)?.result ?? 'null'),
    claimDailyPack,
    dailyPackClaims: account => Object.fromEntries(listDailyPackClaims.all(account).map(row => [row.level, JSON.parse(row.result)])),
    stakedSince: (account, since, date) => recentWagers.all(account, since, date, account, since, date)
      .reduce((sum, row) => sum + BigInt(row.stake), 0n),
    activityRows: account => activityRows.all(account, account),
    updateRewards, rewardState: account => JSON.parse(getRewardState.get(account)?.state ?? '{}'),
    paymentTotals: account => paymentTotals.get(account, account),
    recentPackDrops: since => recentPackDrops.all(since),
    reserveOverview: () => ({ ...balance(gameReserveAccount), held: reserveLiability.get(gameReserveAccount).held + pendingBattleLiability.get(gameReserveAccount).held }),
    gameHistory: (account, game) => listPlays.all(account, game).map(row => ({
      ...JSON.parse(row.result), date: row.created_at,
    })), close: () => db.close() };
}

module.exports = { openCashLedger, CashLedgerError, gameReserveAccount };
