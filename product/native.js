'use strict';
const lobbyModes = document.getElementById('td-lobby-modes');
const localModes = lobbyModes ? JSON.parse(lobbyModes.textContent) : {};

function polishBattleRows() {
  for (const info of document.querySelectorAll('[data-testid="battle-list-left-column"]')) {
    const row = info.closest('a');
    if (!row) continue;
    const settings = localModes[row.pathname.split('/').pop()];
    if (settings) {
      row.dataset.tdLocalBattle = settings.mode;
      row.toggleAttribute('data-td-crazy', settings.inverted);
      for (const nativeMode of row.querySelectorAll('[data-testid="battle-list-mode-label"]')) nativeMode.dataset.tdNativeMode = '';
      if (!info.querySelector('.td-battle-mode')) {
        const label = document.createElement('span');
        label.className = 'td-battle-mode';
        label.textContent = [settings.mode, settings.funded && settings.funded + '% funded',
          settings.inverted && 'Crazy', settings.lastChance && 'Last Chance']
          .filter(Boolean).join(' · ');
        info.prepend(label);
      }
      if (!settings.finished) {
        const action = row.querySelector('[data-testid="battle-list-action-column"] > div:last-child > span');
        if (action && !action.querySelector('.td-open-label')) {
          const label = document.createElement('span');
          label.className = 'td-open-label';
          label.textContent = 'Open lobby';
          action.append(label);
        }
      }
    }
    for (const cover of row.querySelectorAll('img[src*="/_local/assets/"]')) {
      cover.closest('.col-span-2')?.classList.add('td-battle-lineup');
    }
  }
}

function nativeLinks() {
  if (lobbyModes) polishBattleRows();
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

