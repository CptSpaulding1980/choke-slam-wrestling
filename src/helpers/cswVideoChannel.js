// Turns the maintained Highlights note into a YouTube-style channel page in
// CSW colours. Runs at build time after posters/seasons are resolved, so the
// nightly refresh (which only rewrites cards) always gets the same layout.
// Contract kept for the pipeline and tests: every .hl-card keeps its <video>
// (direct child, controls, one per source), its event link and ISO date text.
const { parse } = require('node-html-parser');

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

function cardData(card) {
  const meta = card.querySelector('.meta')?.text.trim() || '';
  const title = prettyTitle(card.querySelector('.title')?.text.trim() || 'Video');
  const date = (meta.match(/\d{4}-\d{2}-\d{2}/) || sourceOf(card).match(/\d{4}-\d{2}-\d{2}/) || [])[0] || '';
  const duration = (meta.match(/\b(\d+h(?:\s*\d+m)?|\d+m)\b/) || [])[1] || '';
  const type = card.getAttribute('data-type') === 'full' ? 'Full Event' : 'Clip';
  const part = (title.match(/Teil\s*(\d+)/i) || [])[1] || '';
  return {
    card, title, date, duration, type, part,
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
  const badge = item.duration || (item.type === 'Full Event' ? 'FULL EVENT' : 'CLIP');
  const video = card.querySelector('video');
  // Overlay shares the thumbnail grid cell with the video (CSS), so the
  // video stays a direct child of the card.
  video.insertAdjacentHTML('afterend', `<button class="yt-thumb-overlay" type="button" aria-label="${escape(item.title)} abspielen" hidden>`
    + `<span class="yt-play" aria-hidden="true"></span>${item.part ? `<span class="yt-part">Teil ${escape(item.part)}</span>` : ''}`
    + `<span class="yt-badge${item.duration ? '' : ' yt-badge--type'}">${escape(badge)}</span></button>`);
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
  const spoken = `${item.title} — ${item.label || item.type}`;
  card.setAttribute('aria-label', spoken);
  video.setAttribute('aria-label', spoken);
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
  const items = cards.map(cardData);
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
  const seasons = new Set(items.map(item => item.season).filter(key => /^s\d+$/.test(key))).size;
  const newest = [...items].filter(item => item.date).sort((a, b) => b.date.localeCompare(a.date))[0] || items[0];
  const header = `<section class="yt-channel" aria-label="Kanal">`
    + `<img class="yt-channel-avatar" src="${LOGO}" alt="${CHANNEL}" width="128" height="128">`
    + `<div class="yt-channel-body"><p class="yt-channel-title">${CHANNEL}<span class="yt-verified" aria-label="verifiziert"></span></p>`
    + `<p class="yt-channel-stats"><span>@ChokeSlamWrestling</span><span>${items.length} Videos</span><span>${full} Full Events</span><span>${items.length - full} Clips</span><span>${seasons} Seasons</span></p>`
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
    const chipLabel = { all: 'Alle', full: 'Full Events', clip: 'Clips' };
    for (const button of filters.querySelectorAll('button')) {
      const key = button.getAttribute('data-filter');
      if (chipLabel[key]) button.set_content(chipLabel[key]);
    }
  }
  const anchor = hero || filters || root.querySelector('.hl-season');
  anchor.insertAdjacentHTML('beforebegin', header + feature);
  if (hero) hero.remove();
}

module.exports = { buildVideoChannel, prettyTitle };
