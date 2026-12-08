'use strict';

const { validDestination, transactionReference, tronHexAddress } = require('./crypto-details.cjs');

const rails = Object.freeze({
  SOL: { network: 'Solana', decimals: 9, setting: 'THUNDERDRAW_SOL_RPC_URL' },
  USDT: { network: 'TRON (TRC20)', decimals: 6, setting: 'THUNDERDRAW_TRON_API_KEY' },
  USDC: { network: 'Ethereum (ERC20)', decimals: 6, setting: 'THUNDERDRAW_ETH_RPC_URL' },
  LTC: { network: 'Litecoin', decimals: 8, setting: 'THUNDERDRAW_LTC_RPC_URL' },
});
const contracts = {
  USDC: 'a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
  USDT: 'a614f803b6fd780986a42c78ec9c7f77e6ded13c',
};
const transferTopic = 'ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const solanaMainnet = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const stripHex = value => typeof value === 'string' ? value.replace(/^0x/i, '').toLowerCase() : '';
const integer = value => Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
const quantity = value => typeof value === 'string' && /^0x[\da-f]+$/i.test(value) ? BigInt(value) : null;

class CashVerificationError extends Error {}

function requireMatch(condition, message) {
  if (!condition) throw new CashVerificationError(message);
}

function normalizeAddress(asset, address) {
  requireMatch(typeof address === 'string' && validDestination(rails[asset].network, address), 'Invalid crypto address.');
  if (asset === 'USDT') return tronHexAddress(address);
  if (asset === 'USDC') return stripHex(address);
  if (asset === 'LTC' && /^ltc1/i.test(address)) return address.toLowerCase();
  return address;
}

function normalizedQuote(quote) {
  requireMatch(quote && typeof quote === 'object', 'A transfer quote is required.');
  const { asset, address, source, atomicAmount, from, until } = quote;
  requireMatch(Object.hasOwn(rails, asset), 'Unsupported crypto asset.');
  requireMatch(typeof atomicAmount === 'string' && /^[1-9][0-9]{0,23}$/.test(atomicAmount), 'Invalid atomic amount.');
  requireMatch(Number.isSafeInteger(from) && Number.isSafeInteger(until) && from > 0 && from < until, 'Invalid transfer time window.');
  return { asset, address: normalizeAddress(asset, address), source: source ? normalizeAddress(asset, source) : '',
    amount: BigInt(atomicAmount), from, until };
}

async function jsonRequest(url, body, headers, request) {
  try {
    const res = await request(url, {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...headers },
      redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('HTTP failure');
    return await res.json();
  } catch {
    throw new CashVerificationError('The chain service could not be reached. Try verification again.');
  }
}

function rpcClient(asset, env, request) {
  const endpoint = URL.parse(env[rails[asset].setting] || '');
  requireMatch(endpoint?.protocol === 'https:' && !endpoint.username && !endpoint.password && !endpoint.hash,
    'Configure the HTTPS chain endpoint on the server.');
  const headers = asset === 'LTC' && env.THUNDERDRAW_LTC_RPC_AUTH
    ? { Authorization: 'Basic ' + Buffer.from(env.THUNDERDRAW_LTC_RPC_AUTH).toString('base64') } : {};
  let id = 0;
  return async (method, params = []) => {
    const requestId = ++id;
    const body = await jsonRequest(endpoint.href, { jsonrpc: asset === 'LTC' ? '1.0' : '2.0', id: requestId, method, params }, headers, request);
    requireMatch(body?.id === requestId && !body.error && Object.hasOwn(body, 'result'),
      'The chain service could not verify this transaction.');
    return body.result;
  };
}

function eventTransfers(asset, logs, destination, source) {
  const topicAddress = value => {
    const raw = stripHex(value);
    return /^0{24}[\da-f]{40}$/.test(raw) ? raw.slice(24) : '';
  };
  return (Array.isArray(logs) ? logs : []).filter(log =>
    log && !log.removed && stripHex(log.address) === contracts[asset] && Array.isArray(log.topics) &&
    log.topics.length === 3 && stripHex(log.topics[0]) === transferTopic &&
    topicAddress(log.topics[2]) === destination && (!source || topicAddress(log.topics[1]) === source)
  ).map(log => {
    const data = stripHex(log.data);
    return /^[\da-f]{64}$/.test(data) ? BigInt('0x' + data) : null;
  });
}

async function ethereum(rpc, ref, quote) {
  const [chain, receipt, finalized] = await Promise.all([
    rpc('eth_chainId'), rpc('eth_getTransactionReceipt', [ref]), rpc('eth_getBlockByNumber', ['finalized', false]),
  ]);
  requireMatch(quantity(chain) === 1n, 'The Ethereum endpoint is not on mainnet.');
  const number = quantity(receipt?.blockNumber);
  const finalNumber = quantity(finalized?.number);
  requireMatch(number !== null && finalNumber !== null && number <= finalNumber && quantity(receipt.status) === 1n &&
    receipt.transactionHash?.toLowerCase() === ref, 'The Ethereum transaction is not finalized and successful.');
  const block = await rpc('eth_getBlockByNumber', [receipt.blockNumber, false]);
  const timestamp = quantity(block?.timestamp);
  requireMatch(block?.hash && block.hash === receipt.blockHash && timestamp !== null, 'The Ethereum receipt is not in the canonical block.');
  return { timestamp: Number(timestamp * 1000n), amounts: eventTransfers('USDC', receipt.logs, quote.address, quote.source) };
}

async function tron(ref, quote, env, request) {
  const headers = env.THUNDERDRAW_TRON_API_KEY ? { 'TRON-PRO-API-KEY': env.THUNDERDRAW_TRON_API_KEY } : {};
  const receipt = await jsonRequest('https://api.trongrid.io/walletsolidity/gettransactioninfobyid', { value: ref }, headers, request);
  requireMatch(receipt?.id === ref && receipt?.receipt?.result === 'SUCCESS' && receipt.result !== 'FAILED',
    'The TRON transaction is not solidified and successful.');
  return { timestamp: receipt.blockTimeStamp, amounts: eventTransfers('USDT', receipt.log, quote.address, quote.source) };
}

async function solana(rpc, ref, quote) {
  const [genesis, transaction] = await Promise.all([
    rpc('getGenesisHash'),
    rpc('getTransaction', [ref, { encoding: 'jsonParsed', commitment: 'finalized', maxSupportedTransactionVersion: 0 }]),
  ]);
  requireMatch(genesis === solanaMainnet, 'The Solana endpoint is not on mainnet.');
  requireMatch(transaction?.meta?.err === null && transaction.transaction?.signatures?.[0] === ref,
    'The Solana transaction is not finalized and successful.');
  const instructions = transaction.transaction.message?.instructions;
  const amounts = (Array.isArray(instructions) ? instructions : []).filter(instruction => {
    const { source, destination } = instruction.parsed?.info || {};
    return instruction.programId === '11111111111111111111111111111111' && instruction.parsed?.type === 'transfer' &&
      destination === quote.address && (!quote.source || source === quote.source);
  }).map(instruction => integer(instruction.parsed.info.lamports));
  return { timestamp: transaction.blockTime * 1000, amounts };
}

function litecoinAddress(output, address) {
  const script = output?.scriptPubKey;
  const single = script?.address ?? (script?.addresses?.length === 1 ? script.addresses[0] : '');
  return (/^ltc1/i.test(single) ? single.toLowerCase() : single) === address;
}

function litecoinAtomic(value) {
  // Core's transaction amounts are JSON decimal coin values with up to eight decimals.
  const scaled = typeof value === 'number' ? value * 100000000 : NaN;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || rounded <= 0 || rounded / 100000000 !== value) return null;
  return BigInt(rounded);
}

async function litecoin(rpc, ref, quote, env) {
  const minimum = Number(env.THUNDERDRAW_LTC_CONFIRMATIONS);
  requireMatch(Number.isSafeInteger(minimum) && minimum >= 1, 'Configure a Litecoin confirmation requirement.');
  const [chain, transaction] = await Promise.all([rpc('getblockchaininfo'), rpc('getrawtransaction', [ref, true])]);
  requireMatch(chain?.chain === 'main' && chain.initialblockdownload === false, 'The Litecoin endpoint is not synced to mainnet.');
  requireMatch(transaction?.txid === ref && Number.isSafeInteger(transaction.confirmations) && transaction.confirmations >= minimum &&
    typeof transaction.blockhash === 'string', 'The Litecoin transaction is not sufficiently confirmed.');
  if (quote.source) {
    const inputs = transaction.vin;
    requireMatch(Array.isArray(inputs) && inputs.length && inputs.length <= 32, 'The Litecoin payout source could not be verified.');
    const funded = await Promise.all(inputs.map(async input => {
      if (!/^[\da-f]{64}$/.test(input.txid ?? '') || !Number.isSafeInteger(input.vout) || input.vout < 0) return false;
      const previous = await rpc('getrawtransaction', [input.txid, true]);
      return previous?.txid === input.txid && litecoinAddress(previous.vout?.[input.vout], quote.source);
    }));
    requireMatch(funded.every(Boolean), 'The Litecoin payout was not funded exclusively from the expected wallet.');
  }
  const amounts = (transaction.vout || []).filter(output => litecoinAddress(output, quote.address))
    .map(output => litecoinAtomic(output.value));
  return { timestamp: transaction.blocktime * 1000, amounts };
}

async function verifyCashTransfer(quote, reference, { env = process.env, request = fetch } = {}) {
  const expected = normalizedQuote(quote);
  requireMatch(typeof reference === 'string', 'Invalid transaction reference.');
  const ref = transactionReference(rails[expected.asset].network, reference);
  requireMatch(ref, 'Invalid transaction reference.');
  const rpc = expected.asset === 'USDT' ? null : rpcClient(expected.asset, env, request);
  const verified = await {
    SOL: () => solana(rpc, ref.reference, expected),
    USDT: () => tron(ref.reference, expected, env, request),
    USDC: () => ethereum(rpc, ref.reference, expected),
    LTC: () => litecoin(rpc, ref.reference, expected, env),
  }[expected.asset]();
  requireMatch(Number.isSafeInteger(verified.timestamp) && verified.timestamp >= expected.from && verified.timestamp <= expected.until,
    'The transaction does not fall within the settlement time window.');
  requireMatch(verified.amounts.length === 1 && verified.amounts[0] === expected.amount,
    'The transaction does not contain one matching transfer of the required asset and exact amount.');
  return { ...ref, asset: expected.asset, atomicAmount: expected.amount.toString(), timestamp: verified.timestamp };
}

module.exports = { verifyCashTransfer, CashVerificationError, normalizedQuote, rails };
