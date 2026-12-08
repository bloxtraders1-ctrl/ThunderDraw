'use strict';

const fs = require('node:fs');
const { openCashLedger } = require('./cash-ledger.cjs');

async function run() {
  const action = process.argv[2];
  if (!['issue', 'verify', 'cancel', 'balance', 'order'].includes(action)) {
    throw new Error('Choose issue, verify, cancel, balance, or order.');
  }
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const ledger = openCashLedger(process.env.THUNDERDRAW_CASH_LEDGER || '');
  try {
    let result;
    switch (action) {
      case 'issue': result = ledger.issue(input); break;
      case 'verify': result = await ledger.confirm(input.id, input.reference); break;
      case 'cancel': result = ledger.cancel(input.id, input.payoutWasNeverSent); break;
      case 'balance': result = ledger.balance(input.account); break;
      case 'order': result = ledger.order(input.id); break;
    }
    console.log(JSON.stringify(result ?? null));
  } finally {
    ledger.close();
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
