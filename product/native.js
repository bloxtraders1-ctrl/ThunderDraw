'use strict';
let joiningBattle = false;

async function joinBattleFromList(id, trigger) {
  if (joiningBattle) return;
  const well = document.querySelector('[data-testid="battle-list-well"]');
  if (!well) return;
  let status = well.parentElement.querySelector('[data-td-join-status]');
  if (!status) {
    status = document.createElement('p');
    status.dataset.tdJoinStatus = '';
    status.setAttribute('role', 'status');
    well.after(status);
  }
  status.textContent = 'Joining battle…';
  joiningBattle = true;
  trigger.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/_local/battle/' + id + '/join', { method: 'POST' });
    const result = await response.json();
    if (!response.ok) throw Error(result.message || 'Unable to join this battle.');
    location.assign('/en/case-battles/' + id);
  } catch (error) {
    status.textContent = error.message;
  } finally {
    trigger.removeAttribute('aria-busy');
    joiningBattle = false;
  }
}

function nativeLinks() {
  if (/^\/en\/mystery-boxes(?:\/|$)/.test(location.pathname)) {
    document.querySelectorAll('a[href], button').forEach(control => {
      const customBox = /^create (?:a |your )?(?:custom )?(?:box|case)$/i.test(control.textContent.trim());
      const customLink = control instanceof HTMLAnchorElement && /\/mystery-boxes\/create(?:\.html)?\/?$/.test(control.pathname);
      if (!control.hidden && (customLink || customBox)) {
        control.hidden = true;
        control.style.setProperty('display', 'none', 'important');
      }
    });
  }
  document.querySelectorAll('img:not([data-td-checked])').forEach(img=>{
    img.dataset.tdChecked='true';
    const src=decodeURIComponent(img.getAttribute('src')||'');
    if (/\/(?:golden-placeholder\.png|shark\.webp)(?:[?&#]|$)/i.test(src)) {
      img.removeAttribute('srcset');
      img.src='/bolt.webp';
      return;
    }
    if(/logoname|\/brand\/logo\./i.test(src)){img.removeAttribute('srcset');img.src='/_local/logo.webp';img.alt='ThunderDraw';img.dataset.tdBrand='true';}
    if(/\/box\//i.test(src))img.dataset.tdPack='true';
  });
}
let queued=false;
function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;nativeLinks()});}
new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});
nativeLinks();
document.addEventListener('click',event=>{
  const a=event.target.closest('a[href]');
  if (a?.matches('[data-auth-open], [data-google-start], [data-open-deposit], [data-wallet-tab], [data-open-cart], [data-chat-battle-review]')) return;
  if(!a||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const join = event.target.closest('[data-td-join-battle]');
  const battleId = join?.dataset.tdJoinBattle;
  if (battleId && /^[a-f0-9-]{36}$/.test(battleId)) {
    event.preventDefault();
    event.stopImmediatePropagation();
    void joinBattleFromList(battleId, join);
    return;
  }
  const u=new URL(a.href);
  if(u.origin===location.origin && (u.pathname==='/en' || u.pathname.startsWith('/en/')) && !u.hash){
    event.preventDefault();event.stopImmediatePropagation();location.assign(u.href);
  }
},true);
function rebrandTab() {
  if (/SharkDraw/i.test(document.title)) document.title = document.title.replace(/SharkDraw/gi, 'ThunderDraw');
  document.querySelectorAll('link[rel~="icon"]').forEach(icon => {
    if (icon.getAttribute('href') !== '/bolt.webp') icon.href = '/bolt.webp';
  });
}
new MutationObserver(rebrandTab).observe(document.head, { childList:true, subtree:true, characterData:true });
rebrandTab();

