'use strict';

(() => {
  const bindings = new WeakMap();
  let nextId = 0;

  function open(dialog, trigger = document.activeElement) {
    if (dialog.open) return;
    if (!bindings.has(dialog)) {
      const state = {};
      bindings.set(dialog, state);
      const close = dialog.querySelector('.td-info-close');
      close.addEventListener('click', () => dialog.close());
      dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
      dialog.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        dialog.close();
      });
      dialog.addEventListener('close', () => {
        if (!dialog.open && state.trigger?.isConnected && !state.trigger.disabled) {
          state.trigger.focus({ preventScroll: true });
        }
      });
    }
    bindings.get(dialog).trigger = trigger;
    dialog.showModal();
    const body = dialog.querySelector('.td-info-body');
    if (body) body.scrollTop = 0;
  }

  function create(title) {
    const dialog = document.createElement('dialog');
    const heading = 'td-info-title-' + ++nextId;
    dialog.className = 'td-info-dialog';
    dialog.setAttribute('aria-labelledby', heading);
    dialog.innerHTML = `
      <header class="td-info-header">
        <h2 id="${heading}"></h2>
        <button type="button" class="td-ui-button td-info-close" aria-label="Close" autofocus>×</button>
      </header>
      <div class="td-info-body" role="region" aria-labelledby="${heading}" tabindex="0"></div>`;
    dialog.querySelector('h2').textContent = title;
    dialog.querySelector('button').setAttribute('aria-label', 'Close ' + title);
    document.body.append(dialog);
    return dialog;
  }

  function showContent(trigger, title, content, returnContent) {
    const dialog = create(title);
    colorAmounts(content);
    dialog.querySelector('.td-info-body').append(content);
    dialog.addEventListener('close', () => {
      returnContent?.();
      dialog.remove();
    });
    open(dialog, trigger);
  }

  function colorAmounts(content) {
    const amounts = /([+-]?\$\s*\d+(?:,\d{3})*(?:\.\d+)?)/g;
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
    for (const node of nodes) {
      if (node.parentElement?.closest('.td-info-money, label, option, textarea, code, script, style')) continue;
      const parts = node.data.split(amounts);
      if (parts.length < 2) continue;
      node.replaceWith(...parts.map((value, index) => {
        if (!(index % 2)) return value;
        const amount = document.createElement('span');
        amount.className = 'td-info-money';
        amount.textContent = value;
        return amount;
      }));
    }
  }

  function replaceDisclosure(details) {
    if (details.matches('.td-site-more')) return;
    const summary = Array.from(details.children).find(child => child.tagName === 'SUMMARY');
    if (!summary) return;
    const title = summary.querySelector('strong')?.textContent.trim() || summary.textContent.trim();
    const wrapper = document.createElement('div');
    wrapper.className = details.className;
    if (details.id) wrapper.id = details.id;
    if (details.hasAttribute('data-reached')) wrapper.setAttribute('data-reached', '');
    wrapper.classList.add('td-info-launcher');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'td-ui-button td-info-trigger';
    button.setAttribute('aria-haspopup', 'dialog');
    button.append(...summary.childNodes);
    const content = document.createElement('div');
    content.className = 'td-info-content';
    content.hidden = true;
    summary.remove();
    content.append(...details.childNodes);
    wrapper.append(button, content);
    details.replaceWith(wrapper);
    button.addEventListener('click', () => {
      content.hidden = false;
      showContent(button, title, content, () => {
        content.hidden = true;
        wrapper.append(content);
      });
    });
    if (wrapper.id && location.hash === '#' + wrapper.id) button.click();
  }

  function prepareBattleHelp(root) {
    const selector = 'button[aria-controls]';
    const buttons = root.matches?.(selector) ? [root] : root.querySelectorAll(selector);
    for (const button of buttons) {
      if (button.textContent.trim() !== 'About Case Battles' || button.hasAttribute('data-td-battle-help')) continue;
      button.classList.add('td-ui-button');
      button.setAttribute('data-td-battle-help', '');
      button.setAttribute('aria-haspopup', 'dialog');
      button.removeAttribute('aria-expanded');
    }
  }

  const localPage = document.documentElement.hasAttribute('data-td-room');
  if (localPage) {
    document.querySelectorAll('details').forEach(replaceDisclosure);
  } else if (location.pathname === '/en/case-battles') {
    prepareBattleHelp(document);
    new MutationObserver(records => {
      for (const record of records) {
        for (const node of record.addedNodes) if (node.nodeType === Node.ELEMENT_NODE) prepareBattleHelp(node);
      }
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener('click', event => {
      const button = event.target.closest('button[data-td-battle-help]');
      const panel = button && document.getElementById(button.getAttribute('aria-controls'));
      if (!panel?.firstElementChild) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      showContent(button, 'About Case Battles', panel.firstElementChild.cloneNode(true));
    }, true);
  }

  document.addEventListener('click', async event => {
    const link = event.target.closest('a[href="/en/policies/faq"], a[href="/en/policies/rules"]');
    if (!link || event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (location.pathname === link.pathname) return;
    event.preventDefault();
    const dialog = create(link.pathname.endsWith('/faq') ? 'Frequently asked questions' : 'Platform rules');
    const body = dialog.querySelector('.td-info-body');
    body.textContent = 'Loading…';
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    open(dialog, link);
    try {
      const response = await fetch(link.href);
      if (!response.ok) throw Error('Could not load this page.');
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      const article = page.querySelector('.td-policy article');
      if (!article) throw Error('Could not load this page.');
      body.replaceChildren(...article.children);
      colorAmounts(body);
    } catch {
      const fallback = document.createElement('a');
      fallback.href = link.href;
      fallback.textContent = 'Open the full page';
      fallback.addEventListener('click', click => click.stopPropagation());
      body.replaceChildren(fallback);
    }
  });

  window.tdInfoDialog = { open };
})();
