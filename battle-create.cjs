'use strict';

const createChunk = '/_next/static/immutable/chunks/362-6yx_q_-qa.js';

function adaptCreateChunk(source) {
  const substitutions = [
    ['L=(0,T.useCreateBattle)();', 'L=window.tdBattleCreate,[tdSettings,tdSetSettings]=(0,C.useState)(L.defaults),[tdPending,tdSetPending]=(0,C.useState)(false),[tdError,tdSetError]=(0,C.useState)(""),[tdReady,tdSetReady]=(0,C.useState)(false);(0,C.useLayoutEffect)(()=>tdSetReady(true),[]);'],
    ['z=F&&!L.isPending;return', 'z=F&&!tdPending,tdPayload=()=>D.buildCreateBattlePayload({gameMode:l,seatMode:i,soloFormat:o,teamFormat:u,speedTier:h,crazy:p,terminal:m,packs:x});return'],
    ['(0,y.jsx)(ns,{packs:x,highlightLastRound:m&&I,onPacksChange:b,onAddClick:()=>P(!0)}),', '(0,y.jsx)(ns,{packs:x,highlightLastRound:m&&I,onPacksChange:b,onAddClick:()=>P(!0)}),tdReady?L.options(y,tdSettings,tdSetSettings,O,tdPending):null,'],
    ['children:F?(0,y.jsx)(B.PrimaryButton,', 'children:tdReady?(0,y.jsxs)("div",{className:"td-original-create-dock",children:[(0,y.jsx)("button",{type:"button",className:"td-original-create-suggest",disabled:!z||tdSettings.freeBattle||tdSettings.sponsor>0||tdSettings.audience!=="public",onClick:()=>{if(!z||!L.signIn())return;L.suggest(tdPayload(),tdSettings,x,l,m)},children:"Suggest in chat"}),F?(0,y.jsx)(B.PrimaryButton,'],
    ['disabled:L.isPending,onClick:()=>{if(!z)return;let e=(0,D.buildCreateBattlePayload)({gameMode:l,seatMode:i,soloFormat:o,teamFormat:u,speedTier:h,crazy:p,terminal:m,packs:x});L.mutate(e,{onSuccess:e=>{(0,R.requestNavProgressNavigate)(`/${r}/case-battles/${e}`)}})},', 'disabled:tdPending,onClick:async()=>{const gated=tdSettings.freeBattle||tdSettings.sponsor||tdSettings.borrow||tdSettings.audience!=="public";if(!z||gated&&!L.signIn())return;tdSetPending(true);tdSetError("");try{await L.create(tdPayload(),tdSettings)}catch(e){tdSetError(e.message);tdSetPending(false)}},'],
    ['children:L.isPending?n("creating")', 'children:tdPending?n("creating")'],
    ['value:(0,D.formatCreateBattlePrice)(O)', 'value:(0,D.formatCreateBattlePrice)(L.amount(tdSettings,O))'],
    ['})})})})]}),(0,y.jsx)(ei,{open:w', '})})}),(0,y.jsx)("p",{className:"td-original-create-status",role:"status",children:tdError})]}):(0,y.jsx)("button",{type:"button",disabled:!0,className:(0,N.cn)($.createBattleSecondaryButtonClass,$.createBattleDockedSubmitButtonClass,"cursor-not-allowed"),children:(0,y.jsx)("div",{className:"flex w-full items-center justify-center gap-1.5",children:n.rich("createFor",{price:()=>(0,y.jsx)(E.DollarAmount,{value:(0,D.formatCreateBattlePrice)(O)})})})})})]}),(0,y.jsx)(ei,{open:w']
  ];
  for (const [before, after] of substitutions) {
    if (!source.includes(before)) throw Error('The saved Create Battle script does not match its adapter.');
    source = source.replace(before, after);
  }
  return source;
}

module.exports = { createChunk, adaptCreateChunk };
