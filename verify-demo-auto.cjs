 'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {randomUUID,randomInt}=require('node:crypto');
const engine=require('./house-games.cjs'),odds=require('./product/board-odds.js'),pages=require('./house-game-pages.cjs');
const source=fs.readFileSync('product/board-games.js','utf8');
function jsNode(tagName = 'div') {
  const attributes = new Map(), handlers = new Map();
  const findAll = (root, selector) => {
    const match = node => {
      const parsed = /^\[([\w-]+)(?:="([^"]+)")?\]$/.exec(selector);
      if (parsed) {
        const [, name, value] = parsed;
        const dataKey = name.replace(/^data-/, '').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        const content = name.startsWith('data-') ? node.dataset[dataKey] ?? node.getAttribute(name) : node.getAttribute(name);
        return content != null && (value === undefined || String(content) === value);
      }
      if (selector === 'button:not(:disabled)') return node.tagName === 'button' && !node.disabled;
      return node.tagName === selector;
    };
    return root.children.flatMap(child => [...(match(child) ? [child] : []), ...findAll(child, selector)]);
  };
  return {
    tagName, dataset: {}, children: [], textContent: '', value: '', disabled: false, hidden: false,
    style: { setProperty() {} }, classList: { add() {} },
    get firstChild() { return this.children[0]; },
    append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } },
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); },
    addEventListener(name, handler) { handlers.set(name, handler); },
    emit(name, event = {}) { return handlers.get(name)?.(event); },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    removeAttribute(name) { attributes.delete(name); },
    getAttribute(name) { return attributes.get(name); },
    hasAttribute(name) { return attributes.has(name); },
    toggleAttribute(name, on) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); },
    querySelectorAll(selector) { return findAll(this, selector); },
    querySelector(selector) { return this.querySelectorAll(selector)[0]; },
    closest(selector) {
      if (selector === '[data-floor]') return this.parent?.parent;
      if (selector === '[data-tile]' && this.dataset.tile !== undefined) return this;
    },
    focus() {}
  };
}


async function exercise(game){
 const grid=jsNode(), form=jsNode(), stage=jsNode(), nodes=new Map([['[data-board-grid]',grid],['[data-house-bet]',form],['.td-board-stage',stage]]);
 const find=selector=>{if(!nodes.has(selector))nodes.set(selector,jsNode());return nodes.get(selector)};
 const stake={value:'1.00',min:'0.01',max:'10000',validity:{valid:true}},setting={value:{mines:'3',keno:'classic',towers:'easy'}[game]};form.elements={stake,setting};form.checkValidity=()=>true;
 if(game!=='towers') for(let i=0;i<odds[game].size;i++){const t=jsNode('button');t.dataset.tile=i;grid.append(t);}
 const count=find('[data-board-auto-count]');count.value='2';count.validity={valid:true};
 const page=Object.assign(jsNode(),{querySelector:find,querySelectorAll:()=>[]});page.dataset.boardGame=game;page.dataset.signedIn='true';
 let wallet={balanceCents:100000}; const calls=[], timers=[], events=new Map();
 const doc={hidden:false,createElement:jsNode,querySelector:()=>page,addEventListener:(k,v)=>events.set(k,v)};
 const flush=async()=>{for(let i=0;i<100;i++)await new Promise(setImmediate);};
 const run=async()=>{await flush();while(timers.length){timers.shift()();await flush();}};
 const fetch=async(url,init)=>{const mode=new URL(url,'http://local.invalid').searchParams.get('mode'); const action=init.body?.get('action');calls.push({mode,action}); let result={};
  if(action){const parsed=engine.parsePlay(game,init.body);assert.ok(!parsed.error,JSON.stringify(parsed));result=engine.applyPlay(wallet,game,parsed,{debit(c){if(c>wallet.balanceCents)return{error:'Insufficient balance'};wallet.balanceCents-=c;return{source:{mode:'demo'}};},pay(s,c){wallet.balanceCents+=c;return{};}},Date.now(),{board:randomInt});}
  return {ok:!result.error,status:result.error?409:200,json:async()=>({...engine.gameState(wallet,game),...result})};};
 vm.runInNewContext(source,{document:doc,window:{tdBoardOdds:odds,tdHouseSound:()=>new Proxy({},{get:()=>()=>{}}),tdPayoutPopup:()=>({close(){},show(){}}),matchMedia:()=>({matches:true}),addEventListener(){},dispatchEvent(){}},sessionStorage:{getItem:()=>null,setItem(){}},crypto:{randomUUID},URLSearchParams,Intl,CustomEvent:class{},fetch,setTimeout:cb=>timers.push(cb)});
 await flush(); assert.equal(find('[data-board-auto-controls]').hidden,true);find('[data-board-auto-start]').emit('click');await flush();assert.equal(calls.filter(c=>c.action).length,0);
 find('[data-house-demo]').emit('click');await flush();assert.equal(find('[data-board-auto-controls]').hidden,false);
 if(game==='keno')find('[data-board-random]').emit('click',{});
 find('[data-board-auto-start]').emit('click');await flush();
 find('[data-house-demo]').emit('click');await run();
 assert.match(find('[data-board-auto-status]').textContent,/2 of 2 demo rounds completed/);assert.equal(calls.filter(c=>c.action==='start').length,2);assert.ok(calls.filter(c=>c.action).every(c=>c.mode==='demo'));
 count.value='5';find('[data-board-auto-start]').emit('click');await flush();const before=calls.filter(c=>c.action==='start').length;find('[data-board-auto-stop]').emit('click');await run();assert.equal(calls.filter(c=>c.action==='start').length,before);assert.match(find('[data-board-auto-status]').textContent,/1 of 5 demo rounds completed/);
 find('[data-board-auto-start]').emit('click');await flush();const beforeHide=calls.filter(c=>c.action==='start').length;doc.hidden=true;events.get('visibilitychange')();await run();assert.equal(calls.filter(c=>c.action==='start').length,beforeHide);
 console.log(game,'PASS: cash mode locked, demo rounds, manual stop, hidden tab stop');
}
(async()=>{for(const game of ['keno','mines','towers']){assert.match(pages.boardGamePage(game,true),/data-board-auto-controls hidden/);await exercise(game);}assert.doesNotMatch(pages.houseGamePage('blackjack',true),/data-board-auto-controls/);assert.doesNotMatch(pages.houseGamePage('limbo',true),/data-board-auto-controls/);})().catch(e=>{console.error(e);process.exitCode=1;});
