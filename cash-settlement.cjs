'use strict';
// Existing unsold drops are converted once, within the same wallet write as the next mutation.
function migrateInventory(wallet) {
  const items = wallet.prizes || [];
  if (!items.length) return wallet;
  const history = wallet.packHistory ??= [];
  const seen = new Set(history.map(item => item.id));
  const pending = items.filter(item => !seen.has(item.id));
  if (pending.some(item => !Number.isSafeInteger(item.cents) || item.cents < 0)) throw new Error('Invalid legacy drop value.');
  const balance = wallet.balanceCents + pending.reduce((sum, item) => sum + item.cents, 0);
  if (!Number.isSafeInteger(balance)) throw new Error('Legacy drop conversion exceeds wallet limit.');
  wallet.balanceCents = balance;
  history.unshift(...pending);
  wallet.prizes = [];
  return wallet;
}
function creditDrops(wallet, items) {
  const payout = items.reduce((sum, item) => sum + item.cents, 0);
  const balance = wallet.balanceCents + payout;
  if (!Number.isSafeInteger(payout) || payout < 0 || !Number.isSafeInteger(balance)) return {error: 'The payout exceeds the wallet balance limit.'};
  wallet.balanceCents = balance;
  (wallet.packHistory ??= []).unshift(...items);
  return {payout};
}
module.exports = { migrateInventory, creditDrops };
