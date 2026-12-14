// A data run can change results and generated output, never the rendering code.
// Compare to the actual base commit, not a pinned list of wrestlers or matches.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { parse } = require('node-html-parser');
const { sections } = require('../src/helpers/cswDesign');

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const archivePath = 'data/team-history.json';
const rosterPath = 'data/team-rosters.json';
const read = file => fs.readFileSync(file, 'utf8');

function checkDataChanges(paths, before, after) {
  for (const file of paths) {
    assert(/^(src\/site\/notes\/|src\/site\/img\/charts\/|docs\/|data\/|Choke_Slam_export\.xlsx$|\.last_run$)/.test(file),
      `Data run changed a protected file: ${file}`);
  }
  for (const [season, teams] of Object.entries(before)) {
    for (const [team, members] of Object.entries(teams)) {
      const current = new Set(after[season]?.[team]);
      for (const name of members) {
        assert(current.has(name), `Lost membership: ${season} / ${team} / ${name}`);
      }
    }
  }
}

function checkBuild(history, roster) {
  const page = path => parse(read(`docs/${path ? path + '/' : ''}index.html`));
  const season = roster.tab_name.match(/\bS(\d+)$/)[1].padStart(2, '0');
  for (const [team, members] of Object.entries(roster.teams)) {
    const note = read(`src/site/notes/Teams/${team}.md`);
    const slug = note.match(/permalink: \/teams\/([^/]+)\//)[1];
    const root = page(`teams/${slug}`);
    const cards = root.querySelectorAll('.team-member-card span').map(node => node.text.trim());
    assert.deepEqual(cards.sort(), [...members].sort(), `Stale active roster: ${team}`);
    assert(root.querySelector('#history') && root.querySelector('.table-scroll > .team-history'),
      `Missing team history: ${team}`);
    const lists = root.querySelectorAll('.team-seasons li');
    for (const [key, teams] of Object.entries(history)) {
      const heading = `Season ${Number(key.slice(1))}`;
      const list = lists.find(item => item.querySelector('strong').text.split(' · ')[0] === heading);
      assert(list && teams[team]?.length, `Missing ${heading} for ${team}`);
      assert.equal(list.structuredText.split('\n').slice(1).join(''), teams[team].join(', '),
        `Stale ${heading} for ${team}`);
    }
    for (const name of members) {
      assert(history[`S${season}`][team].includes(name), `Member not archived: ${team} / ${name}`);
    }
  }
  for (const section of sections) {
    const root = page(section.path);
    const banner = section.path ? `banners/ringside-${section.key}.webp` : 'ringside.webp';
    const src = root.querySelector('.csw-banner > img')?.getAttribute('src').split('?')[0];
    assert.equal(src, `/choke-slam-wrestling/img/${banner}`, `Wrong header: ${section.key}`);
    assert(fs.readFileSync(`docs/img/${banner}`).equals(fs.readFileSync(`src/site/img/${banner}`)),
      `Stale banner: ${banner}`);
    assert(root.querySelector('.csw-navigation [aria-current]'), `Missing navigation: ${section.key}`);
  }
  const index = page('wrestler');
  for (const selector of ['.roster-search input', '.roster-chips', '.table-scroll > .roster-table',
    '.roster-table [data-sort]', '.roster-belt img']) {
    assert(index.querySelector(selector), `Missing roster feature: ${selector}`);
  }
  assert(page('videos').querySelector('.yt-feature'), 'Missing video channel');
  assert(page('').querySelectorAll('.home-panel .table-scroll').length >= 2, 'Missing home tables');
  assert(read('docs/styles/custom-style.css').includes('.ring-action'), 'Missing ringside stylesheet');
  assert.equal(read('docs/scripts/csw-navigation.js'), read('src/site/scripts/csw-navigation.js'));
}

if (require.main === module) {
  const history = JSON.parse(read(archivePath));
  const roster = JSON.parse(read(rosterPath));
  const nightly = process.argv.includes('--nightly');
  if (nightly || git('log', '-1', '--format=%s').startsWith('Auto-Update: Wrestling Ergebnisse')) {
    const base = nightly ? 'HEAD' : 'HEAD^';
    const files = git('diff', '--name-only', '--no-renames', '-z', base, '--').split('\0').filter(Boolean);
    checkDataChanges(files, JSON.parse(git('show', `${base}:${archivePath}`)), history);
    const old = JSON.parse(git('show', `${base}:${rosterPath}`));
    if (old.sheet_id === roster.sheet_id) {
      assert(Date.parse(roster.source_modified) >= Date.parse(old.source_modified), 'Stale team sheet');
    }
  }
  checkBuild(history, roster);
  console.log('CSW: design, features, current teams and history verified.');
}

module.exports = { checkDataChanges };
