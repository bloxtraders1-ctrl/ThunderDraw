'use strict';

const { randomUUID } = require('node:crypto');
const { receivingAddress: resolveReceivingAddress } = require('./deposit-settings.cjs');
const { transactionReference } = require('./crypto-details.cjs');
const { accountHold, audit, depositLimit, parseDollars } = require('./account-controls.cjs');

const { minDeposit, requireWager, requireWagerTotal } = require('./wager-policy.cjs');
const { approveVipDeposit, isVip } = require('./vip.cjs');
const { minimumBonusDeposit, quoteOffer } = require('./deposit-offer.cjs');

function depositClaim(fields, now, settings) {
  const currency = fields.get('currency');
  const network = fields.get('network');
  const cents = parseDollars(fields.get('amount'));
  const receivingAddress = resolveReceivingAddress(settings, currency, network, fields.get('receivingAddress'));
  if (!receivingAddress || !cents) {
    return { status: 400, error: 'Choose a currency, network and valid deposit amount.' };
  }
  if (cents < minDeposit) return { status: 400, error: 'Minimum deposit is $5.00.' };
  const option = fields.get('depositType') ?? 'standard';
  if (!['standard', 'bonus'].includes(option)) return { status: 400, error: 'Choose a deposit type.' };
  const bonusSelected = option === 'bonus';
  if (bonusSelected && cents < minimumBonusDeposit) return { status: 400, error: 'The minimum bonus deposit is $10.00.' };
  const transfer = transactionReference(network, fields.get('reference')?.trim() || '');
  if (!transfer) return { status: 400, error: 'Enter a valid transaction ID for the selected network.' };
  return { id: randomUUID(), ...transfer, currency, network, cents, receivingAddress, bonusSelected, date: now, status: 'pending' };
}

function fileClaim(wallet, claim) {
  const hold = accountHold(wallet);
  if (hold) return hold;
  const claims = wallet.depositClaims ??= [];
  const prior = claims.find(entry => entry.key === claim.key && entry.status !== 'rejected');
  if (prior) return prior.cents === claim.cents && prior.currency === claim.currency && Boolean(prior.bonusSelected) === Boolean(claim.bonusSelected)
    ? { claim: prior, replayed: true } : { status: 409, error: 'This transaction is already listed in your deposit history.' };
  if (claims.filter(entry => entry.status === 'pending').length >= 10) {
    return { status: 409, error: 'Wait for the cashier to review a pending deposit before submitting another.' };
  }
  if (claim.bonusSelected) {
    claim.bonus = quoteOffer(claim.cents, isVip(wallet));
    if (!claim.bonus) return { status: 400, error: 'The minimum bonus deposit is $10.00.' };
  }
  claims.unshift(claim);
  return { claim };
}

function decideClaim(wallet, fields, actor, now, alreadyApproved) {
  const id = fields.get('claim');
  const action = fields.get('operation');
  const decision = action === 'approve' ? 'approved' : 'rejected';
  const claim = wallet.depositClaims?.find(entry => entry.id === id);
  if (!claim) return { status: 404, error: 'This deposit claim could not be found.' };
  if (claim.status === decision) return { replayed: true };
  if (claim.status !== 'pending') return { status: 409, error: 'This deposit has already been decided.' };
  if (decision === 'approved') {
    if (claim.cents < minDeposit) return { status: 400, error: 'Minimum deposit is $5.00.' };
    const error = accountHold(wallet) || depositLimit(wallet, claim.cents, now);
    if (error) return error;
    if (alreadyApproved(claim.key)) return { status: 409, error: 'This transaction has already been credited.' };
    const balance = wallet.balanceCents + claim.cents + (claim.bonus?.cents ?? 0);
    if (!Number.isSafeInteger(balance)) return { status: 409, error: 'This deposit exceeds the wallet balance limit.' };
    wallet.balanceCents = balance;
    if (claim.bonus) {
      requireWagerTotal(wallet, 'depositBonus', BigInt(claim.bonus.requiredCents));
      wallet.accountActivity = [{ name: 'Deposit bonus credited', cents: claim.bonus.cents, date: now },
        ...(wallet.accountActivity || [])].slice(0, 20);
    } else {
      requireWager(wallet, 'deposit', claim.cents);
      if (!Object.hasOwn(claim, 'bonusSelected')) {
        const bonus = approveVipDeposit(wallet, claim.cents, now);
        if (bonus.error) return bonus;
      }
    }
    (wallet.deposits ??= []).unshift({
      id: claim.id, cents: claim.cents, currency: claim.currency, network: claim.network, date: now, manual: true, ...(claim.bonus ? { bonusCents: claim.bonus.cents } : {})
    });
  }
  claim.status = decision;
  claim.decidedAt = now;
  audit(wallet, { action: 'Deposit ' + decision, actor, date: now, cents: claim.cents, claimId: id });
  return {};
}

module.exports = { depositClaim, fileClaim, decideClaim };
