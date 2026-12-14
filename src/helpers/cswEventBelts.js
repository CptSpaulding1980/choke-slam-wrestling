const fs = require('node:fs');
const path = require('node:path');
const { TITLES, reigns } = require('./cswTitleCollectors');
const { beltFor, renderBelts } = require('./cswRoster');

function titleOf(label) {
  const name = label.trim().split(/\s+-\s+/).pop().replace(/women['’]s/i, 'Womens');
  return TITLES.find(title => name.toLowerCase() === `choke slam ${title.short.toLowerCase()} championship`);
}

// The generic link filter expects [[target|label]]. Without an explicit target
// it can consume the first participant's separator as part of the title link.
function eventTitleLinks(html, url = '') {
  if (!/^\/events\/[^/]+\/$/.test(url)) return html;
  return html.replace(/\[\[([^\[\]|\n]+Championship)\]\](?=\s*(?:\(va[ck]ant\)\s*)?:)/gi, (original, label) => {
    const title = titleOf(label);
    return title ? `[[Championships/${title.slug}|${label}]]` : original;
  });
}

const key = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');

// Reigns are chronological, including zero-day reigns. Stop *before* this
// event's first change; two separate cards can share a calendar date.
function enteringHolders(title, slug, date) {
  const file = path.join(__dirname, '../site/notes/Championships', `${title.slug}.md`);
  if (!date || !fs.existsSync(file)) return;
  const history = reigns(fs.readFileSync(file, 'utf8')).filter(r => r.start);
  const index = history.findIndex(r => r.start === date && key(r.event) === key(slug));
  if (index >= 0 && history[index].vacant) return [];
  if (index < 0 && history.some(r => r.start === date)) return;
  const prior = index >= 0 ? history[index - 1] : history.filter(r => r.start < date).pop();
  if (!prior || (prior.end && prior.end !== 'Current' && prior.end < date)) return;
  return prior.holders.map(key);
}

// Generated cells use "vs." between sides and commas or & within a side.
// Keep the actual anchors: a team link is not a list of today's team members.
function participants(cell, size) {
  const sides = [{ links: [], text: '' }];
  let started = false;
  for (const node of cell.childNodes) {
    let text = node.text;
    if (!started) {
      if (!text.includes(':')) continue;
      text = text.slice(text.indexOf(':') + 1);
      started = true;
    }
    let side = sides[sides.length - 1];
    if (node.tagName === 'A') {
      if (/\/(?:wrestler|teams)\//.test(node.getAttribute('href') || '')) {
        // Some four-way singles matches list pairs with "&" rather than "vs.".
        if (size === 1 && side.links.length) {
          side = { links: [], text: '' };
          sides.push(side);
        }
        side.links.push(node);
      }
      side.text += text;
      continue;
    }
    const parts = text.split(/\bvs\.?(?:\s+|$)/i);
    side.text += parts.shift();
    for (const text of parts) sides.push({ links: [], text });
  }
  return sides;
}

const isTeam = link => link.getAttribute('href').includes('/teams/');
const identity = link => key(link.getAttribute('href').split('/').filter(Boolean).pop());
const marked = side => /(?:\(c\)|©)\s*$/i.test(side.text);

function defendingSide(sides, holders, size) {
  const markers = sides.filter(marked);
  if (markers.length > 1 || holders?.length === 0) return;
  const matches = sides.filter(({ links }) => links.length === size && holders?.length === size
    && holders.every(id => links.some(link => !isTeam(link) && identity(link) === id)));
  if (matches.length) return matches.length === 1 && (!markers.length || marked(matches[0])) ? matches[0] : undefined;

  // A single explicit (c) can identify a linked team or an opening defense
  // predating the first recorded reign. Never override contradictory names.
  const side = markers[0];
  if (!side || !side.links.length) return;
  if (!side.text.replace(/(?:\(c\)|©)\s*$/i, '').trimEnd().endsWith(side.links[side.links.length - 1].text)) return;
  if (size > 1 && side.links.length === 1 && isTeam(side.links[0])) return side;
  if (!holders && side.links.length === size && side.links.every(link => !isTeam(link))) return side;
}

function winningHolders(sides, finish, size) {
  const winner = finish.match(/^(.+?)\s+(?:beat|defeated|won)\b/i)?.[1];
  if (!winner) return;
  const winners = sides.filter(side => side.links.some(link => key(link.text) === key(winner)));
  if (winners.length !== 1) return;
  const links = winners[0].links;
  if (links.length === size && links.every(link => !isTeam(link))) return links.map(identity);
}

function enhanceEventBelts(rows, headers, slug, date) {
  const matchColumn = headers.indexOf('Match');
  const finishColumn = headers.indexOf('Finish');
  const card = new Map();
  for (const row of rows) {
    const cells = row.querySelectorAll('td');
    const cell = cells[matchColumn];
    if (!cell || !cell.text.includes(':')) continue;
    const label = cell.text.split(':')[0].replace(/\(va[ck]ant\)/i, '').trim();
    const title = titleOf(label);
    if (!title || /contender|#1 cont|qualifier|non[- ]title/i.test(cell.text)
      || (label.match(/championship/gi) || []).length !== 1) continue;
    const size = title.short === 'Tag Team' ? 2 : title.short === 'Trios' ? 3 : 1;
    const sides = participants(cell, size);
    const vacant = /\bva[ck]ant\b/i.test(cell.text);
    if (!card.has(title)) card.set(title, enteringHolders(title, slug, date));
    const defending = !vacant && defendingSide(sides, card.get(title), size);
    if (defending) {
      const badge = renderBelts([beltFor(title.slug, `Choke Slam ${title.short} Champion`)]);
      for (const link of defending.links) link.insertAdjacentHTML('afterend', badge);
    }
    // The result can advance a known title contest for a later row only.
    const finish = cells[finishColumn]?.text.trim() || '';
    card.set(title, vacant || defending ? winningHolders(sides, finish, size) : undefined);
  }
}

module.exports = { eventTitleLinks, enhanceEventBelts };
