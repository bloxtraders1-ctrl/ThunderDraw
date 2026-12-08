'use strict';

const { createHash } = require('node:crypto');
const { chainKeys } = require('./wallet-deposit.cjs');

const base58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const xrpBase58 = 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';
const bech32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const sha256 = value => createHash('sha256').update(value).digest();

function decodeBase58(address, alphabet) {
  let value = 0n;
  for (const character of address) {
    const digit = alphabet.indexOf(character);
    if (digit < 0) return null;
    value = value * 58n + BigInt(digit);
  }
  const hex = value === 0n ? '' : value.toString(16);
  let leading = 0;
  while (address[leading] === alphabet[0]) leading++;
  return Buffer.concat([Buffer.alloc(leading), Buffer.from(hex.padStart(hex.length + (hex.length % 2), '0'), 'hex')]);
}

function base58Check(address, versions, alphabet = base58) {
  const decoded = decodeBase58(address, alphabet);
  if (!decoded || decoded.length !== 25 || !versions.includes(decoded[0])) return false;
  return sha256(sha256(decoded.subarray(0, 21))).subarray(0, 4).equals(decoded.subarray(21));
}

function witnessAddress(address, prefix) {
  const lower = address.toLowerCase();
  if (!(address === lower || address === address.toUpperCase()) || !lower.startsWith(prefix + '1') || address.length > 90) return false;
  const values = Array.from(lower.slice(prefix.length + 1), character => bech32.indexOf(character));
  if (values.length < 11 || values.some(value => value < 0)) return false;
  const version = values[0];
  const payloadCount = values.length - 7;
  const length = Math.floor(payloadCount * 5 / 8);
  const padding = payloadCount * 5 % 8;
  if (version > 16 || length < 2 || length > 40 || padding >= 5 ||
      (values.at(-7) & ((1 << padding) - 1)) !== 0 ||
      (version === 0 && length !== 20 && length !== 32)) return false;
  const codes = Array.from(prefix, character => character.charCodeAt(0));
  let check = 1;
  for (const value of [...codes.map(code => code >> 5), 0, ...codes.map(code => code & 31), ...values]) {
    const top = check >> 25;
    check = ((check & 0x1ffffff) << 5) ^ value;
    generators.forEach((generator, bit) => { if ((top >> bit) & 1) check ^= generator; });
  }
  return check === (version === 0 ? 1 : 0x2bc830a3);
}

function validDestination(network, address) {
  const chain = chainKeys[network];
  if (!address || address.length > 90) return false;
  switch (chain) {
    case 'Ethereum':
    case 'BNB Smart Chain':
      return /^0x[a-f\d]{40}$/i.test(address) && !/^0x0{40}$/i.test(address);
    case 'Solana':
      return address.length <= 44 && decodeBase58(address, base58)?.length === 32;
    case 'TRON':
      return base58Check(address, [65]);
    case 'XRP Ledger':
      return base58Check(address, [0], xrpBase58);
    case 'Bitcoin':
      return witnessAddress(address, 'bc') || base58Check(address, [0, 5]);
    case 'Litecoin':
      return witnessAddress(address, 'ltc') || base58Check(address, [48, 50, 5]);
    case 'Dogecoin':
      return base58Check(address, [30, 22]);
    default:
      return false;
  }
}

function transactionReference(network, input) {
  const chain = chainKeys[network];
  const entered = input?.trim() || '';
  if (!chain || entered.length > 88) return null;
  if (chain === 'Solana') {
    return entered.length >= 64 && decodeBase58(entered, base58)?.length === 64
      ? { reference: entered, key: chain + ':' + entered } : null;
  }
  const raw = entered.replace(/^0x/i, '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(raw)) return null;
  const reference = ['Ethereum', 'BNB Smart Chain'].includes(chain) ? '0x' + raw : raw;
  return { reference, key: chain + ':' + raw };
}

function tronHexAddress(address) {
  return base58Check(address, [65]) ? decodeBase58(address, base58).subarray(1, 21).toString('hex') : '';
}

module.exports = { validDestination, transactionReference, tronHexAddress };
