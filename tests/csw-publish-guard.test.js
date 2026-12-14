const test = require('node:test');
const assert = require('node:assert/strict');
const { checkDataChanges } = require('../scripts/csw_publish_guard');

test('data updates can refresh statistics, charts and rosters, but cannot publish design changes', () => {
  const history = { S08: { MM: ['Kevin Nash'] } };
  const next = { S08: { MM: ['Kevin Nash', 'John Cena'] } };
  checkDataChanges(['src/site/notes/Statistiken/Top 25 Matches.md', 'src/site/img/charts/test_stats.png',
    'data/team-history.json', 'docs/index.html'], history, next);
  for (const path of ['src/site/styles/custom-style.scss', 'src/helpers/cswDesign.js',
    'src/site/_includes/components/pageheader.njk', 'src/site/scripts/csw-navigation.js',
    'src/site/img/banners/ringside-events.webp', '.eleventy.js', '.github/workflows/deploy.yml']) {
    assert.throws(() => checkDataChanges([path], history, next), /protected file/);
  }
});

test('a later team or season does not compensate for a lost historical membership', () => {
  const original = { S08: { MM: ['Kevin Nash'] } };
  for (const next of [{}, { S08: { SRR: ['Kevin Nash'] } }, { S09: original.S08 }]) {
    assert.throws(() => checkDataChanges(['data/team-history.json'], original, next), /Lost membership/);
  }
});
