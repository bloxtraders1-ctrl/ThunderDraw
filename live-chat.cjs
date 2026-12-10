'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomInt, randomUUID } = require('node:crypto');
const { minTip, parseTipAmount, dollars } = require('./wager-policy.cjs');
const { profileKey } = require('./chat-players.cjs');

const historyLimit = 100;
const messageLimit = 400;
const sendInterval = 3000;
const suggestionInterval = 5 * 60 * 1000;
const rainInterval = 30 * 60 * 1000;
const rainJoinWindow = 2 * 60 * 1000;
const defaultRainCents = 250;
const rainWagerMinimum = 20001; // Strictly above $200.00 in qualifying wagers.
const rainWindow = 30 * 24 * 60 * 60 * 1000;
const battleWagerMinimum = 12500;
const battleWagerWindow = 7 * 24 * 60 * 60 * 1000;

function legacyWagers(wallet) {
  if (Array.isArray(wallet.referralEvents)) return wallet.referralEvents.map(({ date, cents }) => ({ start: date, date, cents }));
  // Race totals lack individual times, so only count buckets completely inside the window.
  return Object.entries(wallet.raceWeeks || {}).map(([start, { reachedAt, cents }]) => ({ start: Number(start), date: reachedAt, cents }));
}

function trackChatWager(wallet, cents, now) {
  const record = wallet.chatWager ??= { legacy: legacyWagers(wallet), events: [] };
  const cutoff = now - rainWindow;
  record.legacy = record.legacy.filter(entry => entry.start >= cutoff);
  // Keep enough recent wagers to evaluate each rolling window.
  let kept = cents;
  let first = record.events.length;
  while (first > 0 && record.events[first - 1].date >= cutoff &&
      (kept < rainWagerMinimum || record.events[first - 1].date >= now - battleWagerWindow)) {
    first--;
    kept += record.events[first].cents;
  }
  record.events = [...record.events.slice(first), { start: now, date: now, cents }];
}

function chatAccess(wallet, now, battleCashStake, rainCashStake) {
  const cutoff = now - rainWindow;
  const entries = wallet.chatWager ? [...wallet.chatWager.legacy, ...wallet.chatWager.events] : legacyWagers(wallet);
  const since = Math.max(cutoff, wallet.activityResetAt ?? 0);
  const wager = entries.reduce((sum, { start, date, cents }) =>
    start >= since && date <= now && Number.isSafeInteger(cents) && cents > 0 ? sum + cents : sum, 0);
  const battleStake = battleCashStake ?? BigInt(entries.reduce((sum, { start, date, cents }) =>
    start >= Math.max(now - battleWagerWindow, since) && date <= now && Number.isSafeInteger(cents) && cents > 0 ? sum + cents : sum, 0));
  const rainStake = rainCashStake ?? BigInt(wager);
  const battleWagerLeft = battleStake < BigInt(battleWagerMinimum) ? battleWagerMinimum - Number(battleStake) : 0;
  const rainWagerLeft = rainStake < BigInt(rainWagerMinimum) ? rainWagerMinimum - Number(rainStake) : 0;
  return { battleWagerLeft, rainWagerLeft, rainDepositLeft: 0 };
}

const mentionPattern = /(?:^|\s)@(?:"([^"\r\n]+)"|([\p{L}\p{N}_.-]+))/gu;
const usernameKey = name => name.normalize('NFKC').toLowerCase();
const displayName = account => account.privateProfile ? 'Private player' : account.name;
const authorFor = account => ({ author: displayName(account), authorRef: profileKey(account.id) });

function createLiveChat(directory, creditRain, access, debitTip, listAccounts, startedAt = Date.now(), present = messages => messages, showHistoryDate = () => true, payRain, rainSettings = () => ({})) {
  const file = path.join(directory, 'live-chat.json');
  const listeners = new Set();
  let nextRainAt = Math.floor(startedAt / rainInterval) * rainInterval + rainInterval;
  const savedRain = read();
  const savedDrop = savedRain.rainEntries?.dropAt;
  if (Number.isSafeInteger(savedDrop) && savedDrop > 0 && savedDrop <= nextRainAt && savedDrop % rainInterval === 0) {
    nextRainAt = savedDrop;
  }
  let pendingRain = savedRain.pendingRain;

  function read() {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return { messages: [] };
      throw error;
    }
  }

  function save(room) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const pending = file + '.tmp';
    fs.writeFileSync(pending, JSON.stringify(room), { mode: 0o600 });
    fs.renameSync(pending, file);
  }

  function send(res, event, data) {
    if (res.destroyed || res.writableEnded) return;
    if (res.writableLength > 65536) {
      res.destroy();
      return;
    }
    res.write('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n');
  }

  function broadcast(event, data) {
    if (event === 'message') [data] = present([data]);
    for (const { res } of listeners) send(res, event, data);
    return data;
  }

  function activeAccounts() {
    const accounts = new Map();
    for (const { res, authorize } of listeners) {
      const account = !res.destroyed && !res.writableEnded && authorize();
      if (account) accounts.set(account.id, account);
    }
    return accounts;
  }

  function mentionable(accounts) {
    const results = new Map();
    for (const account of accounts.values()) {
      if (account.privateProfile || account.name.includes('"')) continue;
      const key = usernameKey(account.name);
      results.set(key, results.has(key) ? null : account);
    }
    return new Map([...results].filter(([, account]) => account));
  }

  function presence(room = read()) {
    const accounts = activeAccounts();
    return {
      online: accounts.size,
      nextRainAt,
      rainOpensAt: nextRainAt - rainJoinWindow,
      rainCents: (rainSettings().amount ?? defaultRainCents) + (room.tipPool ?? 0),
      entered: entriesFor(room).length,
      names: [...mentionable(accounts).values()].map(account => account.name).sort((a, b) => a.localeCompare(b))
    };
  }

  function entriesFor(room) {
    const entries = room.rainEntries;
    return entries?.dropAt === nextRainAt && entries.opensAt === nextRainAt - rainJoinWindow ? entries.ids : [];
  }

  function entryFor(room, accountId) {
    return entriesFor(room).includes(accountId);
  }

  function setMute(id, muted, actor) {
    const room = read();
    if (Boolean(room.mutes?.[id]) === muted) return { muted };
    if (muted) (room.mutes ??= {})[id] = { actor, date: Date.now() };
    else delete room.mutes[id];
    save(room);
    for (const { res, accountId } of listeners) {
      if (accountId === id) send(res, 'mute', { muted });
    }
    return { muted };
  }

  const muteRejection = { status: 403, message: 'You’ve been muted in chat.', muted: true };
  const muted = id => Boolean(read().mutes?.[id]);
  const mutedAccounts = () => {
    const mutes = read().mutes ?? {};
    return listAccounts().filter(account => mutes[account.id]).map(account => ({
      key: profileKey(account.id),
      name: displayName(account),
      muted: true
    }));
  };
  const messageAuthor = id => read().messages.find(message => message.id === id)?.authorRef;

  function connect(res, authorize, account, moderator) {
    const accountId = account.id;
    const room = read();
    let eligibility = access(accountId, Date.now());
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const listener = { res, authorize, accountId };
    listeners.add(listener);
    const messages = room.messages.filter(message => !message.battle || showHistoryDate(message.timestamp));
    send(res, 'room', { messages: present(messages), moderator, eligibility, muted: Boolean(room.mutes?.[accountId]) });
    broadcast('presence', presence());
    send(res, 'entry', { dropAt: nextRainAt, joined: Boolean(entryFor(room, accountId)) });
    const heartbeat = setInterval(() => {
      if (!authorize()) {
        send(res, 'signed-out', {});
        res.end();
      } else if (!res.destroyed) {
        try {
          const current = access(accountId, Date.now());
          if (JSON.stringify(current) !== JSON.stringify(eligibility)) {
            eligibility = current;
            send(res, 'eligibility', current);
          } else res.write(': heartbeat\n\n');
        } catch { res.end(); }
      }
    }, 15000).unref();
    res.on('close', () => {
      clearInterval(heartbeat);
      listeners.delete(listener);
      broadcast('presence', presence());
    });
  }

  function post(account, content, now = Date.now()) {
    const text = content?.trim();
    if (!text || text.length > messageLimit) return { status: 400, message: 'Enter a message up to 400 characters.' };
    const room = read();
    if (room.mutes?.[account.id]) return muteRejection;
    const previous = room.recentPosts?.[account.id];
    const wait = (previous?.date ?? -Infinity) + sendInterval - now;
    if (wait > 0) return { status: 429, retryAfterMs: wait, message: 'Wait 3 seconds between messages.' };
    const normalized = usernameKey(text).replace(/\s+/gu, ' ');
    const repeats = previous?.normalized === normalized ? previous.repeats + 1 : 1;
    if (repeats >= 3) return { status: 429, message: 'Send something different before repeating that message again.' };
    const targets = mentionable(activeAccounts());
    const handles = [...new Set([...text.matchAll(mentionPattern)].map(match => usernameKey(match[1] ?? match[2])))];
    const mentions = handles.map(handle => targets.get(handle)).filter(Boolean);
    const message = { id: randomUUID(), ...authorFor(account), text, timestamp: now,
      ...(mentions.length && { mentions: mentions.map(member => member.name) }) };
    room.messages = [...room.messages.slice(1 - historyLimit), message];
    (room.recentPosts ??= {})[account.id] = { date: now, normalized, repeats };
    save(room);
    const published = broadcast('message', message);
    for (const { res, accountId } of listeners) {
      if (accountId !== account.id && mentions.some(member => member.id === accountId)) {
        send(res, 'mention', { id: message.id, author: message.author });
      }
    }
    return { message: published, retryAfterMs: sendInterval };
  }

  function remove(id) {
    const room = read();
    if (!room.messages.some(message => message.id === id && !message.rain && !message.rainTip)) return;
    if (room.suggestions?.[id]) delete room.suggestions[id];
    const messages = room.messages.filter(message => message.id !== id);
    save({ ...room, messages });
    broadcast('removed', { id });
  }

  function suggest(account, config, commission, now = Date.now()) {
    const eligibility = access(account.id, now);
    if (eligibility.battleWagerLeft) {
      return { status: 403, message: 'Wager at least $125 in the past 7 days to suggest a battle.', eligibility };
    }
    const room = read();
    if (room.mutes?.[account.id]) return muteRejection;
    const wait = (room.suggestedAt?.[account.id] ?? -Infinity) + suggestionInterval - now;
    if (wait > 0) return { status: 429, message: 'You can suggest one battle every 5 minutes. Try again in ' + Math.ceil(wait / 1000) + 's.' };
    const id = randomUUID();
    const suggestion = { id, caller: displayName(account), commission, ...config };
    const previews = new Map();
    for (const pack of config.lineup) {
      const prior = previews.get(pack.id);
      if (prior) prior.count++;
      else if (previews.size < 4) previews.set(pack.id, { ...pack, count: 1 });
    }
    const message = { id, timestamp: now, battle: {
      caller: suggestion.caller, callerRef: profileKey(account.id), commission, mode: config.settings.mode, format: config.settings.format,
      rounds: config.settings.ids.length, stake: config.stake, borrow: config.borrow, pay: config.pay,
      packs: [...previews.values()], win: config.win
    } };
    (room.suggestedAt ??= {})[account.id] = now;
    (room.suggestions ??= {})[id] = { createdAt: now, callerId: account.id, suggestion, runs: {} };
    room.messages = [...room.messages.slice(1 - historyLimit), message];
    save(room);
    broadcast('message', message);
    return { suggestion };
  }

  function review(id) {
    const room = read();
    const offer = room.suggestions?.[id];
    if (!offer || !showHistoryDate(offer.createdAt ?? room.messages.find(message => message.id === id)?.timestamp)) return undefined;
    return present([{ battle: { ...offer.suggestion, callerRef: profileKey(offer.callerId) } }])[0].battle;
  }

  function accept(id, account, openRoom) {
    const room = read();
    const offer = room.suggestions?.[id];
    if (!offer) return { status: 404, message: 'This battle suggestion is no longer available.' };
    if (offer.callerId === account.id) return { status: 409, message: 'Open your original battle to play your own setup.' };
    if (offer.runs[account.id]) return { id: offer.runs[account.id] };
    const opened = openRoom(offer.suggestion, offer.callerId);
    if (opened.error) return { status: 409, message: opened.error };
    offer.runs[account.id] = opened.id;
    save(room);
    return { id: opened.id };
  }

  function join(account, requestedDrop, now = Date.now()) {
    tick(now);
    if (Number(requestedDrop) !== nextRainAt || now >= nextRainAt) {
      return { status: 409, message: 'Rain is settling. Join the next drop when it opens.' };
    }
    if (now < nextRainAt - rainJoinWindow) {
      return { status: 409, message: 'Rain entry opens shortly before the drop.' };
    }
    if (!activeAccounts().has(account.id)) return { status: 403, message: 'Open chat before joining Rain.' };
    const eligibility = access(account.id, now);
    if (eligibility.rainWagerLeft) {
      return { status: 403, message: 'Complete the Rain requirements to join.', eligibility };
    }
    const room = read();
    if (!entryFor(room, account.id)) {
      if (room.rainEntries?.dropAt !== nextRainAt || room.rainEntries.opensAt !== nextRainAt - rainJoinWindow) {
        room.rainEntries = { dropAt: nextRainAt, opensAt: nextRainAt - rainJoinWindow, ids: [] };
      }
      room.rainEntries.ids.push(account.id);
      save(room);
      broadcast('presence', presence(room));
    }
    const entry = { dropAt: nextRainAt, joined: true };
    for (const { res, accountId } of listeners) {
      if (accountId === account.id) send(res, 'entry', entry);
    }
    return { entry };
  }

  function eligibleAccounts(room, pool, now) {
    const ids = entriesFor(room);
    if (!ids.length) return [];
    const accounts = new Map(listAccounts().map(account => [account.id, account]));
    const eligible = [];
    for (const id of ids) {
      const account = accounts.get(id);
      if (!account) continue;
      const { rainWagerLeft } = access(account.id, now);
      if (!rainWagerLeft) {
        eligible.push({ id, ...authorFor(account) });
      }
    }
    for (let index = eligible.length - 1; index > 0; index--) {
      const other = randomInt(index + 1);
      [eligible[index], eligible[other]] = [eligible[other], eligible[index]];
    }
    return eligible.slice(0, pool);
  }

  function finishTip(room) {
    const tip = room.pendingTip;
    if (!tip) return {};
    const paid = debitTip(tip);
    if (paid.error && !paid.status) return { status: 409, message: paid.error, pending: true };
    delete room.pendingTip;
    if (paid.error) {
      save(room);
      return { status: paid.status, message: paid.error };
    }

    room.tipPool = (room.tipPool ?? 0) + tip.cents;
    (room.tipReceipts ??= {})[tip.id] = { account: tip.account, cents: tip.cents };
    const message = { id: tip.id, timestamp: tip.timestamp, rainTip: { author: tip.author, authorRef: tip.authorRef, cents: tip.cents } };
    room.messages = [...room.messages.slice(1 - historyLimit), message];
    (room.recentPosts ??= {})[tip.account] = { ...room.recentPosts[tip.account], date: tip.timestamp };
    save(room);
    broadcast('message', message);
    broadcast('presence', presence(room));
    return { tipped: tip.cents, retryAfterMs: sendInterval };
  }

  function tip(account, command, id, now = Date.now()) {
    const cents = parseTipAmount(command.replace(/^\/tiprain\s*/i, '').replace(/^\$/, ''));
    if (!Number.isSafeInteger(cents) || cents < 1) return { status: 400, message: 'Enter a valid Rain tip.' };
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id || '')) return { status: 400, message: 'Submit this tip from the chat panel.' };
    const room = read();
    if (room.mutes?.[account.id]) return muteRejection;
    const pending = finishTip(room);
    if (pending.pending) return pending;
    const prior = room.tipReceipts?.[id];
    if (prior) return prior.account === account.id && prior.cents === cents ? { tipped: cents }
      : { status: 409, message: 'This tip request was already used.' };
    const settings = rainSettings();
    const minimum = settings.tipMinimum ?? minTip;
    if (cents < minimum) return { status: 400, message: 'The minimum Rain tip is ' + dollars(minimum) + '.' };
    const wait = (room.recentPosts?.[account.id]?.date ?? -Infinity) + sendInterval - now;
    if (wait > 0) return { status: 429, retryAfterMs: wait, message: 'Wait 3 seconds between messages.' };
    tick(now);
    const updated = read();
    if (!Number.isSafeInteger((updated.tipPool ?? 0) + cents + (settings.amount ?? defaultRainCents))) return { status: 409, message: 'The Rain pool is at its limit.' };
    updated.pendingTip = { id, account: account.id, ...authorFor(account), cents, timestamp: now };
    save(updated);
    return finishTip(updated);
  }

  function tipPlayer(account, content, id, transfer, now = Date.now(), hideTip = false) {
    const match = /^\/tip\s+@?(?:"([^"]+)"|(.+?))\s+\$?(\d+(?:\.\d{1,2})?)$/i.exec(content);
    const cents = match && parseTipAmount(match[3]);
    if (!Number.isSafeInteger(cents) || cents < minTip || !/^[a-f0-9-]{36}$/.test(id || '')) {
      return { status: 400, message: 'Use /tip @username 1.00. The minimum tip is $1.' };
    }
    const username = match[1] ?? match[2];
    const room = read();
    if (room.mutes?.[account.id]) return muteRejection;
    const previous = room.playerTipReceipts?.[id];
    if (previous) return previous.account === account.id && previous.cents === cents && previous.username === usernameKey(username) && Boolean(previous.hideTip) === hideTip
      ? { tipped: cents, recipient: previous.recipient } : { status: 409, message: 'This tip request was already used.' };
    const wait = (room.recentPosts?.[account.id]?.date ?? -Infinity) + sendInterval - now;
    if (wait > 0) return { status: 429, retryAfterMs: wait, message: 'Wait 3 seconds between messages.' };
    const paid = transfer(username, cents, id);
    if (paid.error) return { status: paid.status || 409, message: paid.error };
    const recipient = displayName(paid.recipient);
    const message = { id, timestamp: now, playerTip: {
      ...authorFor(account), recipient, recipientRef: profileKey(paid.recipient.id), cents
    } };
    if (!hideTip) room.messages = [...room.messages.slice(1 - historyLimit), message];
    (room.recentPosts ??= {})[account.id] = { ...room.recentPosts[account.id], date: now };
    (room.playerTipReceipts ??= {})[id] = { account: account.id, cents, username: usernameKey(username), recipient, hideTip };
    save(room);
    if (!hideTip) broadcast('message', message);
    for (const { res, accountId } of listeners) {
      if (accountId === paid.recipient.id) send(res, 'tip-reward', { cents, author: message.playerTip.author });
    }
    return { tipped: cents, recipient, retryAfterMs: sendInterval };
  }

  function finishRain() {
    if (!pendingRain) return;
    const { timestamp, recipients } = pendingRain;
    if (payRain) {
      if (payRain(timestamp, recipients).error) return;
    } else {
      for (const { id, cents, tips = 0 } of recipients) {
        if (creditRain(id, cents, timestamp, tips).error) return;
      }
    }
    const room = read();
    const message = {
      id: 'rain-' + timestamp, timestamp,
      rain: { cents: recipients.reduce((sum, item) => sum + item.cents, 0), count: recipients.length,
        tipped: recipients.reduce((sum, item) => sum + (item.tips ?? 0), 0),
        shares: recipients.slice(0, 5).map(({ author, authorRef, cents }) => ({ author, authorRef, cents })) }
    };
    delete room.pendingRain;
    room.messages = [...room.messages.slice(1 - historyLimit), message];
    save(room);
    pendingRain = undefined;
    broadcast('message', message);
    const paid = new Map(recipients.map(({ id, cents }) => [id, cents]));
    for (const { res, accountId } of listeners) {
      if (paid.has(accountId)) send(res, 'reward', { id: message.id, cents: paid.get(accountId) });
    }
  }

  function tick(now = Date.now()) {
    finishRain();
    if (now < nextRainAt || pendingRain) return;
    const room = read();
    if (finishTip(room).pending) return;
    const timestamp = nextRainAt;
    const tips = room.tipPool ?? 0;
    const rainCents = rainSettings().amount ?? defaultRainCents;
    const eligible = eligibleAccounts(room, rainCents + tips, timestamp);
    if (eligible.length) {
      const count = eligible.length;
      const baseExtra = rainCents % count;
      const recipients = eligible.map((account, index) => {
        const base = Math.floor(rainCents / count) + Number(index < baseExtra);
        const tipCents = Math.floor(tips / count) + Number((index + count - baseExtra) % count < tips % count);
        return { ...account, cents: base + tipCents, tips: tipCents };
      });
      room.pendingRain = { timestamp, recipients };
      room.tipPool = 0;
    }
    if (room.rainEntries) delete room.rainEntries;
    save(room);
    pendingRain = room.pendingRain;
    nextRainAt = Math.floor(now / rainInterval) * rainInterval + rainInterval;
    broadcast('presence', presence(room));
    finishRain();
  }

  return { refreshRain: () => broadcast('presence', presence()), connect, post, join, tip, tipPlayer, remove, tick, suggest, review, accept, setMute, muted, mutedAccounts, messageAuthor };
}

module.exports = { createLiveChat, chatAccess, trackChatWager, battleWagerWindow, rainWagerWindow: rainWindow };
