const test = require('node:test');
const assert = require('node:assert');
const { parse } = require('node-html-parser');
const { enhanceRosterIndex } = require('../src/helpers/cswRoster');
const { enhanceContent } = require('../src/helpers/cswDesign');

const table = `<table><thead><tr><th>Wrestler</th><th>Matches</th><th>Wins</th><th>Losses</th><th>Draws</th><th>Win %</th><th>Ø Rating</th></tr></thead><tbody>
<tr><td><a href="/choke-slam-wrestling/wrestler/john-cena/">John Cena</a></td><td>40</td><td>30</td><td>9</td><td>1</td><td>75.0%</td><td>88.10</td></tr>
<tr><td><a href="/choke-slam-wrestling/wrestler/nobody/">Nobody</a></td><td>1</td><td>0</td><td>1</td><td>0</td><td>0.0%</td><td>50.00</td></tr>
</tbody></table>`;
const data = {
  teams: new Map([['john-cena', { slug: 'militanter-mummenschanz', name: 'Militanter Mummenschanz' }]]),
  last: new Map([['john-cena', '2026-10-26'], ['nobody', '2019-01-01']]),
  titles: new Map([['john-cena', 2]]),
  season: { season: 8, start: '2026-07-31' },
};

test('generated roster table becomes a searchable, filterable, sortable list', () => {
  const root = parse(table);
  enhanceRosterIndex(root, data);
  const html = root.toString();
  assert.match(html, /data-roster-search/);
  assert.match(html, /data-filter="active"[^>]*>Aktiv in Season 8<span>1<\/span>/);
  assert.match(html, /data-filter="team:militanter-mummenschanz"/);
  assert.match(html, /data-filters="all active champions veterans team:militanter-mummenschanz"/);
  assert.match(html, /data-filters="all" data-search="nobody"/);
  assert.match(html, /th scope="col" class="col-matches" data-sort="matches" data-type="num"/);
  assert.match(html, /<time datetime="2026-10-26">26\.10\.2026<\/time>/);
});

test('other tables and pages stay untouched', () => {
  const root = parse('<table><tr><th>Matches</th></tr></table>');
  enhanceRosterIndex(root, data);
  assert.doesNotMatch(root.toString(), /roster-browser/);
  assert.doesNotMatch(enhanceContent(table, '/statistiken/'), /roster-browser/);
});

test('roster index gets exactly one scroll wrapper', () => {
  const html = enhanceContent(table, '/wrestler/');
  assert.match(html, /class="roster-browser"/);
  assert.strictEqual((html.match(/class="table-scroll"/g) || []).length, 1);
});
