'use strict';

const { createHash } = require('node:crypto');
const { progression, rankProgress, formatWager } = require('./levels.cjs');

function profileKey(id) {
  return createHash('sha256').update('thunderdraw:chat:' + id).digest('hex').slice(0, 32);
}

function recordChatPlay(wallet, game, stake, payout, now) {
  if (stake <= 0) return;
  const stats = wallet.chatPlayStats ??= { since: now, bets: 0, bestProfit: 0, games: {} };
  stats.bets++;
  stats.bestProfit = Math.max(stats.bestProfit, payout - stake);
  stats.games[game] = (stats.games[game] ?? 0) + 1;
}

function restoreChatPlayHistory(wallet, sponsorshipFor = () => undefined) {
  if (wallet.chatPlayHistory) return;
  const history = { bets: 0, bestProfit: null, games: {} };
  const cutoff = wallet.activityResetAt ?? 0;
  const trackedSince = wallet.chatPlayStats?.since ?? Infinity;
  const seen = new Set();
  function add(game, id, date, stake, payout) {
    if (!id || (stake !== undefined && (!Number.isSafeInteger(stake) || stake <= 0))) return;
    if (Number.isFinite(date)) {
      if (date < cutoff || date >= trackedSince) return;
    } else if (cutoff || trackedSince !== Infinity) return;
    const key = game + ':' + id;
    if (seen.has(key)) return;
    seen.add(key);
    history.bets++;
    history.games[game] = (history.games[game] ?? 0) + 1;
    if (Number.isSafeInteger(stake) && Number.isSafeInteger(payout) && payout >= 0) {
      history.bestProfit = Math.max(history.bestProfit ?? 0, payout - stake);
    }
  }

  // Originals histories can be capped. Coinflip also preserves the settled rounds in its action receipts.
  for (const [game, activity] of Object.entries(wallet.houseGames ?? {})) {
    for (const round of activity.history ?? []) {
      // Old house-game entries lack a cash split for accounts with streamer funding.
      if (wallet.streamer && round.cashWager === undefined) continue;
      add(game, round.id, round.date, round.cashWager ?? round.stakeCents,
        round.cashWager === undefined ? round.payoutCents : round.cashPayout);
    }
  }
  const coinflips = [...(wallet.coinflip?.history ?? []),
    ...Object.values(wallet.coinflip?.receipts ?? {}).map(entry => entry.round)];
  for (const round of coinflips) {
    if (!round || !['paid', 'lost'].includes(round.status)) continue;
    if (round.funding) {
      if (round.cashWager !== undefined) add('coinflip', round.id, round.date, round.cashWager, round.cashPayout);
    } else add('coinflip', round.id, round.date, round.stakeCents, round.status === 'paid' ? round.payoutCents : 0);
  }

  for (const [id, battle] of Object.entries(wallet.battleSettlements ?? {})) {
    const { result, packPrices, funding, borrowing, commissionPaid = 0 } = battle;
    if (!result?.payouts || !Number.isSafeInteger(result.payouts[0])) continue;
    if (funding && !Number.isSafeInteger(funding.cashWager)) continue;
    const prices = result.rounds?.map(round => packPrices?.[round.id]);
    const fullStake = prices?.length && prices.every(price => Number.isSafeInteger(price))
      ? prices.reduce((sum, price) => sum + price, 0) : undefined;
    const stake = funding?.cashWager ?? borrowing?.stake ?? sponsorshipFor(id)?.contribution ?? fullStake;
    const payout = funding ? funding.cashPayout : borrowing?.payout ?? result.payouts[0];
    add('battles', id, battle.settledAt, stake, payout - commissionPaid);
  }

  for (const [id, receipt] of Object.entries(wallet.packOpenRequests ?? {})) {
    const item = receipt.item;
    if (!item) continue;
    const stake = receipt.streamer ? item.cashWager : item.borrowing?.stake ?? item.stakeCents;
    const payout = receipt.streamer ? item.cashPayout : item.borrowing?.payout ?? item.cents;
    // Older paid pack receipts often prove the opening without preserving the original entry cost.
    if (receipt.streamer && stake === undefined) continue;
    add('packs', item.id ?? id, item.date, stake, payout);
  }
  wallet.chatPlayHistory = history;
}

function createChatPlayers(list, summary, projectWallet = wallet => wallet) {
  const get = key => list().find(player => profileKey(player.id) === key);
  const normalize = name => String(name ?? '').normalize('NFKC').toLowerCase();

  function present(messages) {
    if (!messages.length) return [];
    const players = list();
    const keys = new Map(players.map(player => [profileKey(player.id), player]));
    const names = new Map();
    for (const player of players) {
      const key = normalize(player.name);
      names.set(key, names.has(key) ? null : player);
    }
    const authors = new Map();
    function identity(name, ref) {
      const account = ref ? keys.get(ref) : name === 'Private player' ? null : names.get(normalize(name));
      if (!account) return { name };
      if (account.privateProfile) return { name: 'Private player' };
      if (!authors.has(account.id)) {
        const { role, photo, avatar } = summary(account);
        authors.set(account.id, { key: profileKey(account.id), avatar, role, photo });
      }
      return { name: account.name, profile: authors.get(account.id) };
    }
    function decorate(entry) {
      const { authorRef, author, ...publicEntry } = entry;
      const sender = identity(author, authorRef);
      return { ...publicEntry, author: sender.name, profile: sender.profile };
    }
    return messages.map(message => {
      if (message.rain) return { ...message, rain: { ...message.rain, shares: message.rain.shares.map(decorate) } };
      if (message.rainTip) return { ...message, rainTip: decorate(message.rainTip) };
      if (message.playerTip) {
        const { recipient, recipientRef, ...tip } = message.playerTip;
        const target = identity(recipient, recipientRef);
        return { ...message, playerTip: { ...decorate(tip), recipient: target.name, recipientProfile: target.profile } };
      }
      if (message.battle) {
        const { caller, callerRef, ...battle } = message.battle;
        const sender = identity(caller, callerRef);
        return { ...message, battle: { ...battle, caller: sender.name, profile: sender.profile } };
      }
      return decorate(message);
    });
  }

  function details(account, viewer) {
    const { role, photo, wallet: originalWallet, avatar, referredBy } = summary(account);
    const wallet = projectWallet(originalWallet, account);
    const { wagered } = progression(wallet);
    const { rank } = rankProgress(wagered);
    const stats = wallet.chatPlayStats;
    const history = wallet.chatPlayHistory;
    const games = { ...history?.games };
    for (const [game, count] of Object.entries(stats?.games ?? {})) games[game] = (games[game] ?? 0) + count;
    const favorite = Object.entries(games).sort(([nameA, countA], [nameB, countB]) =>
      countB - countA || nameA.localeCompare(nameB))[0]?.[0] ?? null;
    return {
      key: profileKey(account.id), name: account.name, avatar, role, photo,
      playerId: account.id.slice(0, 12).toUpperCase(), joinedAt: account.createdAt,
      rank: rank.name, rankFamily: rank.family,
      referral: account.id === viewer.id ? 'self' : referredBy === viewer.id ? 'referred' : 'other',
      wagered: formatWager(wagered, true),
      tracked: {
        bets: (stats?.bets ?? 0) + (history?.bets ?? 0), favorite,
        bestProfit: stats ? Math.max(stats.bestProfit, history?.bestProfit ?? 0) : history?.bestProfit ?? null,
        hasSavedHistory: Boolean(history?.bets)
      }
    };
  }

  return { get, present, details };
}

module.exports = { profileKey, recordChatPlay, restoreChatPlayHistory, createChatPlayers };
