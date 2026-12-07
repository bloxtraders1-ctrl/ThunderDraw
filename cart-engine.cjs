'use strict';

const { createHash } = require('node:crypto');
const { validPaymentNetwork } = require('./wallet-deposit.cjs');
const { validDestination, transactionReference } = require('./crypto-details.cjs');
const { allocateClaimFunds, adjustClaimFunds } = require('./streamer-funding.cjs');
const { accountHold, withdrawalLimit, parseDollars, audit } = require('./account-controls.cjs');
const { affiliateWithdrawalBalance } = require('./accounts.cjs');

const { minWithdrawal: minimumWithdrawalCents, withdrawalHold } = require('./wager-policy.cjs');
const { withdrawalCheck } = require('./profile-security.cjs');
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function cartItems(wallet) {
  return (wallet.prizes || []).filter(item => Number.isSafeInteger(item.cents) && item.cents >= 0);
}

function cartRequest(fields) {
  const id = fields.get('id');
  const action = fields.get('action');
  if (!uuid.test(id) || !['sell', 'withdraw'].includes(action)) return { error: 'Refresh the cart and try again.' };
  const itemIds = [...new Set(fields.getAll('items'))].sort();
  if (!itemIds.length || itemIds.some(item => !uuid.test(item))) {
    return { error: 'Select one or more items from your account.' };
  }
  const destination = action === 'withdraw' ? withdrawalDestination(fields) : { currency: '', network: '', address: '', destinationTag: '' };
  if (destination.error) return destination;
  const { currency, network, address, destinationTag } = destination;
  const parts = [action, itemIds, currency, network, address];
  if (destinationTag) parts.push(destinationTag);
  const signature = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return { id, action, itemIds, ...destination, signature, password: fields.get('transactionPassword'), otp: fields.get('otp') };
}

function withdrawalDestination(fields) {
  const option = fields.get('asset');
  const [currency, network] = option ? option.split('|') : [fields.get('currency'), fields.get('network')];
  const address = fields.get('address')?.trim();
  const tag = fields.get('tag')?.trim() || '';
  if (!validPaymentNetwork(currency, network)) return { error: 'Choose one of the available crypto networks.' };
  if (!validDestination(network, address)) {
    return { error: currency === 'XRP' ? 'Enter a valid classic XRP Ledger address and its destination tag, if required.'
      : 'Enter a valid destination address for the selected network.' };
  }
  if (tag && (currency !== 'XRP' || !/^\d{1,10}$/.test(tag) || Number(tag) > 4294967295)) {
    return { error: 'Enter a valid XRP destination tag.' };
  }
  return { currency, network, address, destinationTag: tag ? String(Number(tag)) : '' };
}

function withdrawBalance(wallet, fields, now, source) {
  const hold = accountHold(wallet);
  if (hold) return hold;
  const id = fields.get('id');
  const cents = parseDollars(fields.get('amount'));
  if (!uuid.test(id) || !cents) return { status: 400, error: 'Enter a positive withdrawal amount.' };
  const destination = withdrawalDestination(fields);
  if (destination.error) return { ...destination, status: 400 };
  const signature = createHash('sha256').update(JSON.stringify([source, cents, destination])).digest('hex');
  const history = wallet.cartTransactions || [];
  const prior = history.find(record => record.id === id);
  if (prior) return prior.signature === signature ? { replayed: true, cents: prior.cents }
    : { status: 409, error: 'This withdrawal request was already used.' };
  if (cents < minimumWithdrawalCents) return { status: 400, error: 'Minimum withdrawal is $15.00.' };
  const limit = withdrawalLimit(wallet, cents, now) || withdrawalHold(wallet);
  if (limit) return limit;
  const verification = withdrawalCheck(wallet, fields.get('transactionPassword'), fields.get('otp'));
  if (verification) return verification;
  const transaction = { ...destination, id, signature, action: 'withdraw', source, cents, date: now, status: 'pending' };
  if (source === 'affiliate-balance') {
    const available = affiliateWithdrawalBalance(wallet);
    if (cents > available) return { status: 409, error: 'That amount exceeds your withdrawable affiliate earnings.' };
    wallet.balanceCents -= cents;
    wallet.affiliateWithdrawableCents = available - cents;
  } else if (source === 'cash-balance') {
    if (cents > wallet.balanceCents) return { status: 409, error: 'That amount exceeds your wallet balance.' };
    wallet.balanceCents -= cents;
  } else {
    const parts = allocateClaimFunds(wallet, cents, true);
    if (!parts || !adjustClaimFunds(wallet, parts, -1, true)) {
      return { status: 409, error: 'That amount exceeds your withdrawable streamer balance.' };
    }
    transaction.parts = parts;
  }
  wallet.cartTransactions = [transaction, ...history];
  return { cents };
}

function settleCart(wallet, request) {
  const history = wallet.cartTransactions || [];
  const prior = history.find(transaction => transaction.id === request.id);
  if (prior) {
    if (prior.signature !== request.signature) return { error: 'This cart request was already used.' };
    return { replayed: true, transaction: prior, balanceCents: wallet.balanceCents, items: cartItems(wallet) };
  }
  const hold = accountHold(wallet);
  if (hold) return hold;
  const ids = new Set(request.itemIds);
  const items = cartItems(wallet).filter(item => ids.has(item.id));
  if (items.length !== ids.size) return { error: 'One or more items are no longer in your cart.' };
  const cents = items.reduce((sum, item) => sum + item.cents, 0);
  if (!Number.isSafeInteger(cents)) return { error: 'The selected value is too large.' };
  if (request.action === 'withdraw' && cents < minimumWithdrawalCents) {
    return { error: 'Select at least $15.00 in items to withdraw.', status: 400 };
  }
  const now = Date.now();
  const limit = request.action === 'withdraw' && (withdrawalLimit(wallet, cents, now) || withdrawalHold(wallet));
  if (limit) return limit;
  const verification = request.action === 'withdraw' && withdrawalCheck(wallet, request.password, request.otp);
  if (verification) return verification;
  const balance = wallet.balanceCents + (request.action === 'sell' ? cents : 0);
  if (!Number.isSafeInteger(balance)) return { error: 'The sale exceeds the play balance limit.' };
  const transaction = {
    id: request.id, action: request.action, signature: request.signature, cents, date: now,
    items: request.action === 'withdraw' ? items : items.map(({ id, name, pack, cents, date }) => ({ id, name, pack, cents, date })),
    ...(request.action === 'withdraw'
      ? { currency: request.currency, network: request.network, address: request.address, destinationTag: request.destinationTag, status: 'pending' }
      : {})
  };
  wallet.prizes = wallet.prizes.filter(item => !ids.has(item.id));
  wallet.balanceCents = balance;
  wallet.cartTransactions = [transaction, ...history];
  return { transaction, balanceCents: balance, items: cartItems(wallet) };
}

function decideWithdrawal(wallet, fields, actor, now, alreadySent) {
  const id = fields.get('withdrawal');
  const receipt = wallet.cartTransactions?.find(transaction => transaction.action === 'withdraw' && transaction.id === id);
  if (!receipt) return { status: 404, error: 'This withdrawal could not be found.' };
  const sent = fields.get('operation') === 'mark-sent';
  const status = sent ? 'sent' : 'rejected';
  const transfer = sent ? transactionReference(receipt.network, fields.get('payoutReference')?.trim() || '') : null;
  if (sent && !transfer) return { status: 400, error: 'Enter the payout transaction ID for this network.' };
  if (receipt.status === status && (!sent || receipt.payoutKey === transfer.key)) return { replayed: true };
  if (receipt.status !== 'pending' || !receipt.address) {
    return { status: 409, error: 'Only pending withdrawals with a full destination can be processed.' };
  }
  if (sent) {
    if (alreadySent(transfer.key)) return { status: 409, error: 'That payout transaction ID is already recorded.' };
    receipt.payoutKey = transfer.key;
    receipt.payoutReference = transfer.reference;
  } else if (receipt.source === 'streamer-balance') {
    if (!adjustClaimFunds(wallet, receipt.parts, 1, true)) return { status: 409, error: 'The streamer balance could not be restored.' };
  } else if (receipt.source === 'affiliate-balance') {
    const balance = wallet.balanceCents + receipt.cents;
    if (!Number.isSafeInteger(balance)) return { status: 409, error: 'The refund would exceed the wallet balance limit.' };
    wallet.affiliateWithdrawableCents = affiliateWithdrawalBalance(wallet) + receipt.cents;
    wallet.balanceCents = balance;
  } else if (receipt.source === 'cash-balance') {
    const balance = wallet.balanceCents + receipt.cents;
    if (!Number.isSafeInteger(balance)) return { status: 409, error: 'The refund would exceed the wallet balance limit.' };
    wallet.balanceCents = balance;
  } else {
    const balance = wallet.balanceCents + receipt.cents;
    if (!Number.isSafeInteger(balance)) return { status: 409, error: 'The refund would exceed the wallet balance limit.' };
    wallet.balanceCents = balance;
  }
  receipt.status = status;
  receipt.decidedAt = now;
  audit(wallet, { action: 'Withdrawal ' + status, actor, date: now, cents: receipt.cents, withdrawalId: id });
  return {};
}

module.exports = { minimumWithdrawalCents, cartItems, cartRequest, settleCart, withdrawBalance, decideWithdrawal };
