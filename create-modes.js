'use strict';

let chosen = 'Normal';
const nativeOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (...args) {
  nativeOpen.apply(this,args);
  const url = new URL(args[1],location.href);
  if (url.origin === location.origin && url.pathname === '/_saved/apiv1.sharkdraw.com/api/fight/save') {
    this.setRequestHeader('X-Local-Battle-Mode',chosen);
  }
};

function update() {
  const title = [...document.querySelectorAll('span')].find(span => span.textContent === 'Classic');
  const normal = title?.closest('button');
  if (!normal || !Object.keys(normal).some(key => key.startsWith('__reactProps$'))) return false;
  if (normal.dataset.localMode) return true;
  const modes = [...normal.parentElement.children];
  const jackpot = modes.find(button => button.textContent.trim().startsWith('Jackpot'));
  if (!jackpot) return;
  const obsolete = modes.filter(button => /^(Share|Sprint)/.test(button.textContent.trim()));
  if (obsolete.length !== 2) return;
  const terminal = jackpot.cloneNode(true);
  const [label, detail] = terminal.querySelectorAll('span');
  label.textContent = 'Terminal';
  detail.textContent = 'Only the final round decides the winner';
  const normalText = document.createElement('span');
  normalText.className = title.className;
  normalText.textContent = 'Normal';
  title.after(normalText);
  title.hidden = true;
  obsolete.forEach(button => { button.style.display = 'none'; });
  jackpot.after(terminal);
  normal.parentElement.classList.add('local-mode-grid');
  let applyingTerminal = false;
  const all = [[normal,'Normal'],[jackpot,'Jackpot'],[terminal,'Terminal']];
  function select(mode) {
    chosen = mode;
    for (const [button,name] of all) {
      button.dataset.localMode = name;
      button.setAttribute('aria-pressed',String(name === chosen));
    }
  }
  normal.addEventListener('click', () => select(applyingTerminal ? 'Terminal' : 'Normal'));
  jackpot.addEventListener('click', () => select('Jackpot'));
  terminal.addEventListener('click', () => {
    applyingTerminal = true;
    normal.click();
    applyingTerminal = false;
  });
  select(chosen);
  return true;
}

function labelCrazyOption() {
  const label = [...document.querySelectorAll('button p')].find(node => node.textContent === 'Inverted');
  if (!label) return;
  const button = label.closest('button');
  const option = button.parentElement;
  label.textContent = 'Crazy';
  const help = 'Lower pulls win in Normal and Terminal, and get better odds in Jackpot.';
  option.title = help;
  button.setAttribute('aria-label', 'Crazy');
  const info = option.querySelector('button[aria-expanded]');
  if (info) info.setAttribute('aria-label', help);
}

// The captured app can replace its first render after loading the local data.
function addPackPickerDone() {
  const close = document.querySelector('[data-testid="pack-picker-close"]');
  const dialog = close?.closest('[role="dialog"]');
  if (!dialog || dialog.querySelector('.local-picker-actions')) return;

  const actions = document.createElement('div');
  actions.className = 'local-picker-actions';
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'local-picker-done';
  done.textContent = 'Done';
  done.addEventListener('click', () => close.click());
  actions.append(done);
  dialog.classList.add('local-pack-picker');
  dialog.append(actions);
}

let patchScheduled = false;
function schedulePatch() {
  if (patchScheduled) return;
  patchScheduled = true;
  requestAnimationFrame(() => {
    patchScheduled = false;
    update();
    labelCrazyOption();
    addPackPickerDone();
  });
}
function followNativeRender() {
  new MutationObserver(schedulePatch).observe(document.body, { childList: true, subtree: true });
  schedulePatch();
}
if (document.readyState === 'complete') followNativeRender();
else window.addEventListener('load', followNativeRender, { once: true });
