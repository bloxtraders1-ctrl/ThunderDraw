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

const envAddress = name => (process.env[name] || '').trim() || undefined;

// Receiving addresses come from Render environment variables. No addresses in git.
const depositAddresses = {
  USDT: {
    'TRON (TRC20)': envAddress('DEPOSIT_USDT_TRC20_ADDRESS'),
    'Ethereum (ERC20)': envAddress('DEPOSIT_USDT_ERC20_ADDRESS'),
    'BSC (BEP20)': envAddress('DEPOSIT_USDT_BEP20_ADDRESS'),
  },
  ETH: { Ethereum: envAddress('DEPOSIT_ETH_ADDRESS') },
  BTC: { Bitcoin: envAddress('DEPOSIT_BTC_ADDRESS') },
  TRX: { TRON: envAddress('DEPOSIT_TRX_ADDRESS') },
  BNB: { 'BNB Smart Chain': envAddress('DEPOSIT_BNB_ADDRESS') },
  SOL: { Solana: envAddress('DEPOSIT_SOL_ADDRESS') },
  LTC: { Litecoin: envAddress('DEPOSIT_LTC_ADDRESS') },
  DOGE: { Dogecoin: envAddress('DEPOSIT_DOGE_ADDRESS') },
  XRP: { 'XRP Ledger': envAddress('DEPOSIT_XRP_ADDRESS') },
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