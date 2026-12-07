'use strict';
const { requireWager } = require('./wager-policy.cjs');

const { accountRole, stakeLimit, trackDailyStake } = require('./account-controls.cjs');

const failure = (error, status = 409) => ({ error, status });
const claimLots = wallet => wallet.streamer?.balanceClaims || [];
const minimumClaimTurnover = 3;

function migrateClaimTerms(wallet) {
  const streamer = wallet.streamer;
  const legacy = claimLots(wallet).filter(lot => lot.withdrawnCents === undefined);
  if (!legacy.length) return wallet;
  const terms = streamer.terms || {};
  const withdrawals = new Map();
  for (const receipt of wallet.cartTransactions || []) {
    if (receipt.source !== 'streamer-balance' || !['pending', 'sent'].includes(receipt.status)) continue;
    for (const part of receipt.parts || []) withdrawals.set(part.id, (withdrawals.get(part.id) || 0) + part.cents);
  }
  const originalClaims = new Map((streamer.activity || []).filter(entry => entry.type === 'Streamer balance claimed')
    .map(({ date, cents }) => [date, cents]));
  for (const lot of legacy) {
    const committed = withdrawals.get(lot.id) || 0;
    const previousLimit = lot.withdrawLeftCents + committed;
    const amount = originalClaims.get(lot.date) || terms.dailyCents;
    lot.withdrawnCents = committed;
    // The old claim records only stored a fixed allowance and the remaining wager.
    const configured = terms.withdrawPercent && terms.withdrawCapCents;
    lot.withdrawPercent = previousLimit ? configured ? terms.withdrawPercent : 100 : 0;
    lot.withdrawCapCents = previousLimit ? configured ? terms.withdrawCapCents : previousLimit : 0;
    if (previousLimit && Number.isSafeInteger(amount) && amount > 0) {
      const formerTarget = amount * (terms.turnover || 0);
      const completed = Math.max(0, formerTarget - lot.wagerLeftCents);
      lot.wagerLeftCents = Math.max(0, amount * Math.max(minimumClaimTurnover, terms.turnover || 0) - completed);
    }
    delete lot.withdrawLeftCents;
  }
  return wallet;
}

function claimAllowance(lot) {
  const committed = BigInt(lot.withdrawnCents);
  // Include reserved and paid funds in the percentage base, then subtract them
  // so splitting a withdrawal does not let the player withdraw the same share twice.
  const share = (BigInt(lot.creditCents) + committed) * BigInt(lot.withdrawPercent) / 100n;
  const maximum = Math.min(Number(share), lot.withdrawCapCents);
  return Math.max(0, Math.min(lot.creditCents, maximum - lot.withdrawnCents));
}

function claimBalanceSummary(wallet) {
  return claimLots(wallet).reduce((total, lot) => {
    total.credit += lot.creditCents;
    const eligible = claimAllowance(lot);
    if (lot.wagerLeftCents) {
      total.locked += eligible;
      if (lot.creditCents && lot.withdrawPercent && lot.withdrawCapCents > lot.withdrawnCents) total.wagerLeft += lot.wagerLeftCents;
    } else total.withdrawable += eligible;
    return total;
  }, { credit: 0, locked: 0, withdrawable: 0, wagerLeft: 0 });
}

function allocateClaimFunds(wallet, amount, withdrawing = false) {
  let remaining = amount;
  const parts = [];
  for (const lot of claimLots(wallet)) {
    const available = withdrawing ? lot.wagerLeftCents ? 0 : claimAllowance(lot) : lot.creditCents;
    const cents = Math.min(remaining, available);
    if (cents) parts.push({ id: lot.id, cents });
    remaining -= cents;
    if (!remaining) return parts;
  }
  return null;
}

function adjustClaimFunds(wallet, parts, sign, withdrawing = false) {
  const lots = new Map(claimLots(wallet).map(lot => [lot.id, lot]));
  for (const part of parts) {
    const lot = lots.get(part.id);
    const credit = (lot?.creditCents ?? -1) + sign * part.cents;
    if (!lot || !Number.isSafeInteger(credit) || credit < 0) return false;
    if (withdrawing) {
      const committed = lot.withdrawnCents - sign * part.cents;
      if (!Number.isSafeInteger(committed) || committed < 0) return false;
      if (sign < 0 && (lot.wagerLeftCents || part.cents > claimAllowance(lot))) return false;
    }
  }
  for (const part of parts) {
    const lot = lots.get(part.id);
    lot.creditCents += sign * part.cents;
    if (withdrawing) lot.withdrawnCents -= sign * part.cents;
  }
  return true;
}

function applyBonusWager(wallet, cents, now) {
  if (!cents || !wallet.streamer) return;
  const bonuses = wallet.streamer.cashBonuses || [];
  let credit = 0;
  for (const bonus of bonuses) {
    const used = Math.min(cents, bonus.remainingCents);
    bonus.remainingCents -= used;
    cents -= used;
    if (!bonus.remainingCents && Number.isSafeInteger(wallet.balanceCents + credit + bonus.cents)) {
      credit += bonus.cents;
      requireWager(wallet, 'reward', bonus.cents);
      bonus.released = true;
      (wallet.streamer.activity ??= []).unshift({ type: 'Cash bonus unlocked', date: now, cents: bonus.cents });
    }
    if (!cents) break;
  }
  wallet.balanceCents += credit;
  if (bonuses.length) wallet.streamer.cashBonuses = bonuses.filter(bonus => !bonus.released);
}

function splitStake(funding, cents) {
  if (funding.mode === 'practice') return { cash: 0, promo: cents, remainder: 0 };
  const multiplier = funding.multiplier;
  const previous = funding.wagerRemainder;
  const total = previous + cents;
  const cash = Math.floor(total / multiplier);
  return { cash, promo: cents - cash, remainder: total % multiplier };
}

function activeFunding(wallet) {
  if (accountRole(wallet) !== 'streamer') return;
  const streamer = wallet.streamer;
  if (claimLots(wallet).length) return streamer.useClaimBalance === false ? undefined : { mode: 'claim' };
  return streamer?.session?.cashOnly ? undefined : streamer?.session?.funding;
}

function playWallet(wallet) {
  const funding = activeFunding(wallet);
  const cashBalanceCents = wallet.balanceCents;
  const creditCents = claimLots(wallet).length ? claimBalanceSummary(wallet).credit : wallet.streamer?.session?.funding?.creditCents || 0;
  let balanceCents = cashBalanceCents;
  if (funding?.mode === 'practice' || funding?.mode === 'claim') balanceCents = creditCents;
  if (funding?.mode === 'inflate') {
    const multiple = BigInt(funding.multiplier);
    const remainder = BigInt(funding.wagerRemainder);
    // Invert the same integer split used to debit bets so the advertised maximum is affordable.
    const cashLimit = (BigInt(cashBalanceCents) + 1n) * multiple - remainder - 1n;
    const creditLimit = (remainder + multiple * BigInt(creditCents)) / (multiple - 1n);
    const limit = cashLimit < creditLimit ? cashLimit : creditLimit;
    const safe = BigInt(Number.MAX_SAFE_INTEGER);
    balanceCents = limit < multiple ? 0 : Number(limit < safe ? limit : safe);
  }
  return { balanceCents, cashBalanceCents, creditCents, fundingMode: funding?.mode ?? '', multiplier: funding?.multiplier ?? 1 };
}

function prepareFundedStake(wallet, cents, now) {
  const funding = activeFunding(wallet);
  if (!funding) return undefined;
  if (funding.mode === 'claim') {
    const parts = allocateClaimFunds(wallet, cents);
    return parts ? { cash: 0, promo: cents, source: { mode: 'claim', parts } }
      : failure('Your streamer balance is too low. Switch to cash from the streamer dashboard if needed.');
  }
  if (funding.mode === 'inflate' && cents < funding.multiplier) return failure('Increase the stake so it includes at least one cent of cash.');
  const split = splitStake(funding, cents);
  const restriction = split.cash && stakeLimit(wallet, split.cash, now);
  if (restriction) return restriction;
  if (wallet.balanceCents < split.cash || funding.creditCents < split.promo) {
    return failure('This wager costs more than the available cash or play credit. Switch to cash only from the streamer dashboard if needed.');
  }
  return { ...split, source: { mode: funding.mode, multiplier: funding.multiplier, sessionId: wallet.streamer.session.id } };
}

function debitFundedStake(wallet, split, now, wagerPercent = 100) {
  if (split.source.mode === 'claim') {
    if (!adjustClaimFunds(wallet, split.source.parts, -1)) return failure('The streamer balance has changed.');
    const lots = new Map(claimLots(wallet).map(lot => [lot.id, lot]));
    for (const part of split.source.parts) {
      const lot = lots.get(part.id);
      if (!lot.wagerLeftCents) continue;
      const scaled = part.cents * wagerPercent + (lot.wagerRemainder || 0);
      lot.wagerLeftCents = Math.max(0, lot.wagerLeftCents - Math.floor(scaled / 100));
      lot.wagerRemainder = scaled % 100;
    }
    return {};
  }
  const funding = activeFunding(wallet);
  funding.creditCents -= split.promo;
  funding.wagerRemainder = split.remainder;
  wallet.balanceCents -= split.cash;
  if (split.cash) trackDailyStake(wallet, split.cash, now);
  return {};
}

function settleFundedPayout(wallet, source, cents) {
  if (source.mode === 'claim') {
    const total = BigInt(source.parts.reduce((sum, part) => sum + part.cents, 0));
    let assigned = 0;
    let staked = 0;
    const payouts = source.parts.map(part => {
      staked += part.cents;
      const target = Number(BigInt(cents) * BigInt(staked) / total);
      const payout = { id: part.id, cents: target - assigned };
      assigned = target;
      return payout;
    });
    return adjustClaimFunds(wallet, payouts, 1) ? { cashPayout: 0, promoPayout: cents }
      : failure('The streamer payout exceeds the balance limit.');
  }
  const cashPayout = source.mode === 'practice' ? 0 : Math.floor(cents / source.multiplier);
  const promoPayout = cents - cashPayout;
  const balance = wallet.balanceCents + cashPayout;
  const session = wallet.streamer?.session;
  const funding = session?.id === source.sessionId && session.funding;
  if (!Number.isSafeInteger(balance) || (funding && !Number.isSafeInteger(funding.creditCents + promoPayout))) {
    return failure('This payout exceeds the wallet limit.');
  }
  wallet.balanceCents = balance;
  if (funding) funding.creditCents += promoPayout;
  return { cashPayout, promoPayout: funding ? promoPayout : 0 };
}

function fundedPack(wallet, split, pack, drop, now, recordWager) {
  const debit = debitFundedStake(wallet, split, now);
  if (debit.error) return debit;
  const result = settleFundedPayout(wallet, split.source, drop.cents);
  if (result.error) return result;
  if (split.cash) recordWager(wallet, split.cash, now);
  if (wallet.streamer.session) {
    wallet.streamer.session.lastDrop = { name: drop.name, image: drop.image, cents: drop.cents, ...result, pack: pack.name, date: now };
  }
  return { ...drop, ...result, cashWager: split.cash, practice: split.source.mode === 'practice', streamerBalance: split.source.mode === 'claim' };
}

function coinflipWager(wallet, cents) {
  const tenthCents = cents * 3 + (wallet.coinflipWagerRemainder || 0);
  wallet.coinflipWagerRemainder = tenthCents % 10;
  return Math.floor(tenthCents / 10);
}

module.exports = { claimLots, minimumClaimTurnover, migrateClaimTerms, claimBalanceSummary, allocateClaimFunds, adjustClaimFunds, applyBonusWager,
  activeFunding, playWallet, splitStake, prepareFundedStake, debitFundedStake, settleFundedPayout, fundedPack, coinflipWager };
