'use strict';

const { createHmac, randomBytes } = require('node:crypto');
const { isIP } = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { chainKeys } = require('./wallet-deposit.cjs');

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const normalizeIp = value => (value || '').trim().toLowerCase().replace(/^::ffff:/, '');

function matchableIp(req, trustedProxy) {
  const peer = normalizeIp(req.socket.remoteAddress);
  const forwarded = req.headers['x-forwarded-for'];
  // Only a specifically trusted direct proxy may supply a single, overwritten client IP.
  const origin = trustedProxy && peer === normalizeIp(trustedProxy) && typeof forwarded === 'string'
    ? normalizeIp(forwarded) : peer;
  if (!isIP(origin) || origin.startsWith('127.') || origin === '::1') return null;
  if (isIP(origin) === 6) return new URL('http://[' + origin + ']').hostname.slice(1, -1);
  return origin;
}

function captureAddress(req, trustedProxy, directory, store, now) {
  const ip = matchableIp(req, trustedProxy);
  if (!ip) return;
  const file = path.join(directory, '.flag-key');
  try { fs.writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const token = createHmac('sha256', fs.readFileSync(file)).update(ip).digest('hex');
  const label = ip.includes(':') ? ip.split(':').slice(0, 2).join(':') + ':…' : ip.split('.').slice(0, 3).join('.') + '.*';
  store(wallet => {
    const other = (wallet.signInMatches || []).filter(entry => entry.token !== token && now - entry.date < retentionMs);
    wallet.signInMatches = [{ token, label, date: now }, ...other].slice(0, 12);
    return {};
  });
}

function reviewFlags(entries, now) {
  const groups = new Map();
  function add(type, key, label, account, date) {
    const groupKey = type + ':' + key;
    if (!groups.has(groupKey)) groups.set(groupKey, { type, label, accounts: new Map(), date });
    const group = groups.get(groupKey);
    group.accounts.set(account.id, account);
    group.date = Math.max(group.date, date);
  }
  for (const account of entries) {
    for (const receipt of account.wallet.cartTransactions || []) {
      if (receipt.action !== 'withdraw' || !receipt.address) continue;
      const chain = chainKeys[receipt.network];
      const evm = chain === 'Ethereum' || chain === 'BNB Smart Chain';
      const caseInsensitive = evm || /^(?:bc1|ltc1)/i.test(receipt.address);
      const address = caseInsensitive ? receipt.address.toLowerCase() : receipt.address;
      const scope = evm ? 'EVM' : chain || receipt.network;
      add('address', scope + ':' + address, scope + ' · ' + receipt.address, account, receipt.date);
    }
    for (const claim of account.wallet.depositClaims || []) {
      add('deposit', claim.key, claim.network + ' · ' + claim.reference, account, claim.date);
    }
    for (const record of account.wallet.signInMatches || []) {
      if (now - record.date < retentionMs) add('ip', record.token, record.label, account, record.date);
    }
  }
  return [...groups.values()].filter(group => group.accounts.size >= 2)
    .sort((a, b) => b.date - a.date)
    .map(group => ({ ...group, accounts: [...group.accounts.values()] }));
}

module.exports = { captureAddress, reviewFlags };
