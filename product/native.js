'use strict';
const lobbyModes = document.getElementById('td-lobby-modes');
let waitingRooms;
let waitingPanel;
let waitingSort = 0;
let joiningRoom = false;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

function lobbyElement(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value) node.textContent = value;
  return node;
}

function paintWaitingRooms() {
  if (!waitingPanel?.isConnected || joiningRoom) return;
  const status = lobbyElement('p', 'td-waiting-status');
  status.setAttribute('role', 'status');
  const rooms = waitingRooms?.filter(room => waitingSort !== 2 || room.streamer);
  if (!rooms?.length) {
    status.textContent = rooms ? 'No waiting battles.' : 'Loading waiting battles…';
    waitingPanel.replaceChildren(status);
    return;
  }
  if (waitingSort === 1) rooms.sort((a, b) => b.entry - a.entry);
  const cards = rooms.map(room => {
    const card = lobbyElement('article', 'td-waiting-card');
    const label = lobbyElement('div', 'td-waiting-details');
    label.append(lobbyElement('strong', '', room.mode + ' · ' + room.format),
      lobbyElement('span', '', room.owner), lobbyElement('span', '', usd.format(room.entry / 100) + ' per seat'));
    const packs = lobbyElement('div', 'td-waiting-lineup');
    for (const pack of room.packs) {
      const cover = lobbyElement('img', '');
      cover.src = pack.cover;
      cover.alt = pack.name;
      cover.loading = 'lazy';
      packs.append(cover);
    }
    const controls = lobbyElement('div', 'td-waiting-controls');
    const href = '/en/case-battles/' + room.id;
    const open = lobbyElement('a', 'td-waiting-action', 'Open lobby');
    open.href = href;
    controls.append(lobbyElement('span', '', room.taken + '/' + room.seats + ' seats · ' + room.rounds + (room.rounds === 1 ? ' round' : ' rounds')), open);
    if (room.canJoin) {
      const join = lobbyElement('button', 'td-waiting-action td-waiting-join', 'Join battle');
      join.type = 'button';
      join.addEventListener('click', async () => {
        if (joiningRoom) return;
        join.disabled = joiningRoom = true;
        status.textContent = '';
        try {
          const response = await fetch('/_local/battle/' + room.id + '/join', { method: 'POST' });
          const result = await response.json();
          if (!response.ok) throw Error(result.message || 'Unable to join this battle.');
          location.assign(href);
        } catch (error) {
          status.textContent = error.message;
          join.disabled = joiningRoom = false;
        }
      });
      controls.append(join);
    }
    card.append(label, packs, controls);
    return card;
  });
  waitingPanel.replaceChildren(status, ...cards);
}

function mountWaitingRooms() {
  if (waitingPanel?.isConnected) return;
  const well = document.querySelector('[data-testid="battle-list-well"]');
  if (!well) return;
  waitingPanel = lobbyElement('section', 'td-waiting-rooms');
  waitingPanel.setAttribute('aria-label', 'Waiting battles');
  well.after(waitingPanel);
  paintWaitingRooms();
}

async function refreshWaitingRooms() {
  try {
    if (!document.hidden && !joiningRoom) {
      const response = await fetch('/api/battles/waiting', { cache: 'no-store' });
      if (!response.ok) throw Error('Could not load waiting battles.');
      const { rooms } = await response.json();
      if (JSON.stringify(waitingRooms) !== JSON.stringify(rooms)) {
        waitingRooms = rooms;
        paintWaitingRooms();
      }
    }
  } catch {
    if (!waitingRooms && waitingPanel?.isConnected) waitingPanel.firstElementChild.textContent = 'Could not load waiting battles. Retrying…';
  } finally {
    setTimeout(refreshWaitingRooms, 3000);
  }
}

if (lobbyModes) {
  document.body.classList.add('td-live-lobby');
  document.addEventListener('click', event => {
    const sort = event.target.closest('[data-testid="battle-list-sort"] button');
    if (!sort) return;
    waitingSort = Array.from(sort.parentElement.querySelectorAll('button')).indexOf(sort);
    paintWaitingRooms();
  });
  void refreshWaitingRooms();
}

function nativeLinks() {
  if (lobbyModes) mountWaitingRooms();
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

