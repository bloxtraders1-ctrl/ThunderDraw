'use strict';

(() => {
  const page = document.querySelector('[data-creator-clock]');
  if (!page) return;
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const serverTime = Number(page.dataset.creatorClock);
  const opened = performance.now();
  const live = page.querySelector('[data-stream-start]');
  const end = page.querySelector('[data-stream-end]');
  const claim = page.querySelector('[data-stream-claim-at]');
  const claimStatus = page.querySelector('[data-daily-status]');
  const claimNote = page.querySelector('[data-daily-note]');
  function clock(seconds) {
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(unit => String(unit).padStart(2, '0')).join(':');
  }
  if (live || end || claim) {
    const tick = () => {
      const now = serverTime + performance.now() - opened;
      if (live) live.textContent = clock(Math.max(0, Math.floor((now - Number(live.dataset.streamStart)) / 1000))) + ' elapsed';
      if (end) end.textContent = clock(Math.max(0, Math.ceil((Number(end.dataset.streamEnd) - now) / 1000)));
      if (claim) {
        const seconds = Math.max(0, Math.ceil((Number(claim.dataset.streamClaimAt) - now) / 1000));
        const needsSession = claim.hasAttribute('data-needs-session');
        claim.disabled = seconds > 0 || needsSession;
        const prefix = claimStatus.dataset.dailyStatus === 'claimed' ? 'Next claim in ' : 'Claim in ';
        claim.textContent = seconds ? prefix + clock(seconds) : needsSession ? 'Start a session' : 'Claim Balance';
        if (!seconds) {
          claimStatus.textContent = needsSession ? 'Session required' : 'Ready to claim';
          claimStatus.dataset.dailyStatus = needsSession ? 'needs-session' : 'ready';
          if (claimNote) claimNote.hidden = true;
        }
      }
    };
    tick();
    setInterval(tick, 1000);
  }

  page.addEventListener('click', async event => {
    const copy = event.target.closest('[data-creator-copy]');
    if (!copy) return;
    const field = document.getElementById(copy.dataset.creatorCopy);
    const report = page.querySelector(copy.hasAttribute('data-copy-fresh-key') ? '[data-key-status]'
      : copy.dataset.creatorCopy === 'td-creator-board-link' ? '[data-board-status]' : '[data-creator-status]');
    field.select();
    try {
      await navigator.clipboard.writeText(field.value);
      report.textContent = 'Copied.';
    } catch { report.textContent = 'Selected. Use your browser’s Copy command.'; }
  });

  page.addEventListener('submit', async event => {
    const form = event.target;
    if (form.matches('[data-fair-practice]') && window.tdFairness) {
      if (!event.submitter) return;
      event.preventDefault();
      const body = new URLSearchParams(new FormData(form, event.submitter));
      event.submitter.disabled = true;
      const status = page.querySelector('[data-fair-practice-status]');
      try {
        const response = await window.tdFairness.request(form.action, { method: 'POST', headers: { Accept: 'application/json' }, body });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Could not open the practice pack.');
        location.reload();
      } catch (error) {
        status.textContent = error.message;
        event.submitter.disabled = false;
      }
      return;
    }
    const key = form.matches('[data-key-generator]');
    if (!key && !form.matches('[data-creator-code]')) return;
    const trigger = event.submitter;
    if (!trigger) return;
    event.preventDefault();
    trigger.disabled = true;
    const report = page.querySelector(key ? '[data-key-status]' : '[data-creator-status]');
    try {
      const response = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(form, trigger)) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Could not save.');
      if (key) {
        document.getElementById('td-leaderboard-key').value = result.key;
        page.querySelector('[data-copy-fresh-key]').hidden = false;
        page.querySelector('[data-revoke-key]').hidden = false;
        trigger.textContent = 'Regenerate API key';
        report.textContent = 'Copy this key now. Reloading the page masks it.';
      } else {
        document.getElementById('td-creator-link').value = result.link;
        form.elements.code.value = result.code;
        page.dispatchEvent(new CustomEvent('td:referral-code', { detail: result.code }));
        report.textContent = 'Referral code saved.';
      }
    } catch (error) { report.textContent = error.message; }
    finally { trigger.disabled = false; }
  });

  const withdrawal = page.querySelector('[data-streamer-withdraw]');
  if (withdrawal) {
    page.querySelector('[data-open-streamer-withdraw]').addEventListener('click', () => withdrawal.showModal());
    page.querySelector('[data-close-streamer-withdraw]').addEventListener('click', () => withdrawal.close());
  }

  const docs = page.querySelector('[data-api-docs]');
  if (docs) {
    page.querySelector('[data-open-api-docs]').addEventListener('click', () => docs.showModal());
    page.querySelector('[data-close-api-docs]').addEventListener('click', () => docs.close());
  }

  const builder = page.querySelector('[data-campaign-builder]');
  if (builder) {
    const rows = Array.from(builder.querySelectorAll('[data-prize-line]'));
    const add = builder.querySelector('[data-add-prize]');
    function totals() {
      let place = 0;
      for (const row of rows) {
        if (row.hidden) continue;
        place++;
        row.querySelector('[data-prize-label]').textContent = 'Place ' + place;
        row.querySelector('[data-remove-prize]').setAttribute('aria-label', 'Remove place ' + place);
      }
      const pool = rows.reduce((sum, row) => sum + Math.round((Number(row.querySelector('input').value) || 0) * 100), 0);
      const creator = Math.floor(pool * (100 - Number(builder.dataset.platformShare)) / 100);
      builder.querySelector('[data-pool]').textContent = usd.format(pool / 100);
      builder.querySelector('[data-creator-share]').textContent = usd.format(creator / 100);
      builder.querySelector('[data-platform-share-total]').textContent = usd.format((pool - creator) / 100);
      add.disabled = rows.every(row => !row.hidden);
    }
    builder.addEventListener('input', totals);
    builder.addEventListener('click', event => {
      if (event.target.closest('[data-add-prize]')) {
        const next = rows.find(row => row.hidden);
        if (next) {
          next.hidden = false;
          next.querySelector('input').focus();
        }
      }
      const remove = event.target.closest('[data-remove-prize]');
      if (remove) {
        const row = remove.closest('[data-prize-line]');
        row.querySelector('input').value = '';
        row.hidden = true;
        add.focus();
      }
      totals();
    });
    totals();
  }
})();
