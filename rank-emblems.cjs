'use strict';

// Bounds are left, top, right and bottom in the approved artwork sheets.
// Captions belong to the review sheets. The page renders its own rank labels.
const sheets = {
  'bronze-silver': {
    size: [1774, 887],
    ranks: {
      bronze: [[82, 118, 290, 329], [401, 91, 655, 343], [770, 67, 1001, 356], [1097, 78, 1358, 354], [1418, 74, 1744, 356]],
      silver: [[76, 521, 290, 740], [418, 487, 619, 757], [736, 508, 1020, 757], [1085, 458, 1338, 758], [1402, 492, 1753, 758]]
    }
  },
  'gold-platinum': {
    size: [1774, 887],
    ranks: {
      gold: [[80, 109, 293, 325], [411, 94, 654, 338], [754, 83, 1018, 352], [1074, 51, 1392, 367], [1416, 28, 1761, 368]],
      platinum: [[84, 494, 283, 754], [404, 477, 661, 769], [753, 502, 1019, 753], [1108, 467, 1357, 768], [1427, 434, 1751, 776]]
    }
  },
  'diamond-overlord': {
    size: [1717, 916],
    ranks: {
      diamond: [[111, 115, 268, 322], [408, 87, 640, 358], [746, 58, 950, 360], [1051, 52, 1310, 368], [1363, 35, 1697, 368]],
      overlord: [[99, 558, 273, 735], [372, 497, 626, 782], [673, 492, 975, 785], [1021, 470, 1302, 786], [1352, 470, 1683, 786]]
    }
  },
  'obsidian-maxed': {
    size: [1672, 941],
    ranks: {
      obsidian: [[73, 116, 285, 329], [396, 86, 613, 346], [704, 62, 955, 360], [1020, 73, 1298, 355], [1335, 36, 1655, 362]],
      maxed: [[618, 432, 1052, 830]]
    }
  }
};

const rankArt = Object.fromEntries(Object.entries(sheets).flatMap(([sheet, { size, ranks }]) =>
  Object.entries(ranks).map(([family, bounds]) => [family, { sheet, size, bounds }])));

function rankEmblem({ family, step }, placement) {
  const { sheet, size: [sheetWidth, sheetHeight], bounds } = rankArt[family];
  const [left, top, right, bottom] = bounds[family === 'maxed' ? 0 : step - 1];
  const margin = 4;
  const width = right - left + 2 * margin;
  const height = bottom - top + 2 * margin;
  const clipId = `td-rank-clip-${family}-${step}-${placement}`;
  return `<svg class="td-rank-emblem" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false">
    <defs><clipPath id="${clipId}"><rect width="${width}" height="${height}"/></clipPath></defs>
    <image clip-path="url(#${clipId})" href="/_local/ranks/${sheet}.webp" x="${margin - left}" y="${margin - top}"
      width="${sheetWidth}" height="${sheetHeight}"/>
  </svg>`;
}

const rankArtAssets = Object.fromEntries(Object.keys(sheets).map(sheet =>
  ['/_local/ranks/' + sheet + '.webp', ['product/ranks/' + sheet + '.webp', 'image/webp']]));

module.exports = { rankEmblem, rankArtAssets };
