'use strict';

(() => {
  const drawer = document.createElement('aside');
  drawer.id = 'td-live-chat';
  drawer.className = 'td-chat-drawer';
  drawer.setAttribute('role', 'dialog');
  drawer.setAttribute('aria-labelledby', 'td-chat-title');
  drawer.hidden = true;
  drawer.innerHTML = `
    <header class="td-chat-header">
      <div><h2 id="td-chat-title">Live chat</h2><p class="td-chat-presence" data-chat-presence></p></div>
      <button type="button" class="td-ui-button td-chat-close" aria-label="Close live chat">×</button>
    </header>
    <section class="td-chat-rain" aria-labelledby="td-chat-rain-title" hidden>
      <header class="td-chat-rain-heading">
        <h3 id="td-chat-rain-title">Chat Rain</h3>
        <button type="button" class="td-chat-rain-toggle" aria-expanded="true" aria-controls="td-chat-rain-content" aria-label="Collapse Chat Rain">
          <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4 10 4-4 4 4"/></svg>
        </button>
      </header>
      <div class="td-chat-rain-slide" id="td-chat-rain-content">
        <div class="td-chat-rain-inner">
          <div class="td-chat-rain-hero">
            <strong class="td-chat-rain-amount td-chat-money"></strong>
            <div class="td-chat-rain-timer"><span>Drops in</span><time data-chat-countdown></time></div>
          </div>
          <div class="td-chat-rain-controls">
            <div class="td-chat-rain-entry">
              <span data-chat-entrants></span>
              <p class="td-chat-rain-access" data-chat-rain-access role="status" hidden></p>
            </div>
            <button type="button" class="td-ui-button td-ui-primary td-chat-join" hidden disabled>Join Rain</button>
          </div>
        </div>
      </div>
    </section>
    <div class="td-chat-scroll">
      <p class="td-chat-empty" data-chat-empty>No messages yet.</p>
      <ol class="td-chat-feed" role="log" aria-label="Chat messages"></ol>
    </div>
    <div class="td-chat-footer">
      <button type="button" class="td-chat-jump" hidden>Jump to latest</button>
      <p class="td-chat-feedback" data-chat-feedback role="status" hidden></p>
      <p class="td-chat-access" id="td-chat-access" data-chat-access hidden></p>
      <div class="td-chat-mentions" role="group" aria-label="Players to mention" hidden></div>
      <div class="td-chat-commands" role="group" aria-label="Chat commands" hidden></div>
      <form class="td-chat-form" hidden>
        <label class="td-chat-sr" for="td-chat-message">Message</label>
        <textarea id="td-chat-message" maxlength="400" rows="1" placeholder="Message" aria-describedby="td-chat-access" required></textarea>
        <button type="submit" class="td-ui-button td-ui-primary td-chat-send" aria-label="Send message">
          <span class="td-chat-send-label">Send</span>
          <span class="td-chat-cooldown" aria-hidden="true" hidden></span>
        </button>
      </form>
      <a class="td-chat-signin" href="/en/account?auth=signin" data-auth-open="signin" hidden>Sign in to chat</a>
      <div class="td-chat-tools" role="group" aria-label="Chat tools">
        <button type="button" class="td-ui-button td-chat-mention-tool" aria-label="Mention a player" title="Mention a player">@</button>
        <button type="button" class="td-ui-button td-chat-tip-tool">Tip Rain</button>
        <button type="button" class="td-ui-button td-chat-mutes-button" aria-haspopup="dialog" aria-controls="td-player-dialog" hidden>Muted Players</button>
        <button type="button" class="td-ui-button td-chat-rules-button" aria-haspopup="dialog" aria-controls="td-chat-rules">Chat Rules</button>
      </div>
    </div>`;
  document.body.append(drawer);
  const rules = document.createElement('dialog');
  rules.id = 'td-chat-rules';
  rules.className = 'td-info-dialog td-chat-rules-dialog';
  rules.setAttribute('aria-labelledby', 'td-chat-rules-title');
  rules.innerHTML = `
    <header class="td-info-header">
      <h2 id="td-chat-rules-title">Chat Rules</h2>
      <button type="button" class="td-ui-button td-info-close" aria-label="Close chat rules" autofocus>×</button>
    </header>
    <div class="td-info-body td-chat-rules-body" role="region" aria-label="Rules and eligibility" tabindex="0">
      <ol class="td-chat-conduct" role="list">
        <li><strong>No advertising competitors</strong><p>Keep competing sites, Discord invites, and unrelated promotions out of chat.</p></li>
        <li><strong>No spamming</strong><p>Wait 3 seconds between messages. Send a different message before repeating one a third time. You can suggest one battle every 5 minutes.</p></li>
        <li><strong>No toxicity</strong><p>Don’t pick fights, insult, or harass other members.</p></li>
        <li><strong>No threats</strong><p>Threats of violence, hacking, or other harm against users or staff are prohibited.</p></li>
        <li><strong>No discrimination</strong><p>Treat everyone equally, regardless of race, ethnicity, gender, sexual orientation, or personal characteristics.</p></li>
        <li><strong>No slurs</strong><p>Do not use slurs or disguise them to get around moderation.</p></li>
        <li><strong>No affiliate promotion</strong><p>Do not post referral codes, affiliate links, or links that redirect to them.</p></li>
        <li><strong>Report staff if needed</strong><p>If a staff member breaks a rule, contact an admin on <a href="https://discord.gg/2hCTvDqkg" target="_blank" rel="noopener noreferrer">Discord</a> with the relevant message or screenshot.</p></li>
      </ol>
      <section class="td-chat-rules-eligibility" aria-labelledby="td-chat-eligibility-title">
        <h3 id="td-chat-eligibility-title">Chat and Rain eligibility</h3>
        <dl class="td-chat-rules-access">
          <div><dt>Suggest a battle</dt><dd>Wager <strong class="td-chat-money">$125</strong> in the past 7 days.</dd></div>
          <div><dt>Join Chat Rain</dt><dd>A <strong class="td-chat-money">$2.50</strong> drop runs every 30 minutes. Join in the last two minutes. After joining, you can close chat. Requires <strong class="td-chat-money">$250</strong> wagered in the past 30 days.</dd></div>
          <div><dt>Tip Rain</dt><dd>Use <code>/tiprain 1.00</code> to add at least <strong class="td-chat-money">$1</strong> to the next pool. Tips carry over if nobody qualifies for a drop.</dd></div>
          <div><dt>Tip a player</dt><dd>Use <code>/tip @username 1.00</code> to send at least <strong class="td-chat-money">$1</strong> to another player.</dd></div>
        </dl>
      </section>
    </div>`;
  document.body.append(rules);

  const find = selector => drawer.querySelector(selector);
  const feed = find('.td-chat-feed');
  const scroll = find('.td-chat-scroll');
  const empty = find('[data-chat-empty]');
  const presence = find('[data-chat-presence]');
  const rain = find('.td-chat-rain');
  const rainToggle = find('.td-chat-rain-toggle');
  const rainContent = find('#td-chat-rain-content');
  const rainPreferenceKey = 'td-chat-rain-collapsed';
  let rainCollapsed = false;
  try { rainCollapsed = localStorage.getItem(rainPreferenceKey) === '1'; } catch {}
  const countdown = find('[data-chat-countdown]');
  const rainAccess = find('[data-chat-rain-access]');
  const amount = find('.td-chat-rain-amount');
  const entrants = find('[data-chat-entrants]');
  const joinButton = find('.td-chat-join');
  const jump = find('.td-chat-jump');
  const feedback = find('[data-chat-feedback]');
  const form = find('.td-chat-form');
  const access = find('[data-chat-access]');
  const input = find('#td-chat-message');
  const submit = form.querySelector('button');
  const cooldown = find('.td-chat-cooldown');
  const mentionMenu = find('.td-chat-mentions');
  const commandMenu = find('.td-chat-commands');
  const commands = [
    { label: 'Tip Rain', name: '/tiprain', example: '/tiprain amount', draft: '/tiprain ' },
    { label: 'Tip user', name: '/tip', example: '/tip @username amount', draft: '/tip @' }
  ];
  const mentionTool = find('.td-chat-mention-tool');
  const tipTool = find('.td-chat-tip-tool');
  const signIn = find('.td-chat-signin');
  const rulesButton = find('.td-chat-rules-button');
  const mutesButton = find('.td-chat-mutes-button');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const joinedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const money = cents => currency.format(cents / 100);
  const proposalLink = id => '/en/case-battles?proposal=' + encodeURIComponent(id);
  let source, launcher, clock, closing, nextRainAt, rainOpensAt, cooldownTimer;
  let moderator = false;
  let muted = false;
  let sending = false;
  let connected = false;
  let eligibility;
  let joined = false;
  let joining = false;
  let names = [];
  let cooldownUntil = 0;
  let tipDraft;

  function remember(open) {
    try {
      if (open) sessionStorage.setItem('td-live-chat', 'open');
      else sessionStorage.removeItem('td-live-chat');
    } catch {}
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function moneyText(text) {
    return text.split(/([+-]?\$\s*\d+(?:,\d{3})*(?:\.\d+)?)/g)
      .map((part, index) => index % 2 ? element('span', 'td-chat-money', part) : part);
  }

  function moneyLine(tag, className, text) {
    const line = element(tag, className);
    line.append(...moneyText(text));
    return line;
  }

  function profilePath(key) {
    return '/api/live-chat/profile/' + encodeURIComponent(key);
  }

  function roleLabel(role) {
    if (role !== 'Admin' && role !== 'Creator') return null;
    const badge = element('span', 'td-chat-role', role);
    badge.dataset.role = role.toLowerCase();
    return badge;
  }

  function profileButton(name, profile, className) {
    const button = element(profile?.key ? 'button' : 'span', className);
    if (profile?.key) {
      button.type = 'button';
      button.dataset.chatProfile = profile.key;
      button.setAttribute('aria-label', 'Open ' + name + '’s profile');
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'td-player-dialog');
    }
    return button;
  }

  function avatarFor(name, profile, clickable = true) {
    const avatar = profileButton(name, clickable && profile, 'td-chat-avatar');
    avatar.dataset.avatar = profile?.avatar ?? '';
    const parts = String(name ?? '').trim().split(/\s+/u);
    const initials = parts.slice(0, 2).map(part => Array.from(part)[0] ?? '').join('').toUpperCase();
    avatar.textContent = initials;
    if (profile?.photo) {
      const photo = element('img', '');
      photo.src = profilePath(profile.key) + '/avatar';
      photo.alt = '';
      photo.loading = 'lazy';
      photo.addEventListener('error', () => photo.remove(), { once: true });
      avatar.append(photo);
    }
    if (avatar.tagName !== 'BUTTON') avatar.setAttribute('aria-hidden', 'true');
    return avatar;
  }

  function identityFor(name, profile, includeTag = true) {
    const identity = element('span', 'td-chat-author-identity');
    const button = profileButton(name, profile, 'td-chat-author-name');
    button.textContent = name;
    identity.append(button);
    const badge = includeTag && roleLabel(profile?.role);
    if (badge) identity.append(badge);
    return identity;
  }

  function status(text, kind = '') {
    feedback.replaceChildren(...moneyText(text));
    feedback.dataset.kind = kind;
    feedback.hidden = !text;
  }

  function atEnd() {
    return scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 52;
  }

  function latest() {
    scroll.scrollTop = scroll.scrollHeight;
    jump.hidden = true;
  }

  function updateSubmit() {
    input.disabled = muted || !connected;
    input.placeholder = muted ? 'Muted in chat' : connected ? 'Message' : 'Connecting…';
    const wait = Math.ceil((cooldownUntil - Date.now()) / 1000);
    cooldown.hidden = wait <= 0;
    submit.dataset.cooldown = String(wait > 0);
    cooldown.textContent = wait > 0 ? wait + 's' : '';
    submit.disabled = input.disabled || sending || wait > 0 || !input.value.trim();
    mentionTool.disabled = tipTool.disabled = input.disabled;
    if (input.disabled) mentionMenu.hidden = commandMenu.hidden = true;
  }

  function updateJoin() {
    const ready = Boolean(eligibility && !eligibility.rainWagerLeft);
    const now = Date.now();
    const scheduled = connected && now < nextRainAt;
    const open = scheduled && now >= rainOpensAt;
    const visibilityChanged = rain.hidden === scheduled;
    const pinned = visibilityChanged && atEnd();
    rain.hidden = !scheduled;
    joinButton.hidden = !open;
    joinButton.disabled = !open || !ready || joined || joining;
    joinButton.textContent = joined ? 'Joined Rain' : joining ? 'Joining…' : 'Join Rain';
    joinButton.dataset.joined = String(joined);
    rainAccess.hidden = ready && !joined;
    if (ready && joined && rainAccess.textContent !== 'You can close chat') rainAccess.textContent = 'You can close chat';
    if (scheduled) {
      const remaining = Math.ceil((nextRainAt - now) / 1000);
      const minutes = Math.floor(remaining / 60);
      const seconds = remaining % 60;
      countdown.textContent = minutes + ':' + String(seconds).padStart(2, '0');
      countdown.dateTime = 'PT' + minutes + 'M' + seconds + 'S';
    }
    if (pinned) latest();
  }

  function applyEntry(entry) {
    if (entry.dropAt !== nextRainAt) return;
    joined = entry.joined;
    updateJoin();
  }

  function renderEligibility(current) {
    eligibility = current;
    access.hidden = !muted;
    access.textContent = muted ? 'You’ve been muted in chat.' : '';
    if (!current) {
      rainAccess.textContent = 'Sign in to check eligibility.';
    } else {
      const remaining = [
        current.rainWagerLeft && money(current.rainWagerLeft) + ' wager'
      ].filter(Boolean);
      rainAccess.replaceChildren(...moneyText(remaining.length ? remaining.join(' + ') + ' left to qualify' : ''));
    }
    updateSubmit();
    updateJoin();
  }

  function mentionContext() {
    const before = input.value.slice(0, input.selectionStart);
    const match = /(?:^|\s)@(?:"([^"]*)|([^\s@"]*))$/u.exec(before);
    return match && { query: (match[1] ?? match[2]).normalize('NFKC').toLowerCase(), start: before.lastIndexOf('@') };
  }

  function updateMentions() {
    const command = !input.disabled && /^\/[a-z]*$/i.test(input.value);
    const options = command ? commands.filter(item => item.name.startsWith(input.value.toLowerCase())) : [];
    commandMenu.replaceChildren(...options.map(item => {
      const button = element('button', '');
      button.type = 'button';
      button.dataset.command = item.name;
      button.append(element('strong', '', item.label), element('code', '', item.example));
      return button;
    }));
    commandMenu.hidden = !options.length;
    const context = !input.disabled && mentionContext();
    const matches = context ? names.filter(name => name.normalize('NFKC').toLowerCase().startsWith(context.query)).slice(0, 6) : [];
    mentionMenu.replaceChildren(...matches.map(name => {
      const button = element('button', '', '@' + name);
      button.type = 'button';
      button.dataset.chatMentionChoice = name;
      return button;
    }));
    mentionMenu.hidden = !matches.length;
  }

  function insertMention(name, replaceCurrent = false) {
    const context = replaceCurrent && mentionContext();
    const start = context ? context.start : input.selectionStart;
    const prefix = start && !/\s/u.test(input.value[start - 1]) ? ' ' : '';
    const handle = /^[\p{L}\p{N}_.-]+$/u.test(name) ? name : '"' + name + '"';
    input.setRangeText(prefix + '@' + handle + ' ', start, input.selectionEnd, 'end');
    mentionMenu.hidden = true;
    input.focus();
    updateSubmit();
  }

  function messageText(message) {
    const paragraph = element('p', '');
    let pos = 0;
    for (const match of message.text.matchAll(/(?:^|\s)@(?:"([^"\r\n]+)"|([\p{L}\p{N}_.-]+))/gu)) {
      const handle = match[1] ?? match[2];
      if (!message.mentions?.some(name => name.normalize('NFKC').toLowerCase() === handle.normalize('NFKC').toLowerCase())) continue;
      const start = match.index + match[0].indexOf('@');
      paragraph.append(...moneyText(message.text.slice(pos, start)), element('span', 'td-chat-mention', '@' + handle));
      pos = match.index + match[0].length;
    }
    paragraph.append(...moneyText(message.text.slice(pos)));
    return paragraph;
  }

  function append(message) {
    const row = element('li', message.rain ? 'td-chat-drop' : message.rainTip || message.playerTip ? 'td-chat-tip'
      : message.battle ? 'td-chat-battle' : 'td-chat-line');
    row.dataset.id = message.id;
    if (message.rain) {
      const heading = element('div', 'td-chat-drop-heading');
      heading.append(element('strong', '', 'Rain paid'));
      const result = element('div', 'td-chat-rain-result');
      const summary = element('div', 'td-chat-rain-breakdown');
      summary.append(element('span', '', message.rain.count + (message.rain.count === 1 ? ' player paid' : ' players paid')));
      if (message.rain.tipped) {
        summary.append(moneyLine('span', '', money(message.rain.tipped) + ' in tips'));
      }
      result.append(summary, element('strong', 'td-rain-total td-chat-money', money(message.rain.cents)));
      row.append(heading, result);
      const shares = element('ul', 'td-chat-shares');
      shares.setAttribute('aria-label', 'Rain recipients');
      for (const share of message.rain.shares) {
        const item = element('li', '');
        const member = element('div', 'td-chat-rain-member');
        member.append(avatarFor(share.author, share.profile, false), identityFor(share.author, share.profile, false));
        item.append(member, element('strong', 'td-chat-money', '+' + money(share.cents)));
        shares.append(item);
      }
      row.append(shares);
      if (message.rain.count > message.rain.shares.length) {
        row.append(element('p', 'td-chat-drop-more', 'And ' + (message.rain.count - message.rain.shares.length) + ' more'));
      }
    } else if (message.rainTip || message.playerTip) {
      const tip = message.rainTip ?? message.playerTip;
      row.dataset.rainTip = String(Boolean(message.rainTip));
      const detail = element('div', 'td-chat-tip-detail');
      const heading = element('div', 'td-chat-message-head');
      heading.append(identityFor(tip.author, tip.profile));
      const receipt = element('div', 'td-chat-tip-receipt');
      const target = element('div', 'td-chat-tip-target');
      if (tip.recipient) {
        target.append(document.createTextNode('Tipped '), identityFor(tip.recipient, tip.recipientProfile, false));
      } else target.textContent = 'Tipped Chat Rain';
      receipt.append(target, element('strong', 'td-chat-tip-amount td-chat-money', money(tip.cents)));
      detail.append(heading, receipt);
      row.append(avatarFor(tip.author, tip.profile), detail);
    } else if (message.battle) {
      const setup = message.battle;
      const header = element('div', 'td-chat-drop-heading');
      header.append(element('strong', '', setup.win ? 'Battle win' : 'Battle suggestion'));
      const summary = element('p', '', [setup.mode, setup.format, setup.rounds + (setup.rounds === 1 ? ' round' : ' rounds')].filter(Boolean).join(' · '));
      const details = element('div', 'td-chat-battle-details');
      details.append(identityFor(setup.caller, setup.profile));
      if (setup.win) details.append(moneyLine('strong', 'td-chat-win-amount', winAmount(setup.win)));
      const price = element('div', 'td-chat-battle-price');
      price.append(moneyLine('strong', '', (setup.borrow ? 'You pay ' : 'Entry ') + money(setup.pay ?? setup.stake)),
        element('span', setup.commission > 5 ? 'td-chat-price-warning' : '', setup.commission ? setup.commission + '% commission' : 'No commission'));
      const review = element('a', 'td-chat-battle-review', 'Review setup →');
      review.href = proposalLink(message.id);
      review.dataset.chatBattleReview = message.id;
      row.append(header, details, summary);
      if (setup.packs?.length) {
        const packs = element('div', 'td-chat-battle-packs');
        for (const pack of setup.packs) {
          const figure = element('figure', '');
          const art = element('div', 'td-chat-suggestion-art');
          art.append(packCover(pack));
          if (pack.count > 1) art.append(element('span', 'td-chat-pack-count', '×' + pack.count));
          const caption = element('figcaption', '');
          caption.append(element('strong', 'td-chat-money', money(pack.cents)), element('span', '', pack.name));
          figure.append(art, caption);
          packs.append(figure);
        }
        row.append(packs);
      }
      row.append(price, review);
    } else {
      const avatar = avatarFor(message.author, message.profile);
      const body = element('div', 'td-chat-message-body');
      const heading = element('div', 'td-chat-message-head');
      heading.append(identityFor(message.author, message.profile));
      if (moderator) {
        if (message.author === 'Private player' && !message.profile) {
          const moderate = element('button', 'td-chat-moderate', 'Moderate');
          moderate.type = 'button';
          moderate.addEventListener('click', () => openPlayer('/api/live-chat/moderation/' + encodeURIComponent(message.id), moderate, true));
          heading.append(moderate);
        }
        const remove = element('button', 'td-chat-remove', '×');
        remove.type = 'button';
        remove.dataset.chatRemove = message.id;
        remove.setAttribute('aria-label', 'Remove message from ' + message.author);
        remove.title = 'Remove message';
        heading.append(remove);
      }
      body.append(heading, messageText(message));
      row.append(avatar, body);
      if (message.profile?.key) {
        row.dataset.author = message.profile.key;
        row.dataset.timestamp = String(message.timestamp);
      }
    }
    feed.append(row);
    groupMessage(row);
    if (feed.childElementCount > 100) {
      feed.firstElementChild.remove();
      groupMessage(feed.firstElementChild);
    }
    empty.hidden = true;
  }

  function groupMessage(row) {
    if (!row?.dataset.author) return;
    const previous = row.previousElementSibling;
    const elapsed = Number(row.dataset.timestamp) - Number(previous?.dataset.timestamp);
    row.toggleAttribute('data-chat-continuation', previous?.dataset.author === row.dataset.author && elapsed >= 0 && elapsed < 90_000);
  }

  function sessionEnded() {
    source?.close();
    source = undefined;
    connected = false;
    muted = false;
    mutesButton.hidden = true;
    joined = false;
    names = [];
    entrants.textContent = '';
    amount.textContent = '';
    renderEligibility(undefined);
    form.hidden = true;
    signIn.hidden = false;
    presence.textContent = '';
    feed.replaceChildren();
    empty.textContent = 'Sign in to see the conversation.';
    empty.hidden = false;
    nextRainAt = undefined;
    rainOpensAt = undefined;
  }

  function connect() {
    presence.textContent = 'Connecting…';
    source = new EventSource('/api/live-chat/events');
    source.addEventListener('room', event => {
      const room = JSON.parse(event.data);
      moderator = room.moderator;
      mutesButton.hidden = !moderator;
      muted = Boolean(room.muted);
      drawer.toggleAttribute('data-moderator', moderator);
      connected = true;
      renderEligibility(room.eligibility);
      feed.replaceChildren();
      empty.textContent = 'No messages yet.';
      empty.hidden = Boolean(room.messages.length);
      for (const message of room.messages) append(message);
      latest();
    });
    source.addEventListener('eligibility', event => renderEligibility(JSON.parse(event.data)));
    source.addEventListener('mute', event => {
      muted = Boolean(JSON.parse(event.data).muted);
      renderEligibility(eligibility);
      status('');
    });
    source.addEventListener('presence', event => {
      const pinned = atEnd();
      const room = JSON.parse(event.data);
      presence.textContent = room.online + ' in chat';
      if (nextRainAt !== room.nextRainAt) joined = false;
      nextRainAt = room.nextRainAt;
      rainOpensAt = room.rainOpensAt;
      names = room.names ?? [];
      amount.textContent = money(room.rainCents);
      entrants.textContent = room.entered ? room.entered + (room.entered === 1 ? ' player joined' : ' players joined') : 'No entries yet';
      updateJoin();
      if (pinned) latest();
    });
    source.addEventListener('entry', event => applyEntry(JSON.parse(event.data)));
    source.addEventListener('mention', event => {
      const { id, author } = JSON.parse(event.data);
      const row = [...feed.children].find(item => item.dataset.id === id);
      if (row) row.dataset.mentioned = 'true';
      status(author + ' mentioned you.', 'mention');
    });
    source.addEventListener('message', event => {
      const pinned = atEnd();
      append(JSON.parse(event.data));
      if (pinned) latest();
      else jump.hidden = false;
    });
    source.addEventListener('removed', event => {
      const { id } = JSON.parse(event.data);
      for (const row of feed.children) {
        if (row.dataset.id === id) {
          const next = row.nextElementSibling;
          row.remove();
          groupMessage(next);
          break;
        }
      }
      empty.hidden = Boolean(feed.childElementCount);
    });
    source.addEventListener('reward', event => {
      const { id, cents } = JSON.parse(event.data);
      const row = [...feed.children].find(item => item.dataset.id === id);
      const pinned = atEnd();
      if (row && !row.querySelector('.td-chat-rain-earned')) {
        const paid = element('div', 'td-chat-rain-earned');
        paid.append(element('span', '', 'Your share'), element('strong', 'td-chat-money', '+' + money(cents)));
        row.append(paid);
        if (pinned) latest();
      }
      if (!row || !pinned) status('Chat Rain added ' + money(cents) + ' to your balance.', 'reward');
      window.dispatchEvent(new CustomEvent('td:game-balance'));
    });
    source.addEventListener('tip-reward', event => {
      const { cents, author } = JSON.parse(event.data);
      status(author + ' tipped you ' + money(cents) + '.', 'reward');
      window.dispatchEvent(new CustomEvent('td:game-balance'));
    });
    source.addEventListener('signed-out', sessionEnded);
    source.onerror = () => {
      connected = false;
      updateSubmit();
      updateJoin();
      if (source?.readyState === EventSource.CLOSED) sessionEnded();
      else presence.textContent = 'Reconnecting…';
    };
  }

  function show(button, focus) {
    if (closing) {
      clearTimeout(closing);
      closing = undefined;
      drawer.removeAttribute('data-closing');
    } else if (!drawer.hidden) return;
    launcher = button;
    launcher.setAttribute('aria-expanded', 'true');
    drawer.hidden = false;
    document.documentElement.classList.add('td-chat-open');
    const signedIn = launcher.hasAttribute('data-chat-signed-in');
    form.hidden = !signedIn;
    signIn.hidden = signedIn;
    status('');
    jump.hidden = true;
    if (signedIn) {
      if (!source) connect();
      clearInterval(clock);
      clock = setInterval(updateJoin, 1000);
      updateSubmit();
    } else sessionEnded();
    if (focus) find('.td-chat-close').focus({ preventScroll: true });
    remember(true);
  }

  function hide(restoreFocus = true) {
    if (drawer.hidden || closing) return;
    launcher?.setAttribute('aria-expanded', 'false');
    document.documentElement.classList.remove('td-chat-open');
    source?.close();
    source = undefined;
    connected = false;
    updateJoin();
    clearInterval(clock);
    remember(false);
    const finish = () => {
      closing = undefined;
      drawer.hidden = true;
      drawer.removeAttribute('data-closing');
      if (restoreFocus) launcher?.focus({ preventScroll: true });
    };
    if (motion.matches) finish();
    else {
      drawer.setAttribute('data-closing', '');
      closing = setTimeout(finish, 190);
    }
  }

  async function post(fields) {
    const response = await fetch('/api/live-chat', { method: 'POST', body: new URLSearchParams(fields) });
    if (response.status === 401) sessionEnded();
    const result = await response.json();
    if (!response.ok && result.muted === true) {
      muted = true;
      renderEligibility(eligibility);
    }
    if (result.eligibility) renderEligibility(result.eligibility);
    if (result.retryAfterMs) {
      cooldownUntil = Date.now() + result.retryAfterMs;
      clearInterval(cooldownTimer);
      cooldownTimer = setInterval(() => {
        updateSubmit();
        if (Date.now() >= cooldownUntil) clearInterval(cooldownTimer);
      }, 200);
      updateSubmit();
    }
    if (!response.ok) throw Error(result.message);
    return result;
  }

  const proposalDialog = document.createElement('dialog');
  proposalDialog.className = 'td-info-dialog td-chat-proposal-dialog';
  proposalDialog.setAttribute('aria-labelledby', 'td-chat-proposal-title');
  proposalDialog.innerHTML = `
    <header class="td-info-header">
      <h2 id="td-chat-proposal-title"></h2>
      <button class="td-ui-button td-info-close" type="button" aria-label="Close battle suggestion" autofocus>×</button>
    </header>
    <div class="td-info-body td-chat-proposal-body" tabindex="0"></div>`;
  document.body.append(proposalDialog);
  const proposalBody = proposalDialog.querySelector('.td-chat-proposal-body');
  let proposalView;

  function openProposal(title) {
    const view = { feedback: element('p', 'td-chat-proposal-status', 'Loading…') };
    view.feedback.setAttribute('role', 'status');
    proposalView = view;
    proposalDialog.querySelector('h2').textContent = title;
    proposalBody.replaceChildren(view.feedback);
    window.tdInfoDialog.open(proposalDialog);
    return view;
  }

  function setupName(settings) {
    return [settings.mode, settings.format, settings.speed + ' speed',
      settings.inverted && 'Crazy', settings.lastChance && settings.mode !== 'Terminal' && 'Last Chance'].filter(Boolean).join(' · ');
  }

  function packCover(pack) {
    const img = element('img', '');
    img.src = pack.cover?.startsWith('/') ? pack.cover : '/bolt.webp';
    img.alt = '';
    img.decoding = 'async';
    return img;
  }

  function winAmount(win) {
    return money(win.cash) + (win.credit ? ' cash + ' + money(win.credit) + ' play credit' : ' won');
  }

  function setupDetails(setup, split) {
    const details = element('div', 'td-chat-setup');
    const label = element('p', '', setupName(setup.settings));
    const list = element('ol', 'td-chat-setup-lineup');
    const groups = [];
    for (const item of setup.lineup) {
      const previous = groups[groups.length - 1];
      if (previous && previous.item.id === item.id && previous.item.name === item.name && previous.item.cents === item.cents) previous.count++;
      else groups.push({ item, count: 1 });
    }
    for (const { item, count } of groups) {
      const row = element('li', '');
      const art = element('div', 'td-chat-setup-art');
      art.append(packCover(item));
      if (count > 1) art.append(element('small', '', '×' + count));
      const pack = element('div', 'td-chat-setup-pack');
      pack.append(element('span', '', item.name), moneyLine('strong', '', money(item.cents) + (count > 1 ? ' each' : '')));
      row.append(art, pack);
      list.append(row);
    }
    if (groups.length > 3) list.tabIndex = 0;
    list.setAttribute('aria-label', 'Pack opening order');
    const total = element('div', 'td-chat-setup-total');
    total.append(moneyLine('span', '', setup.borrow ? 'Full entry ' + money(setup.stake) : 'Battle entry'),
      moneyLine('strong', '', setup.borrow ? 'You pay ' + money(setup.pay) : money(setup.stake)));
    details.append(label, list, total);
    if (setup.borrow) {
      details.append(element('p', 'td-chat-borrow-terms', setup.borrow + '% borrowed · You keep ' +
        (100 - setup.borrow) + '% of any payout before commission.'));
    }
    if (split !== undefined) details.append(commissionTerms(split));
    return details;
  }

  function commissionTerms(percent) {
    const terms = element('div', 'td-chat-commission');
    terms.append(element('strong', '', percent ? percent + '% commission' : 'No commission'));
    if (percent) terms.append(element('span', '', 'Caller gets ' + percent + '% of your profit after entry cost.'));
    if (percent > 5) {
      terms.classList.add('td-chat-commission-high');
      terms.append(element('small', '', 'High commission'));
    }
    return terms;
  }

  function proposalButton(label, primary = false) {
    const button = element('button', primary ? 'td-ui-button td-ui-primary td-chat-proposal-primary' : 'td-ui-button td-chat-proposal-secondary', label);
    button.type = 'button';
    return button;
  }

  function copyButton(label, value, view) {
    const button = proposalButton(label);
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(value);
        view.feedback.textContent = 'Copied.';
      } catch {
        const copy = element('textarea', 'td-chat-copy-text');
        copy.readOnly = true;
        copy.value = value;
        copy.setAttribute('aria-label', label);
        view.feedback.replaceChildren(document.createTextNode('Select and copy the text below.'), copy);
        copy.select();
      }
    });
    return button;
  }

  const playerDialog = document.createElement('dialog');
  playerDialog.id = 'td-player-dialog';
  playerDialog.className = 'td-info-dialog td-player-dialog';
  playerDialog.setAttribute('aria-labelledby', 'td-player-title');
  playerDialog.innerHTML = `
    <header class="td-info-header">
      <h2 id="td-player-title">Player profile</h2>
      <button class="td-ui-button td-info-close" type="button" aria-label="Close player profile" autofocus>×</button>
    </header>
    <div class="td-info-body td-player-body" tabindex="0"></div>
    <footer class="td-player-footer" hidden></footer>`;
  document.body.append(playerDialog);
  const playerBody = playerDialog.querySelector('.td-player-body');
  const playerFooter = playerDialog.querySelector('.td-player-footer');
  const gameNames = {
    battles: 'Case Battles', packs: 'Mystery Boxes', coinflip: 'Coinflip', limbo: 'Limbo', mines: 'Mines',
    towers: 'Towers', keno: 'Keno', blackjack: 'Blackjack', upgrader: 'Item Upgrader'
  };
  let currentPlayerRequest;

  function stat(label, value) {
    const tile = element('div', '');
    tile.append(element('dt', '', label), moneyLine('dd', '', value));
    return tile;
  }

  function playerTipForm(profile, feedback, tipButton) {
    const tipForm = element('form', 'td-player-tip-form');
    tipForm.id = 'td-player-tip-form';
    tipForm.hidden = true;
    const label = element('label', '', 'Tip amount (USD)');
    label.htmlFor = 'td-player-tip-amount';
    const amountField = element('input', '');
    amountField.id = label.htmlFor;
    amountField.type = 'text';
    amountField.inputMode = 'decimal';
    amountField.placeholder = '1.00';
    amountField.required = true;
    const sendTip = proposalButton('Send tip', true);
    sendTip.type = 'submit';
    const controls = element('div', 'td-player-tip-controls');
    controls.append(amountField, sendTip);
    const privacyLabel = element('label', 'td-player-tip-privacy');
    const hideTip = element('input', '');
    hideTip.type = 'checkbox';
    privacyLabel.append(hideTip, document.createTextNode('Hide tip from chat'));
    tipForm.append(label, controls, privacyLabel);
    tipButton.setAttribute('aria-controls', tipForm.id);
    tipButton.setAttribute('aria-expanded', 'false');
    function showTipForm(open) {
      tipForm.hidden = !open;
      tipButton.textContent = open ? 'Cancel tip' : 'Tip player';
      tipButton.setAttribute('aria-expanded', String(open));
    }
    tipButton.addEventListener('click', () => {
      showTipForm(tipForm.hidden);
      feedback.textContent = '';
      if (!tipForm.hidden) amountField.focus();
    });

    let request;
    tipForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (sendTip.disabled) return;
      const value = amountField.value.trim();
      if (!/^\d+(?:\.\d{1,2})?$/.test(value) || Number(value) < 1) {
        feedback.replaceChildren(...moneyText('Enter at least $1.00 with up to two decimal places.'));
        amountField.focus();
        return;
      }
      const message = '/tip #' + profile.playerId + ' ' + value;
      if (request?.message !== message) request = { message, requestId: crypto.randomUUID() };
      sendTip.disabled = true;
      tipButton.disabled = true;
      amountField.readOnly = true;
      feedback.textContent = 'Sending tip…';
      try {
        const { tipped } = await post({ ...request, hideTip: hideTip.checked ? '1' : '0' });
        feedback.replaceChildren(...moneyText(money(tipped) + ' sent to ' + profile.name + '.'));
        showTipForm(false);
        amountField.value = '';
        request = undefined;
        window.dispatchEvent(new CustomEvent('td:game-balance'));
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        sendTip.disabled = false;
        tipButton.disabled = false;
        amountField.readOnly = false;
        if (tipForm.hidden && playerDialog.open && tipButton.isConnected) tipButton.focus();
      }
    });
    return tipForm;
  }

  function muteControl(profile, feedback, onChange) {
    const row = element('div', 'td-player-moderation');
    const label = element('span', '', '');
    const button = proposalButton('', false);
    const render = () => {
      label.textContent = onChange ? profile.name : profile.muted ? 'Muted in chat' : 'Chat moderation';
      button.textContent = profile.muted ? 'Unmute player' : 'Mute player';
    };
    button.addEventListener('click', async () => {
      button.disabled = true;
      feedback.textContent = '';
      try {
        const result = await post({ action: profile.muted ? 'unmute' : 'mute', player: profile.key });
        profile.muted = result.muted;
        render();
        feedback.textContent = profile.muted ? profile.name + ' was muted.' : profile.name + ' was unmuted.';
        onChange?.(row);
      } catch (error) { feedback.textContent = error.message; }
      finally { button.disabled = false; }
    });
    render();
    row.append(label, button);
    return row;
  }

  function profileContent(profile, feedback) {
    const account = element('div', 'td-player-identity');
    const nameArea = element('div', 'td-player-name-area');
    const heading = element('div', 'td-player-name');
    heading.append(element('h3', '', profile.name));
    const badge = roleLabel(profile.role);
    if (badge) heading.append(badge);
    const rank = element('span', 'td-player-rank', profile.rank);
    rank.dataset.rank = profile.rankFamily;
    const date = Number.isFinite(profile.joinedAt) ? 'Joined ' + joinedDate.format(profile.joinedAt) : '';
    const meta = element('div', 'td-player-meta');
    meta.append(rank);
    if (date) meta.append(element('span', '', date));
    if (profile.referral === 'referred') meta.append(element('span', '', 'Under your code'));
    nameArea.append(heading, meta);
    account.append(avatarFor(profile.name, profile, false), nameArea);

    const wager = element('dl', 'td-player-wager');
    wager.append(stat('Qualifying wager', profile.wagered));
    const play = element('dl', 'td-player-play');
    const tracked = profile.tracked;
    play.append(stat('Recorded bets', (tracked?.bets ?? 0).toLocaleString()),
      stat('Biggest net win', Number.isSafeInteger(tracked?.bestProfit) ? money(tracked.bestProfit) : '—'),
      stat('Most played', gameNames[tracked?.favorite] ?? '—'));

    const actions = element('div', 'td-player-actions');
    const copy = copyButton('Copy ID', profile.playerId, { feedback });
    const idGroup = element('div', 'td-player-id');
    idGroup.append(element('code', '', profile.playerId), copy);
    copy.classList.add('td-ui-button');
    const tip = proposalButton('Tip Player', true);
    const own = profile.referral === 'self';
    tip.disabled = own;
    const footer = [actions];
    if (own) {
      footer.push(element('p', 'td-player-tip-note', 'Tips are available on other players’ profiles.'));
    } else {
      footer.unshift(playerTipForm(profile, feedback, tip));
    }
    actions.append(idGroup, tip);
    if (typeof profile.muted === 'boolean') footer.push(muteControl(profile, feedback));
    const stats = element('div', 'td-player-stats');
    stats.append(wager, play);
    if (tracked?.hasSavedHistory) stats.append(element('p', 'td-player-tracking', 'Includes saved play history'));
    else if (!tracked?.bets) stats.append(element('p', 'td-player-tracking', 'No saved bets yet'));
    playerBody.replaceChildren(account, stats);
    playerFooter.replaceChildren(...footer, feedback);
    playerFooter.hidden = false;
  }

  function preparePlayerDialog(title, loading, trigger) {
    playerDialog.querySelector('h2').textContent = title;
    playerDialog.querySelector('.td-info-close').setAttribute('aria-label', 'Close ' + title);
    const feedback = element('p', 'td-chat-proposal-status', loading);
    feedback.setAttribute('role', 'status');
    playerFooter.hidden = true;
    playerFooter.replaceChildren();
    playerBody.replaceChildren(feedback);
    currentPlayerRequest = feedback;
    window.tdInfoDialog.open(playerDialog, trigger);
    return feedback;
  }

  async function openPlayer(key, trigger, moderationOnly = false) {
    const feedback = preparePlayerDialog(moderationOnly ? 'Chat moderation' : 'Player profile', 'Loading player…', trigger);
    try {
      const response = await fetch(moderationOnly ? key : profilePath(key));
      const profile = await response.json();
      if (currentPlayerRequest !== feedback) return;
      if (!response.ok) throw Error(profile.message || 'Could not load this profile.');
      feedback.textContent = '';
      if (moderationOnly) {
        playerBody.replaceChildren(element('h3', '', profile.name));
        playerFooter.replaceChildren(muteControl(profile, feedback), feedback);
        playerFooter.hidden = false;
      } else profileContent(profile, feedback);
    } catch (error) { feedback.textContent = error.message; }
  }

  mutesButton.addEventListener('click', async () => {
    const feedback = preparePlayerDialog('Muted Players', 'Loading muted players…', mutesButton);
    try {
      const response = await fetch('/api/live-chat/mutes');
      const { players, message } = await response.json();
      if (currentPlayerRequest !== feedback) return;
      if (!response.ok) throw Error(message || 'Could not load muted players.');
      const empty = element('p', 'td-player-tracking', 'No muted players');
      const list = element('div', 'td-chat-mutes');
      const updateEmpty = () => { empty.hidden = Boolean(list.childElementCount); };
      for (const player of players) list.append(muteControl(player, feedback, row => {
        const next = row.nextElementSibling ?? row.previousElementSibling;
        row.remove();
        updateEmpty();
        (next?.querySelector('button') ?? playerDialog.querySelector('.td-info-close')).focus();
      }));
      updateEmpty();
      feedback.textContent = '';
      playerBody.replaceChildren(list, empty, feedback);
    } catch (error) { feedback.textContent = error.message; }
  });
  playerDialog.addEventListener('close', () => {
    if (!playerDialog.open) currentPlayerRequest = undefined;
  });

  async function reviewProposal(id) {
    const view = openProposal('Review battle suggestion');
    try {
      const response = await fetch('/api/live-chat/battle/' + encodeURIComponent(id));
      const data = await response.json();
      if (proposalView !== view) return;
      if (response.status === 401) {
        view.feedback.textContent = 'Sign in to review this suggestion.';
        const login = element('a', 'td-chat-battle-review', 'Sign in');
        login.href = '/en/account?auth=signin';
        login.dataset.authOpen = 'signin';
        login.addEventListener('click', () => proposalDialog.close());
        proposalBody.append(login);
        return;
      }
      if (!response.ok) throw Error(data.message);
      const setup = data.suggestion;
      const controls = element('div', 'td-chat-proposal-actions');
      const accept = proposalButton('Accept and open battle', true);
      controls.append(copyButton('Copy link', location.origin + proposalLink(id), view), accept);
      view.feedback.textContent = '';
      accept.addEventListener('click', async () => {
        accept.disabled = true;
        view.feedback.textContent = 'Opening your copy…';
        try {
          const run = await post({ action: 'accept-battle', id, stake: setup.stake, commission: setup.commission, borrow: setup.borrow ?? 0 });
          location.assign('/en/case-battles/' + run.id);
        } catch (error) {
          view.feedback.textContent = error.message;
          accept.disabled = false;
        }
      });
      const fundingNote = setup.commission || setup.borrow ? 'Uses your cash balance. ' : '';
      const from = element('p', 'td-chat-proposal-caller');
      from.append(document.createTextNode('Suggested by '), identityFor(setup.caller, setup.profile));
      const context = [from];
      if (setup.win) {
        const replay = moneyLine('a', 'td-chat-win-link', winAmount(setup.win) + ' · View result');
        replay.href = '/en/case-battles/' + setup.win.id;
        context.push(replay);
      }
      proposalBody.replaceChildren(...context, setupDetails(setup, setup.commission),
        element('p', 'td-chat-proposal-caller', fundingNote + 'Entry is charged when you start.'), controls, view.feedback);
    } catch (error) { view.feedback.textContent = error.message; }
  }

  async function shareWin(id) {
    const view = openProposal('Share battle win');
    try {
      const response = await fetch('/_local/battle/' + encodeURIComponent(id));
      if (!response.ok) throw Error('This battle is unavailable.');
      const battle = await response.json();
      if (proposalView !== view) return;
      if (!battle.canShareWin) throw Error('Choose a battle you won.');
      const lineup = battle.config.ids.map(packId => battle.art[packId]);
      const stake = lineup.reduce((sum, item) => sum + item.cents, 0);
      const borrow = battle.borrow ?? 0;
      const setup = { settings: battle.config, lineup, stake, borrow, pay: Math.ceil(stake * (100 - borrow) / 100),
        win: { cash: (battle.borrowing?.payout ?? battle.funding?.cashPayout ?? battle.result.payouts[0]) - (battle.commissionPaid ?? 0),
          credit: battle.funding?.promoPayout ?? 0 }
      };
      composeSuggestion(view, setup, battle.suggestionAuthor, { action: 'share-win', roomId: id });
    } catch (error) { view.feedback.textContent = error.message; }
  }

  function composeSuggestion(view, setup, author, fields) {
    const compose = element('form', 'td-chat-proposal-form');
    const label = element('label', '', 'Caller commission (%)');
    const rate = element('input', '');
    rate.type = 'number';
    rate.min = 0;
    rate.max = 50;
    rate.step = 1;
    rate.value = 0;
    rate.required = true;
    label.append(rate);
    const terms = element('div', '');
    const updateTerms = () => terms.replaceChildren(commissionTerms(Number(rate.value)));
    rate.addEventListener('input', updateTerms);
    updateTerms();
    const controls = element('div', 'td-chat-proposal-actions');
    const copy = [setupName(setup.settings), ...setup.lineup.map(item => item.name + ' · ' + money(item.cents)),
      'Entry · ' + money(setup.pay ?? setup.stake)].join('\n');
    const share = proposalButton('Post in chat', true);
    share.type = 'submit';
    controls.append(copyButton('Copy setup', copy, view), share);
    compose.append(label, terms, element('p', 'td-chat-proposal-caller', 'Posting as ' + author + ' in live chat.'), controls);
    view.feedback.textContent = '';
    proposalBody.replaceChildren(...(setup.win ? [moneyLine('p', 'td-chat-win-link', winAmount(setup.win))] : []),
      setupDetails(setup), compose, view.feedback);
    compose.addEventListener('submit', async event => {
      event.preventDefault();
      if (share.disabled) return;
      share.disabled = true;
      rate.disabled = true;
      view.feedback.textContent = 'Posting…';
      try {
        const result = await post({ ...fields, commission: rate.value });
        view.feedback.textContent = 'Posted in live chat.';
        share.replaceWith(copyButton('Copy suggestion link', location.origin + proposalLink(result.suggestion.id), view));
        const launcher = document.querySelector('[data-chat-open]');
        if (launcher && drawer.hidden && proposalView === view) show(launcher, false);
      } catch (error) {
        view.feedback.textContent = error.message;
        share.disabled = false;
        rate.disabled = false;
      }
    });
  }
  document.addEventListener('td:battle-draft', async event => {
    const { setup, wire, author } = event.detail;
    const view = openProposal('Suggest a battle');
    const fields = { ...Object.fromEntries(wire), battleMode: setup.settings.mode };
    try {
      const quote = await post({ ...fields, action: 'quote-draft' });
      if (proposalView === view) composeSuggestion(view, quote.setup, author, { ...fields, action: 'suggest-draft' });
    } catch (error) { view.feedback.textContent = error.message; }
  });

  proposalDialog.addEventListener('close', () => { proposalView = undefined; });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const message = input.value;
    sending = true;
    updateSubmit();
    status('');
    try {
      const isTip = /^\s*\/(?:tiprain|tip)(?:\s|$)/i.test(message);
      if (isTip && tipDraft?.message !== message) tipDraft = { message, requestId: crypto.randomUUID() };
      const result = await post(isTip ? tipDraft : { message });
      if (result.tipped) {
        tipDraft = undefined;
        window.dispatchEvent(new CustomEvent('td:game-balance'));
      }
      if (input.value === message) input.value = '';
    } catch (error) { status(error.message, 'error'); }
    finally {
      sending = false;
      updateSubmit();
      updateMentions();
    }
  });
  input.addEventListener('input', () => { updateSubmit(); updateMentions(); });
  input.addEventListener('keydown', event => {
    const menu = !commandMenu.hidden ? commandMenu : !mentionMenu.hidden ? mentionMenu : null;
    if (menu && event.key === 'ArrowDown') {
      event.preventDefault();
      menu.firstElementChild?.focus();
      return;
    }
    if (menu && event.key === 'Escape') {
      event.stopPropagation();
      menu.hidden = true;
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!commandMenu.hidden) commandMenu.firstElementChild?.click();
      else if (!submit.disabled) form.requestSubmit(submit);
    }
  });
  commandMenu.addEventListener('click', event => {
    const selection = commands.find(item => item.name === event.target.closest('[data-command]')?.dataset.command);
    if (!selection) return;
    input.value = selection.draft;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    updateSubmit();
    updateMentions();
  });
  commandMenu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      commandMenu.hidden = true;
      input.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      (event.key === 'ArrowDown' ? event.target.nextElementSibling : event.target.previousElementSibling)?.focus();
    }
  });
  mentionTool.addEventListener('click', () => {
    const start = input.selectionStart;
    input.setRangeText(start && !/\s/u.test(input.value[start - 1]) ? ' @' : '@', start, input.selectionEnd, 'end');
    input.focus();
    updateMentions();
    updateSubmit();
  });
  mentionMenu.addEventListener('click', event => {
    const name = event.target.closest('[data-chat-mention-choice]')?.dataset.chatMentionChoice;
    if (name) insertMention(name, true);
  });
  mentionMenu.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    mentionMenu.hidden = true;
    input.focus();
  });
  tipTool.addEventListener('click', () => {
    if (input.value && !/^\/tiprain\s/i.test(input.value)) {
      status('Finish your message, then use /tiprain followed by an amount such as 1.00.');
      return;
    }
    if (!input.value) input.value = '/tiprain ';
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    updateSubmit();
    updateMentions();
  });
  function renderRainCollapse() {
    rain.toggleAttribute('data-collapsed', rainCollapsed);
    rainToggle.setAttribute('aria-expanded', String(!rainCollapsed));
    rainToggle.setAttribute('aria-label', rainCollapsed ? 'Expand Chat Rain' : 'Collapse Chat Rain');
    rainContent.inert = rainCollapsed;
  }
  renderRainCollapse();
  rainToggle.addEventListener('click', () => {
    const pinned = atEnd();
    rainCollapsed = !rainCollapsed;
    renderRainCollapse();
    try { localStorage.setItem(rainPreferenceKey, rainCollapsed ? '1' : '0'); } catch {}
    if (pinned) requestAnimationFrame(latest);
  });
  joinButton.addEventListener('click', async () => {
    joining = true;
    status('');
    updateJoin();
    try { applyEntry((await post({ action: 'join', dropAt: nextRainAt })).entry); }
    catch (error) { status(error.message, 'error'); }
    finally { joining = false; updateJoin(); }
  });
  feed.addEventListener('click', async event => {
    const button = event.target.closest('[data-chat-remove]');
    if (!button || button.disabled) return;
    button.disabled = true;
    try { await post({ action: 'remove', id: button.dataset.chatRemove }); }
    catch (error) {
      status(error.message, 'error');
      button.disabled = false;
    }
  });
  find('.td-chat-close').addEventListener('click', () => hide());
  rulesButton.addEventListener('click', () => window.tdInfoDialog.open(rules, rulesButton));
  jump.addEventListener('click', latest);
  scroll.addEventListener('scroll', () => { if (atEnd()) jump.hidden = true; }, { passive: true });
  document.addEventListener('click', event => {
    const player = event.target.closest('[data-chat-profile]');
    if (player) {
      void openPlayer(player.dataset.chatProfile, player);
      return;
    }
    const suggestion = event.target.closest('[data-chat-battle-review], [data-battle-share]');
    if (suggestion && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (suggestion.dataset.chatBattleReview) void reviewProposal(suggestion.dataset.chatBattleReview);
      else void shareWin(suggestion.dataset.battleShare);
      return;
    }
    const button = event.target.closest('[data-chat-open]');
    if (button) {
      if (drawer.hidden || closing) show(button, true);
      else hide();
    }
  });
  drawer.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      hide();
    }
  });
  signIn.addEventListener('click', () => { setTimeout(() => hide(false), 0); }, true);
  window.addEventListener('pagehide', () => {
    source?.close();
    source = undefined;
    connected = false;
    clearInterval(clock);
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && !drawer.hidden && form.hidden === false && !source) {
      connect();
      clock = setInterval(updateJoin, 1000);
      updateSubmit();
    }
  });

  const button = document.querySelector('[data-chat-open]');
  if (button) {
    button.setAttribute('aria-controls', drawer.id);
    button.setAttribute('aria-expanded', 'false');
    try { if (sessionStorage.getItem('td-live-chat') === 'open') show(button, false); } catch {}
  }
  const sharedProposal = new URLSearchParams(location.search).get('proposal');
  if (location.pathname === '/en/case-battles' && /^[a-f0-9-]{36}$/.test(sharedProposal || '')) void reviewProposal(sharedProposal);
})();
