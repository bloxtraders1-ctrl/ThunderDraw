'use strict';

const accountStatuses = {
  active: 'Active',
  review: 'Under review',
  banned: 'Banned',
};
const accountRoles = { user: 'User', streamer: 'Streamer', 'vip-user': 'VIP User', tester: 'Tester' };
const accountRole = wallet => wallet.controls?.role || 'user';
const limitLabels = {
  maxStake: 'Per stake',
  dailyStake: 'Daily stakes',
  dailyDeposit: 'Daily deposits',
  dailyWithdrawal: 'Daily withdrawals',
};

const maximumDollars = 1_000_000;
const utcDay = timestamp => Math.floor(timestamp / 86_400_000);

function parseDollars(input, signed = false) {
  const value = input?.trim() || '';
  const match = /^(-?)(\d{0,7})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match || (!match[2] && !match[3]) || (match[1] && !signed)) return null;
  const cents = Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'));
  if (cents > maximumDollars * 100) return null;
  return match[1] ? -cents : cents;
}

// Only admin balance and reserve operations may exceed the standard transaction cap.
function parseAdminDollars(input, signed = false) {
  const value = input?.trim() || '';
  const match = /^(-?)(\d{0,14})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match || (!match[2] && !match[3]) || (match[1] && !signed)) return null;
  const cents = BigInt(match[2] || '0') * 100n + BigInt((match[3] || '').padEnd(2, '0'));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return match[1] ? -Number(cents) : Number(cents);
}

function accountPolicy(wallet) {
  return wallet.controls || { status: 'active', limits: {} };
}

function accountHold(wallet) {
  const { status } = accountPolicy(wallet);
  if (status === 'banned') return { status: 403, error: 'Your account is banned from play and wallet activity.' };
  if (status === 'review') return { status: 403, error: 'Your account is under review. Play and wallet activity are paused.' };
  return null;
}

function stakeLimit(wallet, cents, now) {
  const { limits } = accountPolicy(wallet);
  const day = utcDay(now);
  const staked = wallet.dailyStake?.day === day ? wallet.dailyStake.cents : 0;
  if (limits.maxStake != null && cents > limits.maxStake) {
    return { status: 403, error: 'This stake exceeds your per-stake limit.' };
  }
  if (limits.dailyStake != null && staked + cents > limits.dailyStake) {
    return { status: 403, error: 'This stake exceeds your daily stake limit.' };
  }
  return null;
}

function trackDailyStake(wallet, cents, now) {
  const day = utcDay(now);
  const staked = wallet.dailyStake?.day === day ? wallet.dailyStake.cents : 0;
  wallet.dailyStake = { day, cents: staked + cents };
}

function withdrawalLimit(wallet, cents, now) {
  const limit = accountPolicy(wallet).limits.dailyWithdrawal;
  if (limit == null) return null;
  const total = (wallet.cartTransactions || []).reduce((sum, entry) =>
    entry.action === 'withdraw' && ['pending', 'sent'].includes(entry.status) && utcDay(entry.date) === utcDay(now)
      ? sum + entry.cents : sum, 0);
  return total + cents > limit ? { status: 403, error: 'This withdrawal exceeds your daily withdrawal limit.' } : null;
}

function depositLimit(wallet, cents, now) {
  const limit = accountPolicy(wallet).limits.dailyDeposit;
  if (limit == null) return null;
  const total = (wallet.deposits || []).reduce((sum, entry) =>
    utcDay(entry.date) === utcDay(now) ? sum + entry.cents : sum, 0);
  return total + cents > limit ? { status: 403, error: 'This deposit exceeds the account’s daily deposit limit.' } : null;
}

function audit(wallet, event) {
  (wallet.adminAudit ??= []).unshift(event);
}

function saveControls(wallet, fields, actor, target, now) {
  const status = fields.get('accountStatus');
  if (!Object.hasOwn(accountStatuses, status)) return { status: 400, error: 'Choose a valid account status.' };
  if (actor === target && status !== 'active') return { status: 400, error: 'The admin account must stay active.' };
  const limits = {};
  for (const name of Object.keys(limitLabels)) {
    const raw = fields.get(name)?.trim();
    if (!raw) continue;
    const limit = parseDollars(raw);
    if (limit === null) return { status: 400, error: 'Enter a valid limit in USD or leave the field blank.' };
    limits[name] = limit;
  }
  const before = accountPolicy(wallet);
  const role = fields.get('accountRole') ?? accountRole(wallet);
  if (!Object.hasOwn(accountRoles, role)) return { status: 400, error: 'Choose a valid account role.' };
  const after = { status, limits, role };
  if (JSON.stringify(before) === JSON.stringify(after)) return { replayed: true };
  wallet.controls = after;
  audit(wallet, { action: 'Account controls updated', actor, date: now, before, after });
  return {};
}

function adjustBalance(wallet, fields, actor, now) {
  const id = fields.get('requestId')?.toLowerCase();
  const cents = parseAdminDollars(fields.get('amount'), true);
  const reason = fields.get('reason')?.trim() || '';
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id || '') || !cents || reason.length < 3 || reason.length > 160) {
    return { status: 400, error: 'Enter a nonzero adjustment and a reason between 3 and 160 characters.' };
  }
  const prior = wallet.adminAudit?.find(entry => entry.id === id);
  if (prior) return prior.cents === cents && prior.reason === reason
    ? { replayed: true } : { status: 409, error: 'This adjustment was already used. Reload the user page.' };
  const after = wallet.balanceCents + cents;
  if (after < 0 || !Number.isSafeInteger(after)) return { status: 400, error: 'The adjustment would put the balance out of range.' };
  audit(wallet, { id, action: 'Balance adjusted', actor, date: now, cents, reason, before: wallet.balanceCents, after });
  wallet.balanceCents = after;
  return {};
}

// --- INVISIBLE TESTER ODDS ---
function playOddsDivisor(wallet) {
  // 5 means their odds are 5x WORSE. (1 in 1000 becomes 1 in 5000).
  // Change '5' to whatever hidden multiplier you want.
  return accountRole(wallet) === 'tester' ? 5 : 1;
}

function demoOddsDivisor(wallet) {
  return accountRole(wallet) === 'tester' ? 2 : 1;
}
// -----------------------------

module.exports = {
  accountStatuses, limitLabels, accountPolicy, accountHold, stakeLimit, trackDailyStake,
  withdrawalLimit, depositLimit, parseDollars, parseAdminDollars, saveControls, adjustBalance, audit,
  accountRoles, accountRole, playOddsDivisor, demoOddsDivisor
};