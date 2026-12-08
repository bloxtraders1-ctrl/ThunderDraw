'use strict';

const { depositAddresses } = require('./wallet-deposit.cjs');
const { validDestination } = require('./crypto-details.cjs');

const supportedNetwork = (currency, network) =>
  Boolean(depositAddresses[currency] && Object.hasOwn(depositAddresses[currency], network));

function activeDepositAddresses(settings) {
  const overrides = settings?.overrides || {};
  const result = {};
  for (const [currency, networks] of Object.entries(depositAddresses)) {
    result[currency] = {};
    for (const [network, baseAddress] of Object.entries(networks || {})) {
      const key = currency + ':' + network;
      const address = Object.hasOwn(overrides, key) ? overrides[key] : baseAddress;
      if (typeof address === 'string' && validDestination(network, address)) result[currency][network] = address;
    }
  }
  return result;
}

function receivingAddress(settings, currency, network, entered) {
  if (!supportedNetwork(currency, network)) return '';
  const current = activeDepositAddresses(settings)[currency]?.[network];
  if (!current) return '';
  if (!entered || entered === current) return current;
  if (typeof entered !== 'string' || !validDestination(network, entered)) return '';
  return (settings?.addressChanges || []).some(change =>
    change.currency === currency && change.network === network && change.previous === entered) ? entered : '';
}

function saveDepositAddress(settings, fields, actor, now) {
  const currency = fields.get('currency');
  const network = fields.get('network');
  const address = fields.get('address')?.trim() || '';
  if (!supportedNetwork(currency, network)) return { status: 400, error: 'Select a supported deposit currency and network.' };
  if (address && !validDestination(network, address)) return { status: 400, error: 'Enter a valid deposit address for that network.' };
  const previous = activeDepositAddresses(settings)[currency]?.[network] || '';
  if (fields.get('previous') !== previous && fields.has('previous')) {
    return { status: 409, error: 'This address changed after the page loaded. Review the current address and try again.' };
  }
  if (previous === address) return { replayed: true };
  (settings.overrides ??= {})[currency + ':' + network] = address;
  (settings.addressChanges ??= []).unshift({ actor, date: now, currency, network, previous, address });
  return {};
}

module.exports = { activeDepositAddresses, receivingAddress, saveDepositAddress };
