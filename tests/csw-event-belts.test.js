const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { enhanceContent } = require('../src/helpers/cswDesign');
const { eventTitleLinks } = require('../src/helpers/cswEventBelts');

const base = '/choke-slam-wrestling';
const wrestler = name => `<a href="${base}/wrestler/${name.toLowerCase().replaceAll(' ', '-')}/">${name}</a>`;
const world = `<a href="${base}/championships/choke-slam-world-championship/">Choke Slam World Championship</a>`;
const tag = `<a href="${base}/championships/choke-slam-tag-team-championship/">Choke Slam Tag Team Championship</a>`;

function renderMatches(slug, matches) {
  const rows = matches.map(([nr, type, match, finish]) =>
    `<tr><td>${nr}</td><td>${type}</td><td>${match}</td><td>${finish}</td></tr>`).join('');
  const html = `<h2 id="matches">Matches</h2><table>
    <thead><tr><th>Nr.</th><th>Type</th><th>Match</th><th>Finish</th></tr></thead>
    <tbody>${rows}</tbody></table>`;
  return parse(enhanceContent(html, `/events/${slug}/`)).querySelectorAll('tbody tr');
}

function expectBelts(row, icon, ...defenders) {
  const match = row.querySelectorAll('td')[2];
  assert.equal(row.querySelectorAll('img').length, defenders.length, match.text);
  for (const name of defenders) {
    const link = match.querySelectorAll('a[href*="/wrestler/"]').find(a => a.text === name);
    assert.ok(link, `linked name for ${name}`);
    const siblings = link.parentNode.childNodes;
    const next = siblings.slice(siblings.indexOf(link) + 1).find(node => node.nodeType === 1 || node.text.trim());
    const belt = next?.tagName === 'IMG' ? next : next?.querySelector?.('img');
    assert.equal(belt?.getAttribute('src'), `${base}/img/belts/${icon}.png`, `belt immediately after ${name}`);
    const badge = belt.closest('a.roster-belt');
    assert.equal(badge.getAttribute('href'), `${base}/championships/choke-slam-${icon}-championship/`);
    assert.match(badge.getAttribute('aria-label'), /^Choke Slam .+ Champion$/);
    assert.equal(badge.getAttribute('data-tip'), badge.getAttribute('aria-label'));
    assert.ok(Number(belt.getAttribute('height')) > 0 && Number(belt.getAttribute('height')) <= 18,
      'small inline icon like the roster belt');
  }
}

test('Dubai cash-in: the outgoing World champion gets the belt, not the winner', () => {
  // Omit the note's (c) marker: Lawler won the title on the previous card.
  const [cashIn] = renderMatches('2020-06-09-s02e10-dubai---after-show-cash-in', [
    [1, '', `${world}: ${wrestler('Randy Orton')} vs. ${wrestler('Jerry Lawler')}`,
      'Randy Orton beat Jerry Lawler in 15 Min 50 Sec with a RING OUT'],
  ]);
  expectBelts(cashIn, 'world', 'Jerry Lawler');
});

test('Shortcut to Mania: both outgoing partners get only the tag belt', () => {
  const [titleChange] = renderMatches('2020-06-29-s02e11-shortcut-to-mania', [
    [14, 'Tag Team', `${tag}: ${wrestler('Shawn Michaels')} &amp; ${wrestler('Triple H')} vs. `
      + `${wrestler('Bam Bam Bigelow')} &amp; ${wrestler('Big Van Vader')} (c)`,
      'Triple H beat Big Van Vader in 41 Min 27 Sec with a Sleeper Hold'],
  ]);
  expectBelts(titleChange, 'tag-team', 'Bam Bam Bigelow', 'Big Van Vader');
});

test('an unmarked card uses the holder before each match and skips vacant and non-title bouts', () => {
  const a = wrestler('Ric Flair');
  const b = wrestler('Jerry Lawler');
  const [vacant, exhibition, change, rematch] = renderMatches('2030-01-01-synthetic', [
    [1, '', `${world} (vacant): ${a} vs. ${b}`, 'Ric Flair beat Jerry Lawler'],
    [2, '', `${a} vs. ${b}`, 'Jerry Lawler beat Ric Flair'],
    [3, '', `${world}: ${a} vs. ${b}`, 'Jerry Lawler beat Ric Flair'],
    [4, '', `${world}: ${a} vs. ${b}`, 'Ric Flair beat Jerry Lawler'],
  ]);
  expectBelts(vacant);
  expectBelts(exhibition);
  expectBelts(change, 'world', 'Ric Flair');
  expectBelts(rematch, 'world', 'Jerry Lawler');
});

test('a stipulation title gets its own target before the link filter sees the first wrestler', () => {
  const raw = '[[Falls Count Anywhere - Choke Slam World Championship]]: [[Wrestler/Yokozuna|Yokozuna]]';
  assert.equal(eventTitleLinks(raw, '/events/2026-07-31-s08e01-genesis/'),
    '[[Championships/choke-slam-world-championship|Falls Count Anywhere - Choke Slam World Championship]]: [[Wrestler/Yokozuna|Yokozuna]]');
  assert.equal(eventTitleLinks(raw, '/events/'), raw);
});

test('two cards on the same day have different entering champions', () => {
  const bout = `${world}: ${wrestler('Sheamus')} vs. ${wrestler('Kazuchika Okada')}`;
  const [first] = renderMatches('2021-01-21-s03e04-clash-of-colosseum', [[17, '', bout, 'Sheamus beat Kazuchika Okada']]);
  const [second] = renderMatches('2021-01-21-s03e05-ireland', [[11, '', bout, 'Kazuchika Okada beat Sheamus']]);
  expectBelts(first, 'world', 'Kazuchika Okada');
  expectBelts(second, 'world', 'Sheamus');
});

test('unrelated, conflicting and ambiguous markers do not identify a defender', () => {
  const a = wrestler('A');
  const b = wrestler('B');
  const rows = renderMatches('2010-01-01-synthetic', [
    [1, '', `${a} (c) vs. ${b}`, 'A beat B'],
    [2, '', `#1 Contender - ${world}: ${a} (c) vs. ${b}`, 'A beat B'],
    [3, '', `${world}: ${a} (c) vs. ${b} (c)`, 'A beat B'],
    [4, '', `${world}: ${a} vs. ${b}`, 'A beat B'],
    [5, '', `${world} (vacant): ${a} (c) vs. ${b}`, 'A beat B'],
    [6, '', `${world}: ${a} vs. ${b} (c)`, 'B beat A'],
  ]);
  for (const row of rows) expectBelts(row);
});

test('a tag result advances both partners, independently of a singles title', () => {
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map(wrestler);
  const teams = `${a} &amp; ${b} vs. ${c} &amp; ${d}`;
  const rows = renderMatches('2010-01-01-synthetic', [
    [1, '', `${world} (vacant): ${a} vs. ${b}`, 'A beat B'],
    [2, 'Tag Team', `${tag}: ${teams} (c)`, 'B beat C'],
    [3, 'Tag Team', `${tag}: ${teams}`, 'D beat A'],
    [4, '', `${world}: ${a} vs. ${b}`, 'B beat A'],
  ]);
  expectBelts(rows[0]);
  expectBelts(rows[1], 'tag-team', 'C', 'D');
  expectBelts(rows[2], 'tag-team', 'A', 'B');
  expectBelts(rows[3], 'world', 'A');
});

test('only an explicitly marked team link identifies a team without named partners', () => {
  const teams = '<a href="/teams/blue/">Blue</a> vs. <a href="/teams/red/">Red</a>';
  const [unknown, defense] = renderMatches('2010-01-01-synthetic', [
    [1, 'Tag Team', `${tag}: ${teams}`, 'Blue beat Red'],
    [2, 'Tag Team', `${tag}: ${teams} (c)`, 'Blue beat Red'],
  ]);
  expectBelts(unknown);
  assert.equal(defense.querySelectorAll('img').length, 1);
  assert.equal(defense.querySelector('a[href="/teams/red/"] + .roster-belts img')?.getAttribute('src'),
    `${base}/img/belts/tag-team.png`);
});
