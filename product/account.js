'use strict';

function showAccountPane(popup, mode) {
  for (const pane of popup.querySelectorAll('[data-auth-pane]')) {
    pane.hidden = pane.dataset.authPane !== mode;
  }
  if (!popup.open) popup.showModal();
  popup.scrollTop = 0;
  const pane = popup.querySelector('[data-auth-pane]:not([hidden])');
  const first = pane?.querySelector('[data-google-signup-form] button') || pane?.querySelector('input:not([type="hidden"])');
  first?.focus({ preventScroll: true });
}

const initialAccountPopup = document.getElementById('td-auth-popup');
if (initialAccountPopup?.dataset?.authInitial && initialAccountPopup.showModal) {
  showAccountPane(initialAccountPopup, initialAccountPopup.dataset.authInitial);
  const url = new URL(location.href);
  for (const name of ['auth', 'ref', 'status']) url.searchParams.delete(name);
  history.replaceState(history.state, '', url);
}

async function changePhoto(form, button, photo) {
  const status = form.querySelector('[data-avatar-status]');
  const buttons = form.querySelectorAll('button');
  if (button.disabled) return;
  if (photo && photo.size > 1024 * 1024) {
    status.textContent = 'Choose a photo no larger than 1 MB.';
    return;
  }
  for (const control of buttons) control.disabled = true;
  try {
    const response = await fetch('/api/account/avatar', { method: photo ? 'POST' : 'DELETE', body: photo });
    if (!response.ok) {
      status.textContent = await response.text();
      return;
    }
    location.assign('/en/account');
  } catch {
    status.textContent = 'The photo could not be saved. Try again.';
  } finally {
    for (const control of buttons) control.disabled = false;
  }
}

document.addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const google = event.target.closest('[data-google-start]');
  if (google) {
    event.preventDefault();
    event.stopImmediatePropagation();
    const url = new URL('/auth/google/start', location.origin);
    url.searchParams.set('returnTo', location.pathname + location.search + location.hash);
    location.assign(url.href);
    return;
  }
  const opener = event.target.closest('[data-auth-open]');
  if (opener) {
    const popup = document.getElementById('td-auth-popup');
    if (popup?.showModal) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showAccountPane(popup, opener.dataset.authOpen);
    }
  }

}, true);

document.addEventListener('click', async event => {
  const tab = event.target.closest('[data-auth-tab]');
  if (tab) showAccountPane(tab.closest('dialog'), tab.dataset.authTab);
  const closer = event.target.closest('[data-auth-close]');
  if (closer) closer.closest('dialog').close();
  if (event.target.matches('.td-auth-dialog')) event.target.close();
  const removePhoto = event.target.closest('[data-avatar-remove]');
  if (removePhoto) await changePhoto(removePhoto.form, removePhoto);

  const copy = event.target.closest('[data-copy-invite]');
  if (copy) {
    const input = document.getElementById('td-invite-link');
    const status = document.querySelector('[data-copy-status]');
    try {
      await navigator.clipboard.writeText(input.value);
      status.textContent = 'Invite link copied.';
    } catch {
      input.focus();
      input.select();
      status.textContent = 'Press Ctrl+C or Command+C to copy your invite link.';
    }
  }
  const copyAccount = event.target.closest('[data-copy-account]');
  if (copyAccount) {
    const status = document.querySelector('[data-id-status]');
    try {
      await navigator.clipboard.writeText(copyAccount.dataset.copyAccount);
      status.textContent = 'Account ID copied.';
    } catch {
      status.textContent = 'Select the account ID to copy it manually.';
    }
  }

  const logout = event.target.closest('[data-auth-logout]');
  if (logout) {
    logout.disabled = true;
    await fetch('/auth/sign-out', { method: 'POST' }).catch(() => {});
    location.assign('/en/account');
  }
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.matches('[data-menu-invite]')) {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    const status = form.querySelector('[role="status"]');
    const input = form.elements.ref;
    submit.disabled = true;
    try {
      const response = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' },
        body: new URLSearchParams(new FormData(form)) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'The invite code could not be linked.');
      input.disabled = true;
      status.textContent = 'Invite code linked.';
      return;
    } catch (error) {
      status.textContent = error.message || 'The invite code could not be linked.';
      submit.disabled = false;
      return;
    }
  }
  if (form.matches('[data-avatar-form]')) {
    event.preventDefault();
    const photo = form.elements.photo.files[0];
    if (photo) await changePhoto(form, form.querySelector('button[type="submit"]'), photo);
    return;
  }
  if (!form.matches('form[data-thunder-auth]')) return;
  event.preventDefault();
  const submit = form.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  const error = form.querySelector('[data-auth-error]');
  error.hidden = true;
  const body = new URLSearchParams(new FormData(form));
  const googleSignup = form.hasAttribute('data-google-signup-form');
  if (googleSignup) body.set('returnTo', location.pathname + location.search + location.hash);
  try {
    const response = await fetch(form.action, {
      method: 'POST', headers: { Accept: 'application/json' }, body
    });
    const result = await response.json();
    if (googleSignup && response.ok) {
      const consentURL = new URL(result.location);
      if (consentURL.origin !== 'https://accounts.google.com') throw new Error('Invalid sign-in destination.');
      location.assign(consentURL.href);
      return;
    }
    if (response.ok && result.location === '/en/account/verify') {
      location.assign(result.location);
      return;
    }
    if (response.ok && result.location === '/en/account') {
      location.reload();
      return;
    }
    error.textContent = result.message || 'Try again in a moment.';
  } catch {
    error.textContent = 'ThunderDraw could not complete the request. Try again.';
  } finally {
    submit.disabled = false;
  }
  error.hidden = false;
});
