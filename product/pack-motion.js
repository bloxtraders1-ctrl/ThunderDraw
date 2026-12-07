'use strict';

(() => {
  const enabled = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  const cards = 'a[data-testid="mystery-box-list-card"], [role="dialog"] div:has(> button[aria-label="Add pack"])';
  let active;

  function clear() {
    if (!active) return;
    active.stage.dataset.packMotion = 'idle';
    active.reflection.remove();
    active = null;
  }

  function light(event) {
    const bounds = active.stage.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    active.reflection.style.setProperty('--reflection-x', (x * 106 - 3) + '%');
  }

  document.addEventListener('pointerover', event => {
    if (!enabled.matches || !['mouse', 'pen'].includes(event.pointerType)) return;
    const card = event.target.closest(cards);
    const stage = card?.tagName === 'A' ? card.firstElementChild : card;
    if (!stage || stage.contains(event.relatedTarget)) return;
    const cover = stage.querySelector(':scope > img');
    if (!cover || !cover.naturalWidth) return;
    clear();

    const reflection = document.createElement('span');
    reflection.className = 'pack-foil-reflection';
    reflection.setAttribute('aria-hidden', 'true');
    reflection.style.maskImage = `url(${JSON.stringify(cover.currentSrc || cover.src)})`;
    if (card.tagName === 'A') reflection.classList.add('pack-foil-reflection--catalog');
    stage.appendChild(reflection);
    active = { stage, reflection };
    light(event);
    stage.dataset.packMotion = 'lift';
  });

  document.addEventListener('pointermove', event => {
    if (active?.stage.contains(event.target)) light(event);
  });

  document.addEventListener('pointerout', event => {
    if (active?.stage.contains(event.target) && !active.stage.contains(event.relatedTarget)) clear();
  });

  window.addEventListener('blur', clear);
  enabled.addEventListener('change', clear);
})();
