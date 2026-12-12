'use strict';
const { validPaymentNetwork, depositAddresses } = require('./wallet-deposit.cjs');
const { validDestination } = require('./crypto-details.cjs');
const keyFor = (currency, network) => 'deposit-address-review:' + currency + ':' + network;
function requests(ledger) {
  const result = {};
  for (const [currency, networks] of Object.entries(depositAddresses)) {
    for (const network of Object.keys(networks)) {
      const review = ledger.runtimeSetting(keyFor(currency, network));
      if (review) result[currency + ':' + network] = review;
    }
  }
  return result;
}
function record(ledger, fields, actor, active, now = Date.now()) {
  const currency = fields.get('currency');
  const network = fields.get('network');
  const address = fields.get('address')?.trim() || '';
  const reason = fields.get('reason')?.trim() || '';
  if (!validPaymentNetwork(currency, network)) return { error: 'Select a supported network.' };
  if (!address || address.length > 160 || !validDestination(network, address)) return { error: 'Enter a valid address for this network.' };
  if (reason.length < 3 || reason.length > 160) return { error: 'Enter a reason and verification reference (3–160 characters).' };
  const current = active[currency]?.[network] || '';
  if (fields.get('previous') !== current) return { status: 409, error: 'The current address has changed. Reload and review it.' };
  if (current === address) return { error: 'The proposed address is already configured.' };
  ledger.setRuntimeSetting(keyFor(currency, network), { currency, network, previous: current, address, actor, date: now, status: 'review-only' }, actor, reason);
  return { saved: true };
}
module.exports = { requests, record };
