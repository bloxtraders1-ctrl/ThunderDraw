'use strict';

(() => {
  const context = JSON.parse(document.getElementById('td-create-settings').textContent);
  const defaults = { borrow: 0, sponsor: 0, audience: 'public',
    freeBattle: context.canCreateFree && context.freeSelected ? '1' : '', minDeposit: '' };
  const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const money = cents => dollars.format(cents / 100);
  let receipt;

  function fields(payload, settings) {
    const { boxs, ...game } = payload;
    const params = new URLSearchParams({ ...game, ...settings });
    for (const [index, pack] of boxs.entries()) params.set('boxs[' + index + ']', pack);
    return params;
  }

  function signIn() {
    if (context.player) return true;
    const button = document.querySelector('[data-auth-open="signin"]');
    if (button) button.click();
    else location.assign('/en/account');
    return false;
  }

  function amount(settings, price) {
    if (settings.freeBattle) return 0;
    const full = Math.round(price * 100);
    const cents = settings.sponsor ? Math.floor(full * settings.sponsor / 100)
      : Math.ceil(full * (100 - settings.borrow) / 100);
    return cents / 100;
  }

  function options(jsx, state, setState, price, pending) {
    const { jsx: el, jsxs: group } = jsx;
    const option = (label, value) => el('option', { value, children: label }, value);
    const entry = Math.round(price * 100);
    const covered = Math.floor(entry * state.sponsor / 100);
    const paid = Math.round(amount(state, price) * 100);
    const maxSponsor = Number(context.max) || 0;
    const restricted = state.audience !== 'public' || state.sponsor > 0;
    const fundingDisabled = Boolean(context.usedToday || maxSponsor < 1);
    const change = (name, value) => setState({ ...state, [name]: value,
      ...(value && name === 'borrow' ? { sponsor: 0 } : {}),
      ...(value && name === 'sponsor' ? { borrow: 0 } : {}) });
    const term = (label, value) => group('div', {
      className: 'td-create-term', children: [
        el('span', { children: label }), el('strong', { children: value })
      ]
    });
    const freeControls = context.canCreateFree ? group('section', { className: 'td-create-panel', children: [
      group('label', { className: 'td-create-free-toggle', children: [
        el('input', { type: 'checkbox', checked: Boolean(state.freeBattle), disabled: pending,
          onChange: event => setState(event.target.checked
            ? { ...state, freeBattle: '1', borrow: 0, sponsor: 0, audience: 'public' }
            : { ...state, freeBattle: '', minDeposit: '' }) }),
        el('strong', { children: 'Free Battle' })
      ] }),
      ...(state.freeBattle ? [
        el('p', { children: 'Players enter for $0. The game reserve covers payouts.' }),
        group('label', { className: 'td-create-audience', children: [
          el('span', { children: 'Minimum approved deposits in the past 24 hours (USD)' }),
          el('input', { type: 'text', inputMode: 'decimal', placeholder: 'Optional, e.g. 50.00', value: state.minDeposit,
            disabled: pending, onChange: event => change('minDeposit', event.target.value) })
        ] })
      ] : [])
    ] }) : null;
    if (state.freeBattle) return el('div', { className: 'td-original-create-extra', children: freeControls });
    const panel = ({ label, name, min, max, description, disabled = false, note, detail }) => {
      const value = state[name];
      const on = value > 0;
      const locked = pending || disabled;
      return group('section', { className: 'td-create-panel' + (on ? ' is-active' : ''),
        'aria-label': label, children: [
          group('div', { className: 'td-create-panel-head', children: [
            group('div', { children: [
              el('h3', { children: label }),
              el('p', { children: description })
            ] }),
            el('button', { type: 'button', className: 'td-create-toggle',
              'aria-pressed': on, 'aria-label': label + ': ' + (on ? 'on' : 'off'),
              'aria-expanded': on, disabled: locked,
              onClick: () => change(name, on ? 0 : min),
              children: on ? 'On' : 'Off' })
          ] }),
          ...(on ? [group('div', { className: 'td-create-slider-wrap', children: [
            group('label', { className: 'td-create-range-label', children: [
              name === 'borrow' ? 'Borrow percentage' : 'Funding percentage',
              el('output', { children: value + '%' })
            ] }),
            el('input', { type: 'range', min, max, step: 1, value,
              disabled: locked, 'aria-label': label + ' percentage',
              'aria-valuetext': value + ' percent',
              onChange: event => change(name, Number(event.target.value)) }),
            group('div', { className: 'td-create-range-ends', children: [
              el('span', { children: min + '%' }), el('span', { children: max + '%' })
            ] }),
            el('div', { className: 'td-create-terms', children: detail })
          ] })] : []),
          ...(note ? [el('p', { className: 'td-create-note', children: note })] : [])
        ] });
    };
    const fundingNote = context.usedToday ? 'Daily funding already used. Resets at midnight UTC.'
      : maxSponsor === 50 ? 'Streamer limit: one funded battle per UTC day, up to 50%.' : '';
    return group('div', { className: 'td-original-create-extra', children: [
      freeControls,
      group('div', { className: 'td-create-section-title', children: [
        el('h2', { children: 'Battle payment settings' }),
        el('p', { children: 'Borrow and funded battle cannot be combined.' })
      ] }),
      group('div', { className: 'td-create-panels', children: [
        panel({ label: 'Borrow', name: 'borrow', min: 20, max: 80,
          description: 'Reduce your entry cost and your payout by the same percentage.',
          detail: [term('Your entry cost', money(paid)), term('Payout you keep', (100 - state.borrow) + '%')] }),
        panel({ label: 'Funded Battle', name: 'sponsor', min: 1, max: maxSponsor,
          description: 'Cover part of another player’s battle entry.',
          disabled: fundingDisabled, note: fundingNote,
          detail: [term('You fund', money(covered)), term('Player pays', money(entry - covered))] })
      ] }),
      group('div', { className: 'td-create-summary', children: [
        group('label', { className: 'td-create-audience', children: [
          el('span', { children: 'Who can open' }),
          el('select', { value: state.audience, disabled: pending,
            onChange: event => change('audience', event.target.value), children: [
              option('Anyone', 'public'), option('Private link', 'private'),
              option('Only players under my code', 'referrals')
            ] })
        ] }),
        group('div', { className: 'td-create-terms td-create-total', 'aria-live': 'polite', children: [
          term('Full entry price', money(entry)),
          term(state.sponsor ? 'Your funding amount' : 'Your entry cost', money(paid))
        ] })
      ] }),
      ...(restricted ? [el('p', { className: 'td-create-note', children: 'Create the battle to get its link.' })] : []),
      ...(state.sponsor > 0 && entry > 0 && covered === 0 ?
        [el('p', { className: 'td-create-note', role: 'status', children: 'Funding must cover at least $0.01.' })] : [])
    ] });
  }

  async function create(payload, settings) {
    const body = fields(payload, settings);
    const key = body.toString();
    if (receipt?.key !== key) receipt = { key, id: crypto.randomUUID() };
    body.set('requestId', receipt.id);
    const response = await fetch('/_saved/apiv1.sharkdraw.com/api/fight/save', { method: 'POST', body });
    const next = response.headers.get('X-Local-Battle-Location');
    if (!response.ok || !next) {
      const result = await response.json().catch(() => null);
      if (response.status < 500) receipt = undefined;
      throw Error(result?.message || 'Could not create the battle.');
    }
    location.assign(next);
  }

  function suggest(payload, state, packs, gameMode, terminal) {
    const wire = fields(payload, state);
    const lineup = packs.map(({ id, name, cover, price }) => ({ id, name, cover, cents: Math.round(price * 100) }));
    const stake = lineup.reduce((sum, pack) => sum + pack.cents, 0);
    const format = payload.person_team ? ({ 0: '2v2', 1: '3v3', 2: '2v2v2' })[payload.team_size] : 'Solo ' + payload.num;
    const mode = ({ normal: 'Normal', jackpot: 'Jackpot', team: 'Share', sprint: 'Sprint' })[gameMode];
    const settings = { ids: payload.boxs, mode, format, speed: ['Normal', 'Fast', 'Turbo'][payload.fast],
      inverted: Boolean(payload.type), lastChance: Boolean(payload.finally && terminal) };
    const setup = { settings, lineup, stake, pay: Math.ceil(stake * (100 - state.borrow) / 100), borrow: state.borrow };
    document.dispatchEvent(new CustomEvent('td:battle-draft', { detail: { setup, wire, author: context.player } }));
  }

  window.tdBattleCreate = { defaults, options, amount, create, suggest, signIn };
})();
