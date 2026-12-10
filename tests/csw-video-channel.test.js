const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const { enhanceContent, displayTitle, sections } = require('../src/helpers/cswDesign');

const page = `<div class="hl-hero"><p>Full Events</p></div><div class="hl-filter"><button class="active" onclick="filter('all')">All</button><button onclick="filter('full')">Full Events</button></div>
<section class="hl-season" data-season="s08"><h2>Season 8 — Videos</h2><div class="hl-grid">
<article class="hl-card" data-type="full" data-season="s08"><video controls poster="p.png"><source src="S08E04_x_full_event.mp4"></video><div class="info"><div class="title">S08E04 — Royal Rumble</div><div class="meta">2026-11-23</div><a href="/choke-slam-wrestling/events/2026-11-23-s08e04-royal-rumble/">→ Event Page</a></div></article>
<article class="hl-card" data-type="clip" data-season="s08"><video controls poster="g.png"><source src="S08E01_clip.mp4"></video><div class="info"><div class="title">S08E01_Genesis · Teil 1</div><div class="meta">2026-07-31 · Arena · 2h 14m</div><a href="/choke-slam-wrestling/events/2026-07-31-s08e01-genesis/">→ Event Page</a></div></article>
</div></section>`;

test('navigation says Videos and the page heading says Videos und Highlights', () => {
  assert.equal(sections.find(section => section.key === 'highlights').label, 'Videos');
  assert.equal(displayTitle('Video Highlights', '/highlights/'), 'Videos und Highlights');
});

test('Highlights page becomes a channel page without duplicating any video source', () => {
  const output = enhanceContent(page, '/highlights/');
  const root = parse(output);
  assert.ok(root.querySelector('.yt-channel'));
  assert.equal(root.querySelector('.hl-hero'), null);
  const feature = root.querySelector('.yt-feature');
  assert.match(feature.querySelector('.yt-feature-title').text, /S08E04 — Royal Rumble/);
  assert.equal(feature.querySelector('video'), null, 'spotlight must not add a second player for the same source');
  const sources = root.querySelectorAll('video source').map(node => node.getAttribute('src'));
  assert.equal(new Set(sources).size, sources.length);
  for (const card of root.querySelectorAll('.hl-card')) {
    const video = card.querySelector('video');
    assert.equal(video.parentNode, card);
    assert(video.hasAttribute('controls'), 'no-JS visitors keep native controls');
    assert(card.querySelector('.yt-thumb-overlay'));
    assert.match(card.text, /\d{4}-\d{2}-\d{2}/);
  }
  const clip = root.querySelector('source[src="S08E01_clip.mp4"]').closest('.hl-card');
  assert.equal(clip.querySelector('.title').text, 'S08E01 — Genesis · Teil 1');
  assert.equal(clip.querySelector('.yt-badge').text, '2h 14m');
  assert.equal(clip.querySelector('.yt-part').text, 'Teil 1');
  assert.equal(root.querySelector('.hl-season h2').text, 'Season 8');
  assert.match(root.querySelector('.yt-count').text, /^\d+ Videos$/);
  assert.equal(enhanceContent(output, '/highlights/'), output);
});

test('measured video lengths render like YouTube timestamps on the thumbnail', () => {
  const { clock } = require('../src/helpers/cswVideoChannel');
  assert.equal(clock(28.9), '0:29');
  assert.equal(clock(605), '10:05');
  assert.equal(clock(20297.97), '5:38:18');
  const durations = require('../data/video_durations.json');
  const [source, seconds] = Object.entries(durations).find(([url]) => /full_event/.test(url));
  const root = parse(enhanceContent(page.replace('S08E04_x_full_event.mp4', source), '/highlights/'));
  const card = root.querySelector(`source[src="${source}"]`).closest('.hl-card');
  assert.equal(card.querySelector('.yt-badge').text, clock(seconds));
  assert.equal(card.getAttribute('data-duration'), clock(seconds));
});
