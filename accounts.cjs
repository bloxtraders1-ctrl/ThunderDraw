'use strict';

const fs = require('node:fs');
const { termsVersion } = require('./terms-version.cjs');
const path = require('node:path');
const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const scryptOptions = { N: 2 ** 16, r: 8, p: 2, maxmem: 96 * 1024 * 1024 };
const avatars = ['ice', 'slate', 'violet', 'teal', 'amber'];
const affiliateRate = 3;
const minimumAffiliateClaimCents = 1000;
const affiliateWithdrawalBalance = wallet => Math.max(0, Math.min(wallet.balanceCents, wallet.affiliateWithdrawableCents || 0));
const referralPattern = /^[A-Z0-9][A-Z0-9_-]{2,19}$/;
function normalizeReferral(value) {
  const code = String(value || '').trim().toUpperCase();
  return referralPattern.test(code) ? code : '';
}
const findCode = (profiles, code) => code && profiles.find(profile =>
  profile.code === code || profile.referralAliases?.includes(code));
const normalizeName = value => String(value || '').trim().replace(/\s+/gu, ' ');
const validName = name => name.length >= 2 && name.length <= 32 && !/[\p{C}<>]/u.test(name);
const normalizeEmail = value => String(value || '').trim().toLowerCase();
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

class AccountError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function signupConsent(fields) {
  if (fields.getAll('acceptTerms').length !== 1 || fields.get('acceptTerms') !== '1' ||
      fields.getAll('termsVersion').length !== 1 || fields.get('termsVersion') !== termsVersion) {
    throw new AccountError('terms', 'Confirm that you are at least 18, meet the applicable minimum age and accept the current Terms & Conditions.');
  }
  return { termsVersion, acceptedAt: Date.now(), ageSelfAttested: true };
}

function createAccounts(directory) {
  const store = path.join(directory, 'profiles.json');
  const lock = store + '.lock';
  const dummySalt = randomBytes(16).toString('hex');
  const attemptWindow = 60_000;
  let attempts = 0;
  let windowStarted = 0;
  let runningChecks = 0;

  function read() {
    try { return JSON.parse(fs.readFileSync(store, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  function change(operation) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    let descriptor;
    try { descriptor = fs.openSync(lock, 'wx', 0o600); }
    catch (error) {
      if (error.code === 'EEXIST') throw new AccountError('busy', 'The account is busy. Try again.', 409);
      throw error;
    }
    try {
      const profiles = read();
      const result = operation(profiles);
      const pending = store + '.tmp';
      fs.writeFileSync(pending, JSON.stringify(profiles), { mode: 0o600 });
      fs.renameSync(pending, store);
      return result;
    } finally {
      fs.closeSync(descriptor);
      fs.unlinkSync(lock);
    }
  }

  async function passwordKey(password, salt) {
    if (Date.now() - windowStarted >= attemptWindow) {
      windowStarted = Date.now();
      attempts = 0;
    }
    if (attempts >= 12 || runningChecks >= 2) {
      throw new AccountError('rate', 'Too many attempts. Wait a minute and try again.', 429);
    }
    attempts += 1;
    runningChecks += 1;
    try { return await deriveKey(password, salt, 64, scryptOptions); }
    finally { runningChecks -= 1; }
  }

  function newProfile(profiles, identity, referral) {
    let code;
    do { code = randomBytes(4).toString('hex').toUpperCase(); }
    while (findCode(profiles, code));
    const inviter = findCode(profiles, referral);
    const referrer = inviter && inviter.id !== identity.id && (!identity.email || identity.email !== inviter.email)
      ? inviter.id : '';
    const profile = {
      ...identity, avatar: avatars[0], code, referredBy: referrer,
      createdAt: Date.now(), ...(referrer ? { referredAt: Date.now() } : {})
    };
    profiles.push(profile);
    return profile;
  }

  async function signUp(fields) {
    const consent = signupConsent(fields);
    const name = normalizeName(fields.get('name'));
    const email = normalizeEmail(fields.get('email'));
    const password = fields.get('password') || '';
    if (!validName(name)) throw new AccountError('name', 'Use 2–32 characters for your display name.');
    if (!validEmail(email)) throw new AccountError('email', 'Enter a valid email address.');
    if (password.length < 15 || password.length > 128) {
      throw new AccountError('password', 'Choose a password with 15–128 characters.');
    }
    const salt = randomBytes(16).toString('hex');
    const hash = (await passwordKey(password, salt)).toString('hex');
    return change(profiles => {
      if (profiles.some(profile => profile.email === email)) {
        throw new AccountError('duplicate', 'An account already uses this email. Try signing in.', 409);
      }
      const referral = normalizeReferral(fields.get('ref'));
      if (fields.get('ref')?.trim() && !findCode(profiles, referral)) {
        throw new AccountError('referral', 'Enter a valid invite code or leave it blank.');
      }
      return newProfile(profiles, {
        id: randomBytes(32).toString('hex'), name, email, provider: 'email', salt, hash,
        consent
      }, referral);
    });
  }

  async function signIn(fields) {
    const email = normalizeEmail(fields.get('email'));
    const password = fields.get('password') || '';
    const invalid = new AccountError('credentials', 'The email or password is incorrect.', 401);
    if (!validEmail(email) || !password || password.length > 128) throw invalid;
    const profile = read().find(entry => entry.provider === 'email' && entry.email === email);
    const candidate = await passwordKey(password, profile?.salt || dummySalt);
    if (!profile || !timingSafeEqual(candidate, Buffer.from(profile.hash, 'hex'))) throw invalid;
    return profile;
  }

  function google(identity, referral, consent) {
    return change(profiles => {
      const existing = profiles.find(profile => profile.id === identity.id);
      if (existing?.provider === 'google') return existing;
      const email = normalizeEmail(identity.email);
      if (!validEmail(email)) throw new AccountError('googleEmail', 'Choose a Google account with a verified email address.');
      if (existing || profiles.some(profile => profile.email === email)) {
        throw new AccountError('duplicate', 'This email already has an account. Use your original sign-in method.', 409);
      }
      if (consent?.termsVersion !== termsVersion || consent.ageSelfAttested !== true || !Number.isSafeInteger(consent.acceptedAt)) {
        throw new AccountError('terms', 'Accept the current Terms & Conditions before creating an account.');
      }
      const name = normalizeName(identity.name).slice(0, 32);
      const walletAlreadyExists = fs.existsSync(path.join(directory, identity.id + '.json'));
      return newProfile(profiles, {
        id: identity.id, name: validName(name) ? name : 'ThunderDraw player',
        email, provider: 'google', consent
      }, walletAlreadyExists ? '' : referral);
    });
  }

  function update(id, fields) {
    const name = normalizeName(fields.get('name'));
    const avatar = fields.get('avatar');
    if (!validName(name) || !avatars.includes(avatar)) {
      throw new AccountError('profile', 'Choose a valid avatar and a display name with 2–32 characters.');
    }
    return change(profiles => {
      const profile = profiles.find(entry => entry.id === id);
      if (!profile) throw new AccountError('session', 'Sign in again to update your profile.', 401);
      profile.name = name;
      profile.avatar = avatar;
      if (fields.has('privacyPresent')) profile.privateProfile = fields.get('privateProfile') === '1';
      return profile;
    });
  }

  function get(id) {
    return read().find(profile => profile.id === id);
  }

  function bindInvite(id, input) {
    const code = normalizeReferral(input);
    return change(profiles => {
      const current = profiles.find(profile => profile.id === id);
      const inviter = findCode(profiles, code);
      if (!current || !inviter || inviter.id === id || (current.email && inviter.email === current.email)) {
        throw new AccountError('referral', 'Enter an invite code from another player.');
      }
      if (current.referredBy) throw new AccountError('alreadyBound', 'This account already has an invite code.', 409);
      const chain = new Set([id]);
      for (let profile = inviter; profile; profile = profiles.find(entry => entry.id === profile.referredBy)) {
        if (chain.has(profile.id)) throw new AccountError('referral', 'This invite code cannot be bound.');
        chain.add(profile.id);
      }
      current.referredBy = inviter.id;
      current.referredAt = Date.now();
      return current;
    });
  }

  function referrals(id) {
    return read().filter(profile => profile.referredBy === id)
      .map(({ id, name, createdAt, referredAt }) => ({ id, name, createdAt, referredAt }));
  }

  function invite(value) {
    const code = normalizeReferral(value);
    return findCode(read(), code)?.code || '';
  }

  function updateInvite(id, input) {
    const code = normalizeReferral(input);
    if (!code) throw new AccountError('invalidCode', 'Use 3–20 letters, numbers, hyphens or underscores. Start with a letter or number.');
    return change(profiles => {
      const profile = profiles.find(entry => entry.id === id);
      if (!profile) throw new AccountError('profile', 'Sign in again to edit your invite code.', 401);
      const owner = findCode(profiles, code);
      if (owner && owner.id !== id) throw new AccountError('codeInUse', 'That invite code is taken.', 409);
      if (profile.code !== code) {
        profile.referralAliases = [...new Set([...(profile.referralAliases || []), profile.code])].filter(alias => alias !== code);
        profile.code = code;
      }
      return profile.code;
    });
  }

  function list() {
    return read().map(({ id, name, provider, createdAt, privateProfile }) => ({ id, name, provider, createdAt, privateProfile }));
  }

  return { signUp, signIn, google, update, get, referrals, invite, bindInvite, updateInvite, list };
}

module.exports = { signupConsent, createAccounts, AccountError, avatars, affiliateRate, minimumAffiliateClaimCents, affiliateWithdrawalBalance };
