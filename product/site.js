'use strict';

const headerTemplate = document.getElementById('td-site-header-template');
if (headerTemplate) {
  const header = headerTemplate.content.firstElementChild.cloneNode(true);
  const footer = headerTemplate.content.lastElementChild.cloneNode(true);
  let queued = false;
  function mountShell() {
    queued = false;
    document.body.setAttribute('data-td-site', '');
    document.body.toggleAttribute('data-td-captured', headerTemplate.hasAttribute('data-td-captured'));
    if (!header.isConnected) document.body.prepend(header);
    if (!footer.isConnected) document.body.append(footer);
  }
  mountShell();
  new MutationObserver(() => {
    if ((!header.isConnected || !footer.isConnected) && !queued) {
      queued = true;
      requestAnimationFrame(mountShell);
    }
  }).observe(document.documentElement, { childList: true, subtree: true });
}

const originals = document.querySelector('.td-originals');
if (originals) {
  document.addEventListener('click', event => {
    if (originals.open && !originals.contains(event.target)) originals.open = false;
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !originals.open) return;
    const focusInside = originals.contains(document.activeElement);
    originals.open = false;
    if (focusInside) originals.querySelector('summary').focus();
  });
}

if (/^\/en\/?$/.test(location.pathname)) {
  function removeHomeSignup() {
    for (const action of document.querySelectorAll('button, a, [role="button"]')) {
      if (/^Create a free account$/i.test(action.textContent.trim())) {
        action.dataset.tdHomeSignup = '';
        action.hidden = true;
      }
    }
  }
  removeHomeSignup();
  new MutationObserver(removeHomeSignup).observe(document.body, { childList: true, subtree: true, characterData: true });
}
