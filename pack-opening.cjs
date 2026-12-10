'use strict';

const openingChunk = '/_next/static/immutable/chunks/0-0imsx8lq7-f.js';
const openingReelChunk = '/_next/static/immutable/chunks/3lv8ez1c3obpz.js';
const openingStyles = '/_local/pack-opening.css';
const openingScript = '/_local/pack-opening.js';
const freePackWeight = 1_000_000_000n;
const lowestDropWeight = freePackWeight * 9n / 10n;

function withFreePackOdds(pack) {
  const minimum = Math.min(...pack.drops.filter(drop => drop.weight > 0).map(drop => drop.cents));
  const lowestWeight = pack.drops.reduce((sum, drop) => sum + (drop.cents === minimum ? drop.weight : 0), 0);
  const higherWeight = pack.weight - lowestWeight;
  if (!higherWeight) return pack;

  const lowest = { original: BigInt(lowestWeight), adjusted: lowestDropWeight, used: 0n };
  const higher = { original: BigInt(higherWeight), adjusted: freePackWeight - lowestDropWeight, used: 0n };
  const drops = pack.drops.map(drop => {
    const tier = drop.cents === minimum ? lowest : higher;
    const previous = tier.used;
    tier.used += BigInt(drop.weight);
    const weight = tier.used * tier.adjusted / tier.original - previous * tier.adjusted / tier.original;
    return { ...drop, weight: Number(weight) };
  });
  return { ...pack, weight: Number(freePackWeight), drops };
}

// Tester role: each non-lowest drop's weight is divided by `divisor` (e.g. 2.5 → 40% of normal).
// The freed weight is redistributed to the lowest-value drops, weighted by their original share.
// This lowers the tester's drop quality without forcing any specific outcome.
function withTesterPackOdds(pack, divisor) {
  if (!(divisor > 1)) return pack;
  const minimum = Math.min(...pack.drops.filter(drop => drop.weight > 0).map(drop => drop.cents));
  const lowestWeight = pack.drops.reduce((sum, drop) => sum + (drop.cents === minimum ? drop.weight : 0), 0);
  const otherWeight = pack.weight - lowestWeight;
  if (!lowestWeight || !otherWeight) return pack;

  const scale = 1000n;
  const div = BigInt(Math.round(divisor * Number(scale)));
  const newOther = Number(BigInt(otherWeight) * scale / div);
  const newLow = pack.weight - newOther;

  const lowest = { original: BigInt(lowestWeight), adjusted: BigInt(newLow), used: 0n };
  const higher = { original: BigInt(otherWeight), adjusted: BigInt(newOther), used: 0n };
  const drops = pack.drops.map(drop => {
    const tier = drop.cents === minimum ? lowest : higher;
    const previous = tier.used;
    tier.used += BigInt(drop.weight);
    const weight = tier.used * tier.adjusted / tier.original - previous * tier.adjusted / tier.original;
    return { ...drop, weight: Number(weight) };
  });
  const total = drops.reduce((sum, drop) => sum + drop.weight, 0);
  return { ...pack, weight: total, drops };
}

function packDocument(source, pack, account, reward, templateId = pack.id, streamer = '', demoOnly = false) {
  const probability = fraction => (fraction * 100).toFixed(4) + '%';
  const state = {
    signedIn: Boolean(account), ...(demoOnly && { demoOnly: true }), reward: reward?.kind || '', level: reward?.level,
    locked: reward ? !['ready', 'guest'].includes(reward.status.kind) : false,
    label: reward?.status.label, packId: pack.id, priceCents: pack.cents, streamer,
    ...(reward && { dropOdds: pack.drops.map(({ name, cents, weight }) => ({
      name: name.trim(), cents, probability: probability(weight / pack.weight)
    })) })
  };
  if (templateId !== pack.id) {
    source = source.replaceAll(String.raw`\"slug\",\"${templateId}\"`, String.raw`\"slug\",\"${pack.id}\"`)
      .replaceAll(String.raw`\"slug\":\"${templateId}\"`, String.raw`\"slug\":\"${pack.id}\"`);
  }
  const config = JSON.stringify(state).replace(/</g, '\\u003c');
  return source.replace('<head>', '<head><link rel="stylesheet" href="' + openingStyles + '"><script type="application/json" id="td-pack-context">' +
    config + '</script><script src="' + openingScript + '"></script>');
}

function adaptOpeningChunk(source) {
  const substitutions = [
    ['function eG({detail:e}){let s;', 'function eG({detail:e}){let s,td=window.thunderDrawOpening;'],
    ['function u(e,t){let r=', 'function u(e,t){if(e?.tdDrop){let item=e.tdDrop,drop=t.find(d=>d.name===item.name&&d.image===item.image&&Math.round(Number(String(d.price).replace(/,/g,""))*100)===item.cents);let display=drop??{name:item.name,image:item.image,price:(item.cents/100).toFixed(2),rarityLevel:5};if(item.borrowing)display={...display,price:(item.borrowing.payout/100).toFixed(2)};return(0,o.dropItemToReelItem)(display)}let r='],
    ['mutationFn:e=>(0,j.openBox)(e),onSuccess:()=>{', 'mutationFn:e=>td?td.open(e):(0,j.openBox)(e),onSuccess:()=>{if(td){if(td.reward)tdSetClaimed(!0);return}'],
    ['g=(0,N.useInventoryReveal)(),R=e.isFreeOpen,T=R&&(m.data?.level??0)<e.requiredLevel', 'g=(0,N.useInventoryReveal)(),[tdClaimed,tdSetClaimed]=(0,r.useState)(!1),R=td?!!td.reward:e.isFreeOpen,T=td?td.locked||tdClaimed:R&&(m.data?.level??0)<e.requiredLevel'],
    ['(0,r.useEffect)(()=>(_.current=!0,()=>{_.current=!1}),[]);let[A,L]', '(0,r.useEffect)(()=>(_.current=!0,()=>{_.current=!1}),[]);let[tdBorrowPercent,tdSetBorrowPercent]=(0,r.useState)(0),[tdBorrowOpen,tdSetBorrowOpen]=(0,r.useState)(false);let[A,L]'],
    ['[Y,G]=(0,r.useState)(()=>V?(0,p.seedMysteryBoxAddCaseSelection)(V):[])', '[Y,G]=(0,r.useState)(()=>V?td?.reward==="welcome"?[{...V,quantity:3}]:(0,p.seedMysteryBoxAddCaseSelection)(V):[])'],
    ['try{Q?await X.current?.demoAll({fast:k}):await q.current?.demoSpin({fast:k})}finally{E.current=', 'try{if(td){let w=u(await td.preview(),e.dropItems);if(w)await q.current?.spinToWinner(w,{fast:k})}else Q?await X.current?.demoAll({fast:k}):await q.current?.demoSpin({fast:k})}catch(error){td?.notice(error.message)}finally{E.current='],
    ['if(!o)return;if(!n)return void x("login");if(!e.id||E.current||eo||h.isPending||T)return;', 'if(!o&&!td||td?.demoOnly)return;if(td?!td.signedIn:!n)return void(td?td.signIn():x("login"));if(!e.id||E.current||eo||h.isPending||T)return;'],
    ['_.current&&O(n)}catch{}finally{r(),E.current=', '_.current&&O(n);td?.presentPayout()}catch(error){td?.notice(error.message)}finally{td?.syncBalance?.(),r(),E.current='],
    ['onMultipleChange:e=>{E.current||P(l(e))},freeOpen:R,locked:T,onOpen:()=>{ed()},onDemoSpin:()=>{ec()},onAddCase:!R&&V?()=>L(!0):void 0', 'onMultipleChange:td?void 0:e=>{E.current||P(l(e))},freeOpen:R,locked:T||td?.demoOnly,localLabel:td?.demoOnly?"Cash play unavailable":td?.reward?(tdClaimed?"Pack opened":td.label):td?.streamer==="practice"?"Open with practice credit":td?.streamer==="claim"?"Open with streamer balance":td?.streamer?"Open with session funds":td?"Open for "+td.borrowPrice(tdBorrowPercent):undefined,onOpen:()=>{ed()},onDemoSpin:R&&td?void 0:()=>{ec()},onAddCase:!td&&!R&&V?()=>L(!0):void 0'],
    ['(0,t.jsx)(eg,{detail:e,children:Q?', '(0,t.jsxs)("section",{className:"td-pack-opening-panel","aria-label":"Pack opening",children:[(0,t.jsx)(eg,{detail:e,children:Q?'],
    ['(0,t.jsx)(ek,{price:el,multiple:B,', '(0,t.jsxs)("div",{className:"td-pack-opening-controls",children:[(0,t.jsx)(ek,{price:el,multiple:B,borrowTrigger:td?.borrowButton(t,tdBorrowPercent,tdBorrowOpen,tdSetBorrowOpen,eo||h.isPending),'],
    ['}),Q?(0,t.jsx)(eS,{columns:es', '}),td?.borrowPanel(t,tdBorrowPercent,tdSetBorrowPercent,tdBorrowOpen,eo||h.isPending)]})]}),Q&&!R?(0,t.jsx)(eS,{columns:es'],
    ['className:"flex w-full flex-col gap-4 self-start",children:[(0,t.jsx)("hr",{className:"w-full border-secondary"}),', 'className:"flex w-full flex-col gap-4 self-start",children:['],
    ['eC,{caseName:e.name,items:e.dropItems}', 'eC,{caseName:e.name,items:td?.dropOdds?td.displayDrops(e.dropItems):e.dropItems}'],
    ['function ek({price:e,multiple:r=1,', 'function ek({price:e,localLabel:tdLabel,borrowTrigger:tdBorrowTrigger,multiple:r=1,'],
    ['className:"relative flex gap-2",children:[(0,t.jsx)(ea.PrimaryButton', 'className:"relative flex gap-2 td-pack-action-row",children:[tdBorrowTrigger,(0,t.jsx)(ea.PrimaryButton'],
    ['onClick:l,children:n?x("locked"):i?x("freeOpen"):', 'onClick:l,children:tdLabel??(n?x("locked"):i?x("freeOpen"):'],
    ['"font-semibold"})," ",x("openSuffix")]})}),(0,t.jsxs)', '"font-semibold"})," ",x("openSuffix")]}))}),(0,t.jsxs)']
  ];
  return patchCapture(source, substitutions);
}

function adaptOpeningReelChunk(source) {
  // Draw settled pack cards directly from the decoded artwork. Battles keep the shared reel defaults.
  return patchCapture(source, [
    ['if(!R)throw Error("Horizontal reel canvas requires a 2D rendering context.");', 'if(!R)throw Error("Horizontal reel canvas requires a 2D rendering context.");let packReel=!!e.closest(".td-pack-opening-panel");'],
    ['stopTargetLogical:S.stopTargetLogical}),p?.itemMotion', 'stopTargetLogical:S.stopTargetLogical,sideBlurEnabled:!packReel}),p?.itemMotion'],
    ['isApproachingStop:d}),R=e[n]', 'isApproachingStop:d,sideBlurEnabled:o.sideBlurEnabled}),R=e[n]'],
    ['sideFilter:i,showFloat:a,showDetails:l', 'sideFilter:i,clearArt:!1===e.sideBlurEnabled,showFloat:a,showDetails:l'],
    ['return"full"===e.visual.opacity?1:.3', 'return"full"===e.visual.opacity?1:e.visual.clearArt ? .55 : .3'],
    ['slotBitmapCache:E,isSpinning:S.isSpinning,artworkScale:', 'slotBitmapCache:E,isSpinning:S.isSpinning,nativeCenter:packReel&&S.isSettled,artworkScale:'],
    ['isSpinning:R,artworkScale:m=1}=e', 'isSpinning:R,artworkScale:m=1,nativeCenter:directCenter}=e'],
    ['}(a,e,c,p,f,g,R)};if(1===m)', '}(a,e,c,p,f,directCenter&&e.visual.opacity==="full"?null:g,R)};if(1===m)']
  ]);
}

function patchCapture(source, substitutions) {
  for (const [before, after] of substitutions) {
    const start = source.indexOf(before);
    if (start === -1 || source.indexOf(before, start + before.length) !== -1) {
      throw new Error('The saved pack script does not match its adapter.');
    }
    source = source.slice(0, start) + after + source.slice(start + before.length);
  }
  return source;
}

module.exports = {
  openingChunk, openingReelChunk, openingStyles, openingScript, withFreePackOdds, withTesterPackOdds,
  packDocument, adaptOpeningChunk, adaptOpeningReelChunk
};
