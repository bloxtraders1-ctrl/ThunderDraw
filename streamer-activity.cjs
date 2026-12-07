'use strict';

const { escapeHTML, credits } = require('./account-pages.cjs');
const { day, windows } = require('./streamer.cjs');

const timeLabels = { day: '24 hours', week: '1 week', month: '1 month', quarter: '3 months' };
const binWidths = { day: day / 8, week: day, month: day, quarter: 7 * day };
const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const timeLabel = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const stamp = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

const isClaim = event => ['Daily payment', 'Daily cash bonus', 'Streamer balance claimed'].includes(event.type);
const dollars = cents => '$' + credits(cents || 0);

function durationLabel(value) {
  const minutes = Math.max(0, Math.floor(value / 60_000));
  if (value > 0 && minutes === 0) return '<1 min';
  const hours = Math.floor(minutes / 60);
  return hours ? hours + 'h ' + minutes % 60 + 'm' : minutes + 'm';
}

function activitySeries(streamer, range, now) {
  const start = now - windows[range] * day;
  const end = now + 1;
  const width = binWidths[range];
  const count = Math.ceil((now - start) / width);
  const events = (streamer.activity || []).filter(item => item.date >= start && item.date < end);
  const sessions = streamer.sessions || [];
  const current = streamer.session;
  const bins = Array.from({ length: count }, (_, index) => ({
    from: index ? end - (count - index) * width : start,
    to: end - (count - index - 1) * width,
    duration: 0,
    claimed: 0
  }));
  for (const item of events.filter(isClaim)) {
    const index = Math.max(0, count - Math.ceil((end - item.date) / width));
    bins[index].claimed += item.cents;
  }
  for (const session of [...sessions, ...(current ? [{ ...current, endedAt: now }] : [])]) {
    if (session.endedAt <= start || session.startedAt >= now) continue;
    for (const bin of bins) {
      bin.duration += Math.max(0, Math.min(bin.to, session.endedAt) - Math.max(bin.from, session.startedAt));
    }
  }
  return { bins, events };
}

function chart(bins, range, key, title, format) {
  const values = bins.map(bin => bin[key]);
  const total = values.reduce((sum, value) => sum + value, 0);
  const data = JSON.stringify(bins.map(bin => ({
    tick: range === 'day' ? timeLabel.format(bin.from) : dateLabel.format(bin.from),
    label: stamp.format(bin.from) + ' – ' + stamp.format(bin.to - 1) + ' UTC',
    value: bin[key],
    display: format(bin[key])
  })));
  return `<section class="td-creator-chart-card" data-stream-chart="${key}" data-chart-points="${escapeHTML(data)}">
    <h3>${title}</h3><strong>${escapeHTML(format(total))}</strong>
    <div class="td-creator-chart-canvas">
      <canvas tabindex="0" role="img" aria-label="${title} chart. Use the arrow keys to inspect periods." aria-describedby="td-chart-detail-${key}"></canvas>
      <p class="td-creator-chart-empty"${total ? ' hidden' : ''}>${key === 'duration' ? 'No sessions in this period' : 'No balance claims in this period'}</p>
      <output id="td-chart-detail-${key}" class="td-creator-chart-tooltip" hidden><b></b><span></span></output>
      <span class="td-creator-sr-only" aria-live="polite" data-chart-live></span>
    </div>
  </section>`;
}

function activityPanel(streamer, range, now) {
  const { bins, events } = activitySeries(streamer, range, now);
  return `<section class="td-creator-panel td-creator-analytics" id="activity">
    <div class="td-creator-row td-creator-analytics-heading">
      <h2>Activity</h2><nav aria-label="Activity period" class="td-creator-ranges">
      ${Object.entries(timeLabels).map(([key, title]) =>
        `<a href="/en/streamer?range=${key}#activity"${key === range ? ' aria-current="page"' : ''}>${title}</a>`).join('')}</nav>
    </div>
    <div class="td-creator-grid td-creator-activity-grid">
      ${chart(bins, range, 'duration', 'Session time', durationLabel)}
      ${chart(bins, range, 'claimed', 'Balance claimed', dollars)}
    </div>
    <div class="td-creator-activity-footer"><small>UTC</small><details><summary>View chart data</summary>
      <div class="td-creator-data-table"><table><thead><tr><th scope="col">Period starting (UTC)</th>
        <th scope="col">Session time</th><th scope="col">Balance claimed</th></tr></thead>
        <tbody>${bins.map(bin => `<tr><th scope="row">${stamp.format(bin.from)}</th><td>${escapeHTML(durationLabel(bin.duration))}</td>
          <td>${dollars(bin.claimed)}</td></tr>`).join('')}</tbody>
      </table></div>
    </details></div>
    <details class="td-creator-activity-log"><summary>Activity history <span>${events.length}</span></summary>
      ${events.length ? `<ul class="td-creator-log">${events.toSorted((a, b) => b.date - a.date).slice(0, 30).map(item =>
        `<li><span>${escapeHTML(item.type)} <small>${stamp.format(item.date)} UTC</small></span><strong>+${dollars(item.cents)}</strong></li>`).join('')}</ul>` : '<p>No activity in this period.</p>'}
    </details>
  </section>`;
}

module.exports = { activityPanel, activitySeries, durationLabel, isClaim };
