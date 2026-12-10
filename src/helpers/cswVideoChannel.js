// Turns the maintained Highlights note into a YouTube-style channel page in
// CSW colours. Runs at build time after posters/seasons are resolved, so the
// nightly refresh (which only rewrites cards) always gets the same layout.
// Contract kept for the pipeline and tests: every .hl-card keeps its <video>
// (direct child, controls, one per source), its event link and ISO date text.
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('node-html-parser');

// Measured by scripts/csw_video_durations.py; missing entries fall back to
// the legacy meta text ("2h 14m") or the Full Event / Clip label.
function loadDurations() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/video_durations.json'), 'utf8')); } catch { return {}; }
}
const clock = seconds => {
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600), m = Math.floor(total % 3600 / 60), s = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const spoken = seconds => {
  const h = Math.floor(seconds / 3600), m = Math.round(seconds % 3600 / 60);
  return h ? `${h} Std. ${m} Min.` : `${Math.max(1, m)} Min.`;
};

const base = '/choke-slam-wrestling';
const LOGO = `${base}/img/csw-official-logo.png?v=d6a1cfb45566`;
const CHANNEL = 'Choke Slam Wrestling';
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const germanDate = iso => {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
};
const longDate = iso => new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const prettyTitle = title => title.replace(/^(S\d+E\d+)_\s*/i, '$1 — ').replace(/^(S\d+E\d+)\s+—\s+/i, '$1 — ').trim();
const sourceOf = card => {
  const video = card.querySelector('video');
  return video?.getAttribute('src') || video?.querySelector('source')?.getAttribute('src') || '';
};

function cardData(card, durations = {}) {
  const meta = card.querySelector('.meta')?.text.trim() || '';
  const title = prettyTitle(card.querySelector('.title')?.text.trim() || 'Video');
  const iso = meta.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] || '';
  const parsed = new Date(`${iso}T00:00:00Z`);
  const date = Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : '';
  const seconds = durations[sourceOf(card)] || 0;
  const duration = seconds ? clock(seconds) : (meta.match(/\b(\d+h(?:\s*\d+m)?|\d+m)\b/) || [])[1] || '';
  const type = card.getAttribute('data-type') === 'full' ? 'Full Event' : 'Highlight';
  const part = (title.match(/Teil\s*(\d+)/i) || [])[1] || '';
  return {
    card, title, date, duration, seconds, type, part,
    season: card.getAttribute('data-season') || '',
    label: card.querySelector('.hl-season-label')?.text.trim() || '',
    href: card.querySelector('a[href]')?.getAttribute('href') || '',
    poster: card.querySelector('video')?.getAttribute('poster') || '',
    source: sourceOf(card),
  };
}

function styleCard(item, index) {
  const { card } = item;
  if (card.classList.contains('yt-card')) return;
  card.classList.add('yt-card');
  card.setAttribute('data-index', String(index));
  if (item.date) card.setAttribute('data-date', item.date);
  if (item.duration) card.setAttribute('data-duration', item.duration);
  const badge = item.duration || (item.type === 'Full Event' ? 'FULL EVENT' : 'HIGHLIGHT');
  const video = card.querySelector('video');
  // Overlay shares the thumbnail grid cell with the video (CSS), so the
  // video stays a direct child of the card.
  video.insertAdjacentHTML('afterend', `<button class="yt-thumb-overlay" type="button" aria-label="${escape(item.title)} abspielen" hidden>`
    + `<span class="yt-kind yt-kind--${item.type === 'Full Event' ? 'full' : 'clip'}">${item.type === 'Full Event' ? 'Full Event' : 'Highlight'}</span>`
    + `<span class="yt-play" aria-hidden="true"></span>${item.part ? `<span class="yt-part">Teil ${escape(item.part)}</span>` : ''}`
    + `<span class="yt-badge${item.duration ? '' : ' yt-badge--type'}"${item.seconds ? ` aria-label="Laufzeit ${spoken(item.seconds)}"` : ''}>${escape(badge)}</span></button>`);
  const info = card.querySelector('.info');
  if (!info) return;
  const meta = info.querySelector('.meta');
  if (meta) {
    meta.classList.add('yt-raw-meta');
    meta.setAttribute('aria-hidden', 'true');
  }
  const title = info.querySelector('.title');
  if (title) title.set_content(escape(item.title));
  // Keep accessible names in step with the cleaned-up visible title.
  const accessibleName = `${item.title} — ${item.label || item.type}`;
  card.setAttribute('aria-label', accessibleName);
  video.setAttribute('aria-label', accessibleName);
  const label = info.querySelector('.hl-season-label');
  const when = item.date ? `<time datetime="${item.date}" data-relative>${germanDate(item.date)}</time>` : '';
  const line = `<div class="yt-meta"><span class="yt-channel-name">${CHANNEL}<span class="yt-verified" aria-label="verifiziert"></span></span>`
    + `<span class="yt-sub"><span class="yt-season"></span><span>${escape(item.type)}</span>${when}</span></div>`;
  (title || info.firstChild).insertAdjacentHTML('afterend', line);
  if (label) {
    label.remove();
    info.querySelector('.yt-season').appendChild(label);
  }
  const link = info.querySelector('a[href]');
  if (link) {
    link.classList.add('yt-event-link');
    link.set_content('Zur Event-Seite');
  }
  info.insertAdjacentHTML('afterbegin', `<img class="yt-avatar" src="${LOGO}" alt="" width="36" height="36" loading="lazy">`);
}

function factsFor(item, events) {
  const event = events.find(candidate => `${base}${candidate.href}` === item.href);
  if (!event) return '';
  const facts = [
    ['Arena', event.venue],
    ['Ort', event.location],
    ['Matches', event.matches ? String(event.matches) : ''],
    ['Main Event', event.mainEvent],
  ].filter(([, value]) => value);
  return facts.length ? `<dl class="yt-feature-facts">${facts.map(([k, v]) => `<div${k === 'Main Event' ? ' class="yt-fact-main"' : ''}><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join('')}</dl>` : '';
}

function buildVideoChannel(root, events = []) {
  if (root.querySelector('.yt-channel') || !root.querySelector('.hl-filter')) return;
  const cards = root.querySelectorAll('.hl-card');
  if (!cards.length) return;
  const durations = loadDurations();
  const items = cards.map(card => cardData(card, durations));
  items.forEach(styleCard);

  // Shelf headings: "Season 8" + video count, like a channel playlist row.
  for (const section of root.querySelectorAll('.hl-season')) {
    const heading = section.querySelector('h2');
    const count = section.querySelectorAll('.hl-card').length;
    if (!heading) continue;
    const label = section.getAttribute('aria-label') || heading.text.replace(/\s+—\s+.*$/, '').trim();
    heading.classList.add('yt-shelf-title');
    heading.set_content(escape(label));
    heading.insertAdjacentHTML('afterend', `<p class="yt-count">${count} ${count === 1 ? 'Video' : 'Videos'}</p>`);
  }

  const full = items.filter(item => item.type === 'Full Event').length;
  const runtime = items.reduce((sum, item) => sum + (item.seconds || 0), 0);
  const seasons = new Set(items.map(item => item.season).filter(key => /^s\d+$/.test(key))).size;
  const newest = [...items].filter(item => item.date).sort((a, b) => b.date.localeCompare(a.date))[0] || items[0];
  const header = `<section class="yt-channel" aria-label="Kanal">`
    + `<img class="yt-channel-avatar" src="${LOGO}" alt="${CHANNEL}" width="128" height="128">`
    + `<div class="yt-channel-body"><p class="yt-channel-title">${CHANNEL}<span class="yt-verified" aria-label="verifiziert"></span></p>`
    + `<p class="yt-channel-stats"><span>@ChokeSlamWrestling</span><span>${items.length} Videos</span><span>${full} Full Events</span><span>${items.length - full} Highlights</span><span>${seasons} Seasons</span>${runtime >= 3600 ? `<span>${Math.round(runtime / 3600)} Std. Videomaterial</span>` : ''}</p>`
    + `<p class="yt-channel-about">Alle Full Events, Match-Clips und legendären Momente der privaten Fantasy-Liga seit 2018 – von ChokeSlamMania bis zum Royal Rumble.</p>`
    + `<div class="yt-channel-actions"><button class="yt-btn yt-btn--primary" type="button" data-play-index="${newest.card.getAttribute('data-index')}" hidden>▶ Neuestes Video</button>`
    + `<a class="yt-btn" href="${base}/events/">Alle Events</a></div></div></section>`;

  const feature = `<section class="yt-feature" aria-label="Neuestes Video">`
    + `<a class="yt-feature-thumb" href="${escape(newest.source)}" data-play-index="${newest.card.getAttribute('data-index')}">`
    + `<img src="${escape(newest.poster)}" alt="" loading="eager"><span class="yt-play yt-play--big" aria-hidden="true"></span>`
    + `<span class="yt-badge">${escape(newest.duration || newest.type.toUpperCase())}</span></a>`
    + `<div class="yt-feature-body"><p class="eyebrow">Neuestes Video</p><h2 class="yt-feature-title">${escape(newest.title)}</h2>`
    + `<p class="yt-feature-meta">${escape(newest.label)} · ${escape(newest.type)}${newest.date ? ` · ${escape(longDate(newest.date))}` : ''}</p>`
    + factsFor(newest, events)
    + (newest.href ? `<a class="yt-btn" href="${escape(newest.href)}">Zur Event-Seite</a>` : '')
    + `</div></section>`;

  const hero = root.querySelector('.hl-hero');
  const filters = root.querySelector('.hl-filter');
  if (filters) {
    filters.classList.add('yt-chips');
    const chipLabel = { all: 'Alle', full: 'Full Events', clip: 'Highlights' };
    for (const button of filters.querySelectorAll('button')) {
      const key = button.getAttribute('data-filter');
      if (chipLabel[key]) button.set_content(chipLabel[key]);
    }
  }
  const anchor = hero || filters || root.querySelector('.hl-season');
  anchor.insertAdjacentHTML('beforebegin', header + feature);
  if (hero) hero.remove();
}

module.exports = { buildVideoChannel, prettyTitle, clock };
