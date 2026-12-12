'use strict';
const { requireWager } = require('./wager-policy.cjs');

const { createHash, randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const { accountHold, accountRole, audit, parseDollars } = require('./account-controls.cjs');
const { affiliateRate } = require('./accounts.cjs');
const { minimumClaimTurnover, claimBalanceSummary } = require('./streamer-funding.cjs');
const { withdrawBalance } = require('./cart-engine.cjs');
const { hasSessionStake } = require('./house-games.cjs');

const day = 86_400_000;
const windows = { day: 1, week: 7, month: 30, quarter: 90 };
const keyPattern = /^td_lb_([a-f0-9]{12})\.([a-f0-9]{64})$/;
const digest = key => createHash('sha256').update(key).digest();
const fault = (error, status = 409) => ({ status, error });
const utcDay = date => Math.floor(date / day);
const profile = wallet => (wallet.streamer ??= {});
const bounded = (value, min, max) => /^\d+$/.test(value ?? '') && Number(value) >= min && Number(value) <= max ? Number(value) : null;

function streamerTerms(wallet) {
  const saved = wallet.streamer?.terms;
  return { dailyCents: 0, minimumMinutes: 0, withdrawPercent: 0, withdrawCapCents: 0,
    cashoutCapCents: 0, campaignCapCents: 0, platformShare: 50, commission: affiliateRate, ...saved,
    turnover: Math.max(minimumClaimTurnover, saved?.turnover || 0) };
}

function updateCommission(wallet, rate, stats) {
  wallet.referralCommission = { rate, staked: stats.staked, earned: stats.earned };
}

function saveStreamerTerms(wallet, fields, actor, now, stats) {
  if (accountRole(wallet) !== 'streamer') return fault('Assign the Streamer role first.');
  const current = streamerTerms(wallet);
  const terms = {
    turnover: fields.has('turnover') ? bounded(fields.get('turnover'), minimumClaimTurnover, 100) : current.turnover,
    dailyCents: parseDollars(fields.get('daily')),
    minimumMinutes: bounded(fields.get('minimumMinutes'), 0, 720),
    withdrawPercent: fields.has('withdrawPercent') ? bounded(fields.get('withdrawPercent'), 0, 100) : current.withdrawPercent,
    withdrawCapCents: fields.has('withdrawCap') ? parseDollars(fields.get('withdrawCap')) : current.withdrawCapCents,
    cashoutCapCents: fields.has('cashoutCap') ? parseDollars(fields.get('cashoutCap')) : current.cashoutCapCents,
    campaignCapCents: parseDollars(fields.get('campaignCap')),
    platformShare: bounded(fields.get('platformShare'), 0, 100),
    commission: bounded(fields.get('commission'), 0, 100)
  };
  if (Object.values(terms).some(value => value === null)) return fault('Enter valid streamer amounts, rates, and session minutes.', 400);
  const previous = streamerTerms(wallet);
  if (previous.commission !== terms.commission) updateCommission(wallet, terms.commission, stats);
  profile(wallet).terms = terms;
  audit(wallet, { action: 'Streamer terms updated', actor, date: now, summary: 'Claim amount, withdrawal rules, leaderboard limits and affiliate rate saved.' });
  return {};
}

function verifyKey(key, wallet) {
  const stored = wallet.streamer?.key;
  return Boolean(keyPattern.test(key) && stored && /^[a-f0-9]{64}$/.test(stored.hash) &&
    timingSafeEqual(digest(key), Buffer.from(stored.hash, 'hex')));
}

function setKey(wallet, accountId, now) {
  const key = 'td_lb_' + accountId.slice(0, 12) + '.' + randomBytes(32).toString('hex');
  profile(wallet).key = { hash: digest(key).toString('hex'), suffix: key.slice(-6), createdAt: now };
  return { key, suffix: key.slice(-6) };
}

function streamLink(raw) {
  if (!raw) return '';
  try {
    const link = new URL(raw);
    if (link.protocol === 'https:' && link.hostname && !link.username && !link.password && link.href.length <= 500) return link.href;
  } catch {}
  return null;
}

function endSession(streamer, fields, now) {
  if (!streamer.session) return fault('Start a session first.');
  const link = streamLink(fields.get('link')?.trim());
  if (link === null) return fault('Enter a valid HTTPS stream or recording link.', 400);
  const { id, startedAt, paymentCents } = streamer.session;
  (streamer.sessions ??= []).unshift({ id, startedAt, endedAt: now, link, paymentCents: paymentCents || 0 });
  delete streamer.session;
  return {};
}

function dailyClaimState(wallet, now) {
  const streamer = wallet.streamer || {};
  const terms = streamerTerms(wallet);
  const session = streamer.session;
  const hold = accountHold(wallet);
  if (hold) return { kind: 'blocked', ...hold };
  if (!terms.dailyCents) return { kind: 'disabled', error: 'Your admin has not set a daily claim amount.' };
  const unlockAt = session ? session.startedAt + terms.minimumMinutes * 60_000 : 0;
  const claimDay = utcDay(now);
  const paidDay = streamer.balanceClaimDay ?? streamer.daily?.day ?? (session?.paymentCents ? utcDay(session.startedAt) : null);
  if (paidDay === claimDay) {
    return { kind: 'claimed', at: Math.max(unlockAt, (paidDay + 1) * day),
      resume: !session && terms.minimumMinutes > 0,
      error: 'You already claimed today’s balance. Claims reset at 00:00 UTC.' };
  }
  if (terms.minimumMinutes && !session) return { kind: 'needs-session', error: 'Start a session to claim your balance.' };
  if (unlockAt > now) return { kind: 'waiting', at: unlockAt, error: 'Keep your session open until the minimum session time is reached.' };
  return { kind: 'ready' };
}

function claimDaily(wallet, streamer, terms, now) {
  const state = dailyClaimState(wallet, now);
  if (state.kind !== 'ready') return fault(state.error, state.status);
  const amount = terms.dailyCents;
  if (!Number.isSafeInteger(claimBalanceSummary(wallet).credit + amount)) return fault('The streamer balance is at its limit.');
  const { withdrawPercent, withdrawCapCents } = terms;
  const wagerLeftCents = withdrawPercent && withdrawCapCents ? amount * terms.turnover : 0;
  (streamer.balanceClaims ??= []).push({ id: randomUUID(), date: now, creditCents: amount,
    withdrawPercent, withdrawCapCents, withdrawnCents: 0, wagerLeftCents });
  streamer.balanceClaimDay = utcDay(now);
  streamer.useClaimBalance = true;
  (streamer.activity ??= []).unshift({ type: 'Streamer balance claimed', date: now, cents: amount });
  return { claimedCents: amount, ...claimBalanceSummary(wallet) };
}

function playPractice(streamer, fields, catalog, draw, now) {
  const session = streamer.session;
  if (!session?.boost) return fault('Activate your session play credit first.');
  const id = fields.get('requestId');
  if (!id || !/^[a-f0-9-]{36}$/i.test(id)) return fault('Refresh the practice form.', 400);
  const previous = session.opens?.[id];
  if (previous) return { ...previous, replayed: true };
  const pack = catalog.get(fields.get('pack'));
  if (!pack || !Number.isSafeInteger(pack.cents) || pack.cents <= 0 || pack.cents > session.playCents) {
    return fault('Choose a pack within your play credit balance.');
  }
  const drop = draw(pack);
  const playCents = session.playCents - pack.cents + drop.cents;
  if (!Number.isSafeInteger(playCents)) return fault('The practice balance is at its limit.');
  session.playCents = playCents;
  const result = { name: drop.name, image: drop.image, cents: drop.cents, pack: pack.name, date: now,
    ...(drop.fairness && { fairness: drop.fairness }) };
  (session.opens ??= {})[id] = result;
  session.lastDrop = result;
  return result;
}

function requestCashout(streamer, terms, now) {
  const session = streamer.session;
  if (!session?.boost || session.cashout || (streamer.cashouts || []).some(entry => entry.status === 'pending')) {
    return fault('This session cannot request a cashout right now.');
  }
  const cap = terms.cashoutCapCents > 0 ? terms.cashoutCapCents : Number.MAX_SAFE_INTEGER;
  const cents = Math.min(cap, session.playCents - session.boost);
  if (cents <= 0) return fault('There are no eligible play-credit profits to request.');
  const id = randomUUID();
  session.playCents -= cents;
  session.cashout = id;
  (streamer.cashouts ??= []).unshift({ id, session: session.id, cents, date: now, status: 'pending' });
  return {};
}

function proposeCampaign(streamer, terms, fields, now) {
  if (['pending', 'active'].includes(streamer.campaign?.status)) return fault('Finish reviewing or settling the current leaderboard first.');
  const duration = bounded(fields.get('duration'), 1, 30);
  const prizes = fields.getAll('prize').filter(value => value.trim()).map(value => parseDollars(value));
  const pool = prizes.reduce((sum, value) => sum + (value || 0), 0);
  if (!duration || !prizes.length || prizes.length > 10 || prizes.some(value => !value) ||
      prizes.some((value, index) => index && value > prizes[index - 1])) {
    return fault('Set 1–30 days and up to ten positive prizes from highest to lowest.', 400);
  }
  if (pool > terms.campaignCapCents) return fault('This prize pool exceeds your approved leaderboard limit.', 400);
  if (streamer.campaign?.status === 'settled') streamer.lastCampaign = streamer.campaign;
  streamer.campaign = { id: randomUUID(), status: 'pending', duration, prizes, pool,
    creatorShare: Math.floor(pool * (100 - terms.platformShare) / 100), submittedAt: now };
  return {};
}

// Only unapproved proposals can be edited. A revised proposal requires the
// creator's explicit consent before any share is debited or terms published.
function editCampaign(wallet, campaign, fields, actor, now) {
  if (accountRole(wallet) !== 'streamer' || accountHold(wallet)) return fault('An active streamer account is required.');
  if (campaign.status !== 'pending') return fault('Published or settled leaderboard terms cannot be edited here.');
  if (fields.get('revision') !== String(campaign.adminRevision || '')) return fault('This proposal changed. Refresh and review it again.');
  const terms = streamerTerms(wallet);
  const duration = bounded(fields.get('duration'), 1, 30);
  const prizes = fields.getAll('prize').filter(v => v.trim()).map(v => parseDollars(v));
  const pool = prizes.reduce((sum, n) => sum + (n || 0), 0);
  const reason = (fields.get('reason') || '').trim();
  if (!duration || !prizes.length || prizes.length > 10 || prizes.some((v,i) => !v || (i && v > prizes[i-1])) ||
      pool > terms.campaignCapCents || reason.length < 3 || reason.length > 160) return fault('Enter 1–30 days, up to 10 descending positive prizes within the approved cap, and a reason.', 400);
  const share = Math.floor(pool * (100 - terms.platformShare) / 100);
  if (duration === campaign.duration && JSON.stringify(prizes) === JSON.stringify(campaign.prizes) && share === campaign.creatorShare) return { replayed: true };
  const before = { duration: campaign.duration, prizes: campaign.prizes, pool: campaign.pool, creatorShare: campaign.creatorShare };
  Object.assign(campaign, { duration, prizes, pool, creatorShare: share, adminRevision: randomUUID(), revisionAccepted: null });
  audit(wallet, { action: 'Creator leaderboard proposal edited', actor, date: now, before, after: { duration, prizes, pool, creatorShare: share }, reason,
    summary: `Duration ${before.duration} → ${duration} days; pool $${(before.pool/100).toFixed(2)} → $${(pool/100).toFixed(2)}. Creator acceptance required. ${reason}` });
  return {};
}

function streamerAction(wallet, fields, { accountId, now, catalog, draw }) {
  if (accountRole(wallet) !== 'streamer') return fault('Streamer access is required.', 403);
  const hold = accountHold(wallet);
  if (hold) return hold;
  const streamer = profile(wallet);
  const terms = streamerTerms(wallet);
  switch (fields.get('action')) {
    case 'start':
      if (streamer.session) return { replayed: true };
      streamer.session = { id: randomUUID(), startedAt: now };
      if (streamer.practicePending && !streamer.balanceClaims?.length) {
        streamer.session.funding = { mode: 'practice', creditCents: streamer.practicePending };
        delete streamer.practicePending;
      }
      return {};
    case 'end':
      if (hasSessionStake(wallet, streamer.session?.id)) return fault('Finish the active house-game round before ending the session.');
      if (wallet.coinflip?.active?.funding?.sessionId === streamer.session?.id && wallet.coinflip?.active?.funding) {
        return fault('Finish your funded Coinflip round before ending the session.');
      }
      return endSession(streamer, fields, now);
    case 'funding': {
      const source = fields.get('source');
      if (!['cash', 'streamer'].includes(source)) return fault('Choose cash or streamer balance.', 400);
      if (streamer.balanceClaims?.length) streamer.useClaimBalance = source === 'streamer';
      else if (streamer.session?.funding) streamer.session.cashOnly = source === 'cash';
      else return fault('Claim your balance first.');
      return {};
    }
    case 'daily':
    case 'claim-balance': return claimDaily(wallet, streamer, terms, now);
    case 'withdraw-balance': return withdrawBalance(wallet, fields, now, 'streamer-balance');
    case 'play': return playPractice(streamer, fields, catalog, draw, now);
    case 'cashout': return requestCashout(streamer, terms, now);
    case 'propose': return proposeCampaign(streamer, terms, fields, now);
    case 'accept-campaign-edit': {
      const board = streamer.campaign;
      if (!board || board.status !== 'pending' || !board.adminRevision || board.id !== fields.get('record') || board.adminRevision !== fields.get('revision')) return fault('This proposal changed. Review the latest terms.');
      if (board.revisionAccepted === board.adminRevision) return { replayed: true };
      board.revisionAccepted = board.adminRevision;
      audit(wallet, { action: 'Creator accepted revised leaderboard', actor: accountId, date: now, summary: `Accepted ${board.duration} days, $${(board.pool/100).toFixed(2)} pool.` });
      return {};
    }
    case 'key': return setKey(wallet, accountId, now);
    case 'revoke': delete streamer.key; return {};
    default: return fault('Choose a valid streamer action.', 400);
  }
}

const creatorSlug = name => String(name).normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}_]+/gu, '-').replace(/^-|-$/g, '');

function creatorHandles(profiles) {
  const reserved = new Set(profiles.map(profile => creatorSlug(profile.name)));
  const taken = new Set();
  return [...profiles].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).map(profile => {
    const base = creatorSlug(profile.name) || 'creator';
    let handle = base;
    if (taken.has(handle)) {
      let suffix = 2;
      do { handle = base + '-' + suffix++; } while (taken.has(handle) || reserved.has(handle));
    }
    taken.add(handle);
    return { ...profile, handle };
  });
}

function publishedCampaign(wallet) {
  const { campaign, lastCampaign } = wallet.streamer || {};
  return [campaign, lastCampaign].find(board => board?.startsAt && ['active', 'settled'].includes(board.status)) ?? null;
}

const creatorBoardSize = 10;

function rankedReferrals(referrals, campaign, now) {
  const saved = campaign?.standings;
  if (saved && (campaign.standingsComplete || saved.length >= creatorBoardSize)) return saved;
  const useWindow = Boolean(campaign?.startsAt);
  const ranked = referrals.filter(member => member.raceEligible !== false).map(member => {
    const wagerCents = useWindow ? (member.events || []).reduce((sum, event) =>
      event.date >= campaign.startsAt && event.date < Math.min(campaign.endsAt, now + 1) ? sum + event.cents : sum, 0)
      : member.staked;
    return { id: member.id, username: member.name, wagerCents };
  }).filter(row => row.wagerCents > 0).sort((a, b) => b.wagerCents - a.wagerCents || a.id.localeCompare(b.id))
    .map((row, index) => ({ ...row, rank: index + 1, prizeCents: useWindow ? campaign.prizes[index] || 0 : 0 }));
  if (!saved) return ranked;
  const paidIds = new Set(saved.map(row => row.id));
  const remaining = ranked.filter(row => !paidIds.has(row.id)).slice(0, creatorBoardSize - saved.length);
  return saved.concat(remaining.map((row, index) => ({ ...row, rank: saved.length + index + 1, prizeCents: 0 })));
}

function approveCampaign(wallet, campaign, now) {
  if (campaign.adminRevision && campaign.revisionAccepted !== campaign.adminRevision) return fault('The creator must accept the revised proposal before approval.');
  const terms = streamerTerms(wallet);
  if (accountRole(wallet) !== 'streamer' || accountHold(wallet)) return fault('An active streamer account is required.');
  const creatorShare = Math.floor(campaign.pool * (100 - terms.platformShare) / 100);
  if (campaign.pool > terms.campaignCapCents || campaign.creatorShare !== creatorShare) {
    return fault('The leaderboard terms changed. Reject this request so the streamer can resubmit.');
  }
  if (wallet.balanceCents < creatorShare) return fault('The streamer has insufficient balance for their share.');
  wallet.balanceCents -= creatorShare;
  campaign.startsAt = now;
  campaign.endsAt = now + campaign.duration * day;
  campaign.status = 'active';
  return {};
}

function settleCampaign(wallet, campaign, refs, now, pay) {
  if (campaign.status === 'settled') return { replayed: true };
  if (campaign.status !== 'active' || now < campaign.endsAt) return fault('The leaderboard has not ended.');
  const ranked = rankedReferrals(refs, campaign, now);
  const rows = ranked.slice(0, campaign.prizes.length);
  const awarded = rows.reduce((sum, row) => sum + row.prizeCents, 0);
  const chargedShare = Math.floor(awarded * campaign.creatorShare / campaign.pool);
  const finalBalance = wallet.balanceCents + campaign.creatorShare - chargedShare;
  if (!Number.isSafeInteger(finalBalance)) return fault('The creator balance exceeds the wallet limit.');
  for (const row of rows) {
    const result = pay(row.id, campaign.id, row.prizeCents);
    if (result.error) return result;
  }
  wallet.balanceCents = finalBalance;
  campaign.standings = ranked.slice(0, creatorBoardSize);
  campaign.standingsComplete = true;
  campaign.status = 'settled';
  campaign.settledAt = now;
  return {};
}

function reviewStreamer(wallet, fields, { actor, now, refs, pay }) {
  const streamer = profile(wallet);
  const operation = fields.get('operation');
  if (operation === 'creator-cashout-pay' || operation === 'creator-cashout-reject') {
    const item = streamer.cashouts?.find(record => record.id === fields.get('record'));
    if (!item) return fault('Cashout not found.', 404);
    const status = operation === 'creator-cashout-pay' ? 'paid' : 'rejected';
    if (item.status === status) return { replayed: true };
    if (item.status !== 'pending') return fault('This cashout has already been reviewed.');
    if (status === 'paid') {
      const hold = accountHold(wallet);
      if (hold) return hold;
      if (!Number.isSafeInteger(wallet.balanceCents + item.cents)) return fault('The wallet balance is at its limit.');
      wallet.balanceCents += item.cents;
      requireWager(wallet, 'reward', item.cents);
      (streamer.activity ??= []).unshift({ type: 'Play-credit cashout', date: now, cents: item.cents });
    } else if (streamer.session?.id === item.session) streamer.session.playCents += item.cents;
    item.status = status;
    audit(wallet, { action: 'Streamer cashout ' + status, actor, date: now, summary: '$' + (item.cents / 100).toFixed(2) });
    return {};
  }
  const campaign = streamer.campaign;
  if (!campaign || campaign.id !== fields.get('record')) return fault('Leaderboard not found.', 404);
  if (operation === 'creator-campaign-edit') return editCampaign(wallet, campaign, fields, actor, now);
  if (operation === 'creator-campaign-approve' && campaign.adminRevision && fields.get('revision') !== campaign.adminRevision) return fault('This proposal changed. Refresh before approving.');
  if (operation === 'creator-campaign-settle') {
    const result = settleCampaign(wallet, campaign, refs, now, pay);
    if (result.error || result.replayed) return result;
  } else {
    const status = operation === 'creator-campaign-approve' ? 'active' : 'rejected';
    if (campaign.status === status) return { replayed: true };
    if (campaign.status !== 'pending') return fault('The leaderboard has already been reviewed.');
    if (status === 'active') {
      const approved = approveCampaign(wallet, campaign, now);
      if (approved.error) return approved;
    } else campaign.status = status;
  }
  audit(wallet, { action: 'Streamer leaderboard ' + campaign.status, actor, date: now, summary: '$' + (campaign.pool / 100).toFixed(2) + ' prize pool' });
  return {};
}

module.exports = { day, windows, streamerTerms, dailyClaimState, saveStreamerTerms, updateCommission, streamerAction, keyPattern, verifyKey, creatorSlug, creatorHandles, publishedCampaign, rankedReferrals, creatorBoardSize, reviewStreamer };