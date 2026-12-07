'use strict';

const { createHash, createHmac, randomBytes, randomUUID } = require('node:crypto');
const games = new Set(['limbo', 'blackjack', 'mines', 'keno', 'towers', 'coinflip', 'upgrader', 'packs', 'rewards']);
const tickets = new Map();
const precision = 2 ** 48;
const seedPattern = /^[A-Za-z0-9_.:-]{1,100}$/;
const algorithm = 'HMAC-SHA256 v1';

function commitment(game) {
  const serverSeed = randomBytes(32).toString('hex');
  return { id: randomUUID(), game, serverSeed, commitment: createHash('sha256').update(serverSeed, 'hex').digest('hex') };
}

function prepare(game, owner) {
  if (!games.has(game)) return null;
  const ticket = commitment(game);
  tickets.set(ticket.id, { ticket, owner, expires: Date.now() + 30 * 60_000 });
  if (tickets.size > 1024) tickets.delete(tickets.keys().next().value);
  return { id: ticket.id, game, commitment: ticket.commitment, algorithm };
}

class FairnessError extends Error {}

function open(ticket, clientSeed, precommitted) {
  const draws = [];
  const key = Buffer.from(ticket.serverSeed, 'hex');
  const digest = retry => createHmac('sha256', key)
    .update(JSON.stringify([ticket.game, ticket.id, clientSeed, draws.length, retry])).digest();
  return {
    integer(range) {
      if (!Number.isSafeInteger(range) || range < 1 || range > precision) throw new RangeError('Invalid fairness draw range.');
      const ceiling = precision - precision % range;
      let candidate;
      let retry = 0;
      do { candidate = digest(retry++).readUIntBE(0, 6); } while (candidate >= ceiling);
      const value = candidate % range;
      draws.push({ range, value });
      return value;
    },
    unit() {
      const hex = digest(0).subarray(0, 8).toString('hex');
      draws.push({ hex });
      return Number(BigInt('0x' + hex) + 1n) / 2 ** 64;
    },
    proof() { return { ...ticket, clientSeed, precommitted, algorithm, draws }; }
  };
}

function requestedSeed(req) {
  const seed = req.headers['x-td-client-seed'];
  if (seed !== undefined && !seedPattern.test(seed)) throw new FairnessError('Use a client seed from 1 to 100 letters, numbers, or ._:- characters.');
  return seed;
}

function forRequest(req, game, owner) {
  const id = req.headers['x-td-fair-commitment'];
  const clientSeed = requestedSeed(req);
  if (!id) return open(commitment(game), clientSeed || randomUUID(), false);
  const entry = tickets.get(id);
  if (!entry || entry.expires < Date.now() || entry.ticket.game !== game || owner !== entry.owner || !clientSeed) {
    throw new FairnessError('The fairness commitment has expired or does not match this action. Prepare a new one before retrying.');
  }
  tickets.delete(id);
  return open(entry.ticket, clientSeed, true);
}

function publicProof(proof, settled) {
  if (!proof) return undefined;
  if (settled) return proof;
  const { serverSeed, draws, ...pending } = proof;
  return pending;
}

module.exports = { prepare, commitment, open, requestedSeed, forRequest, publicProof, FairnessError };
