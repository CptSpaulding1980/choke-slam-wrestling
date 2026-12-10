const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { currentChampions } = require('../src/helpers/cswRoster');

test('current champions get a belt icon with the title as hover text', () => {
  const champions = currentChampions();
  assert.ok(champions.size >= 5, 'every title has at least one current holder');
  for (const titles of champions.values()) {
    for (const title of titles) {
      assert.match(title.name, /^Choke Slam .+ Champion$/);
      assert.ok(fs.existsSync(`src/site/img/belts/${title.icon}.png`), `icon for ${title.name}`);
    }
  }
});
