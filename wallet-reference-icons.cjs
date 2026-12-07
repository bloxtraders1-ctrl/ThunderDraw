'use strict';

// Static vectors from PaymentAssetIcon in the archived HTTrack chunk
// mirror/_next/static/immutable/chunks/440b0effrhpcl.js.
const icons = {
  USDT: ['#26a17b', '<g fill="#fff"><path d="M17 15h30v7H36v28h-8V22H17Z"/><path fill-rule="evenodd" d="M12 29c0-3 9-5 20-5s20 2 20 5-9 6-20 6-20-3-20-6Zm3 0c0 1.5 7.5 3 17 3s17-1.5 17-3-7.5-3-17-3-17 1.5-17 3Z"/></g>'],
  USDC: ['#2775ca', '<g fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"><path d="M23 14a20 20 0 0 0 0 36m18-36a20 20 0 0 1 0 36M32 18v5m0 18v5m7-19c-1-3-4-4-7-4-4 0-7 2-7 5 0 7 14 2 14 9 0 3-3 5-7 5-4 0-7-2-8-5"/></g>'],
  ETH: ['#627eea', '<path fill="#fff" d="M32 10 19 32l13 8 13-8Z"/><path fill="#bac5ff" d="M32 10v30l13-8Z"/><path fill="#fff" d="m19 35 13 19 13-19-13 8Z"/><path fill="#bac5ff" d="M32 43v11l13-19Z"/><path fill="#8796e7" d="m19 32 13-6 13 6-13 8Z"/><path fill="#6275ce" d="M32 26v14l13-8Z"/>'],
  BTC: ['#f7931a', '<g transform="rotate(14 32 32)" fill="#fff"><path fill-rule="evenodd" d="M20 18h15c8 0 12 3 12 8 0 3-2 5-5 6 5 1 7 4 7 8 0 6-5 9-14 9H20v-6h4V24h-4Zm11 6v6h4c3 0 5-1 5-3s-2-3-5-3Zm0 12v7h5c4 0 6-1 6-3.5S40 36 36 36Z"/><path d="M28 12h4v8h-4zm8 0h4v8h-4zm-8 35h4v7h-4zm8 0h4v7h-4z"/></g>'],
  TRX: ['#ef0027', '<path d="m16 14 33 6-21 34Zm0 0 19 17 14-11M35 31l-7 23m7-23-19-17" fill="none" stroke="#111" stroke-width="2.5" stroke-linejoin="round"/>'],
  BNB: ['#f0b90b', '<g fill="#fff"><path d="m32 13 10 10-5 5-5-5-5 5-5-5Zm-19 19 5-5 5 5-5 5Zm28 0 5-5 5 5-5 5ZM22 41l5-5 5 5 5-5 5 5-10 10Z"/><path d="m26 32 6-6 6 6-6 6Z"/></g>'],
  SOL: ['#080a0c', '<path d="m19 17-7 7h33l7-7Z" fill="#62e3be"/><path d="m12 28 7 7h33l-7-7Z" fill="#6badd4"/><path d="m19 39-7 7h33l7-7Z" fill="#a280ee"/>'],
  LTC: ['#365d9d', '<text x="32" y="42" text-anchor="middle" font-size="32" font-weight="700" fill="white">Ł</text>'],
  DOGE: ['#a38235', '<text x="32" y="42" text-anchor="middle" font-size="32" font-weight="700" fill="white">Ð</text>'],
  XRP: ['#202832', '<path d="m15 19 10 10a10 10 0 0 0 14 0l10-10M15 45l10-10a10 10 0 0 1 14 0l10 10" fill="none" stroke="white" stroke-width="5"/>']
};
const disc = (color, paths) => `<circle cx="32" cy="32" r="30" fill="${color}"/>${paths}`;

function assetIcon(currency, chain) {
  const icon = disc(...icons[currency]);
  const body = chain
    ? `<g transform="scale(.86)">${icon}</g><g transform="translate(35 35) scale(.44)">
      <circle cx="32" cy="32" r="32" fill="#fff"/>${disc(...icons[chain])}</g>`
    : icon;
  return `<svg viewBox="0 0 64 64" aria-hidden="true">${body}</svg>`;
}

const walletGlyph = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5a2 2 0 0 1 2-2h12v4M4 7h15a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><path d="M21 12h-5v5h5M17.5 14.5h.01"/></svg>';
const checkGlyph = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m5 12 4 4L19 6"/></svg>';

module.exports = { assetIcon, walletGlyph, checkGlyph };
