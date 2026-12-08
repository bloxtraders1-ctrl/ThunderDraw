'use strict';
const { requireWager } = require('./wager-policy.cjs');

const { audit } = require('./account-controls.cjs');
const weekLength = 7 * 24 * 60 * 60 * 1000;
const monday = 4 * 24 * 60 * 60 * 1000;
const previousPrizes = [15000, 8750, 6250, 5000, 3750, 3250, 2750, 2250, 1750, 1250];
const top20Prizes = [12000, 7500, 5000, 4000, 3000, 2500, 2000, 1800, 1600, 1400, 1300, 1200, 1100, 1100, 1000, 900, 800, 700, 600, 500];
const prizes = [350,240,170,125,100,75,65,55,50,45,40,35,30,25,20,20,15,15,15,10].map(dollars => dollars * 100);
const weekly3000 = prizes.map(prize => prize * 2);
const weekly2500 = [600,400,280,210,170,130,110,95,85,75,65,55,50,40,35,30,25,20,15,10]
  .map(dollars => dollars * 100);
const monthly20000 = [5000,3000,2200,1600,1200,1000,850,750,650,550,500,450,400,350,300,300,250,250,200,200]
  .map(dollars => dollars * 100);
const monthly10000 = monthly20000.map(prize => prize / 2);

function racePrizes(start, { formatWeek, bonusWeek = formatWeek, raisedWeek = Infinity, revisedPeriod = Infinity, monthlyRestoredPeriod = Infinity, monthly = false }, record) {
  if (record?.prizes) return record.prizes;
  if (monthly) return start >= revisedPeriod && start < monthlyRestoredPeriod ? monthly10000 : monthly20000;
  if (start >= revisedPeriod) return weekly2500;
  if (start >= raisedWeek) return weekly3000;
  if (start >= bonusWeek) return prizes;
  return start >= formatWeek ? top20Prizes : previousPrizes;
}
const prizePool = prizes.reduce((sum, prize) => sum + prize, 0);
const weekStart = (now, anchor = monday) => Math.floor((now - anchor) / weekLength) * weekLength + anchor;
const raceEnd = (start, epoch) => start < epoch ? Math.min(start + weekLength, epoch) : start + weekLength;
const payoutWeek = (week, epoch) => Number.isSafeInteger(week) && week === weekStart(week, week < epoch ? monday : epoch);

function monthStart(now, epoch) {
  const date = new Date(now);
  return Math.max(epoch, Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function monthEnd(start) {
  const date = new Date(start);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function raceWindow(now, epoch, monthly) {
  return monthly ? monthStart(now, epoch) : weekStart(now, epoch);
}

function raceClosing(start, epoch, monthly) {
  return monthly ? monthEnd(start) : raceEnd(start, epoch);
}

function trackRaceStake(wallet, cents, now, epoch, monthlyEpoch = Infinity) {
  if (cents <= 0) return;
  const weeks = wallet.raceWeeks ??= {};
  const key = weekStart(now, epoch);
  weeks[key] = { cents: (weeks[key]?.cents || 0) + cents, reachedAt: now };
  if (now >= monthlyEpoch) {
    const months = wallet.raceMonths ??= {};
    const month = monthStart(now, monthlyEpoch);
    months[month] = { cents: (months[month]?.cents || 0) + cents, reachedAt: now };
  }
}

function standings(entries, week, schedule = prizes, monthly = false) {
  return entries.filter(entry => entry.raceEligible !== false).map(({ id, name, wallet }) => ({ id, name, ...(monthly ? wallet.raceMonths : wallet.raceWeeks)?.[week] }))
    .filter(entry => entry.cents > 0)
    .sort((a, b) => b.cents - a.cents || a.reachedAt - b.reachedAt || a.id.localeCompare(b.id))
    .map((entry, index) => ({ ...entry, prize: schedule[index] || 0 }));
}

function knownWeeks(entries, journal, now, epoch, monthly = false) {
  const active = raceWindow(now, epoch, monthly);
  const keys = new Set([active, ...Object.keys(journal).map(Number)]);
  if (active > epoch) keys.add(raceWindow(active - 1, epoch, monthly));
  for (const { wallet } of entries) {
    for (const key of Object.keys((monthly ? wallet.raceMonths : wallet.raceWeeks) || {})) keys.add(Number(key));
  }
  return [...keys].filter(key => key <= active && validRaceStart(key, epoch, monthly)).sort((a, b) => b - a);
}

function validRaceStart(start, epoch, monthly) {
  if (!monthly) return payoutWeek(start, epoch);
  return Number.isSafeInteger(start) && start >= epoch && start === monthStart(start, epoch);
}

function prizeDecision(entry, wallet, record, week, monthly = false) {
  if (record?.paidAt || (monthly ? wallet.monthlyRaceAwards : wallet.raceAwards)?.[week]) return 'paid';
  return record?.disqualified?.[entry.id] ? 'disqualified' : 'pending';
}

function decideRacePrize(context) {
  const { week, member, operation, epoch, monthly = false, now, actor, loadEntries, readJournal, saveJournal, updateWallet } = context;
  if (!validRaceStart(week, epoch, monthly) || now < raceClosing(week, epoch, monthly)) {
    return { status: 400, error: 'Choose a completed race to review a prize.' };
  }
  const journal = readJournal();
  const entries = loadEntries();
  let record = journal[week];
  const schedule = racePrizes(week, context, record);
  const winners = record?.winners ?? standings(entries, week, schedule, monthly).slice(0, schedule.length);
  const winner = winners.find(entry => entry.id === member);
  const account = entries.find(entry => entry.id === member);
  if (!winner?.prize || !account) return { status: 404, error: 'That player did not place in a prize position for this race.' };

  const target = operation === 'pay-race-prize' ? 'paid' : 'disqualified';
  const status = prizeDecision(winner, account.wallet, record, week, monthly);
  if (status === target) return { replayed: true };
  if (operation === 'pay-race-prize' && account.raceEligible === false) {
    return { status: 403, error: 'Admin and streamer accounts are ineligible for race prizes.' };
  }
  if (status !== 'pending') return { status: 409, error: 'That prize has already been decided.' };

  if (!record) {
    record = journal[week] = { winners, prizes: schedule };
    saveJournal(journal);
  }
  if (target === 'disqualified') {
    (record.disqualified ??= {})[member] = { date: now, actor };
    saveJournal(journal);
    return {};
  }
  return updateWallet(member, wallet => {
    const awardKey = monthly ? 'monthlyRaceAwards' : 'raceAwards';
    const awards = wallet[awardKey] ??= {};
    if (Object.hasOwn(awards, week)) return { replayed: true };
    const balance = wallet.balanceCents + winner.prize;
    if (!Number.isSafeInteger(balance)) return { status: 409, error: 'The prize would put the player’s balance out of range.' };
    awards[week] = { cents: winner.prize, date: now };
    wallet.balanceCents = balance;
    requireWager(wallet, 'reward', winner.prize);
    audit(wallet, { action: monthly ? 'Monthly race prize' : 'Weekly race prize', actor, date: now, cents: winner.prize,
      ...(monthly ? { raceMonth: week } : { raceWeek: week }) });
    return {};
  });
}

module.exports = { prizes, racePrizes, prizePool, weekLength, weekStart, raceEnd, raceWindow, raceClosing, trackRaceStake, standings, knownWeeks, prizeDecision, decideRacePrize };
