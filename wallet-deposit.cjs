'use strict';

// Existing withdrawal routes have their own supported networks.
const currencies = {
  USDT: ['TRON (TRC20)', 'Ethereum (ERC20)', 'BSC (BEP20)'],
  ETH: ['Ethereum'],
  BTC: ['Bitcoin'],
  TRX: ['TRON'],
  BNB: ['BNB Smart Chain'],
  SOL: ['Solana'],
  LTC: ['Litecoin'],
  DOGE: ['Dogecoin'],
  XRP: ['XRP Ledger'],
};

// Server-side configuration for a future cashier. Staging publishes no receiving addresses.
const depositAddresses = {
  SOL: { Solana: '5XHWPX6c8w8vmQCbB5DG2uAP1zSBvbc61mpp9cPeXFTs' },
  USDT: { 'TRON (TRC20)': 'TVyTHDcWJixhiLYGsJesgyekyL11NQa1hJ' },
  USDC: { 'Ethereum (ERC20)': '0xdB6E6f52cf4cf318f304B11712d93505607C98F6' },
  LTC: { Litecoin: 'LVg2dTbZV5fsTVAQV1mGZXq62eBgQfaWNL' },
};

const chainKeys = {
  'TRON (TRC20)': 'TRON', 'TRON': 'TRON',
  'Ethereum (ERC20)': 'Ethereum', 'Ethereum': 'Ethereum',
  'BSC (BEP20)': 'BNB Smart Chain', 'BNB Smart Chain': 'BNB Smart Chain',
  Bitcoin: 'Bitcoin', Solana: 'Solana', Litecoin: 'Litecoin', Dogecoin: 'Dogecoin', 'XRP Ledger': 'XRP Ledger',
};
const validPaymentNetwork = (currency, network) => Object.hasOwn(currencies, currency) && currencies[currency].includes(network);
const totalDeposits = wallet => (wallet.deposits || []).reduce((sum, deposit) => sum + deposit.cents, 0);
function depositAddress(currency, network) {
  const networks = Object.hasOwn(depositAddresses, currency) && depositAddresses[currency];
  return networks && Object.hasOwn(networks, network) ? networks[network] : undefined;
}

module.exports = { currencies, depositAddresses, depositAddress, chainKeys, totalDeposits, validPaymentNetwork };
