'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { accountHold } = require('./account-controls.cjs');
const { affiliateWithdrawalBalance } = require('./accounts.cjs');
const { minTip, requireWager, withdrawalHold } = require('./wager-policy.cjs');

const journalPath = directory => path.join(directory, '.tip-journal');
const walletPath = (directory, id) => path.join(directory, id + '.json');
function writeAtomic(file, contents) {
  const temporary = file + '.tip-tmp';
  const descriptor = fs.openSync(temporary, 'w', 0o600);
  try {
    fs.writeFileSync(descriptor, JSON.stringify(contents));
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  fs.renameSync(temporary, file);
}

function recoverTip(directory) {
  const journal = journalPath(directory);
  if (!fs.existsSync(journal)) return;
  let wallets;
  try { wallets = JSON.parse(fs.readFileSync(journal, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  for (const { id, wallet } of wallets) {
    if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid tip journal account');
    writeAtomic(walletPath(directory, id), wallet);
  }
  fs.unlinkSync(journal);
}

function commitWallets(directory, wallets) {
  writeAtomic(journalPath(directory), wallets);
  recoverTip(directory);
}

function transferTip(directory, sender, recipient, from, to, requestId, cents, now) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId || '') || !Number.isSafeInteger(cents) || cents < minTip) {
    return { status: 400, error: 'Minimum tip is $1.00.' };
  }
  if (sender.id === recipient.id) return { status: 400, error: 'Choose another player.' };
  const prior = from.tipReceipts?.[requestId];
  if (prior) return prior.recipient === recipient.id && prior.cents === cents ? { replayed: true }
    : { status: 409, error: 'This tip request was already used.' };
  const hold = accountHold(from) || accountHold(to) || withdrawalHold(from);
  if (hold) return hold;
  if (from.balanceCents < cents) return { status: 409, error: 'Your wallet balance is too low.' };
  if (!Number.isSafeInteger(to.balanceCents + cents)) return { status: 409, error: 'This tip exceeds the recipient’s wallet limit.' };
  from.balanceCents -= cents;
  from.affiliateWithdrawableCents = affiliateWithdrawalBalance(from);
  to.balanceCents += cents;
  requireWager(to, 'tip', cents);
  (from.tipReceipts ??= {})[requestId] = { recipient: recipient.id, cents, date: now };
  const add = (wallet, name) => {
    wallet.accountActivity = [{ name, cents, date: now }, ...(wallet.accountActivity || [])].slice(0, 20);
  };
  add(from, 'Tip to ' + recipient.name);
  add(to, 'Tip from ' + sender.name);
  commitWallets(directory, [{ id: sender.id, wallet: from }, { id: recipient.id, wallet: to }]);
  return {};
}

module.exports = { recoverTip, transferTip, commitWallets };
