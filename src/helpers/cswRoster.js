// Roster index (/wrestler/): turns the generated stats table into a searchable,
// filterable, sortable list. Pure render-time presentation: the manager keeps
// writing the plain Markdown table, every data refresh flows straight through.
const fs = require('node:fs');
const path = require('node:path');
const matter = require('gray-matter');
const { holdings, holdersOf, TITLES } = require('./cswTitleCollectors');

const notesDir = path.join(__dirname, '../site/notes');
const teamNames = { 'Saint Rebel Radicalz': 'Special Response Rangers' };
const escape = value => String(value).replace(/[&<>"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);
const slugOf = href => (href.match(/\/wrestler\/([^/]+)\/?$/) || [])[1] || '';
const number = text => {
  const value = parseFloat(String(text).replace('%', '').replace(',', '.'));
  return Number.isFinite(value) ? value : 0;
};

function readNotes(dir) {
  try {
    return fs.readdirSync(dir).filter(file => file.endsWith('.md')).map(file => matter(fs.readFileSync(path.join(dir, file), 'utf8')));
  } catch { return []; }
}

// Current team per wrestler, from the team notes' auto-generated roster grids.
function teams(dir = notesDir) {
  const map = new Map();
  for (const { data, content } of readNotes(path.join(dir, 'Teams'))) {
    const title = String(data.title || '');
    const slug = (String(data.permalink || '').match(/\/teams\/([^/]+)\//) || [])[1];
    if (!title || !slug) continue;
    const team = { slug, name: teamNames[title] || title };
    for (const match of content.matchAll(/href="[^"]*\/wrestler\/([^/"]+)\/"\s+class="team-member-card"/g)) map.set(match[1], team);
  }
  return map;
}

// Latest appearance: the newest dated result listed in each wrestler note.
function lastMatches(dir = notesDir) {
  const map = new Map();
  for (const { data, content } of readNotes(path.join(dir, 'Wrestler'))) {
    const slug = slugOf(String(data.permalink || ''));
    const dates = [...content.matchAll(/\((\d{4}-\d{2}-\d{2})\)/g)].map(match => match[1]).sort();
    if (slug && dates.length) map.set(slug, dates[dates.length - 1]);
  }
  return map;
}

// First event date of the newest season: "aktiv" = in the ring this season.
function currentSeason(dir = notesDir) {
  let season = 0; let start = '';
  for (const file of (() => { try { return fs.readdirSync(path.join(dir, 'Events')); } catch { return []; } })()) {
    const match = file.match(/^(\d{4}-\d{2}-\d{2}) - S(\d+)E\d+/);
    if (!match) continue;
    const number = Number(match[2]);
    if (number > season || (number === season && match[1] < start)) { season = number; start = match[1]; }
  }
  return { season, start };
}

// Current champions: the line under "## 👑 Aktuelle Champions" on each title page.
// Belt icons (text-free crops of the title art) live in src/site/img/belts/.
const beltIcon = { 'choke-slam-world-championship': 'world', 'choke-slam-womens-championship': 'womens',
  'choke-slam-international-championship': 'international', 'choke-slam-tag-team-championship': 'tag-team',
  'choke-slam-trios-championship': 'trios' };

function beltFor(slug, name) {
  return { name, icon: beltIcon[slug], href: `/choke-slam-wrestling/championships/${slug}/` };
}

function renderBelts(held) {
  return held.length ? `<span class="roster-belts">${held.filter(t => t.icon).map(t => `<a class="roster-belt" href="${t.href}" title="${escape(t.name)}" aria-label="${escape(t.name)}" data-tip="${escape(t.name)}"><img src="/choke-slam-wrestling/img/belts/${t.icon}.png" alt="" width="34" height="18" loading="lazy"></a>`).join('')}</span>` : '';
}

function currentChampions(dir = notesDir) {
  const map = new Map();
  for (const title of TITLES) {
    let text;
    try { text = fs.readFileSync(path.join(dir, 'Championships', `${title.slug}.md`), 'utf8'); } catch { continue; }
    const { data, content } = matter(text);
    const line = (content.match(/^##\s+👑\s+Aktuelle Champions[^\n]*\n([^\n]+)/m) || [])[1] || '';
    const name = String(data.title || '').replace(/Championship$/, 'Champion');
    for (const holder of holdersOf(line)) {
      const slug = wrestlerSlug(holder);
      if (!map.has(slug)) map.set(slug, []);
      map.get(slug).push(beltFor(title.slug, name));
    }
  }
  return map;
}

const wrestlerSlug = name => name.toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9-]/g, '');

function rosterData(dir = notesDir) {
  const titles = new Map([...holdings(dir)].map(([name, held]) => [wrestlerSlug(name), held.size]));
  return { teams: teams(dir), last: lastMatches(dir), titles, season: currentSeason(dir), champions: currentChampions(dir) };
}

const columns = [
  ['name', 'Wrestler', 'text'], ['team', 'Team', 'text'], ['titles', 'Titel', 'num'],
  ['matches', 'Matches', 'num'], ['wins', 'Siege', 'num'], ['losses', 'Niederlagen', 'num'],
  ['draws', 'Draws', 'num'], ['winrate', 'Win %', 'num'], ['rating', 'Ø Rating', 'num'], ['last', 'Zuletzt', 'text'],
];

function formatDate(iso) {
  const [year, month, day] = iso.split('-');
  return year ? `${day}.${month}.${year}` : '';
}

function enhanceRosterIndex(root, data = rosterData()) {
  const table = root.querySelector('table');
  const head = table?.querySelectorAll('th').map(cell => cell.text.trim());
  if (!table || !head || head[0] !== 'Wrestler' || !head.includes('Matches')) return;
  const index = label => head.indexOf(label);
  const rows = table.querySelectorAll('tbody tr').map(row => {
    const cells = row.querySelectorAll('td');
    const link = cells[0]?.querySelector('a');
    if (!link) return null;
    const slug = slugOf(link.getAttribute('href') || '');
    const value = label => number(cells[index(label)]?.text || 0);
    return {
      slug, href: link.getAttribute('href'), name: link.text.trim(),
      matches: value('Matches'), wins: value('Wins'), losses: value('Losses'), draws: value('Draws'),
      winrate: value('Win %'), rating: value('Ø Rating'),
      team: data.teams.get(slug), titles: data.titles.get(slug) || 0, last: data.last.get(slug) || '',
    };
  }).filter(Boolean);
  if (!rows.length) return;

  const { season, start } = data.season;
  const active = row => Boolean(start && row.last >= start);
  const teamList = [...new Map([...data.teams.values()].map(team => [team.slug, team])).values()]
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const counts = {
    all: rows.length, active: rows.filter(active).length,
    champions: rows.filter(row => row.titles).length, veterans: rows.filter(row => row.matches >= 25).length,
  };
  const chip = (filter, label, count, pressed = false) => `<button type="button" data-filter="${filter}" aria-pressed="${pressed}">${escape(label)}<span>${count}</span></button>`;
  const chips = [
    chip('all', 'Alle', counts.all, true),
    season ? chip('active', `Aktiv in Season ${season}`, counts.active) : '',
    chip('champions', 'Champions', counts.champions),
    chip('veterans', 'Stammkader 25+', counts.veterans),
    ...teamList.map(team => chip(`team:${team.slug}`, team.name, rows.filter(row => row.team?.slug === team.slug).length)),
  ].join('');

  const header = columns.map(([key, label, type]) => {
    const sort = key === 'name' ? ' aria-sort="ascending"' : '';
    return `<th scope="col" class="col-${key}" data-sort="${key}" data-type="${type}"${sort}><button type="button">${label}<span class="sort-icon" aria-hidden="true"></span></button></th>`;
  }).join('');

  const belts = slug => {
    const held = (data.champions && data.champions.get(slug)) || [];
    return renderBelts(held);
  };
  const body = rows.map(row => {
    const team = row.team
      ? `<a class="roster-team team-${row.team.slug}" href="/choke-slam-wrestling/teams/${row.team.slug}/">${escape(row.team.name)}</a>` : '<span class="roster-none">–</span>';
    const crowns = row.titles ? `<span class="roster-titles" title="${row.titles} verschiedene Titel">${'★'.repeat(Math.min(row.titles, 5))}</span>` : '<span class="roster-none">–</span>';
    const rate = Math.max(0, Math.min(100, row.winrate));
    const filters = ['all', active(row) && 'active', row.titles && 'champions', row.matches >= 25 && 'veterans', row.team && `team:${row.team.slug}`].filter(Boolean).join(' ');
    return `<tr data-filters="${filters}" data-search="${escape(row.name.toLowerCase())}">`
      + `<th scope="row" class="col-name" data-v="${escape(row.name)}"><a href="${escape(row.href)}">${escape(row.name)}</a>${belts(row.slug)}${active(row) ? '<span class="roster-live" title="Aktiv in der laufenden Season">Aktiv</span>' : ''}</th>`
      + `<td class="col-team" data-v="${escape(row.team?.name || '')}">${team}</td>`
      + `<td class="col-titles" data-v="${row.titles}">${crowns}</td>`
      + `<td class="col-matches" data-v="${row.matches}">${row.matches}</td>`
      + `<td class="col-wins" data-v="${row.wins}">${row.wins}</td>`
      + `<td class="col-losses" data-v="${row.losses}">${row.losses}</td>`
      + `<td class="col-draws" data-v="${row.draws}">${row.draws}</td>`
      + `<td class="col-winrate" data-v="${row.winrate}"><span class="roster-rate" style="--rate:${rate}%">${row.winrate.toFixed(1)}%</span></td>`
      + `<td class="col-rating" data-v="${row.rating}">${row.rating.toFixed(2)}</td>`
      + `<td class="col-last" data-v="${row.last}">${row.last ? `<time datetime="${row.last}">${formatDate(row.last)}</time>` : '–'}</td></tr>`;
  }).join('');

  const lead = `<p class="roster-lead"><strong>${counts.all}</strong> Wrestler seit 2018${season ? ` · <strong>${counts.active}</strong> aktiv in Season ${season}` : ''} · <strong>${counts.champions}</strong> Titelträger</p>`;
  table.replaceWith(`${lead}<section class="roster-browser" aria-label="Wrestler-Liste">`
    + `<div class="roster-toolbar" hidden>`
    + `<label class="roster-search"><span class="visually-hidden">Wrestler suchen</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" placeholder="Wrestler suchen …" autocomplete="off" spellcheck="false" data-roster-search></label>`
    + `<div class="roster-chips" role="group" aria-label="Liste filtern">${chips}</div>`
    + `<p class="roster-count" aria-live="polite" data-roster-count></p></div>`
    + `<div class="table-scroll" role="region" aria-label="Wrestler-Tabelle, horizontal scrollbar" tabindex="0"><table class="roster-table"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table></div>`
    + `<p class="roster-empty" hidden data-roster-empty>Kein Wrestler passt zu Suche und Filter.</p></section>`);
}

module.exports = { enhanceRosterIndex, rosterData, currentSeason, currentChampions, beltFor, renderBelts };
