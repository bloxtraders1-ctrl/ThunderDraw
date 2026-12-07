'use strict';

const { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const attempts = new Map();

function encodeSecret(bytes) {
  const bits = [...bytes].map(byte => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g).map(group => alphabet[parseInt(group.padEnd(5, '0'), 2)]).join('');
}

function newSecret() {
  return encodeSecret(randomBytes(20));
}

function codeAt(secret, step) {
  const bits = [...secret].map(letter => alphabet.indexOf(letter).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = mac.at(-1) & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

function acceptCode(factor, code, now = Date.now()) {
  if (!/^\d{6}$/.test(code || '')) return false;
  const current = Math.floor(now / 30_000);
  const step = [current, current - 1, current + 1].find(value => value > (factor.lastStep ?? -1) &&
    timingSafeEqual(Buffer.from(code), Buffer.from(codeAt(factor.secret, value))));
  if (step === undefined) return false;
  factor.lastStep = step;
  return true;
}

const recoveryHash = value => createHash('sha256').update(value).digest('hex');
function recoveryCodes(factor) {
  const codes = Array.from({ length: 8 }, () => randomBytes(9).toString('hex'));
  factor.recovery = codes.map(recoveryHash);
  return codes;
}

function acceptSignIn(factor, code) {
  if (!factor) return false;
  if (acceptCode(factor, code)) return true;
  if (!/^[a-f0-9]{18}$/i.test(code || '')) return false;
  const hash = recoveryHash(code.toLowerCase());
  const index = (factor.recovery || []).indexOf(hash);
  if (index < 0) return false;
  factor.recovery.splice(index, 1);
  return true;
}

function passwordRecord(password) {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(password, salt, 32).toString('hex') };
}

function acceptPassword(record, password) {
  return typeof password === 'string' && password.length >= 12 && password.length <= 128 &&
    timingSafeEqual(scryptSync(password, record.salt, 32), Buffer.from(record.hash, 'hex'));
}

function limitAttempts(key, max = 5) {
  const now = Date.now();
  for (const [id, entry] of attempts) if (entry.end <= now) attempts.delete(id);
  const entry = attempts.get(key) || { count: 0, end: now + 5 * 60_000 };
  if (entry.count >= max) return true;
  entry.count += 1;
  attempts.set(key, entry);
  return false;
}

function withdrawalCheck(wallet, password, code) {
  const { transactionPassword, totp } = wallet.profileSecurity || {};
  if (!transactionPassword && !totp) return null;
  const key = 'withdraw:' + (totp?.secret || transactionPassword.salt);
  if (limitAttempts(key)) return { status: 429, error: 'Too many verification attempts. Try again in five minutes.' };
  if (transactionPassword && !acceptPassword(transactionPassword, password)) {
    return { status: 403, error: 'Enter your current transaction password.' };
  }
  if (totp && !acceptCode(totp, code)) return { status: 403, error: 'Enter a fresh authenticator code.' };
  attempts.delete(key);
  return null;
}

function withdrawalFields(wallet) {
  return `${wallet?.profileSecurity?.transactionPassword ? '<label>Transaction password<input name="transactionPassword" type="password" autocomplete="off" maxlength="128" required></label>' : ''}
    ${wallet?.profileSecurity?.totp ? '<label>Authenticator code<input name="otp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>' : ''}`;
}

module.exports = { newSecret, acceptCode, recoveryCodes, acceptSignIn, passwordRecord, acceptPassword,
  limitAttempts, withdrawalCheck, withdrawalFields };
