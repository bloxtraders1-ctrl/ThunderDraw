'use strict';

const { createHash, createPublicKey, randomBytes, verify } = require('node:crypto');

const { AccountError, signupConsent } = require('./accounts.cjs');

const flowLifetime = 600;
const sessionLifetime = 12 * 3600;
const randomToken = () => randomBytes(32).toString('base64url');
const digest = (value, encoding) => createHash('sha256').update(value).digest(encoding);

function getCookie(req, name) {
  return req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + name + '=([\\w-]{43})(?=;|$)'))?.[1];
}

function redirect(res, destination) {
  res.writeHead(303, {
    Location: destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'
  });
  res.end();
}

function returnPath(local, value) {
  if (!/^\/(?:en(?:[/?#]|$)|creator-leaderboard\/)/.test(value || '') || value.length > 2048) return '';
  const url = new URL(value, local);
  if (url.origin !== local || !/^\/(?:en(?:\/|$)|creator-leaderboard\/)/.test(url.pathname)) return '';
  return url.pathname + url.search + url.hash;
}

function authError(res, local, next, mode, status) {
  if (!next) return redirect(res, (mode === 'signup' ? '/en/join' : '/en/account') + '?status=' + status);
  const url = new URL(next, local);
  url.searchParams.set('auth', mode);
  url.searchParams.set('status', status);
  return redirect(res, url.pathname + url.search + url.hash);
}

function remember(entries, token, value, lifetime) {
  const now = Date.now();
  for (const [key, entry] of entries) if (entry.expires <= now) entries.delete(key);
  if (entries.size >= 256) entries.delete(entries.keys().next().value);
  entries.set(token, { ...value, expires: now + lifetime * 1000 });
}

async function googleJSON(url, init) {
  const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Google request failed');
  return response.json();
}

async function identity(idToken, clientId, nonce) {
  if (typeof idToken !== 'string' || idToken.length > 8192) throw new Error('Missing Google ID token');
  const parts = idToken.split('.');
  if (parts.length !== 3 || parts.some(part => !/^[A-Za-z0-9_-]+$/.test(part))) throw new Error('Invalid Google ID token');
  const [header, payload, signature] = parts;
  const decoded = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  const { alg, kid } = decoded(header);
  if (alg !== 'RS256' || typeof kid !== 'string') throw new Error('Unsupported Google signing key');
  const { keys } = await googleJSON('https://www.googleapis.com/oauth2/v3/certs');
  const jwk = keys.find(key => key.kid === kid && key.kty === 'RSA' && key.alg === 'RS256' && key.use === 'sig');
  if (!jwk || !verify('RSA-SHA256', Buffer.from(header + '.' + payload), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature, 'base64url'))) {
    throw new Error('Invalid Google signature');
  }
  const claims = decoded(payload);
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) ||
      claims.aud !== clientId || claims.nonce !== nonce ||
      !Number.isSafeInteger(claims.exp) || claims.exp <= Date.now() / 1000 ||
      typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) {
    throw new Error('Invalid Google claims');
  }
  return {
    id: digest(claims.iss.replace('https://', '') + ':' + claims.sub, 'hex'),
    name: typeof claims.name === 'string' ? claims.name.slice(0, 120) : '',
    email: claims.email_verified === true && typeof claims.email === 'string' ? claims.email.slice(0, 254) : ''
  };
}

function createGoogleAuth(profiles, onSignIn = () => {}, needsFactor = () => false, { secureCookies = false, clientId = '', clientSecret = '' } = {}) {
  const cookieName = name => secureCookies ? '__Host-' + name : name;
  const flowCookie = cookieName('td_google_flow');
  const sessionCookie = cookieName('td_session');
  const factorCookie = cookieName('td_factor');
  function setCookie(res, name, value, maxAge) {
    const secure = secureCookies ? '; Secure' : '';
    res.appendHeader('Set-Cookie', `${name}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${secure}`);
  }
  const configured = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId) && Boolean(clientSecret);
  const flows = new Map();
  const sessions = new Map();
  const challenges = new Map();

  // 🛑 FIXED CALLBACK FUNCTION HERE
  const callback = local => {
    const publicOrigin = process.env.THUNDERDRAW_PUBLIC_ORIGIN;
    if (publicOrigin) return publicOrigin.replace(/\/$/, '') + '/auth/google/callback';
    
    const renderUrl = process.env.RENDER_EXTERNAL_URL;
    if (renderUrl) return renderUrl.replace(/\/$/, '') + '/auth/google/callback';
    
    return local.replace('0.0.0.0', 'localhost') + '/auth/google/callback';
  };
  // 🛑 END OF FIX

  function session(req) {
    const token = getCookie(req, sessionCookie);
    const entry = sessions.get(token);
    if (!entry) return null;
    if (entry.expires > Date.now()) return profiles.get(entry.id);
    sessions.delete(token);
    return null;
  }

  function establish(req, res, account, verifiedFactor = false) {
    sessions.delete(getCookie(req, sessionCookie));
    const token = randomToken();
    remember(sessions, token, { id: account.id, signedAt: Date.now(), verifiedFactor }, sessionLifetime);
    setCookie(res, sessionCookie, token, sessionLifetime);
    onSignIn(req, account);
  }

  function signIn(req, res, account, next = '/en/account') {
    challenges.delete(getCookie(req, factorCookie));
    if (needsFactor(account.id)) {
      sessions.delete(getCookie(req, sessionCookie));
      setCookie(res, sessionCookie, '', 0);
      const token = randomToken();
      remember(challenges, token, { id: account.id, next, attempts: 0 }, 300);
      setCookie(res, factorCookie, token, 300);
      return '/en/account/verify';
    }
    if (getCookie(req, factorCookie)) setCookie(res, factorCookie, '', 0);
    establish(req, res, account);
    return next;
  }

  function challenge(req) {
    const entry = challenges.get(getCookie(req, factorCookie));
    return entry?.expires > Date.now() && entry.attempts < 5 ? entry : null;
  }

  function finishFactor(req, res, validate) {
    const pending = challenge(req);
    const account = pending && profiles.get(pending.id);
    if (!account) return '/en/account?status=factorExpired';
    pending.attempts += 1;
    if (!validate(account.id)) return '/en/account/verify?status=invalid';
    challenges.delete(getCookie(req, factorCookie));
    setCookie(res, factorCookie, '', 0);
    establish(req, res, account, true);
    return pending.next;
  }

  function factorVerified(req, id) {
    const entry = sessions.get(getCookie(req, sessionCookie));
    return Boolean(entry && entry.id === id && entry.expires > Date.now() && entry.verifiedFactor && needsFactor(id));
  }

  const recent = req => Date.now() - (sessions.get(getCookie(req, sessionCookie))?.signedAt || 0) < 15 * 60_000;
  function revokeOtherSessions(req, id) {
    for (const [token, entry] of sessions) {
      if (entry.id === id && token !== getCookie(req, sessionCookie)) sessions.delete(token);
    }
    for (const [token, entry] of challenges) if (entry.id === id) challenges.delete(token);
  }

  function start(req, res, local, query, signup = false) {
    const referral = query.get('ref');
    const mode = signup ? 'signup' : 'signin';
    const next = returnPath(local, query.get('returnTo'));
    if (!configured) return authError(res, local, next, mode, 'setup');
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      res.end(JSON.stringify(data));
    };
    const invite = signup && profiles.invite(referral);
    let consent;
    if (signup) {
      if (referral?.trim() && !invite) return json(400, { message: 'Enter a valid invite code or leave it blank.' });
      try { consent = signupConsent(query); }
      catch (error) {
        if (!(error instanceof AccountError)) throw error;
        return json(error.status, { message: error.message });
      }
    }
    const token = randomToken();
    const flow = { state: randomToken(), nonce: randomToken(), verifier: randomToken(), referral: invite, next, mode, consent };
    flows.delete(getCookie(req, flowCookie));
    remember(flows, token, flow, flowLifetime);
    setCookie(res, flowCookie, token, flowLifetime);
    const destination = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    destination.search = new URLSearchParams({
      client_id: clientId, redirect_uri: callback(local), response_type: 'code', scope: 'openid email profile',
      state: flow.state, nonce: flow.nonce, code_challenge: digest(flow.verifier, 'base64url'),
      code_challenge_method: 'S256', prompt: 'select_account'
    });
    return signup ? json(200, { location: destination.href }) : redirect(res, destination.href);
  }

  async function finish(req, res, local, query) {
    const token = getCookie(req, flowCookie);
    const flow = flows.get(token);
    if (!flow || flow.expires <= Date.now() || query.get('state') !== flow.state) {
      return redirect(res, '/en/account?status=expired');
    }
    flows.delete(token);
    setCookie(res, flowCookie, '', 0);
    if (query.get('error')) return authError(res, local, flow.next, flow.mode, 'cancelled');
    const code = query.get('code');
    if (!code || code.length > 4096) return authError(res, local, flow.next, flow.mode, 'failed');
    try {
      const tokens = await googleJSON('https://oauth2.googleapis.com/token', {
        method: 'POST', body: new URLSearchParams({
          code, client_id: clientId, client_secret: clientSecret, redirect_uri: callback(local),
          grant_type: 'authorization_code', code_verifier: flow.verifier
        })
      });
      const verified = await identity(tokens.id_token, clientId, flow.nonce);
      const existing = profiles.get(verified.id);
      const account = existing?.provider === 'google' ? existing
        : flow.mode === 'signup' ? profiles.google(verified, flow.referral, flow.consent) : null;
      if (account?.provider !== 'google') return authError(res, local, flow.next, flow.mode, 'googleAccountRequired');
      return redirect(res, signIn(req, res, account, flow.next || '/en/account'));
    } catch (error) {
      const status = error instanceof AccountError && ['googleEmail', 'duplicate', 'terms'].includes(error.code) ? error.code : 'failed';
      return authError(res, local, flow.next, flow.mode, status);
    }
  }

  function signOut(req, res) {
    sessions.delete(getCookie(req, sessionCookie));
    flows.delete(getCookie(req, flowCookie));
    setCookie(res, sessionCookie, '', 0);
    setCookie(res, flowCookie, '', 0);
    challenges.delete(getCookie(req, factorCookie));
    setCookie(res, factorCookie, '', 0);
    return redirect(res, '/en/account');
  }

  return { configured, callback, session, start, finish, signIn, signOut, challenge, finishFactor, factorVerified, recent, revokeOtherSessions, sessionKey: req => getCookie(req, sessionCookie) };
}

module.exports = { createGoogleAuth };