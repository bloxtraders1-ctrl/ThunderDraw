'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createHash, randomInt, randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');

const onRender = process.env.RENDER === 'true';
const originSetting = process.env.THUNDERDRAW_PUBLIC_ORIGIN || (onRender ? process.env.RENDER_EXTERNAL_URL : '');
const publicOrigin = originSetting ? URL.parse(originSetting) : null;
if ((onRender || originSetting) && (!publicOrigin || publicOrigin.protocol !== 'https:' ||
    publicOrigin.username || publicOrigin.password || publicOrigin.pathname !== '/' ||
    publicOrigin.search || publicOrigin.hash)) {
  throw new Error('Set THUNDERDRAW_PUBLIC_ORIGIN to the HTTPS service origin.');
}
const renderOrigin = onRender && URL.parse(process.env.RENDER_EXTERNAL_URL || '');
const runtimePath = process.env.THUNDERDRAW_DATA_DIR;
if (runtimePath && (!path.isAbsolute(runtimePath) || !fs.statSync(runtimePath).isDirectory())) {
  throw new Error('THUNDERDRAW_DATA_DIR must be an existing absolute directory.');
}
// Keep virtual credits separate from customer funds until there is a verified cash ledger.
const paymentsEnabled = false;
const hostedDemoOnly = Boolean(publicOrigin);
const cashPlayMessage = 'Cash play is unavailable. Use Demo to play.';
const manualCashEnabled = process.env.THUNDERDRAW_CASHIER_ENABLED === '1';
const cashTreasuryId = (process.env.THUNDERDRAW_CASH_TREASURY_ID || '').trim().toLowerCase();
const cashPlayFlag = process.env.THUNDERDRAW_CASH_PLAY_ENABLED;
const cashPlayRequested = cashPlayFlag === undefined ? Boolean(cashTreasuryId) : cashPlayFlag === '1';


const capture = path.join(__dirname, 'browser');
const records = JSON.parse(fs.readFileSync(path.join(capture, 'index.json'), 'utf8'));
const packData = require('./packs.json').packs;
const catalog = require('./catalog.json');
const displayById = new Map(catalog.map(pack => [String(pack.id), pack]));
const upgradeMinCents = 100;
const upgradeMaxCents = 10_000_000;
const upgradeMaxChance = 80;
const originalsOdds = require('./product/originals-odds.js');
const coinflip = require('./coinflip-engine.cjs');
const houseGames = require('./house-games.cjs');
const { houseGamePage, boardGamePage } = require('./house-game-pages.cjs');
const coinflipEnabled = process.env.THUNDERDRAW_COINFLIP !== '0';
const { createAccounts, AccountError, affiliateRate, minimumAffiliateClaimCents, affiliateWithdrawalBalance } = require('./accounts.cjs');
const accountPages = require('./account-pages.cjs');
const affiliateReconciliation = require('./affiliate-reconciliation.cjs');
const walletPages = require('./wallet-pages.cjs');
const { cashWalletPage, cashWalletHeader, cashQueuePage, promoAdminPage } = require('./manual-cash-pages.cjs');
const { migrateInventory, creditDrops } = require('./cash-settlement.cjs');
const { adminRoute, isAdmin, adminPage } = require('./admin-page.cjs');
const { accountPolicy, accountHold, stakeLimit, trackDailyStake, saveControls, adjustBalance, parseDollars, parseAdminDollars } = require('./account-controls.cjs');
const { weekStart, raceWindow, racePrizes, trackRaceStake, decideRacePrize } = require('./weekly-race.cjs');
const { racePage, creatorRacePage } = require('./race-page.cjs');
const { cooldown, progression, addWager, awardLevelBonuses, welcomeAvailable, rewardPackLadder, rewardPackStatus, rankForPackSlot } = require('./levels.cjs');
const { rewardsPage } = require('./rewards-page.cjs');
const { openingChunk, openingReelChunk, openingStyles, openingScript, withFreePackOdds,
  packDocument, adaptOpeningChunk, adaptOpeningReelChunk } = require('./pack-opening.cjs');
const { createChunk, adaptCreateChunk } = require('./battle-create.cjs');
const { captureAddress } = require('./review-flags.cjs');
const { depositClaim, fileClaim, decideClaim } = require('./manual-cashier.cjs');
const { navIcons } = require('./site-icons.cjs');
const { withdrawBalance, decideWithdrawal } = require('./cart-engine.cjs');
const { totalDeposits, depositAddresses } = require('./wallet-deposit.cjs');
const { assetIcon } = require('./wallet-reference-icons.cjs');
const { activeDepositAddresses, saveDepositAddress } = require('./deposit-settings.cjs');
const addressReview = require('./deposit-address-review.cjs');
const { streamerAction, saveStreamerTerms, reviewStreamer, updateCommission, keyPattern, verifyKey, creatorSlug, creatorHandles, publishedCampaign, rankedReferrals } = require('./streamer.cjs');
const { streamerPage } = require('./streamer-page.cjs');
const { migrateClaimTerms, applyBonusWager, fundedPack, activeFunding, playWallet, prepareFundedStake, debitFundedStake, settleFundedPayout } = require('./streamer-funding.cjs');
const { accountRole, audit } = require('./account-controls.cjs');
const boardOdds = require('./product/board-odds.js');
const wagering = require('./wager-policy.cjs');
const vip = require('./vip.cjs');
const { vipPage } = require('./vip-page.cjs');
const { recoverTip, transferTip, commitWallets } = require('./tip-transfers.cjs');
const { escapeHTML } = accountPages;
const security = require('./profile-security.cjs');
const { hasPolicy, policyPage } = require('./policies.cjs');
const fairness = require('./fairness.cjs');
const { createLiveChat, chatAccess, trackChatWager, battleWagerWindow, rainWagerWindow } = require('./live-chat.cjs');
const { createChatPlayers, recordChatPlay, restoreChatPlayHistory } = require('./chat-players.cjs');
const { parseBorrow, cashTerms } = require('./borrow.cjs');
const cashGames = require('./cash-games.cjs');
const { cashActivityView } = require('./cash-activity-view.cjs');
const cashRewards = require('./cash-rewards.cjs');
const enrolments = new Map();
const dataDirectory = runtimePath || __dirname;
let cashLedgerModule;
let cashLedger;
function cashPlayProblem() {
  if (!cashLedger) return 'Enable the cashier first. See the cashier startup messages.';
  if (!cashTreasuryId) return 'Set THUNDERDRAW_CASH_TREASURY_ID in Render Environment.';
  if (!/^[a-f0-9]{64}$/.test(cashTreasuryId)) return 'Use the full 64-character Account ID from Account → Security.';
  if (!profiles.get(cashTreasuryId)) return 'The configured reserve operator does not exist in this service’s accounts directory.';
  return '';
}
const cashPlayReady = () => cashPlayRequested && !cashPlayProblem();
const cashGameEnabled = game => (Object.hasOwn(houseGames.titles, game) ||
  ['packs', 'battle', 'upgrader'].includes(game) || (game === 'coinflip' && coinflipEnabled)) && cashPlayReady();
const accountsDirectory = path.join(dataDirectory, '.td-accounts');
const profiles = createAccounts(accountsDirectory);
const googleAuth = require('./google-auth.cjs').createGoogleAuth(profiles, (request, account) => {
  try {
    captureAddress(request, process.env.THUNDERDRAW_TRUSTED_PROXY, accountsDirectory,
      update => updateLocalWallet(accountWalletPath(account.id), update), Date.now());
  } catch {
    console.error('Could not record sign-in review metadata.');
  }
}, id => Boolean(readLocalWallet(accountWalletPath(id)).profileSecurity?.totp), {
  secureCookies: Boolean(publicOrigin),
  clientId: process.env.THUNDERDRAW_GOOGLE_CLIENT_ID || '',
  clientSecret: process.env.THUNDERDRAW_GOOGLE_CLIENT_SECRET || '',
});
const canAdmin = (req, player) => isAdmin(player, profiles.list) &&
  (!publicOrigin || googleAuth.factorVerified(req, player.id));
const demoCoinflips = new Map();
const demoUpgrades = new Map();
const demoHouseGames = new Map();
const newDemoWallet = () => ({ balanceCents: houseGames.demoBalance });
const demoSessionKey = (account, session) => (account?.id ?? 'guest') + ':session:' + session;

function rememberDemo(sessions, key, value) {
  sessions.delete(key);
  sessions.set(key, value);
  if (sessions.size > 128) sessions.delete(sessions.keys().next().value);
}
const localWalletPath = path.join(dataDirectory, 'local-upgrader.json');
const accountWalletPath = id => path.join(accountsDirectory, id + '.json');
const raceFile = path.join(accountsDirectory, 'weekly-races.json');
const monthlyRaceFile = path.join(accountsDirectory, 'monthly-races.json');
const raceClockFile = path.join(accountsDirectory, 'weekly-race-start.json');
const rewardsClockFile = path.join(accountsDirectory, 'rewards-start.json');
const depositSettingsFile = path.join(accountsDirectory, 'deposit-addresses.json');
const depositSettings = () => readLocalWallet(depositSettingsFile);
const leaderboardRequests = new Map();
function initializeClock(file) {
  fs.mkdirSync(accountsDirectory, { recursive: true, mode: 0o700 });
  const startedAt = Date.now();
  const pending = file + '.' + randomUUID() + '.tmp';
  if (!fs.existsSync(file)) {
    fs.writeFileSync(pending, JSON.stringify({ startedAt }), { mode: 0o600 });
    try { fs.linkSync(pending, file); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    finally { fs.unlinkSync(pending); }
  }
  const value = JSON.parse(fs.readFileSync(file, 'utf8')).startedAt;
  if (!Number.isSafeInteger(value) || value <= 0 || value > Date.now()) throw new Error('Invalid start time in ' + path.basename(file));
  return value;
}
const raceEpoch = initializeClock(raceClockFile);
const monthlyRaceEpoch = initializeClock(path.join(accountsDirectory, 'monthly-race-start.json'));
const launchHistoryFile = path.join(accountsDirectory, 'launch-history-start.json');
const launchHistoryStart = process.env.THUNDERDRAW_RESET_LAUNCH_HISTORY === '1' || fs.existsSync(launchHistoryFile)
  ? initializeClock(launchHistoryFile) : 0;
const showHistoryDate = date => !launchHistoryStart || (Number.isFinite(date) && date >= launchHistoryStart);

function visibleGameHistory(state, hideLastRound = false) {
  if (!launchHistoryStart) return state;
  const history = state.history.filter(round => showHistoryDate(round.date));
  if (hideLastRound && state.round && state.round.status !== 'active' && !history.some(round => round.id === state.round.id)) {
    return { ...state, history, round: null, fairness: null };
  }
  return { ...state, history };
}

const resetRequested = process.env.THUNDERDRAW_RESET_ACTIVITY === '1';
const activityResetFile = path.join(accountsDirectory, 'activity-reset.json');
let activityReset;
try {
  const saved = JSON.parse(fs.readFileSync(activityResetFile, 'utf8'));
  if (!Number.isSafeInteger(saved.date) || saved.date <= 0 || !Array.isArray(saved.roomIds)) {
    throw new Error('Invalid activity reset record.');
  }
  activityReset = { ...saved, hiddenRooms: new Set(saved.roomIds) };
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

function resetWalletActivity(wallet) {
  if (!activityReset || wallet.activityResetAt === activityReset.date) return wallet;
  wallet.activityResetAt = activityReset.date;
  wallet.wageredExactCents = '0';
  wallet.totalWageredCents = 0;
  delete wallet.chatWager;
  delete wallet.chatPlayStats;
  delete wallet.chatPlayHistory;
  if (wallet.vip) {
    wallet.vip.wagered = '0';
    const month = new Date(activityReset.date).toISOString().slice(0, 7);
    if (wallet.vip.months?.[month]) wallet.vip.months[month].qualified = '0';
  }
  if (wallet.raceWeeks) delete wallet.raceWeeks[weekStart(activityReset.date, raceEpoch)];
  if (wallet.raceMonths && activityReset.date >= monthlyRaceEpoch) {
    delete wallet.raceMonths[raceWindow(activityReset.date, monthlyRaceEpoch, true)];
  }
  return wallet;
}
const raceFormatWeek = weekStart(initializeClock(path.join(accountsDirectory, 'weekly-race-top-20.json')), raceEpoch);
const raceBonusWeek = weekStart(initializeClock(path.join(accountsDirectory, 'weekly-race-1500.json')), raceEpoch);
const raisedWeek = weekStart(initializeClock(path.join(accountsDirectory, 'weekly-race-3000.json')), raceEpoch);
const weekly2500Start = weekStart(initializeClock(path.join(accountsDirectory, 'weekly-race-2500.json')), raceEpoch);
const monthly10000Start = raceWindow(initializeClock(path.join(accountsDirectory, 'monthly-race-10000.json')), monthlyRaceEpoch, true);
const monthly20000Restored = raceWindow(initializeClock(path.join(accountsDirectory, 'monthly-race-20000-restored.json')), monthlyRaceEpoch, true);
const raceConfig = period => period === 'monthly'
  ? { epoch: monthlyRaceEpoch, monthly: true, revisedPeriod: monthly10000Start, monthlyRestoredPeriod: monthly20000Restored }
  : { epoch: raceEpoch, formatWeek: raceFormatWeek, bonusWeek: raceBonusWeek, raisedWeek, revisedPeriod: weekly2500Start };
const maintenanceGames = { packs: 'Mystery Boxes', battle: 'Case Battles', limbo: 'Limbo', mines: 'Mines',
  towers: 'Towers', keno: 'Keno', blackjack: 'Blackjack', coinflip: 'Coinflip', upgrader: 'Item Upgrader' };
const runtimeSetting = key => cashLedger?.runtimeSetting(key);
const underMaintenance = game => runtimeSetting('maintenance:' + game) ??
  (game === 'upgrader' && process.env.THUNDERDRAW_UPGRADER_MAINTENANCE !== 'false');
const rainSettings = () => runtimeSetting('rain') ?? { amount: 250, tipMinimum: wagering.minTip };
const demoOdds = role => runtimeSetting('demo-odds:' + role) ?? 1;
const maintenanceMessage = game => maintenanceGames[game] + ' is under maintenance.';
const upgraderAvailable = () => hostedDemoOnly && cashGameEnabled('upgrader');
const upgraderEnabled = () => !underMaintenance('upgrader') && upgraderAvailable();
const rewardsEpoch = initializeClock(rewardsClockFile);
const rewardPacks = rewardPackLadder(catalog).map(withFreePackOdds);
const openRequestId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const canRankInRace = (account, wallet) => !isAdmin(account, profiles.list) && accountRole(wallet) !== 'streamer';
const raceEntries = (publicView = false, onBetForAccount) => profiles.list().map(account => {
  const wallet = readLocalWallet(accountWalletPath(account.id));
  return {
    ...account, name: publicView && account.privateProfile ? 'Private player' : account.name,
    raceEligible: canRankInRace(account, wallet),
    wallet: cashStatsWallet(wallet, account, 0, onBetForAccount?.(account))
  };
});
const readRaceJournal = file => readLocalWallet(file)[file === monthlyRaceFile ? 'months' : 'weeks'] || {};
function readLocalWallet(walletPath) {
  recoverTip(accountsDirectory);
  let wallet;
  try { wallet = migrateClaimTerms(JSON.parse(fs.readFileSync(walletPath, 'utf8'))); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    wallet = { balanceCents: !hostedDemoOnly && /^[a-f0-9]{64}\.json$/i.test(path.basename(walletPath)) ? 100000 : 0, prizes: [] };
  }
  if (/^[a-f0-9]{64}\.json$/i.test(path.basename(walletPath))) {
    migrateInventory(wallet);
    resetWalletActivity(wallet);
    restoreChatPlayHistory(wallet, id => localBattles.find(id)?.sponsorship);
  }
  return wallet;
}

function cashRoundState(accountId) {
  const balanceCents = cashLedger.balance(accountId).available;
  const results = cashLedger.gameHistory(accountId, 'limbo').filter(result => showHistoryDate(result.date));
  const history = results.map(result => ({ ...result.round, date: result.date }));
  return { balanceCents, cashBalanceCents: balanceCents, round: history[0] ?? null, history, fairness: results[0]?.fairness ?? null };
}

function cashWalletFields(accountId) {
  const balanceCents = accountId ? cashLedger?.balance(accountId).available ?? 0 : 0;
  return { balanceCents, cashBalanceCents: balanceCents };
}

function hostedDailyPackClaims(id, wallet) {
  const claims = { ...wallet.dailyPackClaims };
  for (const [level, claim] of Object.entries(cashLedger?.dailyPackClaims(id) || {})) {
    if (!claims[level] || claim.date >= claims[level].date) claims[level] = claim;
  }
  return claims;
}

function cashWalletOptions(account) {
  return { bonusAvailable: cashPlayReady(), promoAvailable: Boolean(cashLedger),
    hasApprovedDeposit: Boolean(cashLedger?.hasApprovedDeposit(account.id)),
    bonusRemaining: cashLedger?.bonusRemaining(account.id) ?? 0, bonusProgress: cashLedger?.bonusProgress(account.id) ?? 100 };
}

const hasVipDeposit = (wallet, id, now = Date.now()) => vip.eligible(wallet, now) ||
  Boolean(cashLedger?.hasApprovedDeposit(id, vip.minimumVipDeposit(now)));

function cashAction(account, wallet, game, id, settings) {
  const { maxStake, dailyStake } = accountPolicy(wallet).limits || {};
  return { account: account.id, treasury: cashLedgerModule.gameReserveAccount, id, game,
    signature: JSON.stringify(settings), maxStake, dailyStake };
}

function projectedCashActivity(account, cutoff = 0, onBet) {
  return cashActivityView(cashLedger.activityRows(account), wagering.wagerCredit,
    cashGames.houseQualifying, trackRaceStake, raceEpoch, monthlyRaceEpoch, cutoff, onBet);
}

function settledCashBets(id, cutoff = 0) {
  const bets = [];
  projectedCashActivity(id, cutoff, bet => bets.push(bet));
  return bets;
}

function rainQualifyingWager(id, now) {
  if (!cashLedger) return 0n;
  return settledCashBets(id, now - rainWagerWindow).reduce((total, bet) =>
    bet.date <= now && Number.isSafeInteger(bet.credit) && bet.credit > 0
      ? total + BigInt(bet.credit) : total, 0n);
}

function syncCashRewards(id, wallet = readLocalWallet(accountWalletPath(id)), now = Date.now(), observedAt = now) {
  if (!hostedDemoOnly || !cashLedger) return wallet;
  return cashLedger.updateRewards(id, (state, credit) => {
    const total = cashRewards.calculate(state, wallet, settledCashBets(id), now, credit, observedAt);
    return cashRewards.view(wallet, state, total, now);
  });
}

function cashRewardWallet(id, wallet) {
  if (!hostedDemoOnly || !cashLedger) return wallet;
  try { return syncCashRewards(id, wallet); }
  catch (error) {
    console.error('Cash reward reconciliation failed:', error.message);
    const activity = projectedCashActivity(id);
    return cashRewards.view(wallet, cashLedger.rewardState(id), BigInt(activity.wageredExactCents), Date.now());
  }
}

// Reconcile only after a cash settlement commits. A reward processing error
// must never cause the already settled game to be reported as failed.
function attachCashRewardSync(ledger) {
  for (const method of ['playInstant', 'playGame', 'playMultiplayerBattle']) {
    const play = ledger[method];
    ledger[method] = (options, ...args) => {
      const observedAt = Date.now();
      const result = play(options, ...args);
      if (method !== 'playMultiplayerBattle' && (result.round?.status === 'active' || result.active === true)) return result;
      const ids = method === 'playMultiplayerBattle' ? options.players.map(p => p.account) : [options.account];
      for (const id of ids) {
        try { syncCashRewards(id, undefined, Date.now(), observedAt); }
        catch (error) { console.error('Cash reward reconciliation failed:', error.message); }
      }
      // Individual game responses already carry the current wallet balance.
      // Keep the existing multiplayer battle result and timing unchanged.
      return method !== 'playMultiplayerBattle' && Object.hasOwn(result, 'balanceCents')
        ? { ...result, balanceCents: ledger.balance(options.account).available } : result;
    };
  }
}

function cashStatsWallet(wallet, account, cutoff = 0, onBet) {
  if (!hostedDemoOnly) return wallet;
  if (!cashLedger) return { ...wallet, cashWalletUnavailable: true, balanceCents: 0,
    wageredExactCents: '0', raceWeeks: {}, raceMonths: {}, chatPlayHistory: undefined, chatPlayStats: undefined };
  const activity = projectedCashActivity(account.id, cutoff, onBet);
  if (!cutoff) {
    const total = BigInt(activity.wageredExactCents) + BigInt(runtimeSetting('player-wager:' + account.id) ?? 0);
    activity.wageredExactCents = total.toString();
    activity.totalWageredCents = Number(total);
  }
  const funds = cashLedger.balance(account.id);
  return { ...wallet, ...activity, balanceCents: funds.available, cashWalletUnavailable: false,
    cashStats: { ...activity.cashStats, ...cashLedger.paymentTotals(account.id),
      reserved: funds.reserved, remaining: cashLedger.bonusRemaining(account.id) } };
}

function profileWallet(wallet, account) {
  const view = launchHistoryStart ? { ...wallet, launchHistoryStart } : wallet;
  return cashStatsWallet(view, account);
}

const liveDropWindow = 15 * 60 * 1000;

function publicCashDrops() {
  if (!cashLedger) return [];
  return cashLedger.recentPackDrops(Math.max(launchHistoryStart, Date.now() - liveDropWindow)).flatMap(row => {
    let drop;
    try { drop = JSON.parse(row.result); } catch { return []; }
    const pack = displayById.get(String(drop.packId));
    if (!pack || typeof drop.name !== 'string' || typeof drop.image !== 'string') return [];
    const bean = (row.payout / 100).toFixed(2);
    // No account IDs, private profile names, balances or transaction references are public.
    const opaque = createHash('sha256').update(row.id).digest().readUInt32BE(0);
    return [{ id: opaque, user_id: 0, status: 2, box_id: pack.id, steam_id: opaque,
      award_id: opaque, from: 'box', type: null, bean,
      created_at: new Date(row.created_at).toISOString().slice(0,19).replace('T',' '),
      awards: { id: opaque, name: drop.name, cover: drop.image, bean,
        is_shop: 0, is_lucky: 0, is_cash: 1, is_person: 0 }, box_award: [],
      box: { id: pack.id, name: pack.name, cover: pack.cover, bean: (row.stake / 100).toFixed(2) },
      user: { id: 0, name: 'Player', avatar: '', vip: 0 } }];
  });
}

function mainWithdrawalStatus(wallet) {
  const progress = wagering.withdrawalProgress(wallet);
  return { ...progress, allowed: !accountHold(wallet) && !progress.hasRemaining && wallet.balanceCents >= wagering.minWithdrawal };
}

function withWalletLock(lock, run) {
  fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
  let descriptor;
  try { descriptor = fs.openSync(lock, 'wx'); }
  catch (error) {
    if (error.code === 'EEXIST') return { error: 'Another wallet request is being processed. Try again.' };
    throw error;
  }
  try { return run(); }
  finally {
    fs.closeSync(descriptor);
    fs.unlinkSync(lock);
  }
}

function tipAccount(account, username, id, cents) {
  const entered = username.trim().normalize('NFKC').toLowerCase();
  const matches = entered ? profiles.list().filter(player =>
    player.name.normalize('NFKC').toLowerCase() === entered || '#' + player.id.slice(0, 12) === entered) : [];
  if (matches.length !== 1) return { status: 400, error: matches.length
    ? 'That name is shared. Enter the player’s #account code.' : 'Player not found.' };
  const recipient = matches[0];
  if (recipient.id === account.id) return { status: 400, error: 'Choose another player.' };
  const from = accountWalletPath(account.id);
  const to = accountWalletPath(recipient.id);
  if (hostedDemoOnly) {
    if (!cashLedger) return { status: 403, error: 'Wallet tips are unavailable.' };
    const hold = accountHold(readLocalWallet(from)) || accountHold(readLocalWallet(to));
    if (hold) return hold;
    try {
      return { ...cashLedger.transferTip({ sender: account.id, recipient: recipient.id, id, cents }), recipient };
    } catch (error) {
      if (error instanceof cashLedgerModule.CashLedgerError) return { status: 409, error: error.message };
      throw error;
    }
  }
  return withWalletLock(path.join(accountsDirectory, '.tips.lock'), () =>
    withWalletLock(from + '.lock', () => withWalletLock(to + '.lock', () => ({
      ...transferTip(accountsDirectory, account, recipient, readLocalWallet(from), readLocalWallet(to), id, cents, Date.now()),
      recipient
    }))));
}

function updateLocalWallet(walletPath, update) {
  return withWalletLock(walletPath + '.lock', () => {
    const wallet = readLocalWallet(walletPath);
    const result = update(wallet);
    if (result.error || result.replayed) return result;
    if (wallet.affiliateWithdrawableCents) wallet.affiliateWithdrawableCents = affiliateWithdrawalBalance(wallet);
    const pending = walletPath + '.tmp';
    fs.writeFileSync(pending, JSON.stringify(wallet), { mode: 0o600 });
    fs.renameSync(pending, walletPath);
    return result;
  });
}

const chatPlayers = createChatPlayers(profiles.list, account => {
  const profile = profiles.get(account.id);
  const wallet = readLocalWallet(accountWalletPath(account.id));
  const role = isAdmin(account, profiles.list) ? 'Admin' : accountRole(wallet) === 'streamer' ? 'Creator' : null;
  return { wallet, role, avatar: profile?.avatar, referredBy: profile?.referredBy,
    photo: fs.existsSync(path.join(accountsDirectory, account.id + '.avatar')) };
}, (wallet, account) => cashStatsWallet(wallet, account));

function cashRainOperation(run, temporarilyUnavailable = false) {
  try { return run(); }
  catch (error) {
    if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
    return { error: error.message, ...(temporarilyUnavailable ? {} : { status: 409 }) };
  }
}

const liveChat = createLiveChat(accountsDirectory, (id, cents, timestamp, tips) =>
  updateLocalWallet(accountWalletPath(id), wallet => {
    if ((wallet.lastChatRainAt ?? 0) >= timestamp) return { replayed: true };
    if (!Number.isSafeInteger(wallet.balanceCents + cents)) return { error: 'Chat Rain exceeds the balance limit.' };
    wallet.balanceCents += cents;
    wallet.lastChatRainAt = timestamp;
    if (tips) wagering.requireWager(wallet, 'tip', tips);
    addAccountActivity(wallet, 'Chat Rain', cents);
    return { saved: true };
  }), (id, now) => chatAccess(readLocalWallet(accountWalletPath(id)), now,
    hostedDemoOnly ? cashLedger?.stakedSince(id, now - battleWagerWindow, now) ?? 0n : undefined,
    hostedDemoOnly ? rainQualifyingWager(id, now) : undefined),
  tip => hostedDemoOnly ? cashRainOperation(() => {
    const hold = accountHold(readLocalWallet(accountWalletPath(tip.account)));
    return hold || cashLedger.debitRainTip(tip);
  }) : updateLocalWallet(accountWalletPath(tip.account), wallet => {
    if (wallet.lastRainTip === tip.id) return { replayed: true };
    const hold = accountHold(wallet) || wagering.withdrawalHold(wallet);
    if (hold) return hold;
    if (wallet.balanceCents < tip.cents) return { status: 409, error: 'Your wallet balance is too low.' };
    wallet.balanceCents -= tip.cents;
    wallet.lastRainTip = tip.id;
    addAccountActivity(wallet, 'Tip to Chat Rain', -tip.cents);
    return { saved: true };
  }), profiles.list, Date.now(), chatPlayers.present, showHistoryDate,
  hostedDemoOnly ? (timestamp, recipients) => cashRainOperation(() => cashLedger.settleRainDrop(timestamp, recipients), true) : undefined, rainSettings);

setInterval(() => {
  if (hostedDemoOnly && !cashLedger) return;
  try { liveChat.tick(); }
  catch (error) { console.error('Chat Rain could not settle:', error.message); }
}, 1000).unref();

function spendUpgradeBalance(walletPath, stake, prize, account, multiplier) {
  return updateLocalWallet(walletPath, wallet => {
    const now = Date.now();
    const hold = accountHold(wallet);
    if (hold) return hold;
    const split = prepareFundedStake(wallet, stake, now);
    if (split?.error) return split;
    if (split) {
      const debit = debitFundedStake(wallet, split, now);
      if (debit.error) return debit;
      const payout = settleFundedPayout(wallet, split.source, prize?.cents ?? 0);
      if (payout.error) return payout;
      if (split.cash) qualifyingStake(wallet, account, split.cash, now, 'upgrader', multiplier, payout.cashPayout);
      return { ...payout, ...playWallet(wallet) };
    }
    const restriction = stakeLimit(wallet, stake, now);
    if (restriction) return restriction;
    if (wallet.balanceCents < stake) return { error: 'Your local balance is too low for this stake.' };
    wallet.balanceCents -= stake;
    if (account) recordStake(wallet, account, stake, now, 'upgrader', multiplier, prize?.cents ?? 0);
    if (prize) {
      const credited = creditDrops(wallet, [{ ...prize, id: randomUUID(), pack: 'Item Upgrader', date: Date.now() }]);
      if (credited.error) return credited;
    }
    else if (walletPath !== localWalletPath) addAccountActivity(wallet, 'Upgrade ended', stake);
    return playWallet(wallet);
  });
}

function settleBattleWallet(walletPath, room, stake, roll, account) {
  const roomId = room.id;
  if (room.agreement?.commission || room.borrow) return settleSharedBattle(walletPath, room, stake, roll, account);
  return updateLocalWallet(walletPath, wallet => {
    const previous = wallet.battleSettlements?.[roomId];
    if (previous) return { ...previous, replayed: true };
    if (room.agreement && !localBattles.matchesQuote(localBattles.quote(room.config), room.agreement)) {
      return { status: 409, error: 'Pack prices changed. Ask for a new suggestion.' };
    }
    const now = Date.now();
    const hold = accountHold(wallet);
    if (hold) return hold;
    const split = prepareFundedStake(wallet, stake, now);
    const restriction = split?.error ? split : !split && stakeLimit(wallet, stake, now);
    if (restriction) return restriction;
    if (!split && wallet.balanceCents < stake) return { status: 409, error: 'Your balance is too low to start this battle.' };
    const settlement = roll();
    const payout = settlement.result.payouts[0];
    if (split) {
      const debit = debitFundedStake(wallet, split, now);
      if (debit.error) return debit;
      const paid = settleFundedPayout(wallet, split.source, payout);
      if (paid.error) return paid;
      settlement.funding = { ...paid, cashWager: split.cash, mode: split.source.mode };
      if (split.cash) qualifyingStake(wallet, account, split.cash, now, 'battles', undefined, paid.cashPayout);
      addAccountActivity(wallet, 'Battle entry', split.cash);
      if (paid.cashPayout) addAccountActivity(wallet, 'Battle cash payout', paid.cashPayout);
    } else {
      const balance = wallet.balanceCents - stake + payout;
      if (!Number.isSafeInteger(balance)) return { status: 409, error: 'The battle payout exceeds the wallet balance limit.' };
      wallet.balanceCents = balance;
      recordStake(wallet, account, stake, now, 'battles', undefined, payout);
      addAccountActivity(wallet, 'Battle entry', stake);
      if (payout) addAccountActivity(wallet, 'Battle payout', payout);
    }
    settlement.settledAt = now;
    (wallet.battleSettlements ??= {})[roomId] = settlement;
    return settlement;
  });
}

function battleReleaseDelay(room) {
  const spin = { Normal: 6000, Fast: 4000, Turbo: 2000 }[room.config.speed];
  return 1400 + room.config.ids.length * (spin + (room.config.speed === 'Normal' ? 1450 : 850)) +
    (room.config.mode === 'Jackpot' ? spin + 1250 : 0) + 1200;
}

function settleCashBattle(wallet, room, stake, roll, account) {
  const battleReleaseDelayMs = battleReleaseDelay(room);
  if (room.freeBattle) {
    const guests = room.seats ?? [];
    const seats = localBattles.freeBattleHasHostSeat(room) ? [{ account: account.id, seat: 0 }, ...guests] : guests;
    try {
      return cashLedger.playMultiplayerBattle({ id: room.id, treasury: cashLedgerModule.gameReserveAccount,
        players: seats, stake: 0, maximum: localBattles.maximumPool(room), free: true, battleReleaseDelayMs,
        signature: JSON.stringify(seats.map(({ account, seat }) => [account, seat])) }, () => {
        if (seats.some(player => !profiles.get(player.account) || accountHold(readLocalWallet(accountWalletPath(player.account))))) {
          throw new cashLedgerModule.CashLedgerError('A player is currently unable to enter this battle.');
        }
        const result = roll();
        return { result, payouts: seats.map(({ seat }) => result.result.payouts[seat]) };
      });
    } catch (error) {
      if (error instanceof cashLedgerModule.CashLedgerError) return battleOpenError(error.message);
      throw error;
    }
  }
  const borrow = room.borrow ?? 0;
  if (room.seats?.length) {
    const seats = [{ account: account.id, seat: 0 }, ...room.seats];
    const signature = JSON.stringify(seats.map(({ account, seat }) => [account, seat]));
    const pool = localBattles.maximumPool(room);
    const groups = formats[room.config.format];
    const teams = groups.map((size, index) => {
      const first = groups.slice(0, index).reduce((sum, count) => sum + count, 0);
      return { size, humans: seats.filter(({ seat }) => seat >= first && seat < first + size).length };
    });
    // All teams in each format have the same size. Ties can distribute rounding cents across more seats.
    const maxCashSeats = room.config.mode === 'Share' ? seats.length : Math.max(...teams.map(team => team.humans));
    const maxSeatPayout = Math.ceil(pool / (room.config.mode === 'Share' ? groups.reduce((total, count) => total + count, 0) : groups[0]));
    const terms = cashTerms(stake, maxSeatPayout, borrow);
    const maxCashPool = room.config.mode === 'Jackpot' || room.config.mode === 'Share'
      ? maxCashSeats * terms.payout
      : cashTerms(stake, maxCashSeats * maxSeatPayout + seats.length - 1, borrow).payout;
    try {
      const players = seats.map(player => {
        const limits = accountPolicy(readLocalWallet(accountWalletPath(player.account))).limits || {};
        return { ...player, maxStake: limits.maxStake, dailyStake: limits.dailyStake,
          requireBattleEntry: player.seat === 0 ? Boolean(room.cashEntryReserved) : Boolean(player.entryReserved) };
      });
      return cashLedger.playMultiplayerBattle({ id: room.id, treasury: cashLedgerModule.gameReserveAccount,
        players, stake: terms.stake, maximum: maxCashPool, signature, battleReleaseDelayMs }, () => {
        if (seats.some(player => !profiles.get(player.account) || accountHold(readLocalWallet(accountWalletPath(player.account))))) {
          throw new cashLedgerModule.CashLedgerError('A player is currently unable to enter this battle.');
        }
        const settlement = roll();
        const payouts = seats.map(({ seat }) => cashTerms(stake, settlement.result.payouts[seat], borrow).payout);
        return { result: { ...settlement, ...(borrow && { borrowing: cashTerms(stake, settlement.result.payouts[0], borrow) }) }, payouts };
      });
    } catch (error) {
      if (error instanceof cashLedgerModule.CashLedgerError) return battleOpenError(error.message);
      throw error;
    }
  }
  const terms = cashTerms(stake, localBattles.maximumPayout(room), borrow);
  const agreement = room.agreement;
  if (agreement && !localBattles.matchesQuote(localBattles.quote(room.config), agreement)) {
    return { status: 409, error: 'Pack prices changed. Ask for a new suggestion.' };
  }
  const options = { ...cashAction(account, wallet, 'battle', room.id, { id: room.id, borrow }),
    requireBattleEntry: Boolean(room.cashEntryReserved), battleReleaseDelayMs };
  try {
    return cashLedger.playGame(options, () => ({ stake: terms.stake, maximum: terms.payout }), () => {
      const settlement = roll();
      const borrowing = cashTerms(stake, settlement.result.payouts[0], borrow);
      const won = settlement.result.winningTeams.some(team => settlement.result.teams[team].includes(0));
      const profit = won ? Math.max(0, borrowing.payout - terms.stake) : 0;
      const fee = Number(BigInt(profit) * BigInt(agreement?.commission ?? 0) / 100n);
      return { result: { ...settlement, commissionPaid: fee, ...(borrow && { borrowing }) },
        payout: borrowing.payout - fee,
        commission: fee ? { account: agreement.callerId, cents: fee } : undefined,
        qualifying: wagering.wagerCredit('battles', terms.stake) };
    });
  } catch (error) {
    if (error instanceof cashLedgerModule.CashLedgerError) return { status: 409, error: error.message };
    throw error;
  }
}

function settleSharedBattle(walletPath, room, stake, roll, account) {
  const agreement = room.agreement;
  const callerPath = agreement?.commission ? accountWalletPath(agreement.callerId) : null;
  const transact = () => {
    const player = readLocalWallet(walletPath);
    const prior = player.battleSettlements?.[room.id];
    if (prior) return prior;
    const now = Date.now();
    if (agreement && !localBattles.matchesQuote(localBattles.quote(room.config), agreement)) {
      return { status: 409, error: 'Pack prices changed. Ask for a new suggestion.' };
    }
    const percent = room.borrow ?? 0;
    const playerStake = cashTerms(stake, 0, percent).stake;
    const hold = accountHold(player) || stakeLimit(player, playerStake, now);
    if (hold) return hold;
    if (activeFunding(player)) {
      return { status: 409, error: 'Switch to your cash balance to start this battle.' };
    }
    if (player.balanceCents < playerStake) return { status: 409, error: 'Your balance is too low to start this battle.' };

    const settlement = roll();
    const { payouts, winningTeams, teams } = settlement.result;
    const borrowing = cashTerms(stake, payouts[0], percent);
    const payout = borrowing.payout;
    const won = winningTeams.some(team => teams[team].includes(0));
    const profit = won ? Math.max(0, payout - playerStake) : 0;
    const commission = Number(BigInt(profit) * BigInt(agreement?.commission ?? 0) / 100n);
    const retained = payout - commission;
    const caller = commission ? readLocalWallet(callerPath) : null;
    if (!Number.isSafeInteger(player.balanceCents - playerStake + retained) ||
        (caller && !Number.isSafeInteger(caller.balanceCents + commission))) {
      return { status: 409, error: 'The battle payout exceeds a wallet balance limit.' };
    }

    player.balanceCents += retained - playerStake;
    recordStake(player, account, playerStake, now, 'battles', undefined, retained);
    if (player.affiliateWithdrawableCents) player.affiliateWithdrawableCents = affiliateWithdrawalBalance(player);
    addAccountActivity(player, 'Battle entry', playerStake);
    if (retained) addAccountActivity(player, 'Battle payout', retained);
    settlement.settledAt = now;
    settlement.commissionPaid = commission;
    if (percent) settlement.borrowing = borrowing;
    (player.battleSettlements ??= {})[room.id] = settlement;
    const wallets = [{ id: account.id, wallet: player }];
    if (caller) {
      caller.balanceCents += commission;
      addAccountActivity(caller, 'Battle caller commission', commission);
      wallets.push({ id: agreement.callerId, wallet: caller });
    }
    commitWallets(accountsDirectory, wallets);
    return settlement;
  };
  return withWalletLock(path.join(accountsDirectory, '.tips.lock'), () =>
    withWalletLock(walletPath + '.lock', () => callerPath ? withWalletLock(callerPath + '.lock', transact) : transact()));
}

function recordStake(wallet, account, stake, now, game, multiplier, payout) {
  trackDailyStake(wallet, stake, now);
  qualifyingStake(wallet, account, stake, now, game, multiplier, payout);
}

function houseGameFunds(wallet, mode, now, cash) {
  const paid = mode === 'balance';
  return {
    debit(cents, previous) {
      if (paid) {
        const hold = accountHold(wallet);
        if (hold) return hold;
      }
      const split = paid ? prepareFundedStake(wallet, cents, now) : undefined;
      if (split?.error) return split;
      const source = split?.source ?? { mode: 'cash' };
      if (previous && (previous.mode !== source.mode || previous.sessionId !== source.sessionId)) {
        return { error: 'Switch back to the original balance to double or split this hand.' };
      }
      if (split) {
        const debit = debitFundedStake(wallet, split, now);
        if (debit.error) return debit;
        cash.staked += split.cash;
      } else {
        const restriction = paid && stakeLimit(wallet, cents, now);
        if (restriction) return restriction;
        if (wallet.balanceCents < cents) return { error: 'Your balance is too low for this stake.' };
        wallet.balanceCents -= cents;
        if (paid) {
          trackDailyStake(wallet, cents, now);
          cash.staked += cents;
        }
      }
      return { source };
    },
    pay(source, cents) {
      if (source.mode !== 'cash') {
        const result = settleFundedPayout(wallet, source, cents);
        if (!result.error) cash.paid += result.cashPayout;
        return result;
      }
      const balance = wallet.balanceCents + cents;
      if (!Number.isSafeInteger(balance)) return { error: 'The payout exceeds your wallet limit.' };
      wallet.balanceCents = balance;
      if (paid) cash.paid += cents;
      return {};
    },
  };
}

function qualifyingStake(wallet, account, stake, now, game, multiplier, payout = 0) {
  recordChatPlay(wallet, game, stake, payout, now);
  const qualified = wagering.wagerCredit(game, stake, multiplier);
  if (qualified) {
    wagering.advanceWager(wallet, qualified);
    addWager(wallet, qualified, now);
    applyBonusWager(wallet, qualified, now);
    trackChatWager(wallet, qualified, now);
    trackRaceStake(wallet, qualified, now, raceEpoch, monthlyRaceEpoch);
    recordReferralStake(wallet, account, qualified, now);
  }
  vip.recordVip(wallet, qualified, stake, payout, now);
  return qualified;
}

function settledHouseStake(wallet, account, kind, cash, now) {
  const game = wallet.houseGames[kind];
  const round = game.round;
  const previous = game.qualifiedCash?.id === round.id ? game.qualifiedCash.cents : 0;
  const cents = cash.staked + previous;
  if (round.status === 'active') {
    game.qualifiedCash = { id: round.id, cents };
    return;
  }
  delete game.qualifiedCash;
  if (!cents) return;
  let multiplier;
  const version = round.oddsVersion ?? 1;
  if (kind === 'limbo') multiplier = round.target;
  if (kind === 'mines' || kind === 'towers') {
    const target = kind === 'mines' ? boardOdds.minesMultiplier(round.mines, round.picks.length, version)
      : boardOdds.towersMultiplier(round.difficulty, round.picks.length, version);
    multiplier = (round.multiplier || target) / 100;
  }
  if (kind === 'keno') {
    const table = boardOdds.kenoTable(round.risk, round.picks.length);
    multiplier = Math.min(...table.map(entry => entry.multiplier).filter(value => value > 0)) / 100;
  }
  qualifyingStake(wallet, account, cents, now, kind, multiplier, cash.paid);
}

function recordReferralStake(wallet, account, stake, now) {
  if (!account || !profiles.get(account.id)?.referredBy) return;
  wallet.referralStakeCents = (wallet.referralStakeCents || 0) + stake;
  (wallet.referralEvents ??= []).push({ date: now, cents: stake });
}

function addAccountActivity(wallet, name, cents) {
  wallet.accountActivity = [{ name, cents, date: Date.now() }, ...(wallet.accountActivity || []).slice(0, 19)];
}

const avatarLimit = 1024 * 1024;
function avatarType(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function affiliateStats(account, wallet) {
  const referrals = profiles.referrals(account.id).map(referral => {
    const referredWallet = readLocalWallet(accountWalletPath(referral.id));
    if (hostedDemoOnly && cashLedger) {
      // Old profiles did not record when a code was bound. Prefer the first
      // existing referral event, otherwise the recorded account creation date.
      const since = cashRewards.referralSince(referral, referredWallet);
      const events = cashRewards.referralEvents(settledCashBets(referral.id, since), since);
      return { ...referral, staked: events.reduce((total, e) => total + e.cents, 0),
        deposits: cashLedger.paymentTotals(referral.id).deposits, events, raceEligible: canRankInRace(referral, referredWallet) };
    }
    return { ...referral, staked: referredWallet.referralStakeCents || 0, deposits: totalDeposits(referredWallet),
      events: referredWallet.referralEvents || [], raceEligible: canRankInRace(referral, referredWallet) };
  }).sort((a, b) => b.createdAt - a.createdAt);
  const staked = referrals.reduce((total, referral) => total + referral.staked, 0);
  const deposits = referrals.reduce((total, referral) => total + referral.deposits, 0);
  const hostedClaimed = hostedDemoOnly && cashLedger ? (cashLedger.rewardState(account.id).affiliateHostedClaimedCents || 0) : 0;
  const claimed = (wallet.affiliateClaimedCents || 0) + hostedClaimed;
  const checkpoint = wallet.referralCommission || { rate: affiliateRate, staked: 0, earned: 0 };
  const earned = checkpoint.earned + Math.floor(Math.max(0, staked - checkpoint.staked) * checkpoint.rate / 100);
  return { referrals, staked, deposits, claimed, rate: checkpoint.rate, earned,
    hostedClaimed, requiresReview: Boolean(hostedDemoOnly && referrals.some(referral => referral.staked > 0 && !Number.isSafeInteger(referral.referredAt))),
    active: referrals.filter(referral => referral.staked > 0).length, available: Math.max(0, earned - claimed) };
}

function payCreatorPrize(id, campaign, cents, now, actor) {
  return updateLocalWallet(accountWalletPath(id), wallet => {
    const awards = wallet.creatorRaceAwards ??= {};
    if (Object.hasOwn(awards, campaign)) return awards[campaign] === cents ? { replayed: true }
      : { status: 409, error: 'This leaderboard prize already has a different recorded amount.' };
    const restriction = accountHold(wallet);
    if (restriction) return restriction;
    if (!Number.isSafeInteger(wallet.balanceCents + cents)) return { status: 409, error: 'The prize would exceed the wallet balance limit.' };
    wallet.balanceCents += cents;
    wagering.requireWager(wallet, 'reward', cents);
    awards[campaign] = cents;
    addAccountActivity(wallet, 'Streamer leaderboard prize', cents);
    audit(wallet, { action: 'Streamer leaderboard prize', actor, date: now, summary: '$' + (cents / 100).toFixed(2) });
    return {};
  });
}

function changeRoleControls(wallet, fields, actor, target, now) {
  if (fields.get('accountRole') === 'vip-user' && accountRole(wallet) !== 'vip-user' && !hasVipDeposit(wallet, target.id, now)) {
    return { status: 409, error: 'VIP requires one approved deposit of at least ' + wagering.dollars(vip.minimumVipDeposit(now)) + '.' };
  }
  const previousRole = accountRole(wallet);
  const result = saveControls(wallet, fields, actor, target.id, now);
  if (result.error || result.replayed || previousRole === accountRole(wallet)) return result;
  if (previousRole === 'streamer') {
    const streamer = wallet.streamer;
    if (houseGames.hasSessionStake(wallet, streamer?.session?.id)) {
      return { status: 409, error: 'Finish the active house-game round before changing this role.' };
    }
    if (streamer) {
      delete streamer.key;
      if (streamer.session) {
        const { id, startedAt, paymentCents } = streamer.session;
        (streamer.sessions ??= []).unshift({ id, startedAt, endedAt: now, paymentCents: paymentCents || 0 });
        delete streamer.session;
      }
    }
    updateCommission(wallet, affiliateRate, affiliateStats(target, wallet));
  } else if (accountRole(wallet) === 'streamer' && wallet.streamer?.terms) {
    updateCommission(wallet, wallet.streamer.terms.commission, affiliateStats(target, wallet));
  }
  return result;
}

const creatorRacePrefix = '/creator-leaderboard/';
const creatorRaceURL = handle => creatorRacePrefix + encodeURIComponent(handle);
const raceAssets = '<link rel="stylesheet" href="/_local/race.css"><script defer src="/_local/race.js"></script>';
const accountRoutes = new Set(['/en/account', '/en/account/activity', '/en/account/payments', '/en/account/security',
  '/en/account/unboxing', '/en/account/battles', '/en/account/originals', '/en/wallet', '/en/affiliate', '/en/join', '/en/race', '/en/raffles', '/en/streamer']);
const credentialRoutes = new Set(['/auth/signin', '/auth/signup', '/auth/profile', '/auth/claim', '/auth/invite', '/auth/referral-code', '/auth/sign-out']);
const redirectTo = (res, location) => {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
};
const credentialFields = async (req, limit = 8192) => {
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new AccountError('profile', 'The form is too large.', 413);
  }
  return new URLSearchParams(body);
};

const upgradeRarities = ['common', 'legendary', 'mythic', 'epic', 'rare', 'uncommon'];
const rawPacks = new Map(packData.map(pack => [pack.id, pack]));
const upgradeItems = new Map();
const upgradeItemKeys = new Set();
for (const pack of catalog) {
  pack.drops.forEach(({ name, cents, image }, index) => {
    const key = cents + ':' + name.toLowerCase();
    if (!Number.isSafeInteger(cents) || cents < upgradeMinCents || cents > upgradeMaxCents || upgradeItemKeys.has(key)) return;
    upgradeItemKeys.add(key);
    const id = pack.id + '-' + index;
    const rarity = upgradeRarities[rawPacks.get(pack.id)?.drops[index]?.rarityLevel] || 'common';
    const artwork = image?.startsWith('/_local/recover/') ? image + '?view=upgrader' : image;
    upgradeItems.set(id, { id, name, cents, image: artwork, rarity });
  });
}
const external = require('./external.json');
const absent = new Map(Object.entries(external).map(([key,url])=>[url,key]));
const {formats,modes,speeds,jackpotRoundChances} = require('./battle-engine.cjs');
const brand = fs.readFileSync(path.join(__dirname,'product/logo.webp'));
const originalPrices = new Map(packData.map(pack => [pack.id, Math.round(Number(pack.openingPriceBean) * 100)]));
const localBattles = require('./local-battles.cjs')(catalog, originalPrices, path.join(dataDirectory, 'local-battles.json'));
const visibleBattle = room => !activityReset?.hiddenRooms.has(room.id) && showHistoryDate(room.settledAt ?? room.createdAt);
const visibleBattles = () => localBattles.list().filter(visibleBattle);
const publicBattle = room => !room.cancelled && (room.audience ?? 'public') === 'public';
const battleSettledInLedger = room => {
  const participant = room.freeBattle && !localBattles.freeBattleHasHostSeat(room) ? room.seats?.[0]?.account : room.ownerId;
  return Boolean(room.cashPlay && participant && cashLedger?.hasBattleSettlement(participant, room.id));
};
const waitingBattle = room => !room.result && !room.cancelled && !battleSettledInLedger(room);
const battleCategories = [['paid', 'Case Battles'], ['free', 'Free Battles']];
const battleCategory = value => value === 'free' ? 'free' : 'paid';
const battleCategoryLinks = category => '<nav class="td-battle-categories" aria-label="Battle categories">' +
  battleCategories.map(([key, label]) => '<a href="/en/case-battles' + (key === 'paid' ? '' : '?category=' + key) +
    '"' + (category === key ? ' aria-current="page"' : '') + '>' + label + '</a>').join('') + '</nav>';
const recentCompletedBattleWindow = 24 * 60 * 60 * 1000;

function publicLobbies(category, now = Date.now()) {
  const waiting = lobbyBattles().filter(room => Boolean(room.freeBattle) === (category === 'free'));
  if (category === 'free') return waiting;
  const completed = visibleBattles().filter(room => room.result && publicBattle(room) &&
    (!hostedDemoOnly || room.cashPlay) && room.settledAt >= now - recentCompletedBattleWindow && room.settledAt <= now)
    .sort((a, b) => b.settledAt - a.settledAt);
  return [...waiting, ...completed];
}

const freeBattleDepositWindow = 24 * 60 * 60 * 1000;
const lobbyBattles = () => localBattles.list().filter(room =>
  !activityReset?.hiddenRooms.has(room.id) && publicBattle(room) && waitingBattle(room));

const utcBattleDay = now => Math.floor(now / 86_400_000);
const battleOpenError = (message, status = 409) => ({ error: message, status });
const battleOwnerName = room => {
  const profile = room.ownerId && profiles.get(room.ownerId);
  return profile ? (profile.privateProfile ? 'Private player' : profile.name) : room.freeBattle?.hostName ?? (room.ownerId ? 'Player' : 'You');
};
function reserveRoomEntry(room, account) {
  const wallet = readLocalWallet(accountWalletPath(account.id));
  const hold = accountHold(wallet);
  if (hold) throw new cashLedgerModule.CashLedgerError(hold.error);
  const { maxStake, dailyStake } = accountPolicy(wallet).limits || {};
  return cashLedger.reserveBattleEntry({ id: room.id, account: account.id,
    stake: cashTerms(localBattles.entryCost(room), 0, room.borrow ?? 0).stake, maxStake, dailyStake });
}
function saveReservedCashRoom(room, account) {
  try {
    const reservation = reserveRoomEntry(room, account);
    try { return localBattles.save({ ...room, cashEntryReserved: true }); }
    catch (error) { if (!reservation.replayed) cashLedger.refundBattleEntry(room.id, account.id); throw error; }
  } catch (error) {
    if (error instanceof cashLedgerModule.CashLedgerError) return battleOpenError(error.message);
    throw error;
  }
}
function createReservedCashRoom(setup, account, audience, requestId) {
  const id = requestId ? battleId(account.id + ':paid:' + requestId) : undefined;
  const signature = JSON.stringify([setup.settings, audience, setup.borrow]);
  const existing = id && localBattles.find(id);
  if (existing) return existing.cashCreateSignature === signature ? existing : battleOpenError('This create request was already used.');
  return saveReservedCashRoom({ ...localBattles.fromSetup(setup, account.id, audience, id), cashPlay: true,
    cashCreateSignature: signature, packPrices: Object.fromEntries(setup.lineup.map(pack => [pack.id, pack.cents])) }, account);
}
function refundRoomEntries(room, accountId) {
  if (!room.cashPlay || !cashLedger) return;
  for (const entry of cashLedger.listBattleEntries()) {
    if (entry.battle_id === room.id && (!accountId || entry.account === accountId)) cashLedger.refundBattleEntry(room.id, entry.account);
  }
}
function cancelOrdinaryBattle(room) {
  const next = room.cancelled ? room : localBattles.save({ ...room, cancelled: true });
  refundRoomEntries(next);
  return next;
}
function startFullFreeBattle(room) {
  if (!room.freeBattle || !waitingBattle(room) || !cashGameEnabled('battle') || underMaintenance('battle')) return room;
  const count = formats[room.config.format].reduce((sum, size) => sum + size, 0);
  if ((room.seats?.length ?? 0) + Number(localBattles.freeBattleHasHostSeat(room)) !== count) return room;
  const owner = profiles.get(room.ownerId);
  if (!owner) return battleOpenError('The battle creator is no longer available.');
  return localBattles.start({ ...room, ownerName: battleOwnerName(room) }, (stake, roll) =>
    settleCashBattle(readLocalWallet(accountWalletPath(owner.id)), room, stake, roll, owner), room.id);
}
function reconcileCashBattles() {
  // Recover a committed ledger receipt if the process stopped before saving the room JSON.
  for (const room of localBattles.list()) {
    if (!room.cashPlay || room.result || room.cancelled) continue;
    const participant = room.freeBattle && !localBattles.freeBattleHasHostSeat(room) ? room.seats?.[0]?.account : room.ownerId;
    const receipt = participant && cashLedger.battleSettlement(participant, room.id);
    if (receipt?.result) localBattles.save({ ...room, result: receipt.result, packPrices: receipt.packPrices,
      bots: room.freeBattle ? [] : Array.from({length: formats[room.config.format].reduce((a,b)=>a+b,0)-1}, (_,i)=>i+1)
        .filter(seat => !room.seats?.some(player => player.seat === seat)),
      settledAt: receipt.releaseAt ? Math.min(Date.now(), receipt.releaseAt - battleReleaseDelay(room)) : Date.now(),
      releaseAt: receipt.releaseAt, borrowing: receipt.borrowing, commissionPaid: receipt.commissionPaid });
  }
  // A room/seat write may have failed after the ledger reserved its entry.
  for (const entry of cashLedger.listBattleEntries()) {
    const room = localBattles.find(entry.battle_id);
    if (!room || room.cancelled || room.result || (room.ownerId !== entry.account && !room.seats?.some(seat => seat.account === entry.account)))
      cashLedger.refundBattleEntry(entry.battle_id, entry.account);
  }
}
function tickCashBattles() {
  if (!cashLedger) return;
  cashLedger.releaseBattlePayouts();
  reconcileCashBattles();
  if (!cashGameEnabled('battle') || underMaintenance('battle')) return;
  for (const room of localBattles.list()) {
    if (!room.freeBattle || !waitingBattle(room) || battleHasOpenSeat(room)) continue;
    try { startFullFreeBattle(room); }
    catch (error) { console.error('Free battle could not start:', error.message); }
  }
}


function sponsorPolicy(account, wallet) {
  const streamer = !isAdmin(account, profiles.list) && accountRole(wallet) === 'streamer';
  return { max: streamer ? 50 : 100, usedToday: streamer && wallet.lastSponsoredBattleDay === utcBattleDay(Date.now()) };
}

function canViewBattle(room, account) {
  if (room?.result && !showHistoryDate(room.settledAt ?? room.createdAt) &&
      (!account || (room.ownerId !== account.id && room.playerId !== account.id))) return false;
  return room && (room.audience !== 'referrals' || (account &&
    (room.ownerId === account.id || profiles.get(account.id)?.referredBy === room.ownerId)));
}

function sponsoredRoom(account, setup, audience, percent, receiptId) {
  if (!account) return battleOpenError('Sign in to fund a battle.', 401);
  if (!openRequestId.test(receiptId || '')) return battleOpenError('Refresh Create Battle and try again.', 400);
  const id = battleId(account.id + ':sponsor:' + receiptId);
  const total = setup.stake;
  const covered = Math.floor(total * percent / 100);
  if (!covered) return battleOpenError('Choose a funding share worth at least $0.01.', 400);
  const signature = JSON.stringify([setup.settings, audience, percent]);
  const saved = updateLocalWallet(accountWalletPath(account.id), wallet => {
    const prior = wallet.battleSponsorships?.[id];
    if (prior) return prior.signature === signature ? { ...prior, replayed: true }
      : battleOpenError('This create request was already used.');
    const now = Date.now();
    const policy = sponsorPolicy(account, wallet);
    if (policy.usedToday) return battleOpenError('Your next funded battle is available at midnight UTC.');
    if (percent > policy.max) return battleOpenError('Your funding limit is ' + policy.max + '%.', 403);
    const hold = accountHold(wallet) || stakeLimit(wallet, covered, now) || wagering.withdrawalHold(wallet);
    if (hold) return hold;
    if (wallet.balanceCents < covered) return battleOpenError('Your cash balance is too low to fund this battle.');
    const room = localBattles.fromSetup(setup, account.id, audience, id, {
      percent, covered, contribution: total - covered, sponsor: account.privateProfile ? 'Private player' : account.name
    });
    const escrow = { room, signature, state: 'open', covered };
    (wallet.battleSponsorships ??= {})[id] = escrow;
    if (policy.max === 50) wallet.lastSponsoredBattleDay = utcBattleDay(now);
    wallet.balanceCents -= covered;
    trackDailyStake(wallet, covered, now);
    addAccountActivity(wallet, 'Funded battle reserved', -covered);
    return escrow;
  });
  if (saved.error) return saved;
  const existing = localBattles.find(id);
  if (existing) return existing;
  return saved.state === 'open' ? localBattles.save(saved.room) : battleOpenError('This funded battle has already closed.');
}

function battleId(key) {
  const hex = createHash('sha256').update(key).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
}

function settleSponsoredBattle(room, account, roll) {
  const payerPath = accountWalletPath(room.ownerId);
  const playerPath = accountWalletPath(account.id);
  return withWalletLock(path.join(accountsDirectory, '.tips.lock'), () =>
    withWalletLock(payerPath + '.lock', () => withWalletLock(playerPath + '.lock', () => {
      const payer = readLocalWallet(payerPath);
      const player = readLocalWallet(playerPath);
      const record = payer.battleSponsorships?.[room.id];
      if (record?.state === 'played' && record.player === account.id) {
        return player.battleSettlements[room.id];
      }
      if (record?.state !== 'open') return battleOpenError('This funded battle is closed.');
      const now = Date.now();
      const stake = room.sponsorship.contribution;
      const hold = accountHold(player) || stakeLimit(player, stake, now);
      if (hold) return hold;
      if (activeFunding(player)) return battleOpenError('Switch to your cash balance to join this battle.');
      if (player.balanceCents < stake) return battleOpenError('Your cash balance is too low for the remaining entry.');

      const settlement = roll();
      const payout = settlement.result.payouts[0];
      const balance = player.balanceCents - stake + payout;
      if (!Number.isSafeInteger(balance)) return battleOpenError('The payout exceeds the wallet balance limit.');
      player.balanceCents = balance;
      if (stake) recordStake(player, account, stake, now, 'battles', undefined, payout);
      if (player.affiliateWithdrawableCents) player.affiliateWithdrawableCents = affiliateWithdrawalBalance(player);
      if (stake) addAccountActivity(player, 'Funded battle entry', -stake);
      if (payout) addAccountActivity(player, 'Funded battle payout', payout);
      settlement.settledAt = now;
      (player.battleSettlements ??= {})[room.id] = settlement;
      record.state = 'played';
      record.player = account.id;
      commitWallets(accountsDirectory, [{ id: account.id, wallet: player }, { id: room.ownerId, wallet: payer }]);
      return settlement;
    })));
}

function cancelSponsoredBattle(room) {
  const saved = updateLocalWallet(accountWalletPath(room.ownerId), wallet => {
    const record = wallet.battleSponsorships?.[room.id];
    if (record?.state === 'cancelled') return { replayed: true };
    if (record?.state !== 'open') return battleOpenError('This funded battle has already closed.');
    if (!Number.isSafeInteger(wallet.balanceCents + record.covered)) return battleOpenError('The refund exceeds your wallet balance limit.');
    wallet.balanceCents += record.covered;
    record.state = 'cancelled';
    addAccountActivity(wallet, 'Funded battle refunded', record.covered);
    return {};
  });
  if (saved.error) return saved;
  return localBattles.save({ ...room, cancelled: true });
}

const original = 'https://sharkdraw.com';
const apiHost = 'apiv1.sharkdraw.com';
const hosts = new Set([apiHost, 'oss.66images.com', 'img.66images.com']);
for (const key of Object.keys(records)) {
  const host = new URL(key.split(' ')[1]).host;
  if (host !== 'sharkdraw.com') hosts.add(host);
}
const emptyBody = createHash('sha256').update('').digest('hex');
const read = entry => fs.readFileSync(path.join(capture, 'responses', entry.hash));
const botAvatars = [
  'default_avatar/01.webp',
  'default_avatar/12.webp',
  'default_avatar/13.webp',
  'admin/images/20260920/165d048417a2279d6a233d8013533eec.webp',
  'admin/images/20260920/185d3e74a6c146dbb7a042463fa66534.webp'
];
const battleAvatar = seat => '/_local/battle-avatars/' + seat + '.webp';
function joinableBattle(room) {
  return Boolean(room.ownerId && room.cashPlay && !room.demoOnly && !room.sponsorship && !room.agreement &&
    waitingBattle(room) && cashGameEnabled('battle'));
}

function battleHasOpenSeat(room) {
  const count = formats[room.config.format].reduce((sum, size) => sum + size, 0);
  return joinableBattle(room) && (room.bots?.length ?? 0) + (room.seats?.length ?? 0) + Number(!room.freeBattle || localBattles.freeBattleHasHostSeat(room)) < count;
}

function viewerHasBattleSeat(room, account) {
  return Boolean(account && (room.ownerId === account.id || room.seats?.some(player => player.account === account.id)));
}

function roomView(room, account) {
  const view = localBattles.view(room);
  view.creatorName = battleOwnerName(room);
  view.serverNow = Date.now();
  if (view.freeBattle && localBattles.freeBattleHasHostSeat(room)) view.freeBattle = { ...view.freeBattle, hostName: view.creatorName };
  const ownsRoom = Boolean(room.ownerId && room.ownerId === account?.id);
  const ownSeat = room.seats?.find(player => player.account === account?.id);
  const isPlayer = room.sponsorship ? Boolean(account && room.playerId === account.id) : (ownsRoom && (!room.freeBattle || localBattles.freeBattleHasHostSeat(room))) || Boolean(ownSeat);
  const canJoin = battleHasOpenSeat(room);
  view.joinable = joinableBattle(room);
  view.canJoin = Boolean(account && canJoin && !ownsRoom && !isPlayer);
  view.canLeave = Boolean(view.joinable && ownSeat);
  view.joinedSeats = (room.seats ?? []).map(({ seat, name }) => ({ seat, name }));
  view.viewerSeat = ownSeat?.seat ?? (isPlayer ? 0 : null);
  view.canStart = room.sponsorship ? Boolean(account && !room.cancelled && (isPlayer || (!room.result && !ownsRoom)))
    : !room.cancelled && (!room.ownerId || ownsRoom);
  view.preview = Boolean(room.demoOnly || !room.ownerId);
  view.canShareWin = (!hostedDemoOnly || room.cashPlay) && publicBattle(room) && isPlayer && !ownSeat && Boolean(room.result?.winningTeams.some(team => room.result.teams[team].includes(0)));
  view.canCancel = ownsRoom && !room.result && !room.cancelled;
  view.requiresSignIn = !account && (canJoin || Boolean(room.sponsorship && !room.result && !room.cancelled));
  if (isPlayer) view.suggestionAuthor = account.privateProfile ? 'Private player' : account.name;
  if (!hostedDemoOnly && isPlayer && room.result) {
    Object.assign(view, playWallet(readLocalWallet(accountWalletPath(account.id))));
    view.funding = room.funding;
    view.commissionPaid = room.commissionPaid;
  }
  if (hostedDemoOnly && room.cashPlay && isPlayer) {
    Object.assign(view, cashWalletFields(account.id), { commissionPaid: room.commissionPaid });
    if (room.result && ownSeat && room.borrow) view.borrowing = cashTerms(localBattles.entryCost(room), room.result.payouts[ownSeat.seat], room.borrow);
  }
  view.avatars = Array.from({ length: view.seatGroups.reduce((sum, size) => sum + size, 0) }, (_, seat) => battleAvatar(seat));
  for (const pack of Object.values(view.art)) {
    const saved = pack.reel.filter(item => records['GET ' + item.image + ' page ' + emptyBody]);
    if (saved.length) pack.reel = saved;
  }
  if (view.result) {
    const chances = view.config.mode === 'Jackpot' ? jackpotRoundChances(view.config, view.result) : null;
    const players = [...view.result.players];
    if (!room.sponsorship && (!room.freeBattle || localBattles.freeBattleHasHostSeat(room))) players[0] = view.creatorName;
    view.result = { ...view.result, players, rounds: view.result.rounds.map((round, index) => ({
      ...round, draws: round.draws.map(newVoucherImage), ...(chances ? { chances: chances[index] } : {})
    })) };
  }
  return view;
}
const listEntry = records['GET https://' + apiHost + '/api/fight/list?page=1 page ' + emptyBody];
const recordedRooms = JSON.parse(read(listEntry)).data.data;
const packs = packData.map(pack => displayPack({
  id: pack.id, name: pack.name, cover: pack.coverUrl, bean: pack.openingPriceBean,
  category_id: pack.categoryId, volatility: pack.volatility
}));
// The captured orders supply popularity and recency metadata. Filters use the local catalog.
function savedPackOrder(sort) {
  const params = new URLSearchParams({ search_type: '1', sort_type: sort, type: '1,2' });
  const digest = createHash('sha256').update(params.toString()).digest('hex');
  const captureEntry = records['POST https://' + apiHost + '/api/box/list page ' + digest];
  if (!captureEntry) return [];
  return JSON.parse(read(captureEntry)).data.filter(item => displayById.has(String(item.id))).map(displayPack);
}
const popularPacks = savedPackOrder('1');
const newestPacks = savedPackOrder('2');
const packList = popularPacks.length ? popularPacks : packs.map(pack => ({ ...pack, type: 2, status: 1 }));

function listPacks(params) {
  if (['2', '3'].includes(params.get('search_type'))) return [];
  const byPrice = params.get('price_sort');
  const source = params.get('sort_type') === '2' && newestPacks.length ? newestPacks : packList;
  const name = (params.get('name') ?? '').trim().toLowerCase();
  const min = Number(params.get('price_min') || 0);
  const max = Number(params.get('price_max') || Infinity);
  const low = Number(params.get('volatility_min') || 0);
  const high = Number(params.get('volatility_max') || Infinity);
  const types = params.get('type')?.split(',');
  const items = source.filter(pack => {
    const price = Number(pack.bean);
    const volatility = Number(pack.volatility);
    return pack.name.toLowerCase().includes(name) && price >= min && price <= max &&
      volatility >= low && volatility <= high && (!types || types.includes(String(pack.type)));
  });
  if (byPrice === '1') items.sort((a, b) => Number(b.bean) - Number(a.bean));
  if (byPrice === '2') items.sort((a, b) => Number(a.bean) - Number(b.bean));
  return items;
}

const packById = new Map(packData.map((pack,i) => [String(pack.id), displayPack({
  ...packs[i], awards: pack.drops.map(item => ({
    id:item.id, awards_id:item.productId, bean:item.dropValueBean, bili:item.probability,
    lv:item.rarityLevel, awards:{ id:item.productId, name:item.name, cover:item.imageUrl, bean:item.productValueBean }
  }))
})]));
const mirror = path.join(__dirname, 'mirror');
const mirroredPages = {
  '/en/case-battles': 'en/case-battles.html',
  '/en/case-battles/create': 'en/case-battles/create.html'
};
const mirrorTypes = {
  '.js':'application/javascript', '.css':'text/css', '.woff2':'font/woff2',
  '.png':'image/png', '.webp':'image/webp', '.gif':'image/gif', '.svg':'image/svg+xml',
  '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.ico':'image/x-icon'
};
const mirrorAssets = new Map();
for (const relative of fs.readdirSync(mirror,{recursive:true,withFileTypes:true})) {
  const filename = path.join(relative.parentPath || relative.path,relative.name);
  const extension = path.extname(relative.name).toLowerCase();
  if (!relative.isFile() || !Object.hasOwn(mirrorTypes,extension)) continue;
  mirrorAssets.set('/' + path.relative(mirror,filename).split(path.sep).join('/'),{filename,type:mirrorTypes[extension]});
}
function mirrorPage(route) {
  const normalize = value => {
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/|$)/i.test(value)) return value;
    const url = new URL(value,original + route + '.html');
    const clean = url.pathname.replace(/\.html$/,'');
    const pathname = Object.hasOwn(mirroredPages,clean) ? clean : url.pathname;
    return pathname + url.search + url.hash;
  };
  const scripts = /<script\b[\s\S]*?<\/script>/gi;
  const raw = records['GET ' + original + route + ' page ' + emptyBody];
  const capturedScripts = raw && read(raw).toString('utf8').match(scripts);
  const html = fs.readFileSync(path.join(mirror,mirroredPages[route]),'utf8')
    .replaceAll('http://127.0.0.1:35037/', '/')
    .replace(/(<[^>]+?\s(?:href|src|poster)=(["']))([^"'<>]*)\2/g,
      (_,prefix,quote,value) => prefix + normalize(value) + quote);
  if (!capturedScripts || (html.match(scripts) || []).length !== capturedScripts.length) return html;
  let index = 0;
  return html.replace(scripts,() => capturedScripts[index++]);
}
const localAssets = {
  '/_local/battle-create.js':['product/battle-create.js','text/javascript'],
  '/_local/battle-create.css':['product/battle-create.css','text/css'],
  '/_local/live-chat.css':['product/live-chat.css','text/css'],
  '/_local/live-chat.js':['product/live-chat.js','text/javascript'],
  '/_local/info-dialog.js':['product/info-dialog.js','text/javascript'],
  '/_local/info-dialog.css':['product/info-dialog.css','text/css'],
  '/_local/chat-rain-banner.webp':['product/chat-rain-banner.webp','image/webp'],
  '/_local/fairness.js':['product/fairness.js','text/javascript'],
  '/_local/fairness.css':['product/fairness.css','text/css'],
  '/_local/battle-arena.webp':['product/battle-arena.webp','image/webp'],
  ...require('./rank-emblems.cjs').rankArtAssets,
  '/_local/rewards.js':['product/rewards.js','application/javascript'],
  '/_local/streamer.css':['product/streamer.css','text/css'],
  '/_local/streamer.js':['product/streamer.js','application/javascript'],
  '/_local/streamer-banner.js':['product/streamer-banner.js','application/javascript'],
  '/_local/streamer-charts.js':['product/streamer-charts.js','application/javascript'],
  '/_local/stream-banner-portrait.webp':['product/stream-banner-portrait.webp','image/webp'],
  '/_local/stream-banner.webp':['product/stream-banner.webp','image/webp'],
  [openingScript]:['product/pack-opening.js','application/javascript'],
  [openingStyles]:['product/pack-opening.css','text/css'],
  '/_local/race-medals.webp':['product/race-medals.webp','image/webp'],
  '/_local/race-trophy.webp':['product/race-trophy.webp','image/webp'],
  '/_local/race-prize-1.webp':['product/race-prize-1.webp','image/webp'],
  '/_local/race-prize-2.webp':['product/race-prize-2.webp','image/webp'],
  '/_local/race-prize-3.webp':['product/race-prize-3.webp','image/webp'],
  '/_local/rewards.css':['product/rewards.css','text/css'],
  '/_local/rewards-vault.webp':['product/rewards-vault.webp','image/webp'],
  '/_local/rewards-wide.webp':['product/rewards-wide.webp','image/webp'],
  '/_local/rewards-editorial.webp':['product/rewards-editorial.webp','image/webp'],
  '/_local/deposit-offer.webp':['product/deposit-offer.webp','image/webp'],
  '/_local/rewards-banner.webp':['product/rewards-banner.webp','image/webp'],
  '/_local/rewards-hero-v2.webp':['product/rewards-hero-v2.webp','image/webp'],
  '/_local/race.css':['product/race.css','text/css'],
  '/_local/race.js':['product/race.js','application/javascript'],
  '/_local/race-banner.svg':['product/race-banner.svg','image/svg+xml'],
  '/_local/admin.css':['product/admin.css','text/css'],
  '/_local/admin-wagers.css':['product/admin-wagers.css','text/css'],
  '/_local/payment-copy.js':['product/payment-copy.js','application/javascript'],
  '/_local/wallet.js':['product/wallet.js','application/javascript'],
  '/_local/wallet.css':['product/wallet.css','text/css'],
  '/_local/promo-wallet.webp':['product/promo-wallet.webp','image/webp'],
  '/_local/action-buttons.css':['product/action-buttons.css','text/css'],
  '/_local/account.js':['product/account.js','application/javascript'],
  '/_local/account.css':['product/account.css','text/css'],
  '/_local/site.css':['product/site.css','text/css'],
  '/_local/site.js':['product/site.js','text/javascript'],
  '/_local/coinflip.css':['product/coinflip.css','text/css'],
  '/_local/house-games.css':['product/house-games.css','text/css'],
  '/_local/originals-controls.css':['product/originals-controls.css','text/css'],
  '/_local/house-games.js':['product/house-games.js','text/javascript'],
  '/_local/house-sound.js':['product/house-sound.js','text/javascript'],
  '/_local/originals-odds.js':['product/originals-odds.js','text/javascript'],
  '/_local/payout-popup.js':['product/payout-popup.js','text/javascript'],
  '/_local/vip.js':['product/vip.js','application/javascript'],
  '/_local/vip-monthly.webp':['product/vip-monthly.webp','image/webp'],
  '/_local/vip-stage.webp':['product/vip-stage.webp','image/webp'],
  ...Object.fromEntries([
    'hero', 'hero-mobile', 'plinth', 'monthly',
    'rank-bronze', 'rank-silver', 'rank-gold', 'rank-platinum', 'rank-diamond', 'rank-overlord', 'rank-obsidian', 'rank-maxed',
    'perk-bounty', 'perk-lossback', 'perk-deposit', 'perk-packs', 'perk-milestones'
  ].map(name => ['/_local/vip-club/' + name + '.webp', ['product/vip-club/' + name + '.webp', 'image/webp']])),
  '/_local/vip-perk-bounty.webp':['product/vip-perk-bounty.webp','image/webp'],
  '/_local/vip-perk-lossback.webp':['product/vip-perk-lossback.webp','image/webp'],
  '/_local/vip-perk-deposit.webp':['product/vip-perk-deposit.webp','image/webp'],
  '/_local/vip.css':['product/vip.css','text/css'],
  '/_local/vip-pass.webp':['product/vip-pass.webp','image/webp'],
  '/_local/payout-popup.css':['product/payout-popup.css','text/css'],
  '/_local/board-games.css':['product/board-games.css','text/css'],
  '/_local/mines-symbols.webp':['product/mines-symbols.webp','image/webp'],
  '/_local/board-games.js':['product/board-games.js','text/javascript'],
  '/_local/board-odds.js':['product/board-odds.js','text/javascript'],
  '/_local/limbo-odds.js':['product/limbo-odds.js','text/javascript'],
  '/_local/coinflip-bolt.webp':['product/coinflip-bolt.webp','image/webp'],
  '/_local/coinflip-rain.webp':['product/coinflip-rain.webp','image/webp'],
  '/_local/coinflip-stage.webp':['product/coinflip-stage.webp','image/webp'],
  '/_local/pack-motion.js':['product/pack-motion.js','text/javascript'],
  '/_local/pack-motion.css':['product/pack-motion.css','text/css'],
  '/_local/create-modes.js':['create-modes.js','text/javascript'],
  '/_local/create-modes.css':['create-modes.css','text/css'],
  '/_local/battle-celebration.wav':['product/battle-celebration.wav','audio/wav'],
  '/_local/round-start.mp3':['round-start.mp3','audio/mpeg'],
  '/_local/item-change.mp3':['item-change.mp3','audio/mpeg'],
  '/_local/basic_win.mp3':['basic_win.mp3','audio/mpeg']
};
const csp = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; media-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; form-action 'none'; frame-src 'self'; object-src 'none'";

// Text.com customer support widget (public pages only).
const textSupportWidget = `<!-- Start of Text (www.text.com) code -->
<script>
    window.__lc = window.__lc || {};
    window.__lc.organizationId = "5d8901d9-488e-41da-a1a8-6e4bf00ba080";
    window.__lc.integration_name = "manual_onboarding";
    window.__lc.product_name = "text";
    ;(function(n,t,c){function i(n){return e._h?e._h.apply(null,n):e._q.push(n)}var e={_q:[],_h:null,_v:"2.0",on:function(){i(["on",c.call(arguments)])},once:function(){i(["once",c.call(arguments)])},off:function(){i(["off",c.call(arguments)])},get:function(){if(!e._h)throw new Error("[LiveChatWidget] You can't use getters before load.");return i(["get",c.call(arguments)])},call:function(){i(["call",c.call(arguments)])},init:function(){var n=t.createElement("script");n.async=!0,n.type="text/javascript",n.src="https://cdn.livechatinc.com/tracking.js",t.head.appendChild(n)}};!n.__lc.asyncInit&&e.init(),n.LiveChatWidget=n.LiveChatWidget||e}(window,document,[].slice))
</script>
<noscript><a href="https://www.text.com/chat-with-ai-agent/5d8901d9-488e-41da-a1a8-6e4bf00ba080/" rel="nofollow">Chat with AI Agent</a>, powered by <a href="https://www.text.com/" rel="noopener nofollow" target="_blank">Text</a></noscript>
<!-- End of Text code -->`;
const textSupportCspSources = {
  'script-src': 'https://*.livechatinc.com https://*.livechat-static.com https://*.static-text.com',
  'style-src': 'https://*.livechatinc.com https://*.livechat-static.com https://*.static-text.com',
  'media-src': 'https://*.livechatinc.com https://*.livechat-static.com https://*.files-text.com',
  'img-src': 'https://*.livechatinc.com https://*.livechat-static.com https://*.livechat-files.com https://*.files-text.com https://*.static-text.com',
  'font-src': 'https://*.livechatinc.com https://*.livechat-static.com https://*.static-text.com',
  'connect-src': 'https://*.livechatinc.com https://*.text.com https://*.livechat-static.com https://*.static-text.com https://*.files-text.com https://*.livechat-files.com wss://*.livechatinc.com wss://*.text.com',
  'frame-src': 'https://*.livechatinc.com https://*.text.com https://*.livechat-static.com https://*.static-text.com'
};
function withTextSupportCsp(policy) {
  return policy.split(';').map(directive => {
    const name = directive.trim().split(/\s+/)[0];
    return textSupportCspSources[name] ? directive + ' ' + textSupportCspSources[name] : directive;
  }).join(';');
}
let local;

function localize(value) {
  for (const host of ['sharkdraw.com', ...hosts]) {
    const from = 'https://' + host;
    const to = host === 'sharkdraw.com' ? local : local + '/_saved/' + host;
    value = value.replaceAll(from + '/', to + '/').replaceAll('"' + from + '"', '"' + to + '"')
      .replaceAll(encodeURIComponent(from + '/'), encodeURIComponent(to + '/'))
      .replaceAll((from + '/').replaceAll('/', '\\/'), (to + '/').replaceAll('/', '\\/'));
  }
  return value.replaceAll('SharkDraw','ThunderDraw');
}

const homeDropCopy = [
  ['Virtual boxes. Real prizes.', 'Explore mystery boxes.'],
  ['Win authenticated watches, graded cards, collectibles, and more. Ship your prizes or cash out instantly.',
    'Open packs, play case battles, and explore Originals. Drop values go straight to your wallet.'],
  ['- Unbox Luxury Goods and Win Big', '— Packs, Case Battles, and Originals'],
  ['where every case opening gives you a chance to win items shipped directly to you.',
    'where you can open packs and credit digital drop values to your wallet.'],
  ['Pick a mystery box, reveal a real item, then ship it home or cash out its value in crypto.',
    'Choose a mystery box, check its drop odds, and watch the reveal.'],
  ['Open it and watch the reveal. You always walk away with a real, authenticated item.',
    'Open the box and watch the reveal. The drop value goes straight to your wallet.'],
  ['Ship or cash out in crypto', 'See your result'],
  ['Ship it home, or instantly cash its value out to your balance in crypto and open the next box.',
    'View your drop and its value in your opening history.'],
  ['Purchase these virtual boxes from the ThunderDraw online store for a chance to win items ranging from everyday goods to high-end luxury products like Louis Vuitton bags and trendy electronics.',
    'Each box has a list of digital drops with their values and odds.'],
  ['You can start with regular online mystery box opening, where you select a box and open it to win valuable real-world products.',
    'Choose a mystery box to reveal a digital drop. Its value goes directly to your wallet.'],
  ['For a more competitive edge, try case battles, where you and other players open boxes simultaneously—the player with the highest total item value wins all items opened by both players.',
    'In case battles, players open boxes simultaneously and results settle to the wallet according to the battle rules.'],
  ['Items in real mystery boxes can range from everyday goods to high-end luxury items like cars, shoes, gaming gear, and watches. It\'s a simple yet exciting way to try your luck and discover valuable prizes.',
    'ThunderDraw packs reveal digital drops. Each drop has a displayed value and published chance.'],
  ['ThunderDraw offers exchange systems where you can trade unwanted items for platform credits or upgrade items.',
    'Digital drops credit the wallet directly.'],
  ['Can I exchange prizes I don\'t want?', 'Where does the value of a drop go?'],
  ['A new case-opening site built on shared FlameCase core logic.',
    'Explore ThunderDraw mystery boxes, case battles, and Originals.'],
];

const homePaymentCopy = [
  ['On ThunderDraw, you can use traditional payment methods such as credit cards, including Visa and MasterCard. This ensures users can conveniently add funds using familiar and trusted methods.',
    'Deposits and withdrawals are currently unavailable.'],
  ['Once your account is set up, you need to deposit funds.', 'You can try existing demo modes after opening a game.'],
  ['ThunderDraw accepts multiple payment methods, including credit cards and various cryptocurrencies such as Bitcoin and Ethereum, so you can easily fund your account and start playing.',
    'View the wallet for current payment availability.'],
];

function battleCreateAssets(req, account, freeSelected) {
  const policy = hostedDemoOnly ? { max: 0 } :
    account ? sponsorPolicy(account, readLocalWallet(accountWalletPath(account.id))) : { max: 100 };
  const settings = JSON.stringify({ ...policy, canCreateFree: canAdmin(req, account) && cashGameEnabled('battle'), freeSelected, player: account?.privateProfile ? 'Private player' : account?.name ?? '' }).replace(/</g, '\\u003c');
  return '<link rel="stylesheet" href="/_local/battle-create.css"><script id="td-create-settings" type="application/json">' +
    settings + '</script><script src="/_local/battle-create.js"></script>';
}
const nav = '<script>document.addEventListener("click",e=>{const a=e.target.closest?.("a[href]");if(!a||e.target.closest?.("[data-td-join-battle]")||a.hasAttribute("data-chat-battle-review")||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;const u=new URL(a.href);if(u.origin===location.origin&&/^\\/en\\/case-battles(?:\\/|$)/.test(u.pathname)){e.preventDefault();e.stopImmediatePropagation();location.assign(u.href)}},true)</script>';


function roomArchive(html, room) {
  const participants = room.users.map(player => escapeHTML(player.user?.name || 'Player')).join(' · ');
  const finished = Number(room.status) === 2;
  const names = (room.win_user || []).map(id => room.users.find(player => String(player.user_id) === String(id))?.user?.name)
    .filter(Boolean).map(escapeHTML).join(', ');
  const summary = '<style>#recorded-room{margin:24px auto;padding:24px;max-width:930px;background:#1a2229;color:#e6edf3;border:1px solid #404f5d;border-radius:12px}#recorded-room h1{font-size:24px;font-weight:700}#recorded-room p{margin:8px 0}#recorded-room a{color:#77c7e2}</style>' +
    '<section id="recorded-room"><a href="/en/case-battles">← Case Battles</a><h1>Captured room summary</h1><p>' +
    (finished ? 'Completed' : 'Status at capture: ' + escapeHTML(room.status)) + ' · ' + room.boxs.length +
    ' rounds · ' + escapeHTML(room.bean) + ' per seat</p><p>' + participants + '</p>' +
    (names ? '<p>Recorded winner: ' + names + '</p>' : '') + '<p>Round-by-round data was unavailable in this capture.</p></section>';
  return html.replace(/<script\b[\s\S]*?<\/script>/gi,'').replace(/<\/body>/i,summary + '</body>');
}

function documentPage(title, body, attributes = '', assets = '') {
  return `<!doctype html><html lang="en" data-td-room ${attributes}><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | ThunderDraw</title>
    <link rel="icon" href="/bolt.webp">${assets}</head><body>${body}</body></html>`;
}

const originalsLinks = [
  ...(coinflipEnabled ? [['/en/coinflip', 'Coinflip', navIcons.coinflip]] : []),
  ...Object.entries(houseGames.titles).map(([kind, title]) => ['/en/' + kind, title, navIcons[kind]]),
];

function siteHeader(route, account, query) {
  const wallet = account && readLocalWallet(accountWalletPath(account.id));
  const authMode = query.get('auth');
  const initial = !account && ['signin', 'signup'].includes(authMode) ? authMode : '';
  const links = [
    ['/en/mystery-boxes', 'Mystery Boxes', navIcons.packs],
    ['/en/case-battles', 'Case Battles', navIcons.battles]
  ];
  const isCurrent = href => route === href || route.startsWith(href + '/');
  const navLink = ([href, label, icon]) =>
    `<a href="${href}"${isCurrent(href) ? ' aria-current="page"' : ''}>${icon}<span>${label}</span></a>`;
  const extras = [['/en/raffles', 'Rewards', navIcons.rewards], ['/en/vip', 'VIP', navIcons.vip], ['/en/race', 'Race', navIcons.race]];
  return `<header class="td-site-header"><div class="td-site-bar">
    <a class="td-site-brand" href="/en" aria-label="ThunderDraw home"${route === '/en' ? ' aria-current="page"' : ''}><img src="/_local/logo.webp" width="145" height="36" alt="ThunderDraw"></a>
    <nav class="td-site-nav" aria-label="Main navigation">${links.map(navLink).join('')}
      <details class="td-site-more td-originals"${originalsLinks.some(([href]) => isCurrent(href)) || isCurrent('/en/item-upgrader') ? ' data-current' : ''}>
        <summary>${navIcons.originals}<span>Originals</span></summary>
        <div>${originalsLinks.map(navLink).join('')}${(underMaintenance('upgrader') || upgraderAvailable()) ? navLink(['/en/item-upgrader', 'Item Upgrader', navIcons.upgrade]) : ''}</div>
      </details>
      ${extras.map(navLink).join('')}
    </nav><div class="td-site-actions">
      <button type="button" class="td-chat-toggle" data-chat-open${account ? ' data-chat-signed-in' : ''} aria-label="Open live chat" aria-haspopup="dialog" title="Live chat">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 4H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3v4l4-4h9a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2ZM7 9h10M7 13h7"/>
        </svg>
      </button>
      ${account ? hostedDemoOnly
        ? cashWalletHeader(cashLedger?.balance(account.id), cashLedger ? activeDepositAddresses(depositSettings()) : {},
          wallet, cashWalletOptions(account))
        : walletPages.headerDeposit(wallet, activeDepositAddresses(depositSettings())) : ''}
      ${accountPages.headerAccount(account, route, googleAuth.configured, isAdmin(account, profiles.list) ? adminRoute : '',
        wallet && accountRole(wallet) === 'streamer', {
          initial, status: query.get('status'), referral: initial === 'signup' ? profiles.invite(query.get('ref')) || '' : ''
        })}
    </div></div></header>`;
}

const homePaymentIcons = `<ul class="td-site-footer-payments" role="list" aria-label="Crypto payment methods">
  ${Object.entries(depositAddresses).map(([currency, networks]) => {
    const label = escapeHTML(currency + ' · ' + Object.keys(networks).join(', '));
    return `<li><span role="img" aria-label="${label}" title="${label}">${assetIcon(currency)}</span></li>`;
  }).join('')}
</ul>`;

function siteFooter(home = false) {
  return `<footer class="td-site-footer">
  <div class="td-site-footer-inner">
    <div class="td-site-footer-brand">
      <a href="/en" aria-label="ThunderDraw home"><img src="/_local/logo.webp" alt="ThunderDraw" width="220" height="45"></a>
      <p>© 2024–${new Date().getUTCFullYear()} ThunderDraw</p>
      <p class="td-site-footer-age"><strong>18+</strong><span>You must be at least 18 years old to play.</span></p>
      ${home ? homePaymentIcons : ''}
    </div>
    <nav aria-label="Footer games"><h2>Games</h2><a href="/en/mystery-boxes">Mystery Boxes</a><a href="/en/case-battles">Case Battles</a></nav>
    <nav aria-label="Footer Originals"><h2>Originals</h2>${originalsLinks.map(([href, label]) => `<a href="${href}">${label}</a>`).join('')}</nav>
    <nav aria-label="Footer extras"><h2>Extras</h2><a href="/en/account">Profile</a><a href="/en/affiliate">Affiliate</a>
      <a href="/en/wallet" data-open-deposit>Wallet</a><a href="/en/raffles">Rewards</a><a href="/en/race">Races</a></nav>
    <nav aria-label="Footer policies"><h2>Policies</h2><a href="/en/policies/rules">Platform rules</a>
      <a href="/en/policies/faq">FAQ</a><a href="/en/policies/privacy-policy">Privacy policy</a>
      <a href="/en/policies/tac">Terms &amp; Conditions</a></nav>
    <nav aria-label="Footer community"><h2>Community</h2><a href="/en/policies/faq">Help &amp; FAQ</a></nav>
  </div>
</footer>`;
}

function battlePage() {
  return documentPage('Case Battle', '<main class="shell" id="app"></main>', 'data-td-battle',
    '<link rel="stylesheet" href="/_local/arena.css"><script type="module" src="/_local/app.js"></script>');
}

function openingPage(pack, account, reward, streamer) {
  const find = id => records['GET ' + original + '/en/mystery-boxes/' + id + ' page ' + emptyBody];
  const capturedPack = find(pack.id);
  const source = read(capturedPack || find(3)).toString('utf8');
  return packDocument(localize(source).replace(/<title>[^<]*<\/title>/,
    () => '<title>' + escapeHTML(pack.name) + ' | ThunderDraw</title>'), pack, account, reward, capturedPack ? pack.id : 3, streamer, hostedDemoOnly && (reward ? !cashLedger : !cashGameEnabled('packs')));
}

const payoutAssets = '<link rel="stylesheet" href="/_local/payout-popup.css"><script defer src="/_local/payout-popup.js"></script><script defer src="/_local/originals-odds.js"></script>';
const originalsControls = '<link rel="stylesheet" href="/_local/originals-controls.css">';

function upgraderPage() {
  return documentPage('Item Upgrader',
    `<main class="shell" id="app" data-upgrade-min="${upgradeMinCents}" data-upgrade-max="${upgradeMaxCents}" data-upgrade-max-chance="${upgradeMaxChance}"></main>`,
    'data-td-upgrader', payoutAssets + '<link rel="stylesheet" href="/_local/upgrader.css"><script type="module" src="/_local/app.js"></script>');
}

function coinflipPage() {
  return documentPage('Coinflip', '<main id="app" class="coinflip"></main>', 'data-td-coinflip',
    payoutAssets + '<link rel="stylesheet" href="/_local/coinflip.css">' + originalsControls + '<script type="module" src="/_local/app.js"></script>');
}

function displayPack(data) {
  const pack = displayById.get(String(data?.id));
  if (!pack) return data;
  return { ...data, name: pack.name, cover: pack.cover, bean: (pack.cents / 100).toFixed(2),
    awards: data.awards?.map((award, index) => {
      const drop = pack.drops[index];
      if (!drop) return award;
      const bean = (drop.cents / 100).toFixed(2);
      return { ...award, bean, bili: String(drop.weight / pack.weight),
        awards: { ...award.awards, bean, name: drop.name, cover: drop.image } };
    }) };
}

function newVoucherImage(item) {
  const credit = /^(Lightning credit|(?:ThunderDraw )?Voucher|(?:Loot|ThunderDraw) Voucher(?: \$[\d.]+)?)$/i.test(item.name);
  const oldPlaceholder = item.image?.endsWith('/bdb0d282b68faa8b21334f62c94c18b4e1e5932ba3a52a813de77a9c218fedd7');
  if (!credit && !oldPlaceholder) return item;
  const src = '/_local/vouchers/' + item.cents + '.webp';
  return { ...item, name: credit ? 'Lightning Voucher' : item.name, image: src };
}

function drawPack(pack, draw = randomInt) {
  let ticket = draw(pack.weight);
  return pack.drops.find(drop => (ticket -= drop.weight) < 0);
}

const pending=new Map();
async function recoverImage(key,send,frameless=false){
  const dir=path.join(dataDirectory,'recovered'),file=path.join(dir,key);
  if(fs.existsSync(file))return send(200,'image/webp',fs.readFileSync(file));
  if(!pending.has(key))pending.set(key,(async()=>{
    try{
      const response=await fetch(external[key],{redirect:'error',signal:AbortSignal.timeout(5000)});
      if(!response.ok)return;
      const data=Buffer.from(await response.arrayBuffer());
      if(data.toString('ascii',0,4)!=='RIFF'||data.toString('ascii',8,12)!=='WEBP')return;
      fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file+'.tmp',data);fs.renameSync(file+'.tmp',file);
    }catch{}finally{pending.delete(key)}
  })());
  await pending.get(key);
  if(fs.existsSync(file))return send(200,'image/webp',fs.readFileSync(file));
  if(frameless)return send(200,'image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><path fill="#7593a8" d="m69 24-31 42h20l-10 28 34-44H62z"/><text x="60" y="109" text-anchor="middle" fill="#aab9c5" font-family="sans-serif" font-size="9">Artwork unavailable</text></svg>');
  return send(200,'image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><rect x="19" y="8" width="122" height="144" rx="9" fill="#232f3b" stroke="#6989a2"/><path fill="#78bff9" d="m89 32-35 49h22l-9 29 38-52H82z"/><text x="80" y="134" text-anchor="middle" fill="#c1d1dc" font-family="sans-serif" font-size="12">Photo unavailable</text></svg>');
}
const server = http.createServer(async (req,res) => {
  let route;
  let account;
  let url;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  const send = (status,type,data) => {
    const policy = accountRoutes.has(route) || route === '/en/account/verify' || route?.startsWith('/en/policies/') || route?.startsWith(creatorRacePrefix) || route === adminRoute
      ? "default-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"
      : route === '/en/vip' ? csp.replace("form-action 'none'", "form-action 'self'") : csp;
    const textSupportEnabled = type.startsWith('text/html') &&
      (route === '/' || route === '/en' || route?.startsWith('/en/')) &&
      (policy === csp || route === '/en/vip') && route !== adminRoute &&
      !/^\/en\/(?:account|wallet|deposit|withdraw|security)(?:\/|$)/.test(route);
    res.writeHead(status, {'Content-Type':type,'Content-Security-Policy':textSupportEnabled ? withTextSupportCsp(policy) : policy,'Cache-Control':'no-store','Referrer-Policy':'same-origin'});
    if (type.startsWith('text/html')) {
      let html=String(data);
      const gamePage = route?.match(/^\/en\/([a-z-]+)$/)?.[1];
      const cashOriginal = gamePage === 'item-upgrader' ? 'upgrader' : gamePage;
      if (hostedDemoOnly && !cashGameEnabled(cashOriginal)) {
        html = html.replace(/<html\b/i, '$& data-td-demo-only');
      }
      html = html.replace(/<head\b[^>]*>/i, '$&<link rel="stylesheet" href="/_local/staging.css">');
      if (!paymentsEnabled && !hostedDemoOnly) {
        html = html.replace(/<body\b[^>]*>/i, '$&<aside class="td-staging-notice" aria-label="Payment availability">Cash play, deposits, and withdrawals are unavailable.</aside>');
      }
      if (route && /^\/en\/(?:mystery-boxes|case-battles|raffles|streamer|coinflip|limbo|mines|towers|keno|blackjack|item-upgrader)(?:\/|$)/.test(route)) {
        html = html.replace(/<head\b[^>]*>/i, tag => tag +
          '<link rel="stylesheet" href="/_local/fairness.css"><script defer src="/_local/fairness.js"></script>');
      }
      if (route === '/en/case-battles') {
        const category = battleCategory(url.searchParams.get('category'));
        const createFree = canAdmin(req, account) && cashGameEnabled('battle');
        html = html.replace('</head>', '<link rel="stylesheet" href="/_local/arena.css">' +
          (createFree ? '<meta name="td-free-create" content="1">' : '') + '</head>');
        html = html.replace(/<body\b/i, '<body data-td-battle-category="' + category + '"' + (createFree ? ' data-td-free-create' : ''));
        html = html.replace('<div data-testid="battle-list-toolbar"', battleCategoryLinks(category) + '<div data-testid="battle-list-toolbar"');
        if (category === 'free') {
          html = html.replace(/<a\b[^>]*href="[^"]*case-battles\/create(?:\.html)?"[^>]*>[\s\S]*?<\/a>/,
            link => createFree ? link.replace(/href="[^"]*"/, 'href="/en/case-battles/create?free=1"').replace('>Create Battle<', '>Create Free Battle<') : '');
        }
      }
      if (!html.includes('data-td-room')) html=html.replace('</head>', '<script defer src="/_local/native.js"></script><link rel="stylesheet" href="/_local/pack-motion.css"><script defer src="/_local/pack-motion.js"></script><link rel="icon" href="/bolt.webp"><style>img[data-td-pack]{object-fit:contain!important;background:#21272c;border-radius:6px}nav a:has(img[data-td-brand]){flex-shrink:0}nav img[data-td-brand]{width:110px!important;min-width:110px;height:29px!important;object-fit:contain!important}[data-testid=mystery-box-list-card] img{padding:4px 3px 22px;object-fit:contain!important}img.item-image[src*=\"/_local/vouchers/\"]{padding-inline:3px}div:has(>[data-testid=live-drop-opener-avatar])>img[src*=\"/_local/vouchers/\"]{width:min(132px,100%)}</style></head>');
      if (route?.startsWith('/en/') || route === '/en' || route?.startsWith(creatorRacePrefix)) {
        const localPage = html.includes('<html lang="en" data-td-room');
        const residentLayout = !localPage && html.includes('id="overlay"');
        const header = siteHeader(route, account, url.searchParams);
        const footer = siteFooter(route === '/en' || route === '/en/');
        html = html.replace('</head>', '<link rel="stylesheet" href="/_local/site.css"><link rel="stylesheet" href="/_local/account.css"><link rel="stylesheet" href="/_local/live-chat.css">' +
          '<script defer src="/_local/site.js"></script><script defer src="/_local/live-chat.js"></script>' +
          (account ? '<link rel="stylesheet" href="/_local/wallet.css"><script defer src="/_local/wallet.js"></script><script defer src="/_local/payment-copy.js"></script>' : '') +
          '<script defer src="/_local/account.js"></script></head>');
        if (localPage) {
          html = html.replace('<body>', '<body data-td-site>' + header).replace('</body>', footer + '</body>');
        } else {
          html = html.replace('</body>', '<template id="td-site-header-template"' +
            (residentLayout ? ' data-td-captured' : '') + '>' + header + footer + '</template></body>');
        }
      } else if (route === adminRoute) {
        html = html.replace('</body>', siteFooter() + '</body>');
      }
      if (route === '/en/case-battles' || route?.startsWith('/en/case-battles/')) {
        html = html.replace(/<body\b/i, '<body data-td-battle-page');
      }
      html = html.replace(/<head\b[^>]*>/i, tag => tag +
        '<link rel="stylesheet" href="/_local/info-dialog.css"><script defer src="/_local/info-dialog.js"></script>');
      html = html.replace('</head>', '<link rel="stylesheet" href="/_local/action-buttons.css"></head>');
      if (account && route?.startsWith('/_local/')) html = html.replace('<html ', '<html data-td-account ');
      if (textSupportEnabled) html = html.replace(/<\/body>/i, tag => textSupportWidget + tag);
      data=html;
    }
    res.end(data);
  };
  const json = data => send(200,'application/json',localize(JSON.stringify(data)));
  try {
    const hostHeader = req.headers.host;
    const canonicalHost = new URL(local).host;
    if (hostHeader !== canonicalHost && !(renderOrigin && hostHeader === renderOrigin.host)) {
      return send(403, 'text/plain', 'Unrecognized host.');
    }
    if (!req.url.startsWith('/') || req.url.startsWith('//')) return send(400,'text/plain','Invalid request target.');
    url = new URL(req.url,local);
    if (url.origin !== local) return send(400,'text/plain','Invalid request target.');
    route = url.pathname;

    if (/^\/(?:en\/)?mystery-boxes\/create(?:\.html)?\/?$/.test(route) && ['GET', 'HEAD'].includes(req.method)) {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404, 'text/plain', 'Page not found.');
      return redirectTo(res, '/en/mystery-boxes');
    }
    if (req.method === 'GET' && route === '/en/case-battles' && ['waiting', 'completed'].includes(url.searchParams.get('category')) &&
        !url.searchParams.has('_rsc') && req.headers.rsc !== '1') {
      const params = new URLSearchParams(url.searchParams);
      params.delete('category');
      return redirectTo(res, route + (params.size ? '?' + params : ''));
    }
    if (req.method === 'GET' && /^\/en\/case-battles\/create(?:\.html)?\/?$/.test(route) &&
        url.searchParams.get('free') === '1' && !(cashGameEnabled('battle') && canAdmin(req, googleAuth.session(req)))) {
      return redirectTo(res, '/en/case-battles?category=free');
    }
    const capturedBattle = route.match(/^\/en\/case-battles\/([a-f0-9-]{36})\/?$/i);
    if ((hostedDemoOnly || launchHistoryStart) && capturedBattle &&
        ['GET', 'HEAD'].includes(req.method) &&
        !localBattles.find(capturedBattle[1])) {
      return send(404, 'text/plain', 'Battle not found.');
    }
    if (route === '/healthz' && req.method === 'GET') {
      return send(200, 'application/json', JSON.stringify({ status: 'ok', environment: publicOrigin ? 'render' : 'staging', paymentsEnabled: Boolean(cashLedger), ...(cashLedger && { cashPlayEnabled: cashPlayReady() }) }));
    }
    if (hostHeader !== canonicalHost) {
      if (req.method === 'GET' || req.method === 'HEAD') return redirectTo(res, url.href);
      return send(403, 'text/plain', 'Open ThunderDraw on its configured HTTPS domain.');
    }
    // Block internal files and runtime data paths.
    let decodedPath;
    try { decodedPath = decodeURIComponent(route).replaceAll(String.fromCharCode(92), '/'); } catch { return send(400,'text/plain','Invalid path.'); }
    if (/(?:^|\/)(?:\.td-accounts|\.git|\.env|browser|recovered|node_modules)(?:\/|$)/i.test(decodedPath) || /(?:^|\/)(?:google-auth\.local\.json|local-upgrader\.json|local-battles\.json|package\.json|LAUNCH-READINESS\.md)(?:\/|$)/i.test(decodedPath) || /\.(?:cjs(?:\.js)?|pem|key|sqlite|db|log|zip)(?:\/|$)/i.test(decodedPath)) return send(404,'text/plain','Page not found.');
    if (route === '/_local/staging.css' && req.method === 'GET') return send(200, 'text/css; charset=utf-8', fs.readFileSync(path.join(__dirname, 'product', 'staging.css')));
    const manualCashWrite = cashLedger && req.method === 'POST' && ['/auth/deposit', '/auth/withdraw-cash'].includes(route);
    if (!manualCashWrite && !paymentsEnabled && /^\/auth\/(?:deposit|withdraw(?:-cash|-affiliate)?)\/?$/i.test(route)) {
      return send(403, 'application/json', '{"message":"Deposits and withdrawals are unavailable."}');
    }
    if (/^\/(?:en\/)?auth\/google(?:\/|$)/i.test(route)) {
      if (!googleAuth.configured || (req.method !== 'GET' && !(route === '/auth/google/signup' && req.method === 'POST'))) {
        return send(403, 'text/plain', 'Google sign-in is unavailable for this request.');
      }
    }
    let routeName;
    try { routeName = decodeURIComponent(route).replaceAll(String.fromCharCode(92), '/'); }
    catch { return send(400, 'text/plain', 'Invalid path.'); }
    if (underMaintenance('upgrader') && /^\/(?:en\/)?(?:item-upgrader|upgrader)(?:\.html)?\/*$/i.test(routeName) &&
        ['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Cache-Control', 'no-store');
      return send(503, 'text/html; charset=utf-8', documentPage('Item Upgrader under maintenance',
        '<main class="td-profile-page"><section class="td-profile-card"><h1>Item Upgrader is under maintenance</h1><p>Please check back later.</p><a class="td-account-button" href="/en">Back to ThunderDraw</a></section></main>',
        '', '<link rel="stylesheet" href="/_local/site.css"><link rel="stylesheet" href="/_local/account.css">'));
    }
    if (underMaintenance('upgrader') && /^\/api\/(?:upgrader|upgrade)(?:\/|$)/i.test(routeName)) {
      res.setHeader('Cache-Control', 'no-store');
      return send(503, 'application/json', JSON.stringify({ message: 'Item Upgrader is under maintenance.' }));
    }
    const pageGame = /^\/en\/mystery-boxes(?:\/|$)/.test(routeName) ? 'packs'
      : /^\/en\/case-battles\/create\/?$/.test(routeName) ? 'battle'
      : /^\/en\/(limbo|keno)\/?$/.exec(routeName)?.[1];
    if (pageGame &&
        underMaintenance(pageGame) && ['GET', 'HEAD'].includes(req.method)) {
      res.setHeader('Cache-Control', 'no-store');
      return send(503, 'text/html; charset=utf-8', documentPage(maintenanceMessage(pageGame),
        '<main class="td-profile-page"><section class="td-profile-card"><h1>' + maintenanceMessage(pageGame) +
        '</h1><p>Please check back later.</p><a class="td-account-button" href="/en">Back to ThunderDraw</a></section></main>',
        '', '<link rel="stylesheet" href="/_local/site.css"><link rel="stylesheet" href="/_local/account.css">'));
    }
    if (!upgraderEnabled() && /(?:^|\/)(?:item-upgrader|upgrader|upgrade)(?:\.html|\.css)?(?:\/|$)/i.test(routeName)) {
      return send(404, 'text/plain; charset=utf-8', 'Page not found.');
    }
    const adminMatch = /^\/(?:en\/+)?noope-admin(\/action)?\/*$/i.exec(route);
    if (adminMatch) {
      route = adminRoute;
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      const requester = googleAuth.session(req);
      if (req.method !== (adminMatch[1] ? 'POST' : 'GET') || !isAdmin(requester, profiles.list)) {
        return send(404, 'text/plain; charset=utf-8', 'Page not found.');
      }
      if (!canAdmin(req, requester)) {
        return send(403, 'text/html; charset=utf-8', documentPage('Verify administrator access',
          '<main class="td-profile-page"><section class="td-profile-card"><h1>Verify administrator access</h1><p>Enable an authenticator in your account security settings, then sign out and sign in again.</p><a class="td-account-button" href="/en/account/security">Open account security</a></section></main>',
          '', '<link rel="stylesheet" href="/_local/site.css"><link rel="stylesheet" href="/_local/account.css">'));
      }
      const renderAdmin = (status, params, error = '') => {
        const race = raceConfig(params.get('period'));
        const raceJournal = readRaceJournal(race.monthly ? monthlyRaceFile : raceFile);
        const rows = cashLedger?.pendingManual();
        const cashQueue = rows && { count: rows.length,
          html: params.get('tab') === 'cashier' ? cashQueuePage(rows, adminRoute, profiles.get,
            requester.id === cashTreasuryId ? { ...cashLedger.reserveOverview(),
              wallet: cashLedger.balance(requester.id).available, moved: params.get('reserve') === 'updated' } : null) : '' };
        const promoCodes = params.get('tab') === 'promo-codes'
          ? promoAdminPage(cashLedger?.listPromos(), adminRoute) : '';
        const tab = params.get('tab');
        const member = params.get('member');
        const recentBets = [];
        const entries = raceEntries(false, tab === 'bets' || (tab === 'users' && member) ? account => {
          if (member && account.id !== member) return undefined;
          return bet => {
            if (recentBets.length === 50 && bet.date < recentBets.at(-1).date) return;
            const index = recentBets.findIndex(row => row.date <= bet.date);
            recentBets.splice(index < 0 ? recentBets.length : index, 0, { ...bet, account });
            if (recentBets.length > 50) recentBets.pop();
          };
        } : undefined);
        if (cashLedger && tab === 'users' && member) {
          const entry = entries.find(item => item.id === member);
          if (entry) {
            const state = cashLedger.rewardState(member);
            if (state.initialized) entry.wallet.cashBounty = cashRewards.activeBounty(state, Date.now());
          }
        }
        if (tab === 'users' && member && requester.id === cashTreasuryId) {
          const entry = entries.find(item => item.id === member);
          if (entry) {
            const current = readLocalWallet(accountWalletPath(member));
            entry.affiliateReview = affiliateReconciliation.snapshot(affiliateStats(entry, current));
            entry.affiliateCorrectionReviews = current.affiliateCorrectionReviews || [];
          }
        }
        const adjustments = !tab || tab === 'activity' || tab === 'overview' ? cashLedger?.balanceAdjustments() ?? [] : [];
        return send(status, 'text/html; charset=utf-8', documentPage('Admin',
          adminPage(entries, { actor: requester.id, params, error, raceJournal, race, cashQueue, promoCodes, recentBets, adjustments,
            mayAdjustCash: Boolean(cashLedger && requester.id === cashTreasuryId),
            gameMaintenance: Object.fromEntries(Object.keys(maintenanceGames).map(game => [game, [maintenanceGames[game], underMaintenance(game)]])),
            rainSettings: rainSettings(), demoOdds, canManageRuntime: Boolean(cashLedger),
            runtimeAudit: !tab || tab === 'activity' || tab === 'overview' ? cashLedger?.runtimeAudit() : undefined,
            wagerSettings: tab === 'wager-rates' ? cashLedger?.wagerRates() : undefined,
            waitingBattles: localBattles.list().filter(waitingBattle).length, depositsConfig: depositSettings(),
            liveDepositAddresses: activeDepositAddresses(depositSettings()),
            depositAddressRequests: tab === 'deposit-addresses' && cashLedger ? addressReview.requests(cashLedger) : {},
            canRequestDepositAddress: Boolean(cashLedger && requester.id === cashTreasuryId),
            liveCashierAvailable: Boolean(cashLedger) }), '',
          '<link rel="stylesheet" href="/_local/site.css"><link rel="stylesheet" href="/_local/admin.css"><link rel="stylesheet" href="/_local/admin-wagers.css"><link rel="stylesheet" href="/_local/race.css"><script defer src="/_local/payment-copy.js"></script>')
          .replace('<body>', '<body data-td-site>'));
      };
      if (!adminMatch[1]) return renderAdmin(200, url.searchParams);
      if (req.headers.origin !== local) return send(403, 'text/plain', 'Open the ThunderDraw admin panel first.');
      let fields;
      try { fields = await credentialFields(req); }
      catch (error) {
        if (!(error instanceof AccountError)) throw error;
        return send(error.status, 'text/plain', error.message);
      }
      const currentRequester = googleAuth.session(req);
      if (currentRequester?.id !== requester.id || !canAdmin(req, currentRequester)) {
        return send(404, 'text/plain; charset=utf-8', 'Page not found.');
      }
      const operation = fields.get('operation');
      if (operation === 'request-deposit-address') {
        const params = new URLSearchParams({ tab: 'deposit-addresses' });
        if (!cashLedger || requester.id !== cashTreasuryId) return renderAdmin(403, params, 'Only the reserve operator can request address changes.');
        const result = addressReview.record(cashLedger, fields, requester.id, activeDepositAddresses(depositSettings()));
        if (result.error) return renderAdmin(result.status || 400, params, result.error);
        params.set('saved', operation);
        return redirectTo(res, adminRoute + '?' + params);
      }
      if (operation === 'cancel-waiting-battles') {
        const tab = new URLSearchParams({ tab: 'battles' });
        if (fields.get('confirm') !== '1') return renderAdmin(400, tab, 'Confirm the cancellation first.');
        let cancelled = 0;
        let failed = 0;
        for (const room of localBattles.list().filter(waitingBattle)) {
          if (room.sponsorship) {
            const result = cancelSponsoredBattle(room);
            if (result.error) {
              failed++;
              continue;
            }
          } else {
            if (room.ownerId && !room.cashPlay &&
                readLocalWallet(accountWalletPath(room.ownerId)).battleSettlements?.[room.id]) continue;
            cancelOrdinaryBattle(room);
          }
          cancelled++;
        }
        if (failed) return renderAdmin(409, tab, `${cancelled} cancelled. ${failed} funded battle(s) require review before cancellation.`);
        return redirectTo(res, adminRoute + '?tab=battles&cancelled=' + cancelled);
      }
      if (cashLedger && ['promo-create', 'promo-disable'].includes(operation)) {
        const queue = new URLSearchParams({ tab: 'promo-codes' });
        const wantsJSON = req.headers.accept === 'application/json';
        try {
          const limit = (fields.get('limit') || '').trim();
          const promo = cashLedger.managePromo({ code: fields.get('code'), actor: requester.id,
            cents: parseDollars(fields.get('amount')), requiresDeposit: fields.get('recentDeposit') === '1',
            limit: limit ? (/^\d+$/.test(limit) ? Number(limit) : NaN) : null, disable: operation === 'promo-disable' });
          return wantsJSON ? json({ code: promo.code, disabled: promo.disabled_at !== null }) : redirectTo(res, adminRoute + '?tab=promo-codes');
        } catch (error) {
          if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
          return wantsJSON ? send(409, 'application/json', JSON.stringify({ message: error.message }))
            : renderAdmin(409, queue, error.message);
        }
      }
      if (cashLedger && ['reserve-fund', 'reserve-release'].includes(operation)) {
        if (requester.id !== cashTreasuryId) return send(403, 'application/json', '{"message":"Only the configured reserve operator can move reserve funds."}');
        let result;
        try {
          result = cashLedger.moveGameReserve({ id: fields.get('id'), operator: requester.id,
            direction: operation.slice(8), cents: parseAdminDollars(fields.get('amount')) });
        } catch (error) {
          if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
          return req.headers.accept === 'application/json'
            ? send(409, 'application/json', JSON.stringify({ message: error.message }))
            : renderAdmin(409, new URLSearchParams({ tab: 'cashier' }), error.message);
        }
        return req.headers.accept === 'application/json'
          ? json(result) : redirectTo(res, adminRoute + '?tab=cashier&reserve=updated');
      }
      if (operation === 'save-wager-rates') {
        const params = new URLSearchParams({ tab: 'wager-rates' });
        const wantsJSON = req.headers.accept === 'application/json';
        const fail = (status, message) => wantsJSON ? send(status, 'application/json', JSON.stringify({ message }))
          : renderAdmin(status, params, message);
        if (!cashLedger) return fail(403, 'Cash wager settings are unavailable.');
        const game = fields.get('game');
        if (!Object.hasOwn(wagering.adjustableWagerGames, game)) return fail(400, 'Choose an editable game.');
        const rates = Object.fromEntries(wagering.wagerRateKeys(game).map(key => {
          const [input] = fields.getAll(key);
          const value = input?.trim();
          const parsed = value === '' ? null : /^\d{1,3}$/.test(value ?? '') ? Number(value) : NaN;
          return [key, fields.getAll(key).length === 1 ? parsed : NaN];
        }));
        try { cashLedger.setWagerRates({ game, actor: requester.id, rates }); }
        catch (error) {
          if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
          return fail(400, error.message);
        }
        params.set('saved', operation);
        return wantsJSON ? json({ game, rates }) : redirectTo(res, adminRoute + '?' + params);
      }
      if (['save-maintenance', 'save-rain', 'save-demo-odds', 'set-player-wager'].includes(operation)) {
        const tabs = { 'save-maintenance': 'maintenance', 'save-rain': 'rain', 'save-demo-odds': 'role-odds', 'set-player-wager': 'users' };
        const params = new URLSearchParams({ tab: tabs[operation] });
        const target = fields.get('member');
        if (operation === 'set-player-wager' && target) params.set('member', target);
        const reason = fields.get('reason')?.trim();
        const fail = (status, message) => renderAdmin(status, params, message);
        if (!cashLedger) return fail(403, 'The cash ledger is unavailable.');
        if (!reason || reason.length < 3 || reason.length > 160) return fail(400, 'Enter a reason of 3 to 160 characters.');
        if (operation === 'save-maintenance') {
          const game = fields.get('game');
          const paused = fields.get('paused');
          if (!Object.hasOwn(maintenanceGames, game) || !['0', '1'].includes(paused)) return fail(400, 'Choose a game and status.');
          cashLedger.setRuntimeSetting('maintenance:' + game, paused === '1', requester.id, reason);
        } else if (operation === 'save-rain') {
          const amount = parseDollars(fields.get('amount'));
          const tipMinimum = parseDollars(fields.get('tipMinimum'));
          if (amount == null || tipMinimum == null || tipMinimum < 1) return fail(400, 'Enter a valid Rain amount and a positive minimum tip.');
          cashLedger.setRuntimeSetting('rain', { amount, tipMinimum }, requester.id, reason);
          liveChat.refreshRain();
        } else if (operation === 'save-demo-odds') {
          const role = fields.get('role');
          const divisor = fields.get('divisor');
          if (!['user', 'streamer', 'vip-user', 'tester', 'admin'].includes(role) || !/^(?:[1-9]|10)$/.test(divisor ?? '')) {
            return fail(400, 'Choose a role and a whole divisor from 1 to 10.');
          }
          cashLedger.setRuntimeSetting('demo-odds:' + role, Number(divisor), requester.id, reason);
        } else {
          if (requester.id !== cashTreasuryId) return fail(403, 'Only the reserve operator can edit qualifying wagers.');
          if (!/^[a-f0-9]{64}$/.test(target ?? '') || !profiles.get(target)) return fail(400, 'Choose an existing account.');
          const cents = parseDollars(fields.get('amount'));
          if (cents == null) return fail(400, 'Enter a qualifying wager total in USD.');
          try {
            cashLedger.setPlayerWager({ account: target, actor: requester.id, cents, expected: fields.get('expected'), reason },
              () => BigInt(projectedCashActivity(target).wageredExactCents));
          } catch (error) {
            if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
            return fail(409, error.message);
          }
        }
        params.set('saved', operation);
        return redirectTo(res, adminRoute + '?' + params);
      }
      if (operation === 'cash-adjust') {
        const target = fields.get('member');
        const params = new URLSearchParams({ tab: 'users', member: target ?? '' });
        const wantsJSON = req.headers.accept === 'application/json';
        const fail = (status, message) => wantsJSON ? send(status, 'application/json', JSON.stringify({ message }))
          : renderAdmin(status, params, message);
        if (!cashLedger || requester.id !== cashTreasuryId) return fail(403, 'Only the configured reserve operator can edit cash balances.');
        if (!/^[a-f0-9]{64}$/.test(target ?? '') || !profiles.get(target)) return fail(400, 'Choose an existing account.');
        const mode = fields.get('mode');
        let result;
        try {
          result = cashLedger.adjustCashBalance({ id: fields.get('requestId'), actor: requester.id, account: target,
            mode, amount: parseAdminDollars(fields.get('amount'), mode === 'adjust'), expected: /^\d+$/.test(fields.get('expected') ?? '') ? Number(fields.get('expected')) : null,
            reason: fields.get('reason')?.trim() });
        } catch (error) {
          if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
          return fail(409, error.message);
        }
        if (wantsJSON) return json({ saved: true, ...result });
        params.set('saved', operation);
        return redirectTo(res, adminRoute + '?' + params);
      }
      if (hostedDemoOnly && ['adjust', 'pay-race-prize', 'creator-campaign-settle'].includes(operation)) {
        return send(403, 'application/json', '{"message":"Balance credits are unavailable."}');
      }
      if (cashLedger && ['cash-approve', 'cash-sent', 'cash-reject'].includes(operation)) {
        const queue = new URLSearchParams({ tab: 'cashier' });
        let result;
        try {
          result = cashLedger.decideManual({ id: fields.get('record'), actor: requester.id,
            operation: operation.slice(5), reference: fields.get('reference'),
            treasury: !cashPlayProblem() ? cashLedgerModule.gameReserveAccount : undefined,
            operator: cashTreasuryId });
        } catch (error) {
          if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
          return req.headers.accept === 'application/json'
            ? send(409, 'application/json', JSON.stringify({ message: error.message })) : renderAdmin(409, queue, error.message);
        }
        return req.headers.accept === 'application/json'
          ? json({ status: result.status }) : redirectTo(res, adminRoute + '?tab=cashier');
      }
      if (!paymentsEnabled && ['approve', 'mark-sent', 'save-deposit-address', 'creator-cashout-pay'].includes(operation)) {
        return send(403, 'application/json', '{"message":"Cashier approvals and payouts are unavailable."}');
      }
      if (operation === 'save-deposit-address') {
        const result = updateLocalWallet(depositSettingsFile, state => saveDepositAddress(state, fields, requester.id, Date.now()));
        const params = new URLSearchParams({ tab: 'deposit-addresses' });
        if (req.headers.accept === 'application/json') return result.error
          ? send(result.status || 409, 'application/json', JSON.stringify({ message: result.error }))
          : json({ saved: true, replayed: Boolean(result.replayed) });
        if (result.error) return renderAdmin(result.status || 409, params, result.error);
        params.set('saved', operation);
        return redirectTo(res, adminRoute + '?' + params);
      }
      if (operation === 'pay-race-prize' || operation === 'disqualify-race-prize') {
        const week = Number(fields.get('week'));
        const params = new URLSearchParams({ tab: 'race', week });
        const race = raceConfig(fields.get('period'));
        if (race.monthly) params.set('period', 'monthly');
        const file = race.monthly ? monthlyRaceFile : raceFile;
        const result = withWalletLock(file + '.lock', () => decideRacePrize({
          ...race, week, member: fields.get('member'), operation, now: Date.now(), actor: requester.id,
          loadEntries: raceEntries, readJournal: () => readRaceJournal(file), saveJournal: periods => {
            const key = race.monthly ? 'months' : 'weeks';
            fs.writeFileSync(file + '.tmp', JSON.stringify({ [key]: periods }), { mode: 0o600 });
            fs.renameSync(file + '.tmp', file);
          }, updateWallet: (id, update) => updateLocalWallet(accountWalletPath(id), update)
        }));
        if (req.headers.accept === 'application/json') return result.error
          ? send(result.status || 409, 'application/json', JSON.stringify({ message: result.error }))
          : json({ saved: true, replayed: Boolean(result.replayed) });
        if (result.error) return renderAdmin(result.status || 409, params, result.error);
        params.set('saved', operation);
        return redirectTo(res, adminRoute + '?' + params);
      }
      const targetId = fields.get('member');
      const target = /^[a-f0-9]{64}$/.test(targetId || '') && profiles.get(targetId);
      const depositAction = operation === 'approve' || operation === 'reject';
      const withdrawalAction = operation === 'mark-sent' || operation === 'reject-withdrawal';
      const creatorAction = ['creator-settings', 'creator-cashout-pay', 'creator-cashout-reject', 'creator-campaign-approve',
        'creator-campaign-reject', 'creator-campaign-settle', 'creator-campaign-edit'].includes(operation);
      if (!target || !(depositAction || withdrawalAction || creatorAction || ['adjust', 'controls', 'vip-settings', 'vip-bounty', 'vip-bounty-start', 'affiliate-correction-review'].includes(operation))) {
        return send(400, 'text/plain', 'Choose an existing account and an available action.');
      }
      const params = new URLSearchParams(withdrawalAction ? { tab: 'cashier', queue: 'withdrawals' }
        : depositAction ? { tab: 'cashier' } : { tab: creatorAction ? 'streamers' : 'users', member: targetId });
      const now = Date.now();
      if (operation === 'affiliate-correction-review' && requester.id !== cashTreasuryId) return send(403, 'text/plain', 'Only the configured reserve operator can record affiliate corrections.');
      const alreadyApproved = key => profiles.list().some(member => readLocalWallet(accountWalletPath(member.id))
        .depositClaims?.some(claim => claim.key === key && claim.status === 'approved'));
      const alreadySent = key => profiles.list().some(member => readLocalWallet(accountWalletPath(member.id))
        .cartTransactions?.some(receipt => receipt.payoutKey === key && receipt.status === 'sent'));
      const change = () => {
        if (hostedDemoOnly && cashLedger && operation === 'vip-bounty-start') {
          const wallet = readLocalWallet(accountWalletPath(targetId));
          return cashLedger.updateRewards(targetId, (state, credit) => cashRewards.select(state, wallet, settledCashBets(targetId), fields, now, credit));
        }
        return updateLocalWallet(accountWalletPath(targetId), wallet => {
        if (depositAction) return decideClaim(wallet, fields, requester.id, now, alreadyApproved);
        if (withdrawalAction) return decideWithdrawal(wallet, fields, requester.id, now, alreadySent);
        if (operation === 'affiliate-correction-review') return affiliateReconciliation.recordCorrection(wallet, fields, requester.id, now, affiliateStats(target, wallet));
        if (creatorAction) {
          const stats = affiliateStats(target, wallet);
          return operation === 'creator-settings' ? saveStreamerTerms(wallet, fields, requester.id, now, stats)
            : reviewStreamer(wallet, fields, { actor: requester.id, now, refs: stats.referrals,
              pay: (id, campaign, cents) => payCreatorPrize(id, campaign, cents, now, requester.id) });
        }
        if (['vip-settings', 'vip-bounty', 'vip-bounty-start'].includes(operation)) return vip.adminVip(wallet, fields, requester.id, now);
        if (operation === 'controls') return changeRoleControls(wallet, fields, requester.id, target, now);
        return adjustBalance(wallet, fields, requester.id, now);
      });
      };
      const result = operation === 'approve' || operation === 'mark-sent'
        ? withWalletLock(path.join(accountsDirectory, '.cashier.lock'), change) : change();
      const wantsJSON = req.headers.accept === 'application/json';
      if (result.error) return wantsJSON
        ? send(result.status || 409, 'application/json', JSON.stringify({ message: result.error }))
        : renderAdmin(result.status || 409, params, result.error);
      if (wantsJSON) return json({ saved: true, replayed: Boolean(result.replayed) });
      params.set('saved', operation);
      return redirectTo(res, adminRoute + '?' + params);
    }
    if (/^\/(?:en(?:\/|$)|api\/|_local\/(?:inventory|opening\/|battle\/)|auth\/)/.test(route) || route.startsWith(creatorRacePrefix)) account = googleAuth.session(req);
    const walletPath = account ? accountWalletPath(account.id) : localWalletPath;
    const chatProfile = route.match(/^\/api\/live-chat\/profile\/([a-f0-9]{32})(\/avatar)?$/);
    if (chatProfile && req.method === 'GET') {
      if (!account) return send(401, 'application/json', '{"message":"Sign in to see player profiles."}');
      const player = chatPlayers.get(chatProfile[1]);
      if (!player || player.privateProfile) return send(404, 'application/json', '{"message":"This player profile is unavailable."}');
      if (!chatProfile[2]) return json({
        ...chatPlayers.details(player, account),
        ...(canAdmin(req, account) && player.id !== account.id && { muted: liveChat.muted(player.id) })
      });
      try {
        const photo = fs.readFileSync(path.join(accountsDirectory, player.id + '.avatar'));
        const type = avatarType(photo);
        if (type) return send(200, type, photo);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      return send(404, 'text/plain', 'Avatar not found.');
    }
    if (route === '/api/live-chat/mutes' && req.method === 'GET') {
      if (!canAdmin(req, account)) return send(403, 'application/json', '{"message":"Only admins can moderate chat."}');
      return json({ players: liveChat.mutedAccounts() });
    }
    const moderationMessage = route.match(/^\/api\/live-chat\/moderation\/([a-f0-9-]{36})$/)?.[1];
    if (moderationMessage && req.method === 'GET') {
      if (!canAdmin(req, account)) return send(403, 'application/json', '{"message":"Only admins can moderate chat."}');
      const key = liveChat.messageAuthor(moderationMessage);
      const player = key && chatPlayers.get(key);
      if (!player || player.id === account.id) return send(404, 'application/json', '{"message":"This player is unavailable for moderation."}');
      return json({ key, name: player.privateProfile ? 'Private player' : player.name, muted: liveChat.muted(player.id) });
    }
    const suggestionId = route.match(/^\/api\/live-chat\/battle\/([a-f0-9-]{36})$/)?.[1];
    if (route === '/api/live-chat' || route === '/api/live-chat/events' || suggestionId) {
      const reply = (status, body) => send(status, 'application/json; charset=utf-8', JSON.stringify(body));
      if (!account) return reply(401, { message: 'Sign in to join live chat.' });
      if (suggestionId && req.method === 'GET') {
        const suggestion = liveChat.review(suggestionId);
        if (!suggestion) return reply(404, { message: 'This battle suggestion is no longer available.' });
        const lineup = suggestion.lineup.map((pack, index) => {
          const id = pack.id ?? suggestion.settings.ids[index];
          return { ...pack, id, cover: pack.cover ?? displayById.get(String(id))?.cover };
        });
        return reply(200, { suggestion: { ...suggestion, lineup } });
      }
      if (route.endsWith('/events') && req.method === 'GET') {
        if (req.headers.origin && req.headers.origin !== local) return reply(403, { message: 'Open chat on ThunderDraw.' });
        return liveChat.connect(res, () => googleAuth.session(req), account, canAdmin(req, account));
      }
      if (route !== '/api/live-chat' || req.method !== 'POST') return reply(405, { message: 'Method not allowed.' });
      if (req.headers.origin !== local) return reply(403, { message: 'Open chat on ThunderDraw.' });
      let fields;
      try { fields = await credentialFields(req, 32768); }
      catch (error) {
        if (!(error instanceof AccountError)) throw error;
        return reply(error.status, { message: error.message });
      }
      if (fields.get('action') === 'remove') {
        if (!canAdmin(req, account)) return reply(403, { message: 'Only moderators can remove messages.' });
        liveChat.remove(fields.get('id'));
        return reply(200, { removed: true });
      }
      if (['mute', 'unmute'].includes(fields.get('action'))) {
        if (!canAdmin(req, account)) return reply(403, { message: 'Only admins can moderate chat.' });
        const key = fields.get('player');
        const player = /^[a-f0-9]{32}$/.test(key || '') && chatPlayers.get(key);
        if (!player) return reply(404, { message: 'This player is unavailable.' });
        if (isAdmin(player, profiles.list)) return reply(409, { message: 'Admin accounts cannot be muted.' });
        return reply(200, liveChat.setMute(player.id, fields.get('action') === 'mute', account.id));
      }
      if (['quote-draft', 'suggest-draft', 'share-win'].includes(fields.get('action'))) {
        if (fields.get('action') === 'suggest-draft' && underMaintenance('battle')) {
          return reply(503, { message: maintenanceMessage('battle') });
        }
        if (fields.get('action') === 'quote-draft') {
          try { return reply(200, { setup: localBattles.draft(fields, fields.get('battleMode')) }); }
          catch (error) { return reply(400, { message: error.message }); }
        }
        if (hostedDemoOnly && !cashGameEnabled('battle')) return reply(403, { message: 'Cash battle suggestions are unavailable.' });
        const percent = fields.get('commission');
        if (!/^(?:[0-9]|[1-4][0-9]|50)$/.test(percent ?? '')) {
          return reply(400, { message: 'Choose a whole percentage from 0 to 50.' });
        }
        let setup;
        if (fields.get('action') === 'share-win') {
          const room = localBattles.find(fields.get('roomId'));
          const player = room?.sponsorship ? room.playerId : room?.ownerId;
          if (!room || !visibleBattle(room) || player !== account.id || (hostedDemoOnly && !room.cashPlay) || !publicBattle(room) || !room.result?.winningTeams.some(team => room.result.teams[team].includes(0))) {
            return reply(403, { message: 'Choose a battle you won.' });
          }
          setup = localBattles.quote(room.config, room.borrow ?? 0);
          setup.win = { id: room.id,
            cash: (room.borrowing?.payout ?? room.funding?.cashPayout ?? room.result.payouts[0]) - (room.commissionPaid ?? 0),
            credit: room.funding?.promoPayout ?? 0
          };
        } else {
        if ((fields.get('audience') && fields.get('audience') !== 'public') || Number(fields.get('sponsor'))) {
            return reply(400, { message: 'Create a funded or restricted battle to get its link.' });
          }
          try { setup = localBattles.draft(fields, fields.get('battleMode')); }
          catch (error) { return reply(400, { message: error.message }); }
        }
        const result = liveChat.suggest(account, setup, Number(percent));
        return reply(result.status || 200, result);
      }
      if (fields.get('action') === 'accept-battle') {
        if (underMaintenance('battle')) return reply(503, { message: maintenanceMessage('battle') });
        if (hostedDemoOnly && !cashGameEnabled('battle')) return reply(403, { message: 'Cash battles are unavailable.' });
        const id = fields.get('id');
        const suggestion = openRequestId.test(id || '') && liveChat.review(id);
        if (!suggestion) return reply(404, { message: 'This battle suggestion is no longer available.' });
        if (fields.get('commission') !== String(suggestion.commission) || fields.get('stake') !== String(suggestion.stake) ||
            (fields.get('borrow') ?? '0') !== String(suggestion.borrow ?? 0)) {
          return reply(409, { message: 'Review the entry price and commission before continuing.' });
        }
        const roomId = battleId(id + ':' + account.id);
        const result = liveChat.accept(id, account, (offer, callerId) => localBattles.accept(offer, callerId, account.id, roomId, hostedDemoOnly, room => saveReservedCashRoom(room, account)));
        if (result.id && !localBattles.find(result.id)) return reply(410, { message: 'Your copy of this battle has expired.' });
        return reply(result.status || 200, result);
      }
      const message = fields.get('message')?.trim();
      if (hostedDemoOnly && !cashLedger && (fields.get('action') === 'join' || /^\/tiprain(?:\s|$)/i.test(message || ''))) {
        return reply(403, { message: 'Rain payouts are unavailable.' });
      }
      const result = fields.get('action') === 'join' ? liveChat.join(account, fields.get('dropAt'))
        : /^\/tiprain(?:\s|$)/i.test(message || '') ? liveChat.tip(account, message, fields.get('requestId'))
          : /^\/tip(?:\s|$)/i.test(message || '') ? liveChat.tipPlayer(account, message, fields.get('requestId'),
            (username, cents, id) => tipAccount(account, username, id, cents), Date.now(), fields.get('hideTip') === '1')
          : liveChat.post(account, message);
      return reply(result.status || 200, result);
    }
    const fairRng = game => fairness.forRequest(req, game, account?.id);
    const cashRng = game => {
      if (!req.headers['x-td-fair-commitment']) throw new fairness.FairnessError('Prepare a fairness commitment before placing a cash stake.');
      return fairRng(game);
    };
    if (route === '/api/fairness/commit' && req.method === 'POST') {
      if (req.headers.origin !== local) return send(403, 'application/json', '{"message":"Open the game on ThunderDraw first."}');
      const ticket = fairness.prepare(url.searchParams.get('game'), account?.id);
      return ticket ? json(ticket) : send(400, 'application/json', '{"message":"Choose a supported game."}');
    }
    if (route === '/api/fairness/pack' && req.method === 'GET') {
      const id = url.searchParams.get('id');
      const reward = url.searchParams.get('reward');
      const level = reward === 'welcome' ? 1 : Number(reward);
      const pack = reward === null ? displayById.get(id)
        : (reward === 'welcome' || rankForPackSlot(level)) && rewardPacks[level - 1]?.id === Number(id) ? rewardPacks[level - 1] : null;
      if (!pack) return send(404, 'application/json', '{"message":"Pack not found."}');
      return json({ id: pack.id, name: pack.name, reward, weight: pack.weight,
        drops: pack.drops.map(({ name, cents, weight }) => ({ name, cents, weight })) });
    }
    if (route === '/api/fairness/latest' && req.method === 'GET') {
      if (!account) return json({});
      const game = url.searchParams.get('game');
      const id = url.searchParams.get('id');
      const wallet = readLocalWallet(walletPath);
      if (game === 'rewards') {
        const welcomeClaim = cashLedger?.welcomeClaim(account.id) ?? wallet.welcomePackClaim;
        const dailyClaims = hostedDailyPackClaims(account.id, wallet);
        const claims = url.searchParams.get('reward') === 'welcome' ? [welcomeClaim]
          : url.searchParams.has('reward') ? [dailyClaims[url.searchParams.get('reward')]]
            : [welcomeClaim, ...Object.values(dailyClaims)];
        const receipt = claims.filter(claim => claim?.fairness && showHistoryDate(claim.date) && (!id || String(claim.packId) === id))
          .sort((a, b) => b.date - a.date)[0];
        return json(receipt ? { fairness: receipt.fairness, items: receipt.items } : {});
      }
      if (game === 'packs') {
        if (hostedDemoOnly && cashLedger) {
          const result = cashLedger.gameHistory(account.id, 'packs').find(item => showHistoryDate(item.date) && (!id || String(item.packId) === id));
          return json(result ?? {});
        }
        if (!id) {
          const last = wallet.streamer?.session?.lastDrop;
          return json(last?.fairness && showHistoryDate(last.date) ? last : {});
        }
        const receipt = Object.values(wallet.packOpenRequests || {}).findLast(entry => String(entry.packId) === id && entry.item?.fairness && showHistoryDate(entry.item.date));
        return json(receipt ? receipt.item : {});
      }
      return json({});
    }
    if (route === '/api/fairness/rules' && req.method === 'GET') {
      const game = url.searchParams.get('game');
      const rules = {
        limbo: { minimum: houseGames.limbo.minimum / 100, baseWinPercent: houseGames.limbo.chance(100) * 100 },
        blackjack: { deckSize: 52, payouts: houseGames.blackjackPayouts },
        mines: boardOdds.mines, towers: boardOdds.towers,
        keno: { ...boardOdds.keno,
          tables: Object.keys(boardOdds.keno.risks).map(risk => ({ risk, payouts:
            Array.from({ length: boardOdds.keno.maxPicks }, (_, i) => boardOdds.kenoTable(risk, i + 1)) })) },
        coinflip: { ...coinflip.settings, demoDivisor: 1 },
        upgrader: { available: upgraderEnabled(), maxChance: upgradeMaxChance, demoDivisor: 1 }
      };
      if (!Object.hasOwn(rules, game)) return send(404, 'application/json', '{"message":"Game rules not found."}');
      return json(rules[game]);
    }
    const avatarPath = account && path.join(accountsDirectory, account.id + '.avatar');
    if (account && (route === '/en' || route.startsWith('/en/') || route.startsWith(creatorRacePrefix) || route === '/auth/profile-security')) {
      account = { ...account, avatarPhoto: fs.existsSync(avatarPath) };
    }
    if (req.method === 'GET' && ['/terms', '/en/terms', '/en/policies', '/en/policies/'].includes(route)) {
      return redirectTo(res, route.includes('terms') ? '/en/policies/tac' : '/en/policies/rules');
    }
    if (req.method === 'GET' && route.startsWith('/en/policies/')) {
      const key = route.slice('/en/policies/'.length).replace(/\/$/, '');
      if (!hasPolicy(key)) return send(404, 'text/plain; charset=utf-8', 'Policy not found.');
      const page = policyPage(key, Boolean(cashLedger));
      return send(200, 'text/html; charset=utf-8', documentPage(page.title, page.body));
    }
    if (route.startsWith(creatorRacePrefix) || route === creatorRacePrefix.slice(0, -1)) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      const missing = () => send(404, 'text/plain; charset=utf-8', 'Creator leaderboard not found.');
      const part = /^\/creator-leaderboard\/([^/]{1,384})\/?$/.exec(route)?.[1];
      if (!part || !['GET', 'HEAD'].includes(req.method)) return missing();
      let slug;
      try { slug = creatorSlug(decodeURIComponent(part)); } catch { return missing(); }
      if (!slug) return missing();
      const creator = creatorHandles(profiles.list()).find(profile => profile.handle === slug);
      if (!creator) return missing();
      const wallet = readLocalWallet(accountWalletPath(creator.id));
      const campaign = publishedCampaign(wallet);
      if (accountRole(wallet) !== 'streamer' || accountHold(wallet) || !campaign) return missing();
      const path = creatorRaceURL(creator.handle);
      if (route !== path) return redirectTo(res, path);
      const now = Date.now();
      const standings = rankedReferrals(affiliateStats(creator, wallet).referrals, campaign, now)
        .map(row => ({ ...row, username: profiles.get(row.id)?.privateProfile ? 'Private player' : row.username }));
      return send(200, 'text/html; charset=utf-8', documentPage(escapeHTML(creator.name) + ' Creator Leaderboard',
        creatorRacePage(creator, campaign, standings, account, now, path), '', raceAssets));
    }
    if (route === '/api/streamer/leaderboard' || route === '/api/streamer/referrals') {
      if (req.method !== 'GET') return send(405, 'application/json', '{"message":"Use GET for this endpoint."}');
      const token = /^Bearer (\S+)$/i.exec(req.headers.authorization || '')?.[1] || '';
      const match = keyPattern.exec(token);
      const matches = match ? profiles.list().filter(profile => profile.id.startsWith(match[1])) : [];
      const owner = matches.length === 1 ? matches[0] : null;
      const wallet = owner && readLocalWallet(accountWalletPath(owner.id));
      if (!wallet || accountRole(wallet) !== 'streamer' || accountHold(wallet) || !verifyKey(token, wallet)) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="ThunderDraw leaderboard"');
        return send(401, 'application/json', '{"message":"A valid streamer leaderboard key is required."}');
      }
      const limit = Number(url.searchParams.get('limit') ?? 25);
      const offset = Number(url.searchParams.get('offset') ?? 0);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10_000) {
        return send(400, 'application/json', '{"message":"Use limit 1–100 and offset 0–10000."}');
      }
      const now = Date.now();
      const minute = Math.floor(now / 60_000);
      const previous = leaderboardRequests.get(owner.id);
      const count = (previous?.minute === minute ? previous.count : 0) + 1;
      if (count > 60) {
        res.setHeader('Retry-After', String(Math.ceil((60_000 - now % 60_000) / 1000)));
        return send(429, 'application/json', '{"message":"Leaderboard request limit reached."}');
      }
      leaderboardRequests.set(owner.id, { minute, count });
      const stats = affiliateStats(owner, wallet);
      const campaign = publishedCampaign(wallet);
      const referrals = route.endsWith('/referrals');
      const rows = referrals ? stats.referrals.map(({ name, staked, deposits, createdAt }) => ({
        username: name, wagerCents: staked, depositCents: deposits, joinedAt: createdAt
      })) : (campaign ? rankedReferrals(stats.referrals, campaign, now) : []).map(({ rank, username, wagerCents, prizeCents }) =>
        ({ rank, username, wagerCents, prizeCents }));
      return json({ [referrals ? 'referrals' : 'leaderboard']: rows.slice(offset, offset + limit), total: rows.length, limit, offset,
        ...(!referrals ? { campaign: campaign ? { status: campaign.status === 'active' && campaign.endsAt <= now ? 'ended' : campaign.status,
          startsAt: campaign.startsAt, endsAt: campaign.endsAt, prizePoolCents: campaign.pool } : null } : {}) });
    }
        if (route === '/en/streamer' || route === '/api/streamer/action') {
      if (!account) return route === '/en/streamer' ? redirectTo(res, '/en/account')
        : send(401, 'application/json', '{"message":"Sign in first."}');
      const wallet = readLocalWallet(walletPath);
      if (accountRole(wallet) !== 'streamer') return send(403, 'text/plain', 'Streamer access is required.');
      const renderStreamer = (status, params, error) => {
        route = '/en/streamer';
        const current = readLocalWallet(walletPath);
        const handle = params.get('tab') === 'tools' && creatorHandles(profiles.list()).find(profile => profile.id === account.id)?.handle;
        const boardURL = handle && publishedCampaign(current) ? local + creatorRaceURL(handle) : '';
        return send(status, 'text/html; charset=utf-8', documentPage('Streamer Dashboard',
          streamerPage(account, current, affiliateStats(account, current), { local, params, now: Date.now(), packs: catalog, coinflipEnabled, balancePlayAvailable: !hostedDemoOnly, hostedCashBalance: hostedDemoOnly && cashLedger ? cashLedger.balance(account.id).available : null, error, boardURL }), '',
          '<link rel="stylesheet" href="/_local/streamer.css"><script defer src="/_local/streamer.js"></script><script defer src="/_local/streamer-charts.js"></script><script defer src="/_local/streamer-banner.js"></script>'));
      };
      if (route === '/en/streamer' && req.method === 'GET') return renderStreamer(200, url.searchParams);
      if (route !== '/api/streamer/action' || req.method !== 'POST') return send(405, 'text/plain', 'Method not allowed.');
      if (req.headers.origin !== local) return send(403, 'text/plain', 'Use the ThunderDraw streamer dashboard.');
      let fields;
      try { fields = await credentialFields(req); }
      catch (error) {
        if (!(error instanceof AccountError)) throw error;
        return send(error.status, 'text/plain', error.message);
      }
      const action = fields.get('action');
      if (hostedDemoOnly && ['daily', 'claim-balance', 'funding', 'play'].includes(action)) {
        return send(403, 'application/json', '{"message":"Streamer balance credits are unavailable."}');
      }
      if (!paymentsEnabled && ['withdraw-balance', 'cashout'].includes(action)) {
        return send(403, 'application/json', '{"message":"Creator withdrawals and cashouts are unavailable."}');
      }
      const tools = ['key', 'revoke', 'propose', 'accept-campaign-edit'].includes(action);
      const params = new URLSearchParams(tools ? { tab: 'tools' } : {});
      const wantsJSON = req.headers.accept === 'application/json';
      if (action === 'key' && !wantsJSON) return renderStreamer(400, params, 'Enable JavaScript to generate and copy your key.');
      const result = updateLocalWallet(walletPath, current => streamerAction(current, fields, {
        accountId: account.id, now: Date.now(), catalog: displayById, draw: pack => {
          const rng = fairRng('packs');
          return { ...drawPack(pack, rng.integer), fairness: rng.proof() };
        }
      }));
      if (wantsJSON) return result.error ? send(result.status || 409, 'application/json', JSON.stringify({ message: result.error })) : json(result);
      if (result.error) return renderStreamer(result.status || 409, params, result.error);
      params.set('saved', action);
      const section = ['claim-balance', 'withdraw-balance', 'funding'].includes(action) ? '#stream-balance' : '';
      return redirectTo(res, '/en/streamer?' + params + section);
    }
    if (route === '/vip' && req.method === 'GET') return redirectTo(res, '/en/vip');
    if (route === '/en/vip' && req.method === 'GET') {
      const wallet = account ? cashRewardWallet(account.id, readLocalWallet(walletPath)) : {};
      return send(200, 'text/html; charset=utf-8', documentPage('VIP Club',
        vipPage(account, wallet, { claimed: url.searchParams.get('claimed'), dailyPacks: rewardPacks,
          depositApproved: account && hasVipDeposit(wallet, account.id), wagerSettings: cashLedger?.wagerRates() }), 'data-td-vip-page',
        '<link rel="stylesheet" href="/_local/vip.css"><script defer src="/_local/vip.js"></script>'));
    }
    if (route === '/auth/vip-bounty' && req.method === 'POST') {
      if (!account || req.headers.origin !== local) return send(403, 'text/plain', 'Open your ThunderDraw VIP page.');
      const fields = await credentialFields(req);
      const now = Date.now();
      if (hostedDemoOnly && !cashLedger) return send(503, 'text/plain', 'Cash rewards are currently unavailable.');
      const result = hostedDemoOnly
        ? cashLedger.updateRewards(account.id, (state, credit) => cashRewards.select(state, readLocalWallet(walletPath), settledCashBets(account.id), fields, now, credit))
        : updateLocalWallet(walletPath, wallet => vip.startBounty(wallet, fields, account.id, now));
      if (result.error) {
        route = '/en/vip';
        return send(result.status || 409, 'text/html; charset=utf-8', documentPage('VIP Club',
          vipPage(account, cashRewardWallet(account.id, readLocalWallet(walletPath)), { error: result.error, dailyPacks: rewardPacks,
            depositApproved: hasVipDeposit(readLocalWallet(walletPath), account.id), wagerSettings: cashLedger?.wagerRates() }), 'data-td-vip-page',
          '<link rel="stylesheet" href="/_local/vip.css"><script defer src="/_local/vip.js"></script>'));
      }
      return redirectTo(res, '/en/vip#vip-bounty');
    }
    if (route === '/auth/vip-lossback' && req.method === 'POST') {
      if (hostedDemoOnly) return send(403, 'application/json', '{"message":"Balance rewards are unavailable."}');
      if (!account || req.headers.origin !== local) return send(403, 'text/plain', 'Open your ThunderDraw VIP page.');
      const result = updateLocalWallet(walletPath, wallet => vip.claimLossback(wallet, Date.now()));
      if (result.error) {
        route = '/en/vip';
        return send(result.status || 409, 'text/html; charset=utf-8',
          documentPage('VIP Club', vipPage(account, readLocalWallet(walletPath), { error: result.error, dailyPacks: rewardPacks }), 'data-td-vip-page',
            '<link rel="stylesheet" href="/_local/vip.css"><script defer src="/_local/vip.js"></script>'));
      }
      return redirectTo(res, '/en/vip?claimed=1');
    }
    if (req.method === 'GET' && /^\/en\/race(?:\.html|\/.*)$/.test(route)) return redirectTo(res, '/en/race');
    if (route === '/en/race' && req.method === 'GET') {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404, 'text/plain', 'Open the race page.');
      const race = raceConfig(url.searchParams.get('period'));
      return send(200, 'text/html; charset=utf-8', documentPage(race.monthly ? 'Monthly Race' : 'Weekly Race',
        racePage(raceEntries(true), readRaceJournal(race.monthly ? monthlyRaceFile : raceFile), {
          ...race, week: url.searchParams.get('week'), now: Date.now(), accountId: account?.id, wagerSettings: cashLedger?.wagerRates()
        }), '',
        raceAssets));
    }
    if (req.method === 'GET' && (route === '/' || route === '/en/')) {
      res.writeHead(302, { Location: '/en', 'Cache-Control': 'no-store' });
      return res.end();
    }
    const rewardDetail = route.match(/^\/en\/raffles\/packs\/(\d{1,3})\/?$/);
    if (rewardDetail && req.method === 'GET') {
      const level = Number(rewardDetail[1]);
      const pack = rewardPacks[level - 1];
      const welcome = url.searchParams.get('welcome') === '1';
      if (!pack || (welcome ? level !== 1 : !rankForPackSlot(level))) return send(404, 'text/plain', 'Reward pack not found.');
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404, 'text/plain', 'Open the reward pack page.');
      return redirectTo(res, '/en/mystery-boxes/' + pack.id + '?reward=' + (welcome ? 'welcome' : level));
    }
    if (req.method === 'GET' && /^\/en\/raffles(?:\.html|\/.*)$/.test(route)) return redirectTo(res, '/en/raffles');
    const rewardWallet = () => {
      if (!account) return {};
      const wallet = cashRewardWallet(account.id, readLocalWallet(walletPath));
      const hostedWelcomeClaim = cashLedger?.welcomeClaim(account.id);
      return { ...wallet, ...(hostedWelcomeClaim && { welcomePackClaim: hostedWelcomeClaim }),
        dailyPackClaims: hostedDailyPackClaims(account.id, wallet) };
    };
    const renderRewards = (status, error) => send(status, 'text/html; charset=utf-8', documentPage('Rewards',
      rewardsPage(rewardPacks, {
        account, wallet: rewardWallet(), epoch: rewardsEpoch, now: Date.now(),
        claim: url.searchParams.get('claim'), bonus: url.searchParams.get('bonus') === '1',
        error
      }), '', '<link rel="stylesheet" href="/_local/rewards.css"><script defer src="/_local/rewards.js"></script>'));
    if (route === '/en/raffles' && req.method === 'GET') {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404, 'text/plain', 'Open the Rewards page.');
      return renderRewards(200);
    }
    if (route === '/api/account/rewards' && req.method === 'POST') {
      const wantsJSON = req.headers.accept === 'application/json';
      const reject = (status, message) => wantsJSON
        ? send(status, 'application/json', JSON.stringify({ message }))
        : send(status, 'text/plain', message);
      if (req.headers.origin !== local) return reject(403, 'Open the ThunderDraw Rewards page first.');
      if (!account) return wantsJSON ? reject(401, 'Sign in to claim rewards.') : redirectTo(res, '/en/account');
      const fields = await credentialFields(req);
      const action = fields.get('action');
      const level = Number(fields.get('level'));
      if (['welcome', 'daily'].includes(action) && underMaintenance('packs')) return reject(503, maintenanceMessage('packs'));
      if (!['welcome', 'daily', 'bonuses'].includes(action)) return reject(400, 'Choose a reward.');
      const pack = action === 'daily' ? rewardPacks[level - 1] : rewardPacks[0];
      if (!pack || (action === 'daily' && !rankForPackSlot(level))) return reject(400, 'Choose a valid reward pack.');
      const requestId = req.headers['x-open-request'];
      if (requestId !== undefined && !openRequestId.test(requestId)) return reject(400, 'Invalid pack opening request.');
      const now = Date.now();
      const replayClaim = (previous, message) => !requestId || previous.requestId === requestId
        ? { ...previous, replayed: true } : { status: 409, error: message };
      const drawReward = count => {
        const rng = fairRng('rewards');
        const items = Array.from({ length: count }, () => {
          const drop = drawPack(pack, rng.integer);
          return { ...drop, id: randomUUID(), pack: pack.name, date: now };
        });
        return { id: randomUUID(), items, date: now, packId: pack.id, requestId, fairness: rng.proof() };
      };
      if (hostedDemoOnly) {
        if (!cashLedger) return reject(403, 'This reward is currently unavailable.');
        if (action === 'bonuses') {
          const wallet = readLocalWallet(walletPath);
          const hold = accountHold(wallet);
          if (hold) return reject(hold.status, hold.error);
          const before = cashLedger.balance(account.id).available;
          const updated = syncCashRewards(account.id, wallet, now);
          const after = cashLedger.balance(account.id).available;
          if (progression(updated).rewarded < progression(updated).level) return reject(409, 'The reward reserve cannot cover all earned bonuses yet.');
          return wantsJSON ? json({ cents: after-before, balanceCents:after, cashBalanceCents:after }) : redirectTo(res, '/en/raffles?bonus=1');
        }
        if (action === 'daily') {
          const wallet = rewardWallet();
          const hold = accountHold(wallet);
          if (hold) return reject(hold.status, hold.error);
          const rank = rankForPackSlot(level);
          if (progression(wallet).wagered < rank.target) return reject(403, 'Reach ' + rank.name + ' to unlock its daily pack.');
          const count = vip.isVip(wallet) ? 2 : 1;
          const maxPayout = count * pack.drops.reduce((max, item) => item.weight > 0 ? Math.max(max, item.cents) : max, 0);
          try {
            const claim = cashLedger.claimDailyPack({ account: account.id, level, requestId, maxPayout,
              legacyClaim: readLocalWallet(walletPath).dailyPackClaims?.[level] }, () => drawReward(count));
            return wantsJSON ? json({ ...claim, cashBalanceCents: claim.balanceCents })
              : redirectTo(res, '/en/raffles?claim=' + claim.id);
          } catch (error) {
            if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
            return reject(409, error.message);
          }
        }
        const wallet = readLocalWallet(walletPath);
        const hold = accountHold(wallet);
        if (hold) return reject(hold.status, hold.error);
        if (!welcomeAvailable(account, wallet, rewardsEpoch)) {
          return reject(403, wallet.welcomePackClaim ? 'Welcome packs already opened.' : 'Welcome packs are for new accounts.');
        }
        const count = vip.isVip(wallet) ? 6 : 3;
        const maxPayout = count * pack.drops.reduce((max, item) => item.weight > 0 ? Math.max(max, item.cents) : max, 0);
        try {
          const claim = cashLedger.claimWelcome({ account: account.id, requestId, maxPayout }, () => drawReward(count));
          return wantsJSON ? json({ ...claim, cashBalanceCents: claim.balanceCents })
            : redirectTo(res, '/en/raffles?claim=' + claim.id);
        } catch (error) {
          if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
          return reject(409, error.message);
        }
      }
      const result = updateLocalWallet(walletPath, wallet => {
        const hold = accountHold(wallet);
        if (hold) return hold;
        if (action === 'bonuses') return awardLevelBonuses(wallet, now);
        const welcome = action === 'welcome';
        if (welcome) {
          if (wallet.welcomePackClaim) return replayClaim(wallet.welcomePackClaim, 'Welcome packs already opened.');
          if (!welcomeAvailable(account, wallet, rewardsEpoch)) return { status: 403, error: 'Welcome packs are for new accounts.' };
        } else {
          const rank = rankForPackSlot(level);
          if (progression(wallet).wagered < rank.target) return { status: 403, error: 'Reach ' + rank.name + ' to unlock its daily pack.' };
          const previous = wallet.dailyPackClaims?.[level];
          if (previous && previous.date + cooldown > now) return replayClaim(previous, 'This pack is on its 24-hour cooldown.');
        }
        const claim = drawReward((welcome ? 3 : 1) * (vip.isVip(wallet) ? 2 : 1));
        const { items } = claim;
        if (welcome) wallet.welcomePackClaim = claim;
        else (wallet.dailyPackClaims ??= {})[level] = claim;
        const credited = creditDrops(wallet, items);
        if (credited.error) return credited;
        addAccountActivity(wallet, 'Reward pack payout', credited.payout);
        for (const item of items) wagering.requireWager(wallet, 'reward', item.cents);
        return claim;
      });
      if (result.error) {
        if (wantsJSON) return reject(result.status || 409, result.error);
        route = '/en/raffles';
        return renderRewards(result.status || 409, result.error);
      }
      if (wantsJSON) return json({ ...result, ...playWallet(readLocalWallet(walletPath)), ...(result.items && { cashPayout: result.items.reduce((sum, item) => sum + item.cents, 0), promoPayout: 0 }) });
      return redirectTo(res, '/en/raffles?' + (result.id ? 'claim=' + result.id : 'bonus=1'));
    }
    if (req.method === 'GET' && (/^(?:\/en)?\/(?:inventory|cart|account\/exchange)\/?$/.test(routeName) ||
        routeName === '/_local/inventory')) return redirectTo(res, '/en/wallet');
    if (/^\/_local\/cart\.(?:css|js)$/.test(routeName)) return send(404, 'text/plain', 'Page not found.');
    if (route === '/api/account/cart') return send(410, 'application/json', '{"message":"Pack payouts go straight to your wallet."}');
    if (req.method === 'GET' && /^\/(?:en\/)?profile(?:\/|$)/.test(route)) {
      const tab = route.replace(/^\/(?:en\/)?profile\/?/, '').replace(/\/$/, '');
      const destination = !tab || tab === 'account' ? '/en/account' : '/en/account/' + tab;
      return redirectTo(res, (accountRoutes.has(destination) ? destination : '/en/account') + url.search);
    }
    if (route === '/en/account/verify' && req.method === 'GET') {
      if (!googleAuth.challenge(req)) return redirectTo(res, '/en/account?status=factorExpired');
      return send(200, 'text/html; charset=utf-8', documentPage('Verify sign-in', accountPages.verifyPage(url.searchParams.has('status'))));
    }
    if (route === '/auth/factor' && req.method === 'POST') {
      if (req.headers.origin !== local) return send(403, 'text/plain', 'Open the ThunderDraw sign-in page.');
      const fields = await credentialFields(req);
      const location = googleAuth.finishFactor(req, res, id => !security.limitAttempts('signin:' + id) &&
        !updateLocalWallet(accountWalletPath(id), wallet => security.acceptSignIn(wallet.profileSecurity?.totp, fields.get('code'))
          ? {} : { error: 'Invalid verification code' }).error);
      return redirectTo(res, location);
    }
    if (route === '/auth/profile-security' && req.method === 'POST') {
      if (!account || req.headers.origin !== local) return send(403, 'text/plain', 'Open your ThunderDraw profile.');
      route = '/en/account/security';
      const render = (status, options) => send(status, 'text/html; charset=utf-8', documentPage('Security',
        accountPages.profilePage(account, profileWallet(readLocalWallet(walletPath), account), null, local, route, '', [], new URLSearchParams(), options)));
      if (!googleAuth.recent(req)) return render(403, { error: 'Sign out and sign in again before changing security settings.' });
      const fields = await credentialFields(req);
      const action = fields.get('action');
      const sessionKey = googleAuth.sessionKey(req);
      const now = Date.now();
      for (const [key, entry] of enrolments) if (entry.expires <= now) enrolments.delete(key);
      if (action === 'start') {
        if (readLocalWallet(walletPath).profileSecurity?.totp) return render(409, { error: 'An authenticator is already enabled.' });
        if (enrolments.size >= 256) enrolments.delete(enrolments.keys().next().value);
        const secret = security.newSecret();
        enrolments.set(sessionKey, { secret, expires: now + 600_000 });
        return render(200, { secret });
      }
      if (security.limitAttempts('settings:' + account.id, 10)) return render(429, { error: 'Too many attempts. Try again in five minutes.' });
      const pending = enrolments.get(sessionKey);
      const result = updateLocalWallet(walletPath, wallet => {
        const settings = wallet.profileSecurity ??= {};
        const factor = settings.totp;
        if (action === 'password') {
          const password = fields.get('password');
          if (settings.transactionPassword && !security.acceptPassword(settings.transactionPassword, fields.get('current'))) {
            return { error: 'The current transaction password is incorrect.' };
          }
          if (factor && !security.acceptCode(factor, fields.get('code'))) return { error: 'Enter a fresh authenticator code.' };
          if (!password || password.length < 12 || password.length > 128 || password !== fields.get('confirm')) {
            return { error: 'Enter matching transaction passwords of 12–128 characters.' };
          }
          settings.transactionPassword = security.passwordRecord(password);
          return {};
        }
        if (action === 'enable' && !factor && pending) {
          const candidate = { secret: pending.secret };
          if (!security.acceptCode(candidate, fields.get('code'))) return { error: 'That code did not match. Check the time on your device and try again.' };
          settings.totp = candidate;
          return { codes: security.recoveryCodes(candidate) };
        }
        if (action === 'disable' && factor) {
          if (!security.acceptSignIn(factor, fields.get('code'))) return { error: 'Enter a fresh authenticator code or a recovery code.' };
          delete settings.totp;
          return {};
        }
        return { error: 'Restart verification setup and try again.' };
      });
      if (result.error) return render(409, { error: result.error, secret: action === 'enable' ? pending?.secret : undefined });
      enrolments.delete(sessionKey);
      googleAuth.revokeOtherSessions(req, account.id);
      if (result.codes) return render(200, { codes: result.codes });
      return redirectTo(res, route + '?status=secured');
    }
    const promoWrite = route === '/auth/promo-code' && req.method === 'POST';
    const tipWrite = route === '/auth/tip' && req.method === 'POST';
    if (hostedDemoOnly && (promoWrite || tipWrite || manualCashWrite || route === '/en/wallet' && req.method === 'GET')) {
      if (!account) return manualCashWrite || promoWrite || tipWrite
        ? send(401, 'application/json', '{"message":"Sign in to use your cash wallet."}')
        : redirectTo(res, '/en/account?auth=signin');
      const wallet = readLocalWallet(walletPath);
      const addresses = cashLedger ? activeDepositAddresses(depositSettings()) : {};
      const deposit = route === '/auth/deposit';
      const tab = promoWrite ? 'promo' : tipWrite ? 'tip' : manualCashWrite ? (deposit ? 'deposit' : 'withdraw') : url.searchParams.get('tab');
      const walletOptions = cashWalletOptions(account);
      const renderCashWallet = (status, notice, error) => {
        route = '/en/wallet';
        const history = cashLedger ? [...cashLedger.manualHistory(account.id), ...cashLedger.tipHistory(account.id), ...cashLedger.promoHistory(account.id)
          .map(item => ({ ...item, kind: 'promo', status: 'credited' }))].sort((a, b) => b.created_at - a.created_at).slice(0, 50) : [];
        return send(status, 'text/html; charset=utf-8', documentPage('Cash wallet', cashWalletPage(
          cashLedger?.balance(account.id), history, addresses, wallet, notice, error, tab, walletOptions)));
      };
      if (!manualCashWrite && !promoWrite && !tipWrite) return renderCashWallet(200, url.searchParams.get('status'));
      if (req.headers.origin !== local) return send(403, 'application/json', '{"message":"Open ThunderDraw to use your cash wallet."}');
      const wantsJSON = req.headers.accept === 'application/json';
      const reject = (status, message) => wantsJSON
        ? send(status, 'application/json', JSON.stringify({ message })) : renderCashWallet(status, '', message);
      const hold = accountHold(wallet);
      if (hold) return reject(hold.status, hold.error);
      if (!cashLedger) return reject(403, 'Cash wallet is currently unavailable.');
      if (tipWrite) {
        try {
          const fields = await credentialFields(req);
          const result = tipAccount(account, fields.get('username') || '', fields.get('id'), wagering.parseTipAmount(fields.get('amount')));
          if (result.error) return reject(result.status || 409, result.error);
          return wantsJSON ? json({ balanceCents: result.balanceCents, replayed: result.replayed })
            : redirectTo(res, '/en/wallet?tab=tip&status=tip-sent');
        } catch (error) {
          if (error instanceof AccountError) return reject(error.status || 400, error.message);
          throw error;
        }
      }
      if (promoWrite) {
        if (security.limitAttempts('promo:' + account.id, 20)) return reject(429, 'Too many promo code attempts. Try again in five minutes.');
        try {
          const fields = await credentialFields(req);
          const result = cashLedger.redeemPromo(account.id, fields.get('code'));
          return wantsJSON ? json(result) : redirectTo(res, '/en/wallet?tab=promo&status=promo-claimed');
        } catch (error) {
          if (error instanceof cashLedgerModule.CashLedgerError || error instanceof AccountError) return reject(error.status || 409, error.message);
          throw error;
        }
      }
      let fields;
      let result;
      let bonus;
      try {
        fields = await credentialFields(req);
        const [asset, network] = deposit
          ? [fields.get('currency'), fields.get('network')] : (fields.get('method') || '').split(':');
        const receiving = Object.hasOwn(addresses, asset) && Object.hasOwn(addresses[asset], network) && addresses[asset][network];
        if (!receiving || (deposit && fields.get('receivingAddress') !== receiving)) return reject(400, 'Choose a current payment method.');
        if (!deposit && (wallet.profileSecurity?.totp || wallet.profileSecurity?.transactionPassword)) {
          const verification = updateLocalWallet(walletPath, current =>
            security.withdrawalCheck(current, fields.get('transactionPassword'), fields.get('otp')) || {});
          if (verification.error) return reject(verification.status || 409, verification.error);
        }
        const legacyFullWithdrawal = !deposit && !fields.has('amount');
        const cents = legacyFullWithdrawal ? Number(fields.get('balance')) : parseDollars(fields.get('amount'));
        const depositType = deposit ? fields.get('depositType') ?? 'standard' : 'standard';
        if (!['standard', 'bonus'].includes(depositType)) return reject(400, 'Choose a deposit option.');
        if (depositType === 'bonus') {
          if (!walletOptions.bonusAvailable) return reject(409, 'The deposit bonus is currently unavailable.');
          bonus = require('./deposit-offer.cjs').quoteOffer(cents, vip.isVip(wallet));
          if (!bonus) return reject(400, 'The amount is below the deposit bonus minimum.');
        }
        result = cashLedger.submitManual({
          id: fields.get('id'), account: account.id, kind: deposit ? 'deposit' : 'withdrawal', asset, network,
          cents, bonus,
          address: deposit ? receiving : (fields.get('address') || '').trim(), reference: fields.get('reference'),
          requireFullBalance: legacyFullWithdrawal,
        });
      } catch (error) {
        if (error instanceof cashLedgerModule.CashLedgerError) return reject(409, error.message);
        if (error instanceof AccountError) return reject(error.status, error.message);
        throw error;
      }
      return wantsJSON ? json({ id: result.id, status: result.status, ...(bonus && { bonus }), ...(!deposit && cashLedger.balance(account.id)) }) :
        redirectTo(res, deposit ? '/en/wallet?status=submitted' : '/en/wallet?tab=withdraw&status=requested');
    }
    if (accountRoutes.has(route) && req.method === 'GET') {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404, 'text/plain', 'Open the local account page.');
      const status = url.searchParams.get('status');
      if (account) {
        if (route === '/en/join') return redirectTo(res, '/en/account');
        const wallet = readLocalWallet(walletPath);
        if (route === '/en/wallet') {
          const tab = url.searchParams.get('tab');
          const withdraw = tab === 'withdraw';
          const message = tab === 'tip' && status === 'sent' ? 'Your tip was sent.'
            : withdraw && status === 'requested' ? 'Withdrawal requested. Track it in Payment history.'
            : !withdraw && status === 'submitted' ? 'Deposit submitted for review.' : '';
          return send(200, 'text/html; charset=utf-8', documentPage('Wallet',
            walletPages.walletPage(wallet, message, false, activeDepositAddresses(depositSettings()), tab)));
        }
        const affiliate = route === '/en/affiliate' ? affiliateStats(account, wallet) : null;
        const completedBattles = visibleBattles().filter(room => room.result &&
          (((!room.freeBattle || localBattles.freeBattleHasHostSeat(room)) && (room.playerId ?? room.ownerId) === account.id) || room.seats?.some(player => player.account === account.id)));
        const title = accountPages.profileTitle(route);
        return send(200, 'text/html; charset=utf-8', documentPage(title,
          accountPages.profilePage(account, profileWallet(wallet, account), affiliate, local, route, status, completedBattles, url.searchParams)));
      }
      const params = new URLSearchParams({ auth: route === '/en/join' ? 'signup' : 'signin' });
      const referral = profiles.invite(url.searchParams.get('ref'));
      if (referral) params.set('ref', referral);
      if (status) params.set('status', status);
      return redirectTo(res, '/en?' + params);
    }
    if (req.method === 'GET' && /^\/en\/auth\/google\/(?:start|callback)$/.test(route)) {
      return redirectTo(res, route.slice('/en'.length) + url.search);
    }
    if (route === '/auth/google/signup' && req.method === 'POST') {
      if (req.headers.origin !== local) return send(403, 'application/json', '{"message":"Open ThunderDraw to start Google signup."}');
      let fields;
      try { fields = await credentialFields(req); }
      catch (error) {
        if (!(error instanceof AccountError)) throw error;
        return send(error.status, 'application/json', JSON.stringify({ message: error.message }));
      }
      return googleAuth.start(req, res, local, fields, true);
    }
    if (route === '/auth/google/start' && req.method === 'GET') return googleAuth.start(req, res, local, url.searchParams);
    if (route === '/auth/google/callback' && req.method === 'GET') return await googleAuth.finish(req, res, local, url.searchParams);
    if (route === '/auth/tip' && req.method === 'POST') {
      if (!account || req.headers.origin !== local) return send(403, 'text/plain', 'Open the ThunderDraw wallet.');
      let fields;
      try { fields = await credentialFields(req); }
      catch { return send(400, 'text/plain; charset=utf-8', 'Invalid tip request.'); }
      const result = tipAccount(account, fields.get('username') || '', fields.get('id'), wagering.parseTipAmount(fields.get('amount')));
      if (!result.error) return redirectTo(res, '/en/wallet?tab=tip&status=sent');
      route = '/en/wallet';
      return send(result.status || 409, 'text/html; charset=utf-8', documentPage('Wallet',
        walletPages.walletPage(readLocalWallet(walletPath), result.error, true, activeDepositAddresses(depositSettings()), 'tip')));
    }
    if (['/auth/withdraw-affiliate', '/auth/withdraw-cash'].includes(route) && req.method === 'POST') {
      if (req.headers.origin !== local) return send(403, 'text/plain', 'Use the ThunderDraw wallet.');
      if (!account) return send(401, 'application/json', '{"message":"Sign in to access your wallet."}');
      const wantsJSON = req.headers.accept === 'application/json';
      let result;
      try {
        const fields = await credentialFields(req);
        result = updateLocalWallet(walletPath, wallet => {
          const request = withdrawBalance(wallet, fields, Date.now(), route === '/auth/withdraw-cash' ? 'cash-balance' : 'affiliate-balance');
          if (request.error) return request;
          return { ...request, balanceCents: wallet.balanceCents, affiliateWithdrawableCents: affiliateWithdrawalBalance(wallet),
            withdrawal: mainWithdrawalStatus(wallet) };
        });
      } catch (error) {
        if (!(error instanceof AccountError)) throw error;
        result = { error: error.message, status: error.status };
      }
      if (wantsJSON) return result.error
        ? send(result.status || 409, 'application/json', JSON.stringify({ message: result.error })) : json(result);
      if (!result.error) return redirectTo(res, '/en/wallet?tab=withdraw&status=requested');
      route = '/en/wallet';
      return send(result.status || 409, 'text/html; charset=utf-8', documentPage('Wallet',
        walletPages.walletPage(readLocalWallet(walletPath), result.error, true, activeDepositAddresses(depositSettings()), 'withdraw')));
    }
    if (route === '/auth/deposit' && req.method === 'POST') {
      if (req.headers.origin !== local) return send(403, 'text/plain', 'Use the ThunderDraw account page.');
      if (!account) return send(401, 'application/json', '{"message":"Sign in to access your wallet."}');
      let claim;
      try { claim = depositClaim(await credentialFields(req), Date.now(), depositSettings()); }
      catch (error) {
        if (!(error instanceof AccountError)) throw error;
        claim = { error: error.message, status: error.status };
      }
      const result = claim.error ? claim : updateLocalWallet(walletPath, wallet => fileClaim(wallet, claim));
      if (req.headers.accept === 'application/json') {
        if (result.error) return send(result.status || 409, 'application/json', JSON.stringify({ message: result.error }));
        return json({ id: result.claim.id, status: result.claim.status, ...(result.claim.bonus ? { bonus: result.claim.bonus } : {}) });
      }
      if (!result.error) return redirectTo(res, '/en/wallet?status=submitted');
      route = '/en/wallet';
      return send(result.status || 409, 'text/html; charset=utf-8', documentPage('Wallet',
        walletPages.walletPage(readLocalWallet(walletPath), result.error, true, activeDepositAddresses(depositSettings()))));
    }
    if (credentialRoutes.has(route) && req.method === 'POST') {
      if (req.headers.origin !== local) return send(403, 'text/plain', 'Use the ThunderDraw account page.');
      if (route === '/auth/sign-out') return googleAuth.signOut(req, res);
      const authForm = route === '/auth/signup' || route === '/auth/signin';
      const destination = {
        '/auth/signup': '/en/join', '/auth/claim': '/en/affiliate', '/auth/invite': '/en/affiliate', '/auth/referral-code': '/en/affiliate'
      }[route] || '/en/account';
      const wantsJSON = req.headers.accept === 'application/json';
      try {
        if (authForm) {
          const fields = await credentialFields(req);
          const profile = await (route === '/auth/signup' ? profiles.signUp(fields) : profiles.signIn(fields));
          const location = googleAuth.signIn(req, res, profile);
          return wantsJSON ? json({ location }) : redirectTo(res, location);
        }
        if (!account) return wantsJSON
          ? send(401, 'application/json', '{"message":"Sign in to access your wallet."}')
          : redirectTo(res, '/en/account');
        if (route === '/auth/invite') {
          profiles.bindInvite(account.id, (await credentialFields(req)).get('ref'));
          return wantsJSON ? json({ saved: true }) : redirectTo(res, '/en/affiliate?status=bound');
        }
        if (route === '/auth/referral-code') {
          const code = profiles.updateInvite(account.id, (await credentialFields(req)).get('code'));
          return wantsJSON
            ? json({ code, link: local + '/en/join?ref=' + code })
            : redirectTo(res, '/en/affiliate?status=codeSaved');
        }
        if (route === '/auth/profile') {
          profiles.update(account.id, await credentialFields(req));
          return redirectTo(res, '/en/account?status=saved');
        }
        if (hostedDemoOnly && route === '/auth/claim') {
          const wallet = readLocalWallet(walletPath);
          const failClaim = (status, code, message) => wantsJSON
            ? send(status, 'application/json', JSON.stringify({ message }))
            : redirectTo(res, '/en/affiliate?status=' + code);
          if (accountHold(wallet)) return failClaim(403, 'restricted', 'Referral claims are paused for this account.');
          if (!cashLedger) return failClaim(503, 'busy', 'The cash wallet is unavailable.');
          const stats = affiliateStats(account, wallet);
          if (stats.requiresReview) return failClaim(409, 'affiliateReview', 'Historical referral binding dates require review before earnings can be credited.');
          try {
            const claim = cashLedger.updateRewards(account.id, (state, credit) => {
              const previous = state.affiliateHostedClaimedCents || 0;
              const legacy = wallet.affiliateClaimedCents || 0;
              const available = Math.max(0, stats.earned - legacy - previous);
              if (![previous, legacy, stats.earned, available, previous + available].every(n => Number.isSafeInteger(n) && n >= 0)) return { error: 'busy' };
              if (!available) return { error: 'noCredits' };
              if (available < minimumAffiliateClaimCents) return { error: 'minimumCredits' };
              // Claim counter, reserve debit, credit and existing reward turnover are atomic.
              if (!credit('affiliate:hosted:' + (previous + available), available)) return { error: 'affiliateReserve' };
              state.affiliateHostedClaimedCents = previous + available;
              return { available };
            });
            if (claim.error) return failClaim(409, claim.error, {
              noCredits: 'There are no referral credits to claim yet.', minimumCredits: 'You need at least $10.00 in unclaimed affiliate earnings.',
              affiliateReserve: 'The reward reserve cannot cover this claim right now.', busy: 'The account is busy. Try again.'
            }[claim.error]);
            return wantsJSON ? json({ claimedCents: claim.available, balanceCents: cashLedger.balance(account.id).available })
              : redirectTo(res, '/en/affiliate?status=claimed');
          } catch (error) {
            if (error instanceof cashLedgerModule.CashLedgerError) return failClaim(409, 'busy', error.message);
            throw error;
          }
        }
        const claim = updateLocalWallet(walletPath, wallet => {
          if (accountHold(wallet)) return { error: 'restricted' };
          const { available } = affiliateStats(account, wallet);
          if (!available) return { error: 'noCredits' };
          if (available < minimumAffiliateClaimCents) return { error: 'minimumCredits' };
          if (!Number.isSafeInteger(wallet.balanceCents + available)) return { error: 'busy' };
          wallet.affiliateWithdrawableCents = affiliateWithdrawalBalance(wallet) + available;
          wallet.balanceCents += available;
          wagering.requireWager(wallet, 'reward', available);
          wallet.affiliateClaimedCents = (wallet.affiliateClaimedCents || 0) + available;
          addAccountActivity(wallet, 'Referral credits claimed', available);
          return { available };
        });
        const status = claim.available ? 'claimed' : ['noCredits', 'minimumCredits', 'restricted'].includes(claim.error) ? claim.error : 'busy';
        return redirectTo(res, '/en/affiliate?status=' + status);
      } catch (error) {
        if (!(error instanceof AccountError)) throw error;
        if (wantsJSON) return send(error.status, 'application/json', JSON.stringify({ message: error.message }));
        return redirectTo(res, destination + '?status=' + error.code);
      }
    }
    if (route === '/api/account/avatar') {
      if (!account) return send(401, 'text/plain', 'Sign in to access your photo.');
      if (req.method === 'GET') {
        let photo;
        try { photo = fs.readFileSync(avatarPath); }
        catch (error) {
          if (error.code === 'ENOENT') return send(404, 'text/plain', 'Profile photo missing.');
          throw error;
        }
        const type = avatarType(photo);
        if (!type) return send(404, 'text/plain', 'Profile photo missing.');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return send(200, type, photo);
      }
      if (req.headers.origin !== local) return send(403, 'text/plain', 'Use the ThunderDraw profile page.');
      if (req.method === 'DELETE') {
        fs.rmSync(avatarPath, { force: true });
        return json({ saved: true });
      }
      if (req.method !== 'POST') return send(405, 'text/plain', 'Unsupported photo request.');
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > avatarLimit) {
          res.setHeader('Connection', 'close');
          return send(413, 'text/plain', 'Choose a photo no larger than 1 MB.');
        }
        chunks.push(chunk);
      }
      const photo = Buffer.concat(chunks);
      if (!avatarType(photo)) return send(415, 'text/plain', 'Choose a PNG, JPEG, or WebP photo.');
      const pending = avatarPath + '.tmp';
      fs.writeFileSync(pending, photo, { mode: 0o600 });
      fs.renameSync(pending, avatarPath);
      return json({ saved: true });
    }
    const hiddenCrash = /^\/(?:en\/)?crash(?:\.html)?(?:\/|$)/.test(route);
    if (hiddenCrash || (!coinflipEnabled && /^\/(?:en\/)?coinflip\/?$/.test(route))) {
      res.writeHead(302, { Location: '/en/mystery-boxes', 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (!coinflipEnabled && /^\/api\/coinflip(?:\/|$)/.test(route)) {
      return send(404, 'application/json', JSON.stringify({ message: 'Coinflip is currently paused.' }));
    }
    if (route === '/en/item-upgrader' && req.method === 'GET') {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404,'text/plain','Open the local upgrader document.');
      return send(200,'text/html; charset=utf-8',upgraderPage());
    }
    if (route === '/en/coinflip' && req.method === 'GET') {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404,'text/plain','Open the local Coinflip document.');
      return send(200,'text/html; charset=utf-8',coinflipPage());
    }
    const housePage = /^\/en\/([a-z]+)$/.exec(route)?.[1];
    if (Object.hasOwn(houseGames.titles, housePage) && req.method === 'GET') {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404, 'text/plain', 'Open the game document.');
      const isBoard = Object.hasOwn(houseGames.boardTitles, housePage);
      const gameMarkup = isBoard ? boardGamePage : houseGamePage;
      const baseAssets = payoutAssets + '<link rel="stylesheet" href="/_local/house-games.css"><script defer src="/_local/house-sound.js"></script>';
      const gameAssets = isBoard
        ? '<link rel="stylesheet" href="/_local/board-games.css"><script defer src="/_local/board-odds.js"></script><script defer src="/_local/board-games.js"></script>'
        : (housePage === 'limbo' ? '<script defer src="/_local/limbo-odds.js"></script>' : '') + '<script defer src="/_local/house-games.js"></script>';
      return send(200, 'text/html; charset=utf-8', documentPage(houseGames.titles[housePage],
        gameMarkup(housePage, Boolean(account)), '', baseAssets + gameAssets + originalsControls));
    }
    const houseGame = /^\/api\/([a-z]+)$/.exec(route)?.[1];
    if (Object.hasOwn(houseGames.titles, houseGame)) {
      const reject = (status, message) => send(status, 'application/json', JSON.stringify({ message }));
      const mode = url.searchParams.get('mode') || 'balance';
      if (!['balance', 'demo'].includes(mode)) return reject(400, 'Choose a wallet mode.');
      const demo = mode === 'demo';
      const cash = hostedDemoOnly && !demo && cashGameEnabled(houseGame);
      if (hostedDemoOnly && !demo && !cash) return reject(403, cashPlayMessage);
      const session = url.searchParams.get('session');
      if (demo && !houseGames.validId.test(session)) return reject(400, 'Choose a valid demo session.');
      if (!demo && !account) return reject(401, 'Sign in to play with your balance.');
      const key = demo ? [account?.id ?? 'guest', houseGame, session].join(':') : '';
      const readDemo = () => demoHouseGames.get(key) ?? newDemoWallet();
      const response = wallet => {
        const game = wallet.houseGames?.[houseGame];
        return { ...houseGames.gameState(wallet, houseGame), ...(!demo && playWallet(wallet)),
          fairness: fairness.publicProof(game?.fairness, game?.round?.status !== 'active') };
      };
      if (req.method === 'GET') {
        if (demo) return json(response(readDemo()));
        const state = !cash ? response(readLocalWallet(walletPath))
          : houseGame === 'limbo' ? cashRoundState(account.id)
            : cashGames.houseView(cashLedger.gameState(account.id, houseGame), houseGame, cashWalletFields(account.id).balanceCents);
        return json(visibleGameHistory(state, true));
      }
      if (req.method !== 'POST') return reject(405, 'Method not allowed.');
      if (req.headers.origin !== local) return reject(403, 'Open the game on ThunderDraw first.');
      const hold = demo && account && accountHold(readLocalWallet(walletPath));
      if (hold) return reject(hold.status, hold.error);
      let fields;
      try { fields = await credentialFields(req); }
      catch (error) {
        if (!(error instanceof AccountError)) throw error;
        return reject(error.status, error.message);
      }
      const play = houseGames.parsePlay(houseGame, fields);
      if (play.error) return reject(play.status, play.error);
      if (underMaintenance(houseGame) && ['roll', 'start', 'deal', 'double', 'split'].includes(play.action)) {
        return reject(503, maintenanceMessage(houseGame));
      }
      if (cash) {
        const wallet = readLocalWallet(walletPath);
        const restriction = accountHold(wallet);
        const options = cashAction(account, wallet, houseGame, play.id, play);
        try {
          if (houseGame !== 'limbo') {
            const result = cashGames.playHouse(cashLedger, options, play, cashRng, restriction);
            return json(visibleGameHistory({ ...result, cashBalanceCents: result.balanceCents }));
          }
          if (restriction) return reject(restriction.status, restriction.error);
          const result = cashLedger.playInstant({
            ...options, stake: play.stake, multiplier: play.target,
            maxPayout: houseGames.limbo.payout(play.stake, play.target),
          }, () => {
            const rng = cashRng('limbo');
            const round = { ...houseGames.rollLimbo(play.target, play.stake, rng.unit), id: play.id };
            return { result: { round, fairness: rng.proof() }, payout: round.payoutCents };
          });
          const state = cashRoundState(account.id);
          return json({ ...state, ...result, cashBalanceCents: result.balanceCents });
        } catch (error) {
          if (error instanceof cashLedgerModule.CashLedgerError) return reject(409, error.message);
          throw error;
        }
      }
      const now = Date.now();
      const update = wallet => {
        const cash = { staked: 0, paid: 0 };
        const prior = wallet.houseGames?.[houseGame];
        const rng = ['start', 'deal', 'roll'].includes(play.action) && !prior?.receipts?.[play.id] ? fairRng(houseGame) : null;
        const playResult = houseGames.applyPlay(wallet, houseGame, play, houseGameFunds(wallet, mode, now, cash), now,
          rng ? { board: rng.integer, roll: rng.unit } : {});
        if (rng && !playResult.error) wallet.houseGames[houseGame].fairness = rng.proof();
        if (!demo && !playResult.error && !playResult.replayed) settledHouseStake(wallet, account, houseGame, cash, now);
        return playResult.error ? playResult : { ...response(wallet), ...playResult };
      };
      if (!demo) {
        const result = updateLocalWallet(walletPath, update);
        return result.error ? reject(result.status || 409, result.error) : json(visibleGameHistory(result));
      }
      const demoWallet = structuredClone(readDemo());
      const result = update(demoWallet);
      if (result.error) return reject(result.status || 409, result.error);
      demoHouseGames.delete(key);
      demoHouseGames.set(key, demoWallet);
      if (demoHouseGames.size > 256) demoHouseGames.delete(demoHouseGames.keys().next().value);
      return json(result);
    }
    if (route === '/api/upgrader/items' && req.method === 'GET') return json([...upgradeItems.values()]);
    if (route === '/api/account/wallet' && req.method === 'GET') {
      if (!account) return send(401, 'application/json', '{"message":"Sign in to access your wallet."}');
      if (hostedDemoOnly) {
        if (!cashLedger) return send(503, 'application/json', '{"message":"Cash wallet is unavailable."}');
        const funds = cashLedger.balance(account.id);
        const bonusRemaining = cashLedger.bonusRemaining(account.id);
        return json({ balanceCents: funds.available, cashBalanceCents: funds.available, reservedCents: funds.reserved,
          hasApprovedDeposit: cashLedger.hasApprovedDeposit(account.id),
          ...(bonusRemaining && { bonusRemaining, bonusProgress: cashLedger.bonusProgress(account.id) }) });
      }
      const wallet = readLocalWallet(walletPath);
      return json({ ...playWallet(wallet), affiliateWithdrawableCents: affiliateWithdrawalBalance(wallet),
        withdrawal: mainWithdrawalStatus(wallet) });
    }
    if (route === '/api/upgrader/balance' && req.method === 'GET') {
      const session = url.searchParams.get('demoSession');
      if (session !== null) {
        if (!houseGames.validId.test(session)) return send(400, 'application/json', JSON.stringify({ message: 'Choose a valid demo session.' }));
        return json({ balanceCents: demoUpgrades.get(demoSessionKey(account, session))?.balanceCents ?? houseGames.demoBalance });
      }
      if (hostedDemoOnly) return json({ ...cashWalletFields(account?.id), demoStartingBalanceCents: houseGames.demoBalance });
      const wallet = readLocalWallet(walletPath);
      return json({ ...playWallet(wallet), affiliateWithdrawableCents: account ? affiliateWithdrawalBalance(wallet) : 0,
        ...(account ? { withdrawal: mainWithdrawalStatus(wallet) } : {}),
        demoStartingBalanceCents: houseGames.demoBalance });
    }
    if (route === '/api/coinflip' && req.method === 'GET') {
      const session = url.searchParams.get('demoSession');
      if (session !== null) {
        if (!houseGames.validId.test(session)) return send(400, 'application/json', JSON.stringify({ message: 'Choose a valid demo session.' }));
        return json(coinflip.state(demoCoinflips.get(demoSessionKey(account, session)) ?? newDemoWallet()));
      }
      if (hostedDemoOnly) return json(visibleGameHistory(cashGames.coinView(
        account && cashLedger ? cashLedger.gameState(account.id, 'coinflip') : {}, cashWalletFields(account?.id).balanceCents)));
      const wallet = readLocalWallet(walletPath);
      return json(visibleGameHistory({ ...coinflip.state(wallet), ...playWallet(wallet), demoStartingBalanceCents: houseGames.demoBalance }));
    }
    if (route === '/_local/pack-textures.json') {
      return send(200, 'application/json', fs.readFileSync(path.join(__dirname, 'product/pack-textures.json')));
    }
    const printTexture = route.match(/^\/_local\/pack-textures\/(\d{1,6}\.webp)$/)?.[1];
    if (printTexture) {
      const file = path.join(__dirname, 'product/pack-textures', printTexture);
      return fs.existsSync(file)
        ? send(200, 'image/webp', fs.readFileSync(file))
        : send(404, 'text/plain', 'Pack texture not found.');
    }
    const boltPath = path.join(__dirname, 'product/bolt.webp');
    const requestedImage = url.searchParams.get('url') || route;
    if (/\/(?:golden-placeholder\.png|shark\.webp)(?:[?&#]|$)/i.test(requestedImage) || route === '/favicon.ico') {
      return send(200, 'image/webp', fs.readFileSync(boltPath));
    }
    const voucherFile = route.match(/^\/_local\/vouchers\/(\d{1,10}\.webp)$/)?.[1];
    if (voucherFile) {
      const file = path.join(__dirname, 'product/vouchers', voucherFile);
      if (fs.existsSync(file)) return send(200, 'image/webp', fs.readFileSync(file));
    }
    if (route === '/api/catalog') return json({packs:catalog.map(({drops,weight,...p})=>({...p,dropCount:drops.length})),formats,modes,speeds});
    if (underMaintenance('packs') && /^\/api\/packs\/\d+\/open$/.test(route)) {
      return send(503, 'application/json', JSON.stringify({ message: maintenanceMessage('packs') }));
    }
    const packRoute=route.match(/^\/api\/packs\/(\d+)(\/open)?$/);
    if(packRoute){
      const pack=catalog.find(p=>p.id===Number(packRoute[1]));
      if(!pack)return send(404,'text/plain','Unknown pack');
      if(!packRoute[2])return json(pack);
      if(req.method!=='POST'||req.headers.origin!==local)return send(405,'text/plain','Use the local pack page.');
      const preview = url.searchParams.get('preview') === '1';
      const cash = hostedDemoOnly && !preview && cashGameEnabled('packs');
      if (hostedDemoOnly && !preview && !cash) return send(403, 'application/json', JSON.stringify({ message: cashPlayMessage }));
      const requireFunding = !preview && url.searchParams.get('streamer') === '1';
      let borrow;
      try { borrow = parseBorrow(url.searchParams.get('borrow')); }
      catch (error) { return send(400, 'application/json', JSON.stringify({ message: error.message })); }
      if (borrow && (preview || requireFunding)) return send(400, 'application/json', '{"message":"Borrow is available for cash pack openings."}');
      if (!preview && !account) return send(401, 'application/json', '{"message":"Sign in to open a pack from your balance."}');
      const receiptId = req.headers['x-open-request'];
      if ((cash || borrow || requireFunding || receiptId !== undefined) && !openRequestId.test(receiptId ?? '')) {
        return send(400, 'application/json', '{"message":"Invalid pack opening request."}');
      }
      if (preview) {
        const wallet = readLocalWallet(walletPath);
        const hold = accountHold(wallet);
        if (hold) return send(hold.status, 'application/json', JSON.stringify({ message: hold.error }));
        const rng = fairRng('packs');
        const drop = drawPack(pack, rng.integer);
        return json({ ...drop, previewOnly: true, fairness: rng.proof() });
      }
      if (cash) {
        if (requireFunding) return send(403, 'application/json', '{"message":"Streamer funding cannot be used for cash openings."}');
        const wallet = readLocalWallet(walletPath);
        const restriction = accountHold(wallet);
        if (restriction) return send(restriction.status, 'application/json', JSON.stringify({ message: restriction.error }));
        const { maxStake, dailyStake } = accountPolicy(wallet).limits || {};
        const highestDrop = pack.drops.reduce((largest, drop) => drop.weight > 0 ? Math.max(largest, drop.cents) : largest, 0);
        const terms = cashTerms(pack.cents, highestDrop, borrow);
        try {
          const result = cashLedger.playInstant({
            account: account.id, treasury: cashLedgerModule.gameReserveAccount, id: receiptId, game: 'packs',
            signature: JSON.stringify({ packId: pack.id, borrow }), stake: terms.stake,
            maxPayout: terms.payout, maxStake, dailyStake,
          }, date => {
            const rng = cashRng('packs');
            const drop = drawPack(pack, rng.integer);
            const borrowing = cashTerms(pack.cents, drop.cents, borrow);
            const item = { ...drop, id: randomUUID(), pack: pack.name, packId: pack.id, date,
              ...(borrow && { borrowing }), cashPayout: borrowing.payout, promoPayout: 0, fairness: rng.proof(), accountSaved: false };
            return { result: item, payout: borrowing.payout };
          });
          return json({ ...result, cashBalanceCents: result.balanceCents });
        } catch (error) {
          if (!(error instanceof cashLedgerModule.CashLedgerError)) throw error;
          return send(409, 'application/json', JSON.stringify({ message: error.message }));
        }
      }
      const saved = updateLocalWallet(walletPath, wallet => {
        const previous = receiptId && wallet.packOpenRequests?.[receiptId];
        if (previous) return previous.packId === pack.id && (!requireFunding || previous.streamer) && (previous.borrow ?? 0) === borrow
          ? { ...previous.item, accountSaved: false, ...playWallet(wallet), replayed: true }
          : { error: 'This pack opening request was already used.' };
        const now = Date.now();
        const hold = accountHold(wallet);
        if (hold) return hold;
        if (borrow && activeFunding(wallet)) return { error: 'Switch to your cash balance to use Borrow.' };
        if (borrow) {
          const { stake } = cashTerms(pack.cents, 0, borrow);
          const restriction = stakeLimit(wallet, stake, now);
          if (restriction) return restriction;
          if (wallet.balanceCents < stake) return { error: 'Your balance is too low to open this pack.' };
          const rng = fairRng('packs');

          const drop = drawPack(pack, rng.integer);
          const borrowing = cashTerms(pack.cents, drop.cents, borrow);
          const balance = wallet.balanceCents - stake + borrowing.payout;
          if (!Number.isSafeInteger(balance)) return { error: 'The payout exceeds the wallet balance limit.' };
          wallet.balanceCents = balance;
          recordStake(wallet, account, stake, now, 'packs', undefined, borrowing.payout);
          addAccountActivity(wallet, 'Pack entry with Borrow', stake);
          if (borrowing.payout) addAccountActivity(wallet, 'Pack cash payout', borrowing.payout);
          const item = { ...drop, id: randomUUID(), pack: pack.name, date: now, borrowing, fairness: rng.proof() };
          (wallet.packHistory ??= []).unshift({ ...item, originalCents: item.cents, cents: borrowing.payout });
          (wallet.packOpenRequests ??= {})[receiptId] = { packId: pack.id, borrow, item };
          return { ...item, accountSaved: false, ...playWallet(wallet) };
        }
        const split = prepareFundedStake(wallet, pack.cents, now);
        if (split?.error) return split;
        if (requireFunding && !split) return { error: 'Streamer funding is paused or no longer active.' };
        const rng = fairRng('packs');

        const drop = drawPack(pack, rng.integer);
        if (split) {
          if (!receiptId) return { status: 400, error: 'Refresh to open from streamer funding.' };
          const settled = fundedPack(wallet, split, pack, drop, now, () => {});
          if (settled.error) return settled;
          settled.fairness = rng.proof();
          if (split.cash) qualifyingStake(wallet, account, split.cash, now, 'packs', undefined, settled.cashPayout);
          (wallet.packOpenRequests ??= {})[receiptId] = { packId: pack.id, streamer: true, item: settled };
          return { ...settled, accountSaved: false, ...playWallet(wallet) };
        }
        const restriction = stakeLimit(wallet, pack.cents, now);
        if (restriction) return restriction;
        if (wallet.balanceCents < pack.cents) return { error: 'Your balance is too low to open this pack.' };
        wallet.balanceCents -= pack.cents;
        recordStake(wallet, account, pack.cents, now, 'packs', undefined, drop.cents);
        const item = { ...drop, id: randomUUID(), pack: pack.name, date: Date.now() };
        const credited = creditDrops(wallet, [item]);
        if (credited.error) return credited;
        addAccountActivity(wallet, 'Pack entry', pack.cents);
        addAccountActivity(wallet, 'Pack cash payout', credited.payout);
        const receipt = { ...item, cashPayout: credited.payout, promoPayout: 0, fairness: rng.proof() };
        if (receiptId) (wallet.packOpenRequests ??= {})[receiptId] = { packId: pack.id, item: receipt };
        return { ...receipt, accountSaved: false, ...playWallet(wallet) };
      });
      if (saved.error) return send(saved.status || 409, 'application/json', JSON.stringify({ message: saved.error }));
      return json(saved);
    }
    const artKey=route.match(/^\/_local\/assets\/([a-f0-9]{64})$/);
    if(artKey && fs.existsSync(path.join(capture,'responses',artKey[1])))return send(200,'image/webp',read({hash:artKey[1]}));
    const avatarSeat = route.match(/^\/_local\/battle-avatars\/([0-5])\.webp$/)?.[1];
    if (avatarSeat !== undefined) {
      const bot = botAvatars[Number(avatarSeat) - 1];
      const asset = bot && records['GET https://oss.66images.com/storage/sharkdraw/' + bot + ' page ' + emptyBody];
      const image = asset ? read(asset) : fs.readFileSync(path.join(__dirname, 'product/profile-default.webp'));
      return send(200, 'image/webp', image);
    }
    const productFile={'/_local/native.js':'native.js','/_local/app.js':'app.js','/_local/arena.css':'arena.css','/_local/style.css':'style.css','/_local/theme.css':'theme.css','/_local/upgrader.css':'upgrader.css','/bolt.webp':'bolt.webp','/_local/logo.webp':'logo.webp','/_local/body.woff2':'body.woff2','/_local/bold.woff2':'bold.woff2'};
    if(Object.hasOwn(productFile,route)){
      const file=productFile[route];return send(200,mirrorTypes[path.extname(file)],fs.readFileSync(path.join(__dirname,'product',file)));
    }
    if (route.startsWith('/_local/recover/') && external[route.split('/').pop()])return recoverImage(route.split('/').pop(),send,url.searchParams.get('view')==='upgrader');
    if (/^\/_local\/play\/[a-f0-9-]{36}$/.test(route)) {
      res.writeHead(302, { Location: '/en/case-battles/' + route.split('/').pop() });
      return res.end();
    }
    const embed=route.match(/^\/_local\/(opening)(?:\/([a-f0-9-]+))?$/);
    if (embed) {
      const pack = embed[1] === 'opening' && displayById.get(embed[2]);
      if (pack) return redirectTo(res, '/en/mystery-boxes/' + pack.id);
      return send(200,'text/html; charset=utf-8',`<!doctype html><html data-td-room><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/_local/style.css"><link rel="stylesheet" href="/_local/theme.css"><script type="module" src="/_local/app.js"></script></head><body><main class="shell" id="app"></main></body></html>`);
    }
    if (/logoname|\/brand\/logo\.(?:png|webp)/i.test(decodeURIComponent(req.url)))return send(200,'image/webp',brand);
    const opening = route.match(/^\/en\/mystery-boxes\/(\d+)(\/open)?\/?$/);
    if (opening && displayById.has(opening[1]) && req.method === 'GET') {
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404, 'text/plain', 'Open the local case page.');
      const pack = displayById.get(opening[1]);
      if (opening[2]) return redirectTo(res, '/en/mystery-boxes/' + pack.id + url.search);
      const reward = url.searchParams.get('reward');
      if (reward === null) {
        const wantsStreamer = url.searchParams.get('streamer') === '1';
        const wallet = account ? readLocalWallet(walletPath) : {};
        const funding = activeFunding(wallet);
        if (wantsStreamer && !funding) {
          return redirectTo(res, '/en/streamer');
        }
        return send(200, 'text/html; charset=utf-8', openingPage(pack, account, null, funding?.mode));
      }
      const welcome = reward === 'welcome';
      const level = welcome ? 1 : /^\d{1,3}$/.test(reward) ? Number(reward) : 0;
      if ((!welcome && !rankForPackSlot(level)) || rewardPacks[level - 1]?.id !== pack.id) return send(404, 'text/plain', 'Reward pack not found.');
      const status = rewardPackStatus(account, rewardWallet(), rewardsEpoch, level, welcome, Date.now());
      return send(200, 'text/html; charset=utf-8', openingPage(rewardPacks[level - 1], account, { level, kind: welcome ? 'welcome' : 'daily', status }));
    }
    if (route === createChunk && req.method === 'GET') {
      const saved = records['GET ' + original + createChunk + ' page ' + emptyBody];
      return send(200, saved.type, localize(adaptCreateChunk(read(saved).toString('utf8'))));
    }
    if ((route === openingChunk || route === openingReelChunk) && req.method === 'GET') {
      const saved = records['GET ' + original + route + ' page ' + emptyBody];
      const adapt = route === openingChunk ? adaptOpeningChunk : adaptOpeningReelChunk;
      return send(200, saved.type, localize(adapt(read(saved).toString('utf8'))));
    }
    if (['/httrack-report','/capture-report'].includes(url.pathname)) return send(404,'text/plain','Page not found.');
    if (Object.hasOwn(localAssets,url.pathname) && req.method === 'GET') {
      const [file,type] = localAssets[url.pathname];
      return send(200,type,fs.readFileSync(path.join(__dirname,file)));
    }
    const localApi = url.pathname.match(/^\/_local\/battle\/([a-f0-9-]{36})(?:\/(recreate|cancel|join|leave|bots\/(\d+)))?$/);
    if (localApi) {
      const room = localBattles.find(localApi[1]);
      if (!canViewBattle(room, account)) return send(404,'application/json',JSON.stringify({message:'Local battle not found.'}));
      if (req.method === 'GET' && localApi[2] === undefined) {
        if (room.cashPlay && cashLedger) cashLedger.releaseBattlePayouts();
        return json(roomView(room, account));
      }
      if (req.method === 'POST' && req.headers.origin === local) {
        if (underMaintenance('battle') && !['cancel', 'leave'].includes(localApi[2])) {
          return send(503, 'application/json', JSON.stringify({ message: maintenanceMessage('battle') }));
        }
        if (room.sponsorship) {
          if (hostedDemoOnly && localApi[2] !== 'cancel') {
            return send(403, 'application/json', JSON.stringify({ message: cashPlayMessage }));
          }
          let next;
          if (localApi[2] === 'cancel' && room.ownerId === account?.id) {
            next = cancelSponsoredBattle(room);
          } else if (localApi[2] !== undefined || !account || account.id === room.ownerId) {
            next = battleOpenError('A different signed-in player can take this funded seat.', 403);
          } else if (room.cancelled || room.result && room.playerId !== account.id) {
            next = battleOpenError('This funded battle is closed.');
          } else {
            next = localBattles.start(room, (_, roll) => settleSponsoredBattle(room, account, roll),
              fairness.requestedSeed(req), account.id);
          }
          if (next.error) return send(next.status || 409, 'application/json', JSON.stringify({ message: next.error }));
          return json(roomView(next, account));
        }
        const recreate = localApi[2] === 'recreate';
        const action = localApi[2];
        if (room.freeBattle && (recreate || localApi[3] !== undefined)) {
          return send(403, 'application/json', '{"message":"Free battles use player seats only. Create a new free battle from the lobby."}');
        }
        if (['cancel', 'join', 'leave'].includes(action)) {
          const reject = (status, message) => send(status, 'application/json', JSON.stringify({ message }));
          if (!account) return reject(401, 'Sign in to use this battle.');
          if (action === 'cancel' && room.ownerId !== account.id) return reject(403, 'Only the creator can cancel this battle.');
          if (action === 'cancel' && room.cancelled) return json(roomView(cancelOrdinaryBattle(room), account));
          if (!waitingBattle(room)) {
            return reject(409, 'This battle is already closed.');
          }
          if (action === 'cancel') return json(roomView(cancelOrdinaryBattle(room), account));
          if (!joinableBattle(room) || room.ownerId === account.id) return reject(409, 'This battle is not open to player seats.');
          const seats = room.seats ?? [];
          const existing = seats.find(player => player.account === account.id);
          if (action === 'leave') {
            const next = existing ? localBattles.save({ ...room, seats: seats.filter(player => player !== existing) }) : room;
            refundRoomEntries(next, account.id);
            return json(roomView(next, account));
          }
          if (existing) {
            const next = room.freeBattle ? startFullFreeBattle(room) : room;
            return next.error ? reject(next.status || 409, next.error) : json(roomView(next, account));
          }
          const hold = accountHold(readLocalWallet(walletPath));
          if (hold) return reject(hold.status, hold.error);
          const minimum = room.freeBattle?.minDeposit ?? 0;
          const now = Date.now();
          if (minimum && !cashLedger.meetsDepositRequirement(account.id, minimum, now - freeBattleDepositWindow, now)) {
            return reject(403, 'This battle requires ' + wagering.dollars(minimum) + ' in approved deposits in the past 24 hours.');
          }
          const count = formats[room.config.format].reduce((sum, size) => sum + size, 0);
          const first = room.freeBattle && !localBattles.freeBattleHasHostSeat(room) ? 0 : 1;
          const seat = Array.from({ length: count - first }, (_, index) => index + first)
            .find(index => !room.bots?.includes(index) && !seats.some(player => player.seat === index));
          if (seat === undefined) return reject(409, 'This battle has no open seats.');
          // Freeze the entry price of a legacy room on its first new paid join.
          const priced = room.packPrices ? room : { ...room, packPrices: Object.fromEntries(localBattles.quote(room.config).lineup.map(pack => [pack.id, pack.cents])) };
          let reservation;
          if (!room.freeBattle) {
            try { reservation = reserveRoomEntry(priced, account); }
            catch (error) { if (error instanceof cashLedgerModule.CashLedgerError) return reject(409, error.message); throw error; }
          }
          if (room.freeBattle && !cashLedger.recordFreeBattleEntry(account.id, room.id)) {
            return reject(403, 'This free battle is unavailable for your account.');
          }
          const name = account.privateProfile ? 'Private player' : account.name;
          let joined;
          try { joined = localBattles.save({ ...(room.freeBattle ? room : priced), seats: [...seats, { account: account.id, seat, name, ...(reservation && { entryReserved: true }) }] }); }
          catch (error) { if (reservation && !reservation.replayed) cashLedger.refundBattleEntry(room.id, account.id); throw error; }
          const next = room.freeBattle ? startFullFreeBattle(joined) : joined;
          // The seat is saved even if settlement is temporarily blocked; the timer retries full free rooms.
          return json(roomView(next.error ? joined : next, account));
        }
        if (room.cancelled) return send(409, 'application/json', '{"message":"This battle was canceled."}');
        if (recreate && !publicBattle(room) && room.ownerId !== account?.id) {
          return send(403, 'application/json', '{"message":"Only the creator can recreate this battle."}');
        }
        if (!recreate && room.ownerId && room.ownerId !== account?.id) {
          return send(403, 'application/json', JSON.stringify({ message: 'Only the battle owner can start it or call bots.' }));
        }
        const wallet = readLocalWallet(walletPath);
        const hold = accountHold(wallet);
        if (hold && (recreate || !wallet.battleSettlements?.[room.id])) {
          return send(hold.status, 'application/json', JSON.stringify({ message: hold.error }));
        }
        if (room.freeBattle && !canAdmin(req, account)) {
          return send(403, 'application/json', '{"message":"Only an administrator can start this free battle."}');
        }
        const cashAvailable = Boolean(account && cashGameEnabled('battle'));
        if (recreate) {
          const cashRoom = cashAvailable && Boolean(room.cashPlay);
          const requestId = req.headers['x-local-battle-request'];
          if (cashRoom && !openRequestId.test(requestId || '')) return send(400, 'application/json', JSON.stringify({ message: 'Refresh the room and try again.' }));
          const next = cashRoom ? createReservedCashRoom(localBattles.quote(room.config, room.borrow ?? 0), account, room.audience ?? 'public', requestId)
            : localBattles.recreate(room, account?.id, hostedDemoOnly && !cashRoom, cashRoom);
          if (next.error) return send(next.status || 409, 'application/json', JSON.stringify({ message: next.error }));
          return json({ id: next.id });
        }
        if (hostedDemoOnly && room.ownerId && !room.demoOnly && !room.result && (!room.cashPlay || !cashAvailable)) {
          return send(403, 'application/json', JSON.stringify({ message: room.cashPlay ? cashPlayMessage : 'Create a new room to play this battle with cash.' }));
        }
        const settle = !room.ownerId || room.demoOnly ? null : room.cashPlay
          ? (stake, roll) => settleCashBattle(wallet, room, stake, roll, account)
          : (stake, roll) => settleBattleWallet(walletPath, room, stake, roll, account);
        let next;
        const clientSeed = fairness.requestedSeed(req);
        if (localApi[2] === undefined) {
          next = localBattles.start({ ...room, ownerName: battleOwnerName(room) }, settle, clientSeed);
        } else {
          const seat = Number(localApi[3]);
          const count = formats[room.config.format].reduce((sum, size) => sum + size, 0);
          if (!Number.isInteger(seat) || seat < 1 || seat >= count) {
            return send(400,'application/json',JSON.stringify({message:'Choose an open bot seat.'}));
          }
          next = localBattles.callBot({ ...room, ownerName: battleOwnerName(room) }, seat, settle, clientSeed);
        }
        if (next.error) return send(next.status || 409, 'application/json', JSON.stringify({ message: next.error }));
        return json(roomView(next, account));
      }
      return send(403,'application/json',JSON.stringify({message:'Open the localhost room first.'}));
    }
    const roomId = url.pathname.match(/^\/en\/case-battles\/([a-f0-9-]{36})$/)?.[1];
    if (roomId && localBattles.find(roomId) && req.method === 'GET') {
      if (!canViewBattle(localBattles.find(roomId), account)) return send(404, 'text/plain', 'Battle not found.');
      if (url.searchParams.has('_rsc') || req.headers.rsc === '1') return send(404,'text/plain','Open the local room document.');
      return send(200,'text/html; charset=utf-8',battlePage());
    }
    if (url.pathname === '/api/session/document' && req.method === 'POST' && req.headers.origin === local) {
      return send(204,'text/plain','');
    }
    const mapped = url.pathname.match(/^\/_saved\/([^/]+)(\/.*)$/);
    if (mapped && !hosts.has(mapped[1])) return send(404,'text/plain','Host unavailable.');
    const remote = new URL(mapped ? mapped[2] + url.search : url.pathname + url.search, mapped ? 'https://' + mapped[1] : original);
    const createBattle = req.method === 'POST' && remote.host === apiHost && remote.pathname === '/api/fight/save';
    const rollUpgrade = req.method === 'POST' && route === '/api/upgrader/roll';
    const flipCoin = req.method === 'POST' && route === '/api/coinflip';
    if (createBattle && underMaintenance('battle')) {
      return send(503, 'application/json', JSON.stringify({ message: maintenanceMessage('battle') }));
    }
    if ((createBattle || rollUpgrade || flipCoin) && req.headers.origin !== local) return send(403,'application/json',JSON.stringify({message:'Open the localhost page first.'}));
    if (!['GET','HEAD'].includes(req.method) && !createBattle && !rollUpgrade && !flipCoin && !(req.method === 'POST' && remote.pathname === '/api/box/list')) {
      return send(403,'application/json',JSON.stringify({ code:403, message:'Live actions are unavailable in capture replay.' }));
    }
    const variant = remote.searchParams.has('_rsc') || req.headers.rsc === '1' ? 'rsc' : 'page';
    const missing=absent.get(remote.href);if(missing)return recoverImage(missing,send);
    const imageSource = remote.pathname === '/_next/image' && remote.searchParams.get('url');
    if (imageSource && imageSource.startsWith(local + '/_saved/')) {
      remote.searchParams.set('url', 'https://' + imageSource.slice((local + '/_saved/').length));
    }
    remote.searchParams.delete('_rsc');
    remote.searchParams.sort();
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 64000) return send(413,'text/plain','Request too large.');
    }
    if (flipCoin) {
      const fields = new URLSearchParams(body);
      const id = fields.get('id');
      const roundId = fields.get('roundId');
      const side = fields.get('side');
      const mode = fields.get('mode');
      const action = fields.get('action');
      const stake = Number(fields.get('stake'));
      const step = Number(fields.get('step'));
      const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
      if (!uuid.test(id) || !uuid.test(roundId) || !coinflip.sides.includes(side) ||
        !['balance', 'demo'].includes(mode) || !['start', 'continue', 'cashout'].includes(action) ||
        !Number.isSafeInteger(stake) || stake < 1 || stake > coinflip.settings.maxStake ||
        !Number.isInteger(step) || step < 0 || step >= coinflip.settings.legacyLevels.length ||
        (action === 'start' ? step !== 0 || id !== roundId : step < 1)) {
        return send(400,'application/json',JSON.stringify({ message: 'Choose a side and a valid stake.' }));
      }
      if (hostedDemoOnly && mode === 'balance' && !cashGameEnabled('coinflip')) {
        return send(403, 'application/json', JSON.stringify({ message: cashPlayMessage }));
      }
      if (action === 'start' && underMaintenance('coinflip')) {
        return send(503, 'application/json', JSON.stringify({ message: maintenanceMessage('coinflip') }));
      }
      const play = { id, roundId, side, mode, action, stake, step };
      const conflict = result => send(result.status || 409,'application/json',JSON.stringify({ message: result.error }));
      if (mode === 'demo') {
        const session = fields.get('demoSession');
        if (session !== null && !houseGames.validId.test(session)) {
          return conflict({ status: 400, error: 'Choose a valid demo session.' });
        }
        const wallet = readLocalWallet(walletPath);
        const hold = accountHold(wallet);
        if (hold) return conflict(hold);
        const demoKey = session ? demoSessionKey(account, session) : (account?.id ?? 'guest') + ':' + roundId;
        const demo = demoCoinflips.get(demoKey) ?? (session ? newDemoWallet() : { balanceCents: 0 });
        play.demoBankroll = Boolean(session);
        const rng = action !== 'cashout' && !demo.coinflip?.receipts?.[id] ? fairRng('coinflip') : null;
        const role = account && isAdmin(account, profiles.list) ? 'admin' : accountRole(wallet);
        const divisor = action === 'start' ? demoOdds(role) : demo.coinflip?.active?.demoDivisor ?? 1;
        const result = coinflip.applyPlay(demo, play, divisor, undefined, undefined, rng?.integer);
        if (!result.error && !result.replayed) result.round.demoDivisor = divisor;
        if (result.error) return conflict(result);
        if (rng) result.round.fairness = rng.proof();
        if (session) {
          demo.coinflip.history.length = Math.min(12, demo.coinflip.history.length);
          const receiptIds = Object.keys(demo.coinflip.receipts);
          for (const key of receiptIds.slice(0, Math.max(0, receiptIds.length - 64))) delete demo.coinflip.receipts[key];
        }
        rememberDemo(demoCoinflips, demoKey, demo);
        if (session || hostedDemoOnly) return json(result);
        return json({ ...coinflip.state(wallet), ...playWallet(wallet), demoActive: result.active, round: result.round });
      }
      if (hostedDemoOnly) {
        if (!account) return conflict({ status: 401, error: 'Sign in to play with your balance.' });
        const wallet = readLocalWallet(walletPath);
        try {
          const result = cashGames.playCoin(cashLedger, cashAction(account, wallet, 'coinflip', id, play),
            play, cashRng, accountHold(wallet));
          return json(visibleGameHistory({ ...result, cashBalanceCents: result.balanceCents }));
        } catch (error) {
          if (error instanceof cashLedgerModule.CashLedgerError) return conflict({ error: error.message });
          throw error;
        }
      }
      const result = updateLocalWallet(walletPath, wallet => {
        const now = Date.now();
        const previous = wallet.coinflip?.receipts?.[id];
        const opening = action === 'start';
        let split;
        if (!previous && action !== 'cashout') {
          const hold = accountHold(wallet);
          if (hold) return hold;
          if (opening) {
            split = prepareFundedStake(wallet, stake, now);
            const restriction = split?.error ? split : !split && stakeLimit(wallet, stake, now);
            if (restriction) return restriction;
          }
        }
        let cashPayout = 0;
        const settle = split || wallet.coinflip?.active?.funding ? (round, source) => {
          if (opening && split) {
            const debit = debitFundedStake(wallet, split, now, 30);
            if (debit.error) return debit;
          }
          if (round.status !== 'paid') return {};
          const paid = settleFundedPayout(wallet, source, round.payoutCents);
          cashPayout = paid.cashPayout ?? 0;
          return paid;
        } : undefined;
        const rng = action !== 'cashout' && !previous ? fairRng('coinflip') : null;
        const result = coinflip.applyPlay(wallet, play, 1, settle, split?.source, rng?.integer);
        if (result.error) return result;
        if (rng) result.round.fairness = rng.proof();
        if (opening && !result.replayed) {
          const cash = split ? split.cash : stake;
          if (!split) trackDailyStake(wallet, stake, now);
          wallet.coinflipQualified = { id: roundId, cash };
          result.cashWager = cash;
        }
        if (!result.replayed && result.round.status !== 'active' && wallet.coinflipQualified?.id === roundId) {
          const cash = wallet.coinflipQualified.cash;
          delete wallet.coinflipQualified;
          if (cash) {
            result.qualifiedWagerCents = qualifyingStake(wallet, account, cash, now, 'coinflip', undefined,
              settle ? cashPayout : result.round.status === 'paid' ? result.round.payoutCents : 0);
          }
        }
        return { ...result, ...playWallet(wallet) };
      });
      return result.error ? conflict(result) : json(visibleGameHistory(result));
    }
    if (rollUpgrade) {
      if (underMaintenance('upgrader')) return send(503, 'application/json', JSON.stringify({ message: maintenanceMessage('upgrader') }));
      const fields = new URLSearchParams(body);
      const target = upgradeItems.get(fields.get('target'));
      const stake = Number(fields.get('stake'));
      const mode = fields.get('mode');
      if (mode !== 'balance' && mode !== 'demo') {
        return send(400,'application/json',JSON.stringify({ message: 'Select a balance upgrade or a demo spin.' }));
      }
      if (!target || !Number.isSafeInteger(stake) || stake < 1 || stake >= target.cents) {
        return send(400,'application/json',JSON.stringify({ message: 'Select a valid stake and a higher-value target.' }));
      }
      const wallet = readLocalWallet(walletPath);
      const hold = accountHold(wallet);
      if (mode === 'demo' && hold) return send(hold.status, 'application/json', JSON.stringify({ message: hold.error }));
      const terms = originalsOdds.upgradeTerms(target.cents, stake, upgradeMaxChance);
      if (stake > terms.maxStake) {
        return send(400, 'application/json', JSON.stringify({ message: 'The stake is above the maximum for this item.' }));
      }
      const session = mode === 'demo' ? fields.get('demoSession') : null;
      const id = fields.get('id');
      if (session !== null && (!houseGames.validId.test(session) || !houseGames.validId.test(id))) {
        return send(400, 'application/json', JSON.stringify({ message: 'Choose a valid demo session and action.' }));
      }
      const demoKey = session && demoSessionKey(account, session);
      const practice = demoKey ? demoUpgrades.get(demoKey) ?? newDemoWallet() : null;
      if (practice?.receipt?.id === id) {
        if (practice.receipt.stake !== stake || practice.receipt.result.target.id !== target.id) {
          return send(409, 'application/json', JSON.stringify({ message: 'That demo action ID has already been used.' }));
        }
        return json(practice.receipt.result);
      }
      if (practice && stake > practice.balanceCents) {
        return send(409, 'application/json', JSON.stringify({ message: 'Insufficient demo balance for Upgrade.' }));
      }
      const { rollRange } = terms;
      const { winningTickets } = terms;
      if (hostedDemoOnly && mode === 'balance') {
        if (!account) return send(401, 'application/json', '{"message":"Sign in to play with your balance."}');
        if (hold) return send(hold.status, 'application/json', JSON.stringify({ message: hold.error }));
        try {
          const options = cashAction(account, wallet, 'upgrader', id, { target: target.id, stake });
          const result = cashLedger.playGame(options, () => ({ stake, maximum: target.cents }), (_, { rates }) => {
            const rng = cashRng('upgrader');
            const ticket = rng.integer(rollRange);
            const won = ticket < winningTickets;
            return { payout: won ? target.cents : 0, result: { target, ticket, rollRange, winningTickets, won, fairness: rng.proof() },
              qualifying: wagering.wagerCredit('upgrader', stake, Math.floor(target.cents * 100 / stake), { rates }) };
          });
          return json({ ...result, cashBalanceCents: result.balanceCents });
        } catch (error) {
          if (error instanceof cashLedgerModule.CashLedgerError) return send(409, 'application/json', JSON.stringify({ message: error.message }));
          throw error;
        }
      }
      const rng = fairRng('upgrader');
      const ticket = rng.integer(rollRange);
      const won = ticket < winningTickets;
      const settlement = mode === 'balance' ? spendUpgradeBalance(walletPath, stake, won ? target : null, account, Math.floor(target.cents * 100 / stake)) : {};
      if (settlement.error) return send(settlement.status || 409,'application/json',JSON.stringify({ message: settlement.error }));
      const result = { target, ticket, rollRange, winningTickets, won, ...settlement, fairness: rng.proof() };
      if (practice) {
        result.balanceCents = practice.balanceCents - stake + (won ? target.cents : 0);
        rememberDemo(demoUpgrades, demoKey, { balanceCents: result.balanceCents, receipt: { id, stake, result } });
      }
      return json(result);
    }
    if (createBattle) {
      try {
        const creator = googleAuth.session(req);
        const wallet = creator && readLocalWallet(accountWalletPath(creator.id));
        const hold = wallet && (accountHold(wallet));
        if (hold) return send(hold.status, 'application/json', JSON.stringify({ code: hold.status, message: hold.error }));
        const fields = new URLSearchParams(body);
        const audience = fields.get('audience') ?? 'public';
        if (!['public', 'private', 'referrals'].includes(audience)) throw Error('Choose a battle audience.');
        const percent = fields.get('sponsor') ?? '0';
        if (!/^(?:0|[1-9][0-9]?|100)$/.test(percent)) throw Error('Choose a funding share from 0% to 100%.');
        const setup = localBattles.draft(fields, req.headers['x-local-battle-mode']);
        const free = fields.get('freeBattle') === '1';
        const deposit = fields.get('minDeposit')?.trim() || '0';
        const minDeposit = parseDollars(deposit);
        if (free && !canAdmin(req, creator)) {
          return send(403, 'application/json', '{"message":"Only administrators can create free battles."}');
        }
        if (free && (!cashGameEnabled('battle') || audience !== 'public' || setup.borrow || Number(percent) || fields.get('playMode') === 'demo')) {
          throw Error('Free battles require cash play and public seats. Turn off Borrow and other funding options.');
        }
        if (free && minDeposit === null) throw Error('Enter a valid minimum deposit amount.');
        const demoRequested = fields.get('playMode') === 'demo';
        const cashRoom = Boolean(creator && cashGameEnabled('battle') && !demoRequested);
        if (!creator && cashGameEnabled('battle') && !demoRequested && !Number(percent)) {
          return send(401, 'application/json', '{"message":"Sign in to create a cash battle."}');
        }
        if (hostedDemoOnly && Number(percent)) throw Error('Funded battle sponsorship is unavailable.');
        if (hostedDemoOnly && !cashRoom && setup.borrow) throw Error('Borrow is available for cash battles.');
        if (Number(percent) && setup.borrow) throw Error('Choose funding or Borrow for this battle.');
        if (!creator && (audience !== 'public' || setup.borrow || Number(percent))) throw Error('Sign in to use these battle settings.');
        let room;
        if (free) {
          const requestId = fields.get('requestId');
          if (!openRequestId.test(requestId || '')) throw Error('Refresh Create Battle and try again.');
          const id = battleId(creator.id + ':free:' + requestId);
          const signature = JSON.stringify([setup.settings, minDeposit]);
          const existing = localBattles.find(id);
          if (existing && existing.freeBattleSignature !== signature) throw Error('This create request was already used.');
          if (existing) room = existing;
          else {
            room = { ...localBattles.fromSetup(setup, creator.id, 'public', id), cashPlay: true,
              freeBattle: { minDeposit, hostSeat: true, hostName: creator.privateProfile ? 'Private player' : creator.name },
              freeBattleSignature: signature };
            if (cashLedger.reserveOverview().available < localBattles.maximumPool(room)) {
              throw Error('The game reserve cannot cover the maximum payout for this free battle.');
            }
            localBattles.save(room);
          }
        } else {
          const requestId = fields.get('requestId');
          if (cashRoom && !Number(percent) && !openRequestId.test(requestId || '')) throw Error('Refresh Create Battle and try again.');
          room = Number(percent) ? sponsoredRoom(creator, setup, audience, Number(percent), requestId)
            : cashRoom ? createReservedCashRoom(setup, creator, audience, requestId)
            : localBattles.create(setup, creator?.id, audience, hostedDemoOnly && !cashRoom, cashRoom);
        }
        if (room.error) return send(room.status, 'application/json', JSON.stringify({ code: room.status, message: room.error }));
        res.setHeader('X-Local-Battle-Location','/en/case-battles/' + room.id);
        return json({code:100000,message:'OK',data:{uuid:room.id}});
      }
      catch (error) {
        if (error.code) {
          console.error('Could not save battle:', error.message);
          return send(500, 'application/json', '{"message":"Could not save the battle. Retry the same setup."}');
        }
        return send(400, 'application/json', JSON.stringify({code:400,message:error.message}));
      }
    }
    if (req.method === 'GET' && variant === 'page') {
      const documentRoute = remote.pathname.replace(/\.html$/, '');
      if (remote.origin === original && Object.hasOwn(mirroredPages,documentRoute)) {
        if (documentRoute !== remote.pathname) {
          res.writeHead(302,{Location:documentRoute+url.search}); return res.end();
        }
        const scripts = nav + (documentRoute.endsWith('/create') ? battleCreateAssets(req, account, url.searchParams.get('free') === '1') : '');
        return send(200,'text/html; charset=utf-8',localize(mirrorPage(documentRoute)).replace('<head>','<head>'+scripts));
      }
      const asset = remote.origin === original && mirrorAssets.get(remote.pathname);
      if (asset && asset.type !== 'application/javascript') return send(200,asset.type,fs.readFileSync(asset.filename));
    }
    const digest = createHash('sha256').update(body).digest('hex');
    const home = remote.origin === original && remote.pathname === '/en';
    const entry = records[[req.method,home ? original + '/en' : remote.href,variant,digest].join(' ')];
    if(variant==='rsc' && !entry && req.headers['next-router-prefetch'])return send(204,'text/plain','');
    if (remote.pathname === '/api/fight/list' && remote.host === apiHost) {
      const firstPage = Number(remote.searchParams.get('page') || 1) === 1;
      const list=JSON.parse(read(listEntry));
      const viewer = googleAuth.session(req);
      const rooms = publicLobbies(battleCategory(remote.searchParams.get('category')));
      const localRows=(firstPage ? rooms : []).map(room=>{
        const {id,config,result,createdAt,bots=[]}=room;
        const picked=config.ids.map(id=>displayById.get(String(id)));
        const n=formats[config.format].flat().reduce((a,b)=>a+b,0);
        const players = result ? result.players.map((name, seat) => ({ name: seat === 0 && !room.sponsorship && (!room.freeBattle || localBattles.freeBattleHasHostSeat(room)) ? battleOwnerName(room) : name, seat }))
          : room.sponsorship ? [] : [...(room.freeBattle && !localBattles.freeBattleHasHostSeat(room) ? [] : [{ name: battleOwnerName(room), seat: 0 }]), ...(room.seats ?? []).map(({ name, seat }) => ({ name, seat })),
            ...bots.map(seat => ({ name: 'Bot ' + seat, seat }))];
        const openedAmount = ((result?.pool ?? 0) / 100).toFixed(2);
        const fullEntry = localBattles.entryCost(room);
        const entry = room.freeBattle ? 0 : room.sponsorship?.contribution ?? cashTerms(fullEntry, 0, room.borrow ?? 0).stake;
        const hasSeat = viewerHasBattleSeat(room, viewer);
        const open = battleHasOpenSeat(room);
        return {uuid:id,title:config.mode,num:n,join:players.length,bean:((room.freeBattle ? 0 : fullEntry) / 100).toFixed(2), free_battle: Boolean(room.freeBattle),
          deposit_requirement: room.freeBattle?.minDeposit ?? 0,
          entry_bean: (entry / 100).toFixed(2), can_join: Boolean(viewer && open && !hasSeat),
          open_only: hasSeat || (!open && !room.sponsorship),
          created_at:new Date(createdAt).toISOString(),
          updated_at:new Date(room.settledAt ?? createdAt).toISOString(),sum_bean:openedAmount,win_bean:openedAmount,
          status:result?3:0,mode:({Jackpot:3,Share:1,Sprint:2})[config.mode] ?? 0,finally:+config.lastChance,
          fast:speeds.indexOf(config.speed),type:+config.inverted,person_team:+!config.format.startsWith('Solo'),team_size:Math.max(0,['2v2','3v3','2v2v2'].indexOf(config.format)),
          users:players.map(({name,seat})=>({id:seat+1,user_id:seat+1,order:seat+1,user:{id:seat+1,name,avatar:battleAvatar(seat),robot:+(seat > 0 && bots.includes(seat))}})),
          boxs:config.ids.map(String),boxs_num:picked.length,
          boxs_cover:Object.fromEntries(picked.map(pack=>[pack.id,pack.cover])),win_user:[]};
      });
      const count = localRows.length;
      Object.assign(list.data, { data: localRows, current_page: firstPage ? 1 : Number(remote.searchParams.get('page')), last_page: 1,
        from: count ? 1 : null, to: count || null, total: rooms.length,
        next_page_url: null, prev_page_url: null, links: [], t1: 0, t2: 0 });
      list.data.last_page_url = list.data.first_page_url;
      return json(list);
    }
    if ((remote.host === apiHost || remote.origin === original) && remote.pathname === '/api/box/list') {
      const params = new URLSearchParams(remote.searchParams);
      for (const [name, value] of new URLSearchParams(body)) params.set(name, value);
      return json({ code: 100000, message: 'OK', data: listPacks(params) });
    }
    if (variant==='rsc' && !entry && req.method==='GET') return send(204,'text/plain','');
    if (hostedDemoOnly && remote.host === apiHost && remote.pathname === '/api/box/record2') {
      return json({ code: 100000, message: '', data: publicCashDrops() });
    }
    if (remote.host === apiHost && ['/api/box/record2', '/api/fight/bestRecord', '/api/box/bestRecord'].includes(remote.pathname)) {
      return json({ code: 100000, message: '', data: [] });
    }
    if (entry) {
      let data = read(entry);
      if (remote.host === apiHost && remote.pathname === '/api/box/detail') {
        const box = JSON.parse(data);
        if (box.data) box.data = displayPack(box.data);
        return json(box);
      }
      if (remote.host === apiHost && remote.pathname === '/api/box/batchDetail') {
        const boxes = JSON.parse(data);
        if (Array.isArray(boxes.data)) boxes.data = boxes.data.filter(box => displayById.has(String(box.id))).map(displayPack);
        return json(boxes);
      }
      if (/^(text\/|application\/(javascript|json))/.test(entry.type) || entry.type.includes('svg')) {
        data = data.toString('utf8');
        if (home || !entry.type.includes('text/html')) data = localize(data);
        if (home) {
          const config = raceConfig('monthly');
          const month = raceWindow(Date.now(), config.epoch, true);
          const pool = racePrizes(month, config, readRaceJournal(monthlyRaceFile)[month])
            .reduce((total, prize) => total + prize, 0);
          const amount = new Intl.NumberFormat('en-US').format(pool / 100);
          data = data.replace(String.raw`\"children\":\"62,000\"}]]}],\" Race\"`,
            String.raw`\"children\":\"${amount}\"}]]}],\" Monthly Race\"`)
            .replaceAll(String.raw`\"href\":\"/race\"`, String.raw`\"href\":\"/en/race?period=monthly\"`)
            .replace('animate-fade-in-up whitespace-nowrap text-2xl font-bold opacity-0 @sm:text-3xl @md:text-4xl',
              'animate-fade-in-up leading-tight text-2xl font-bold opacity-0 @sm:text-3xl @md:text-4xl')
            .replace('Play any game to join our weekly and monthly races. On ThunderDraw, rank by spend to win generous prizes.',
              'Climb the monthly leaderboard through qualifying play.');
          for (const [captured, current] of homeDropCopy) data = data.replaceAll(captured, current);
          if (!paymentsEnabled) {
            for (const [captured, current] of homePaymentCopy) {
              data = data.replaceAll(captured, cashLedger ? 'Open Wallet to see available payment methods.' : current);
            }
          }
        }
        // The captured battle list has a third-party live feed. The local replay serves the list over HTTP.
        if (remote.origin === original && /^\/_next\/static\/immutable\/chunks\/(?:08qthn9vq48sa|2s_t36a_2al3o)\.js$/.test(remote.pathname)) {
          data = data.replace(/"BATTLE_LIST_WS_URL",0,[a-zA-Z_$][\w$]*/, '"BATTLE_LIST_WS_URL",0,""')
            .replace('refetchInterval:!!n&&3e4', 'refetchInterval:!!n&&5e3')
            .replace('children:[(0,t.jsxs)("div",{"data-testid":"battle-list-toolbar"',
              'children:[(0,t.jsx)("nav",{className:"td-battle-categories","aria-label":"Battle categories",children:' +
              '[["paid","Case Battles"],["free","Free Battles"]].map(([key,label])=>(0,t.jsx)("a",{href:"/en/case-battles"+(key==="paid"?"":"?category="+key),"aria-current":(new URLSearchParams(location.search).get("category")??"paid")===key?"page":void 0,children:label},key))}),(0,t.jsxs)("div",{"data-testid":"battle-list-toolbar"')
            .replace('(0,t.jsxs)(r.default,{href:"/case-battles/create",className:',
              'new URLSearchParams(location.search).get("category")==="free"&&!document.querySelector(\'meta[name="td-free-create"]\')?null:(0,t.jsxs)(r.default,{href:new URLSearchParams(location.search).get("category")==="free"?"/case-battles/create?free=1":"/case-battles/create",className:')
            .replace('children:e("createBattle")', 'children:new URLSearchParams(location.search).get("category")==="free"?"Create Free Battle":e("createBattle")')
            .replace('className:"min-h-0 flex-1","aria-hidden":!0,"data-testid":"battle-list-empty"',
              'className:"td-battle-empty","data-testid":"battle-list-empty",children:{paid:"No public battles to display.",free:"No free battles are open."}[new URLSearchParams(location.search).get("category")??"paid"]');
        }
        if (remote.origin === original && remote.pathname.endsWith('/2wjby910at5br.js')) {
          data = data.replace('url:"/api/fight/list",method:"GET",params:Object.keys(r).length?r:void 0',
            'url:"/api/fight/list",method:"GET",params:{...r,category:typeof location!=="undefined"?new URLSearchParams(location.search).get("category")??"paid":"paid"}');
        }
        if (remote.origin === original && remote.pathname.endsWith('/34om-q37dcvx9.js')) {
          data = data.replace('if(0===R.length)return;if(!O.current)',
            'if(Array.isArray(j)){const ids=new Set(R.map(drop=>drop.id));P(items=>items.filter(drop=>ids.has(drop.id)));E(items=>items.filter(drop=>ids.has(drop.id)));I(items=>items.filter(id=>ids.has(id)));}if(0===R.length)return;if(!O.current)')
            .replace('},[N,R]),(0,r.useEffect)(()=>{if(!N||M.length', '},[N,R,j]),(0,r.useEffect)(()=>{if(!N||M.length')
            .replace('r.sort((e,t)=>t.createdAt-e.createdAt)', 'r.sort((e,t)=>Number(e.isCompleted)-Number(t.isCompleted)||(e.isCompleted?t.updatedAtTime-e.updatedAtTime:t.createdAt-e.createdAt))')
            .replace('price:(0,r.formatBattleListPrice)(e.bean),participantGroups',
              'price:(0,r.formatBattleListPrice)(e.bean),entryPrice:(0,r.formatBattleListPrice)(e.entry_bean??e.bean),canJoin:e.can_join,openOnly:e.open_only,freeBattle:e.free_battle,depositRequirement:e.deposit_requirement,participantGroups')
            .replace('children:D?(0,t.jsx)("span",{className:"relative inline-flex h-10',
              'children:D?(0,t.jsx)("span",{"data-td-join-battle":e.canJoin?e.id:void 0,className:"relative inline-flex h-10')
            .replace('children:p.rich("joinFor",{price:()=>(0,t.jsx)(s.DollarAmount,{value:e.price,className:"font-bold"})})',
              'children:e.openOnly?p("viewBattle"):e.freeBattle?"Join free":p.rich("joinFor",{price:()=>(0,t.jsx)(s.DollarAmount,{value:e.entryPrice,className:"font-bold"})})')
            .replace('children:[(0,t.jsxs)("div",{"data-testid":"battle-list-status-slot"',
              'children:[e.depositRequirement?(0,t.jsx)("span",{className:"td-free-battle-requirement",children:new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(e.depositRequirement/100)+" deposit · past 24 hours"}):null,(0,t.jsxs)("div",{"data-testid":"battle-list-status-slot"');
        }
        if (entry.type.includes('text/html')) {
          const room = recordedRooms.find(room => remote.pathname === '/en/case-battles/' + room.uuid);
          data = room ? roomArchive(data,room) : data.replace('<head>','<head>'+nav+(remote.pathname.endsWith('/create') ? battleCreateAssets(req, account, url.searchParams.get('free') === '1') : ''));
        }
      }
      return send(200,entry.type,data);
    }
    const staticFallback = remote.origin === original && mirrorAssets.get(remote.pathname);
    if (staticFallback && req.method === 'GET') return send(200,staticFallback.type,fs.readFileSync(staticFallback.filename));
    if (imageSource) {
      const target = new URL(remote.searchParams.get('url'),original);
      if(absent.has(target.href))return recoverImage(absent.get(target.href),send);
      const asset = target.origin === original && mirrorAssets.get(target.pathname);
      if (asset && asset.type.startsWith('image/')) return send(200,asset.type,fs.readFileSync(asset.filename));
      const savedImage = records['GET ' + target.href + ' page ' + emptyBody];
      if (savedImage && savedImage.type.startsWith('image/')) return send(200,savedImage.type,read(savedImage));
    }
    if (remote.pathname === '/api/box/detail') return json({code:100000,message:'OK',data:packById.get(remote.searchParams.get('id'))});
    if (remote.pathname === '/api/box/batchDetail') return json({code:100000,message:'OK',data:[...remote.searchParams.values()].map(id=>packById.get(id)).filter(Boolean)});
    if (remote.pathname === '/api/fight/list') return send(200,'application/json',localize(read(listEntry).toString('utf8')));
    if (remote.pathname.startsWith('/api/')) return json({code:404,message:'Response absent from the capture.'});
    if (res.req.headers.accept?.includes('image/')) return send(200,'image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" rx="12" fill="#1c252d"/><path d="M36 49L64 34 92 49V81L64 96 36 81Z M36 49L64 65 92 49 M64 65V96" fill="none" stroke="#587284" stroke-width="3"/></svg>');
    return send(404,'text/plain','Response missing from this capture.');
  } catch (error) {
    if (error instanceof fairness.FairnessError && !res.headersSent) {
      return send(409, 'application/json', JSON.stringify({ message: error.message }));
    }
    if (!res.headersSent) send(500,'text/plain','Replay could not read this response.');
    console.error(error.message);
  }
});

const host = publicOrigin ? '0.0.0.0' : '127.0.0.1';
const preferredPort = Number(publicOrigin ? (process.env.PORT ?? 10000) : (process.env.THUNDERDRAW_PORT ?? 50444));
if (!Number.isInteger(preferredPort) || preferredPort < 0 || preferredPort > 65535 || (onRender && preferredPort === 0)) {
  throw new Error('Invalid server port.');
}
let triedFallback = false;

server.on('listening', () => {
  if (resetRequested && !activityReset) {
    try {
      recoverTip(accountsDirectory);
      const date = Date.now();
      const roomIds = localBattles.list().map(room => room.id);
      const pending = activityResetFile + '.tmp';
      fs.writeFileSync(pending, JSON.stringify({ date, roomIds }), { mode: 0o600 });
      fs.renameSync(pending, activityResetFile);
      activityReset = { date, hiddenRooms: new Set(roomIds) };
      console.log('Cleared the recent battle lists and reset current races, profile, and VIP progress.');
    } catch (error) {
      console.error('ThunderDraw could not apply the activity reset: ' + error.message);
      process.exitCode = 1;
      server.close();
      return;
    }
  } else if (resetRequested) {
    console.log('The activity reset has already been applied.');
  }
  local = publicOrigin?.origin || 'http://' + host + ':' + server.address().port;
  const start = local + '/en';
  console.log(start);
  if (publicOrigin) console.log('Server running on port ' + server.address().port);
  if (googleAuth.configured) console.log('Google OAuth redirect URI: ' + googleAuth.callback(local));
});

server.on('error', error => {
  if (!publicOrigin && error.code === 'EADDRINUSE' && preferredPort && !triedFallback && !resetRequested) {
    triedFallback = true;
    console.log('Port ' + preferredPort + ' is in use. Trying a free port.');
    server.listen(0, host);
    return;
  }
  console.error('ThunderDraw could not start: ' + error.message);
  process.exitCode = 1;
});

server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;
server.maxHeadersCount = 100;

function startManualCashier() {
  const problems = [];
  const adminIds = (process.env.THUNDERDRAW_ADMIN_IDS || '').split(',').map(id => id.trim().toLowerCase());
  if (!publicOrigin) problems.push('Set THUNDERDRAW_PUBLIC_ORIGIN to the public HTTPS origin.');
  if (!runtimePath) problems.push('Set THUNDERDRAW_DATA_DIR to the existing persistent disk directory.');
  if (!adminIds.some(id => /^[a-f0-9]{64}$/.test(id))) {
    problems.push('Set THUNDERDRAW_ADMIN_IDS to a comma-separated list of full 64-character account IDs.');
  } else if (runtimePath) {
    const hasCashier = profiles.list().some(profile => isAdmin(profile, profiles.list) &&
      readLocalWallet(accountWalletPath(profile.id)).profileSecurity?.totp);
    if (!hasCashier) problems.push('At least one configured admin must exist on that disk and have an authenticator enabled.');
  }
  if (runtimePath && !Object.values(activeDepositAddresses(depositSettings())).some(networks => Object.keys(networks).length)) {
    problems.push('Configure at least one valid DEPOSIT_*_ADDRESS.');
  }
  if (problems.length) return problems;
  const storage = fs.realpathSync(runtimePath);
  const ledgerFile = process.env.THUNDERDRAW_CASH_LEDGER || path.join(storage, 'cash.sqlite');
  if (!path.isAbsolute(ledgerFile) || fs.realpathSync(path.dirname(ledgerFile)) !== storage ||
      fs.existsSync(ledgerFile) && fs.lstatSync(ledgerFile).isSymbolicLink()) {
    return ['THUNDERDRAW_CASH_LEDGER must point to a file directly under THUNDERDRAW_DATA_DIR.'];
  }
  cashLedgerModule = require('./cash-ledger.cjs');
  cashLedger = cashLedgerModule.openCashLedger(ledgerFile);
  attachCashRewardSync(cashLedger);
  return [];
}

if (manualCashEnabled) {
  try {
    for (const problem of startManualCashier()) console.error('Cashier disabled: ' + problem);
  } catch (error) {
    cashLedger = undefined;
    // Leave the service running and keep player-facing payment routes closed.
    const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? ' (' + error.code + ')' : '';
    console.error('Cashier disabled: could not open or check the cash configuration' + code + '. Check disk access and the ledger path.');
  }
}

if (cashPlayRequested) {
  const problem = cashPlayProblem();
  console[problem ? 'error' : 'log'](problem ? 'Cash play disabled: ' + problem : 'Cash play enabled.');
}

if (cashLedger) {
  try { tickCashBattles(); } catch (error) { console.error('Battle recovery requires review:', error.message); }
  setInterval(() => {
    try { tickCashBattles(); } catch (error) { console.error('Battle recovery requires review:', error.message); }
  }, 1000).unref();
}
server.listen(preferredPort, host);
