(() => {
  const nav = document.querySelector('.csw-navigation');
  const toggle = nav?.querySelector('.menu-toggle');
  if (!toggle) return;
  const mobile = window.matchMedia('(max-width: 768px)');
  function close(returnFocus = false) {
    nav.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) toggle.focus();
  }
  function sync() {
    toggle.hidden = !mobile.matches;
    close();
  }
  nav.classList.add('nav-enhanced');
  sync();
  mobile.addEventListener('change', sync);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('is-open', open);
  });
  nav.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('is-open')) {
      close(true);
    }
  });
  nav.addEventListener('focusout', event => {
    if (!nav.contains(event.relatedTarget)) close();
  });
  const filters = document.querySelector('.hl-filter');
  if (filters) {
    const newestFirst = cards => [...cards].sort((a, b) => (b.dataset.date || '').localeCompare(a.dataset.date || ''));
    // Keep season shelves and all full-event slots in place; only sort clips
    // within each shelf. Equal and unknown dates keep their original order.
    for (const grid of document.querySelectorAll('.hl-season .hl-grid')) {
      const clips = [...grid.querySelectorAll('.hl-card[data-type="clip"]')];
      const slots = clips.map(card => {
        const slot = document.createComment('clip slot');
        card.before(slot);
        return slot;
      });
      newestFirst(clips).forEach((card, i) => slots[i].replaceWith(card));
    }
    // The global clip filter is one chronological shelf, not season groups.
    // Move the existing cards, never clone media players or duplicate sources.
    const clips = [...document.querySelectorAll('.hl-season .hl-card[data-type="clip"]')];
    const origins = clips.map(card => {
      const anchor = document.createComment('clip origin');
      card.before(anchor);
      return anchor;
    });
    const clipShelf = document.createElement('section');
    clipShelf.className = 'hl-season';
    clipShelf.setAttribute('aria-label', 'Highlights');
    clipShelf.hidden = true;
    clipShelf.innerHTML = '<h2 class="yt-shelf-title">Highlights</h2><div class="hl-grid"></div>';
    filters.after(clipShelf);
    filters.hidden = false;
    filters.addEventListener('click', event => {
      const button = event.target.closest('button[data-filter]');
      if (!button) return;
      const type = button.dataset.filter;
      if (type === 'clip') {
        clipShelf.querySelector('.hl-grid').append(...newestFirst(clips));
      } else {
        clips.forEach((card, i) => origins[i].after(card));
      }
      for (const item of filters.querySelectorAll('button')) {
        const selected = item === button;
        item.classList.toggle('active', selected);
        item.setAttribute('aria-pressed', String(selected));
      }
      for (const card of document.querySelectorAll('.hl-card')) {
        card.hidden = type !== 'all' && card.dataset.type !== type && card.dataset.season !== type;
      }
      let shown = 0;
      for (const card of document.querySelectorAll('.hl-card:not([hidden])')) {
        card.classList.remove('hl-enter');
        void card.offsetWidth;
        card.style.setProperty('--enter-delay', `${Math.min(shown++, 9) * 45}ms`);
        card.classList.add('hl-enter');
      }
      for (const section of document.querySelectorAll('.hl-season')) {
        section.hidden = ![...section.querySelectorAll('.hl-card')].some(card => !card.hidden);
      }
    });
  }
})();

// Motion layer: sticky-nav state, scroll progress, scroll reveal, count-up.
(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nav = document.querySelector('.csw-navigation');
  if (nav) {
    let ticking = false;
    const update = () => {
      ticking = false;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      nav.style.setProperty('--scroll', max > 0 ? Math.min(1, window.scrollY / max).toFixed(4) : 0);
      nav.classList.toggle('is-stuck', nav.getBoundingClientRect().top <= 0 && window.scrollY > 0);
    };
    window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    update();
  }
  if (reduce || !('IntersectionObserver' in window)) return;

  const season = document.querySelector('.season-panel strong');
  const target = season && parseInt(season.textContent, 10);
  if (target > 0) {
    const width = season.textContent.trim().length;
    const start = performance.now() + 550;
    const tick = now => {
      const t = Math.min(1, Math.max(0, (now - start) / 900));
      const value = Math.round(target * (1 - Math.pow(1 - t, 3)));
      season.textContent = String(value).padStart(width, '0');
      if (t < 1) requestAnimationFrame(tick);
    };
    season.textContent = '0'.padStart(width, '0');
    requestAnimationFrame(tick);
  }

  const selector = [
    '.league-team', '.hub-card', '.home-panel', '.league-teams .section-heading', '.league-hubs .section-heading',
    '.champ-card', '.team-member-card', '.team-profile', '.hl-card', '.faction-card', '.draft-cta', '.mask-box',
    '.champion-status', '.event-poster', '.event-video', '.table-scroll', '.note-content > h2', '.hl-season > h2'
  ].join(',');
  const items = [...document.querySelectorAll(selector)].filter(el => !el.closest('.league-intro'));
  if (!items.length) return;
  const observer = new IntersectionObserver(entries => {
    let i = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.style.setProperty('--reveal-delay', `${Math.min(i++, 8) * 70}ms`);
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0 });
  for (const el of items) { el.setAttribute('data-reveal', ''); observer.observe(el); }
  document.documentElement.classList.add('motion-ready');
})();

// Videos page: YouTube-style player dialog, relative dates, "Als Nächstes".
(() => {
  const cards = [...document.querySelectorAll('.yt-card')];
  if (!cards.length) return;
  const rtf = 'Intl' in window && Intl.RelativeTimeFormat ? new Intl.RelativeTimeFormat('de', { numeric: 'auto' }) : null;
  const relative = iso => {
    const days = Math.round((Date.now() - new Date(`${iso}T12:00:00`).getTime()) / 86400000);
    if (!rtf || Number.isNaN(days)) return null;
    const steps = [[365, 'year'], [30, 'month'], [7, 'week'], [1, 'day']];
    for (const [size, unit] of steps) if (Math.abs(days) >= size) return rtf.format(-Math.round(days / size), unit);
    return 'heute';
  };
  for (const time of document.querySelectorAll('time[data-relative]')) {
    const text = relative(time.getAttribute('datetime'));
    if (text) { time.title = time.textContent; time.textContent = text; }
  }

  const info = card => ({
    source: (card.querySelector('video source') || card.querySelector('video')).getAttribute('src'),
    poster: card.querySelector('video').getAttribute('poster'),
    title: card.querySelector('.title')?.textContent.trim() || 'Video',
    sub: card.querySelector('.yt-sub')?.textContent.replace(/\s+/g, ' ').trim() || '',
    subParts: [...(card.querySelector('.yt-sub')?.children || [])].map(node => node.textContent.trim()).filter(Boolean),
    href: card.querySelector('.yt-event-link')?.getAttribute('href') || '',
    duration: card.dataset.duration || '',
  });

  const dialog = document.createElement('dialog');
  dialog.className = 'yt-modal';
  dialog.setAttribute('aria-label', 'Videoplayer');
  dialog.innerHTML = '<div class="yt-modal-inner"><div class="yt-modal-main">'
    + '<video class="yt-modal-video" controls playsinline preload="auto"></video>'
    + '<h2 class="yt-modal-title"></h2><p class="yt-modal-sub"></p>'
    + '<div class="yt-modal-actions"><a class="yt-btn yt-modal-event">Zur Event-Seite</a>'
    + '<a class="yt-btn yt-modal-download" download>Download MP4</a></div></div>'
    + '<aside class="yt-modal-next"><p class="eyebrow">Als Nächstes</p><ol></ol></aside>'
    + '<button class="yt-modal-close" type="button" aria-label="Player schließen">✕</button></div>';
  document.body.appendChild(dialog);
  const player = dialog.querySelector('video');
  const list = dialog.querySelector('ol');

  function open(card) {
    const data = info(card);
    player.poster = data.poster;
    player.src = data.source;
    dialog.querySelector('.yt-modal-title').textContent = data.title;
    dialog.querySelector('.yt-modal-sub').textContent = data.subParts.join(' · ');
    const event = dialog.querySelector('.yt-modal-event');
    event.hidden = !data.href;
    event.href = data.href || '#';
    dialog.querySelector('.yt-modal-download').href = data.source;
    const visible = [...document.querySelectorAll('.yt-card:not([hidden])')];
    const start = visible.indexOf(card) + 1;
    const next = [...visible.slice(start), ...visible.slice(0, start)].filter(other => other !== card).slice(0, 8);
    list.innerHTML = '';
    for (const other of next) {
      const item = info(other);
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'yt-next-item';
      button.innerHTML = '<span class="yt-next-thumb"><img alt="" loading="lazy"><em></em></span><span><strong></strong><small></small></span>';
      button.querySelector('img').src = item.poster;
      const length = button.querySelector('em');
      if (item.duration) length.textContent = item.duration; else length.remove();
      button.querySelector('strong').textContent = item.title;
      button.querySelector('small').textContent = item.subParts.join(' · ');
      button.addEventListener('click', () => open(other));
      li.appendChild(button);
      list.appendChild(li);
    }
    if (!dialog.open) dialog.showModal();
    dialog.querySelector('.yt-modal-inner').scrollTop = 0;
    player.play().catch(() => {});
  }
  dialog.addEventListener('close', () => { player.pause(); player.removeAttribute('src'); player.load(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.querySelector('.yt-modal-close').addEventListener('click', () => dialog.close());

  for (const card of cards) {
    const overlay = card.querySelector('.yt-thumb-overlay');
    const video = card.querySelector('video');
    video.removeAttribute('controls');
    video.setAttribute('tabindex', '-1');
    if (overlay) {
      overlay.hidden = false;
      overlay.addEventListener('click', () => open(card));
    }
  }
  for (const trigger of document.querySelectorAll('[data-play-index]')) {
    trigger.hidden = false;
    trigger.addEventListener('click', event => {
      const card = cards.find(node => node.dataset.index === trigger.dataset.playIndex);
      if (!card) return;
      event.preventDefault();
      open(card);
    });
  }
  document.documentElement.classList.add('yt-ready');
})();

// Roster index: search, filter chips and sortable columns. State lives in the
// URL (?q=…&filter=…&sort=…), so a filtered view can be shared or bookmarked.
(() => {
  const browser = document.querySelector('.roster-browser');
  if (!browser) return;
  const toolbar = browser.querySelector('.roster-toolbar');
  const input = browser.querySelector('[data-roster-search]');
  const chips = [...browser.querySelectorAll('.roster-chips button')];
  const tbody = browser.querySelector('tbody');
  const rows = [...tbody.rows];
  const headers = [...browser.querySelectorAll('thead th[data-sort]')];
  const count = browser.querySelector('[data-roster-count]');
  const empty = browser.querySelector('[data-roster-empty]');
  const fold = text => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  for (const row of rows) row.dataset.fold = fold(row.dataset.search || '');
  const params = new URLSearchParams(location.search);
  const state = { q: params.get('q') || '', filter: params.get('filter') || 'all', sort: params.get('sort') || 'name', dir: params.get('dir') || '' };
  if (!chips.some(chip => chip.dataset.filter === state.filter)) state.filter = 'all';
  if (!headers.some(th => th.dataset.sort === state.sort)) state.sort = 'name';
  const defaultDir = key => (headers.find(th => th.dataset.sort === key)?.dataset.type === 'num' || key === 'last' ? 'desc' : 'asc');
  if (state.dir !== 'asc' && state.dir !== 'desc') state.dir = defaultDir(state.sort);
  input.value = state.q;

  const cellValue = (row, key) => row.querySelector(`.col-${key}`)?.dataset.v || '';
  function sort() {
    const th = headers.find(header => header.dataset.sort === state.sort);
    const numeric = th.dataset.type === 'num';
    const factor = state.dir === 'asc' ? 1 : -1;
    const sorted = rows.slice().sort((a, b) => {
      const x = cellValue(a, state.sort); const y = cellValue(b, state.sort);
      const result = numeric ? Number(x) - Number(y) : (!x && y ? 1 : x && !y ? -1 : x.localeCompare(y, 'de', { sensitivity: 'base' }) * factor);
      return (numeric ? result * factor : result) || cellValue(a, 'name').localeCompare(cellValue(b, 'name'), 'de');
    });
    tbody.append(...sorted);
    for (const header of headers) {
      if (header === th) header.setAttribute('aria-sort', state.dir === 'asc' ? 'ascending' : 'descending');
      else header.removeAttribute('aria-sort');
    }
  }
  function filter() {
    const query = fold(state.q);
    let shown = 0;
    for (const row of rows) {
      const visible = row.dataset.filters.split(' ').includes(state.filter) && (!query || row.dataset.fold.includes(query));
      row.hidden = !visible;
      if (visible) shown += 1;
    }
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.filter === state.filter));
    const pressed = chips.find(chip => chip.dataset.filter === state.filter);
    if (pressed) pressed.parentNode.scrollLeft = pressed.offsetLeft - pressed.parentNode.offsetLeft - 16;
    count.textContent = shown === rows.length ? `${rows.length} Wrestler` : `${shown} von ${rows.length} Wrestlern`;
    empty.hidden = shown > 0;
  }
  function remember() {
    const next = new URLSearchParams();
    if (state.q) next.set('q', state.q);
    if (state.filter !== 'all') next.set('filter', state.filter);
    if (state.sort !== 'name') next.set('sort', state.sort);
    if (state.dir !== defaultDir(state.sort)) next.set('dir', state.dir);
    const query = next.toString();
    history.replaceState(null, '', query ? `?${query}` : location.pathname);
  }

  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.q = input.value.trim(); filter(); remember(); }, 80);
  });
  input.addEventListener('keydown', event => { if (event.key === 'Escape' && input.value) { input.value = ''; state.q = ''; filter(); remember(); } });
  for (const chip of chips) {
    chip.addEventListener('click', () => { state.filter = chip.dataset.filter; filter(); remember(); });
  }
  for (const th of headers) {
    th.querySelector('button').addEventListener('click', () => {
      const key = th.dataset.sort;
      state.dir = state.sort === key ? (state.dir === 'asc' ? 'desc' : 'asc') : defaultDir(key);
      state.sort = key;
      sort(); remember();
    });
  }
  document.addEventListener('keydown', event => {
    if (event.key === '/' && !/input|textarea|select/i.test(document.activeElement?.tagName || '')) { event.preventDefault(); input.focus(); }
  });
  toolbar.hidden = false;
  sort(); filter();
})();
