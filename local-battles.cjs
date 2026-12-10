'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validate, makeBattle, seatCount, speeds, formats } = require('./battle-engine.cjs');
const fairness = require('./fairness.cjs');
const { parseBorrow, cashTerms } = require('./borrow.cjs');
const freeBattleHasHostSeat = room => Boolean(room.freeBattle?.hostSeat);

module.exports = function localBattles(catalog, previousPrices, file = path.join(__dirname, 'local-battles.json')) {
  const hasSavedRooms = fs.existsSync(file);
  const saved = hasSavedRooms ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  const legacyTime = saved.reduce((earliest, room) => Math.min(earliest, room.createdAt ?? earliest),
    hasSavedRooms ? Math.min(Date.now(), fs.statSync(file).mtimeMs) : Date.now());
  let rooms = saved.map((room, index) => {
    const createdAt = room.createdAt ?? Math.floor(legacyTime) - index - 1;
    const config = room.config.mode === 'Crazy' ? { ...room.config, mode: 'Jackpot', inverted: true } : room.config;
    return { ...room, config, createdAt };
  });
  let newestCreatedAt = rooms.reduce((newest, room) => Math.max(newest, room.createdAt), 0);
  const packs = new Map(catalog.filter(pack => pack.weight > 0 && Number.isSafeInteger(pack.cents))
    .map(pack => [pack.id, pack]));
  const find = id => rooms.find(room => room.id === id);
  const packPrice = (room, id) => room.packPrices?.[id]
    ?? (room.result ? previousPrices.get(id) : undefined)
    ?? packs.get(id).cents;
  function save(room) {
    const index = rooms.findIndex(item => item.id === room.id);
    const next = index < 0 ? [room, ...rooms] : rooms.with(index, room);
    let ordinary = 0;
    const retained = next.filter(item => item.sponsorship || (!item.result && !item.cancelled && (item.freeBattle || item.cashEntryReserved || item.seats?.length)) || ++ordinary <= 50);
    fs.writeFileSync(file + '.tmp', JSON.stringify(retained));
    fs.renameSync(file + '.tmp',file);
    rooms = retained;
    return room;
  }
  function prepareRoom(config, lineup, ownerId, agreement, id = randomUUID(), borrow = 0) {
    newestCreatedAt = Math.max(Date.now(), newestCreatedAt + 1);
    return { id, config, lineup, result: null, createdAt: newestCreatedAt, ownerId, agreement, borrow,
      fairnessTicket: fairness.commitment('battle') };
  }
  function quote(config, borrow = 0) {
    const settings = validate(config, packs);
    const lineup = settings.ids.map(id => {
      const { name, cents, cover } = packs.get(id);
      return { id, name, cents, cover };
    });
    const stake = lineup.reduce((total, item) => total + item.cents, 0);
    return { settings, lineup, stake, borrow, pay: cashTerms(stake, 0, borrow).stake };
  }
  function matchesQuote(current, saved) {
    return current.stake === saved.stake && current.lineup.every((item, index) => item.cents === saved.lineup[index]?.cents);
  }
  function accept(suggestion, callerId, ownerId, id, cashPlay = false, saveCashRoom = save) {
    const existing = find(id);
    if (existing) return existing;
    const current = quote(suggestion.settings);
    if (!matchesQuote(current, suggestion)) return { error: 'Pack prices changed. Ask for a new suggestion.' };
    const { caller, commission, stake, lineup } = suggestion;
    const room = prepareRoom(current.settings, lineup.map(item => item.name), ownerId, { callerId, caller, commission, stake, lineup }, id,
      suggestion.borrow ?? 0);
    return cashPlay ? saveCashRoom({ ...room, cashPlay: true, packPrices: Object.fromEntries(lineup.map(pack => [pack.id, pack.cents])) }) : save(room);
  }
  function draft(body, requestedMode) {
    const params = new URLSearchParams(body);
    const ids = [...params].filter(([key]) => /^boxs\[\d+\]$/.test(key))
      .sort(([a],[b]) => Number(a.slice(5,-1)) - Number(b.slice(5,-1))).map(([,id]) => Number(id));
    const num = Number(params.get('num'));
    const format = params.get('person_team') === '1' ?
      ({0:'2v2',1:'3v3',2:'2v2v2'})[params.get('team_size')] : 'Solo ' + num;
    const wireMode = params.get('mode');
    const mode = wireMode === '3' ? 'Jackpot' : wireMode === '1' ? 'Share' : wireMode === '2' ? 'Sprint' : wireMode === '0'
      ? (requestedMode === 'Terminal' ? 'Terminal' : 'Normal') : undefined;
    const config = validate({
      ids, format, mode, speed:speeds[Number(params.get('fast'))],
      inverted:params.get('type') === '1' || (mode === 'Jackpot' && requestedMode === 'Crazy'),
      lastChance:mode === 'Terminal' || params.get('finally') === '1'
    }, packs);
    if (seatCount(format) !== num) throw Error('Seat count does not match the selected format.');
    return quote(config, parseBorrow(params.get('borrow')));
  }
  function create(setup, ownerId, audience, demoOnly = false, cashPlay = false) {
    return save({ ...fromSetup(setup, ownerId, audience), ...(demoOnly && { demoOnly: true }), ...(cashPlay && { cashPlay: true }) });
  }
  function fromSetup(setup, ownerId, audience = 'public', id, sponsorship) {
    const room = prepareRoom(setup.settings, setup.lineup.map(item => item.name), ownerId, undefined, id, setup.borrow);
    return { ...room, audience, sponsorship,
      ...(sponsorship && { packPrices: Object.fromEntries(setup.lineup.map(pack => [pack.id, pack.cents])) }) };
  }
  function start(room, settle, clientSeed, playerId, divisorForSeat) {
    if (room.result) return room;
    if (room.cancelled) return { status: 409, error: 'This battle was canceled.' };
    const seats = room.seats ?? [];
    if (room.freeBattle && seats.length + Number(freeBattleHasHostSeat(room)) !== seatCount(room.config.format)) {
      return { status: 409, error: 'Fill every player seat before starting this free battle.' };
    }
    const bots = room.freeBattle ? [] : Array.from({ length: seatCount(room.config.format) - 1 }, (_, index) => index + 1)
      .filter(seat => !seats.some(player => player.seat === seat));
    const packPrices = Object.fromEntries(room.config.ids.map(id => [id, packPrice(room, id)]));
    const roll = () => {
      const rng = fairness.open(room.fairnessTicket ?? fairness.commitment('battle'), clientSeed || room.id, Boolean(room.fairnessTicket));
      const occupants = [];
      if (freeBattleHasHostSeat(room)) occupants[0] = { name: room.ownerName ?? room.freeBattle.hostName };
      else if (!room.freeBattle && room.ownerName) occupants[0] = { name: room.ownerName };
      for (const player of seats) occupants[player.seat] = player;
      const result = makeBattle(room.config, packs, occupants, rng.integer, divisorForSeat || (() => 1));
      result.fairness = rng.proof();
      return { result, packPrices };
    };
    const settled = settle ? settle(entryCost(room), roll) : roll();
    if (settled.error) return settled;
    return save({ ...room, bots, playerId, settledAt: settled.settledAt ?? Date.now(), packPrices: settled.packPrices, result: settled.result, funding: settled.funding,
      commissionPaid: settled.commissionPaid, borrowing: settled.borrowing, releaseAt: settled.releaseAt });
  }
  function callBot(room, seat, settle, clientSeed, divisorForSeat) {
    const bots = room.bots ?? [];
    if (room.result || bots.includes(seat)) return room;
    if (room.seats?.some(player => player.seat === seat)) return { status: 409, error: 'That seat has a player.' };
    const filled = { ...room, bots: [...bots, seat].sort((a, b) => a - b) };
    return filled.bots.length + (room.seats?.length ?? 0) === seatCount(room.config.format) - 1 ? start(filled, settle, clientSeed, undefined, divisorForSeat) : save(filled);
  }
  function recreate(room, ownerId, demoOnly = false, cashPlay = false) {
    return save({ ...prepareRoom(room.config, room.lineup, ownerId, undefined, undefined, ownerId && !demoOnly ? room.borrow ?? 0 : 0),
      audience: room.audience ?? 'public', ...(demoOnly && { demoOnly: true }), ...(cashPlay && { cashPlay: true }) });
  }
  function view(room) {
    const art = Object.fromEntries([...new Set(room.config.ids)].map(id => {
      const pack = packs.get(id);
      const reel = pack.drops.slice().sort((a, b) => b.weight - a.weight).slice(0, 12)
        .map(({ name, image, cents, weight }) => ({ name, image, cents, weight, chance: weight / pack.weight }));
      return [id, { name:pack.name, cover:pack.cover, cents:packPrice(room, id), reel }];
    }));
    const { ownerId, playerId, seats, fairnessTicket, agreement, commissionPaid, freeBattleSignature, cashCreateSignature, cashEntryReserved, ownerName, ...details } = room;
    return { ...details, art, seatGroups: formats[room.config.format],
      ...(agreement && { agreement: { caller: agreement.caller, commission: agreement.commission, stake: agreement.stake } }),
      fairness: room.result?.fairness ?? fairness.publicProof(fairnessTicket, false) };
  }
  const entryCost = room => room.config.ids.reduce((total, id) => total + packPrice(room, id), 0);
  function maximumPool(room) {
    const maxPool = room.config.ids.reduce((total, id) => total + packs.get(id).drops
      .reduce((highest, drop) => drop.weight > 0 ? Math.max(highest, drop.cents) : highest, 0), 0);
    return maxPool * seatCount(room.config.format);
  }
  function maximumPayout(room) {
    const winners = room.config.mode === 'Share' ? seatCount(room.config.format) : formats[room.config.format][0];
    return Math.ceil(maximumPool(room) / winners);
  }
  return {create,draft,fromSetup,save,find,start,callBot,recreate,view,entryCost,maximumPayout,maximumPool,freeBattleHasHostSeat,quote,matchesQuote,accept,list:()=>rooms};
};
