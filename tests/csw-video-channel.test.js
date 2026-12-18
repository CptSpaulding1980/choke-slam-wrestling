const test = require('node:test');
const assert = require('node:assert/strict');
const { parse } = require('node-html-parser');
const fs = require('node:fs');
const matter = require('gray-matter');
const nunjucks = require('nunjucks');
const { enhanceContent, displayTitle, sections, sectionFor, headerFor, assetUrl, crumbs } = require('../src/helpers/cswDesign');

const page = `<div class="hl-hero"><p>Full Events</p></div><div class="hl-filter"><button class="active" onclick="filter('all')">All</button><button onclick="filter('full')">Full Events</button></div>
<section class="hl-season" data-season="s08"><h2>Season 8 — Videos</h2><div class="hl-grid">
<article class="hl-card" data-type="full" data-season="s08"><video controls poster="p.png"><source src="S08E04_x_full_event.mp4"></video><div class="info"><div class="title">S08E04 — Royal Rumble</div><div class="meta">2026-11-23</div><a href="/choke-slam-wrestling/events/2026-11-23-s08e04-royal-rumble/">→ Event Page</a></div></article>
<article class="hl-card" data-type="clip" data-season="s08"><video controls poster="g.png"><source src="S08E01_clip.mp4"></video><div class="info"><div class="title">S08E01_Genesis · Teil 1</div><div class="meta">2026-07-31 · Arena · 2h 14m</div><a href="/choke-slam-wrestling/events/2026-07-31-s08e01-genesis/">→ Event Page</a></div></article>
</div></section>`;

test('Videos lives at /videos/ and the old /highlights/ address redirects there', () => {
  const note = matter(fs.readFileSync('src/site/notes/videos.md', 'utf8'));
  assert.equal(note.data.permalink, '/videos/');
  assert.equal(note.data.title, 'Videos');
  assert.equal(displayTitle(note.data.title, '/videos/'), 'Videos');
  assert.equal(sectionFor('/videos/').href, '/choke-slam-wrestling/videos/');
  assert.equal(sectionFor('/videos/').label, 'Videos');
  const redirect = matter(fs.readFileSync('src/site/redirects/highlights.njk', 'utf8'));
  assert.equal(redirect.data.permalink, '/highlights/index.html');
  const root = parse(redirect.content);
  assert.equal(root.querySelector('link[rel=canonical]').getAttribute('href'), '/choke-slam-wrestling/videos/');
  assert.equal(root.querySelector('meta[http-equiv=refresh]').getAttribute('content'), '0; url=/choke-slam-wrestling/videos/');
});

test('notes preserve the breadcrumb just before the article, heading and date', () => {
  const env = new nunjucks.Environment(new nunjucks.FileSystemLoader('src/site/_includes'));
  Object.entries({cswSection: sectionFor, cswCrumbs: crumbs, cswTitle: displayTitle, cswHeader: headerFor, cswAsset: assetUrl,
    hideDataview: x => x, taggify: x => x, link: x => x, cswContent: x => x}).forEach(([name, fn]) => env.addFilter(name, fn));
  const layout = matter(fs.readFileSync('src/site/_includes/layouts/note.njk', 'utf8')).content;
  const root = parse(env.renderString(layout, {page:{url:'/events/sample/'}, title:'Sample Event', content:'<time datetime="2026-07-31">31.07.26</time>', csw:{ sections }}));
  assert.deepEqual(root.querySelectorAll('.breadcrumbs a').map(a => a.text), ['Start', 'Events']);
  assert.equal(root.querySelector('.breadcrumbs [aria-current="page"]').text, 'Sample Event');
  assert.equal(root.querySelector('.breadcrumbs').nextElementSibling.tagName, 'ARTICLE');
  assert.ok(root.querySelector('.csw-navigation'));
  assert.equal(root.querySelector('h1').text, 'Sample Event');
  assert.equal(root.querySelector('time').getAttribute('datetime'), '2026-07-31');
});

test('Highlights page becomes a channel page without duplicating any video source', () => {
  const output = enhanceContent(page, '/videos/');
  const root = parse(output);
  assert.ok(root.querySelector('.yt-channel'));
  assert.equal(root.querySelector('.hl-hero'), null);
  const feature = root.querySelector('.yt-feature');
  // Reconciliation can add a newer published event than the input fixture.
  const cards = root.querySelectorAll('.hl-card[data-date]');
  const newestDate = cards.map(card => card.getAttribute('data-date')).sort().at(-1);
  const newest = cards.find(card => card.getAttribute('data-date') === newestDate);
  const newestVideo = newest.querySelector('video');
  assert.equal(feature.querySelector('.yt-feature-title').text, newest.querySelector('.title').text);
  assert.equal(feature.querySelector('.yt-feature-thumb').getAttribute('href'), newestVideo.getAttribute('src') || newestVideo.querySelector('source').getAttribute('src'));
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
  assert.equal(enhanceContent(output, '/videos/'), output);
});

test('measured video lengths render like YouTube timestamps on the thumbnail', () => {
  const { clock } = require('../src/helpers/cswVideoChannel');
  assert.equal(clock(28.9), '0:29');
  assert.equal(clock(605), '10:05');
  assert.equal(clock(20297.97), '5:38:18');
  const durations = require('../data/video_durations.json');
  const [source, seconds] = Object.entries(durations).find(([url]) => /full_event/.test(url));
  const root = parse(enhanceContent(page.replace('S08E04_x_full_event.mp4', source), '/videos/'));
  const card = root.querySelector(`source[src="${source}"]`).closest('.hl-card');
  assert.equal(card.querySelector('.yt-badge').text, clock(seconds));
  assert.equal(card.getAttribute('data-duration'), clock(seconds));
});

test('Genesis has one full event and the separately titled Yokozuna clip, even on reconciliation', () => {
  const { content } = matter(fs.readFileSync('src/site/notes/videos.md', 'utf8'));
  for (const html of [content, '<div class="hl-filter"></div>']) {
    const root = parse(enhanceContent(html, '/videos/'));
    const genesis = root.querySelectorAll('.hl-card').filter(card =>
      card.querySelector('a[href]')?.getAttribute('href').endsWith('/2026-07-31-s08e01-genesis/'));
    assert.equal(genesis.length, 2);
    const full = genesis.find(card => card.getAttribute('data-type') === 'full');
    const clip = genesis.find(card => card.getAttribute('data-type') === 'clip');
    assert.equal(full.querySelector('.title').text, 'S08E01 — Genesis');
    assert.match(full.querySelector('source').getAttribute('src'), /S08E01_2833889255_2026-07-31_full_event\.mp4$/);
    assert.equal(clip.querySelector('.title').text, 'Yokozuna shocked the World');
    assert.match(clip.querySelector('source').getAttribute('src'), /clip_Yokozuna_shocked_the_World_S08E01\.mp4$/);
    assert.equal(full.querySelector('.yt-part'), null);
    assert.equal(clip.querySelector('.yt-part'), null);
  }
});
