const { app, states, buildTime, viewports } = gallery;
document.title = app + ' · State gallery';
document.querySelector('.brand').textContent = app;
function escapeLabel(value) {
  const span = document.createElement('span');
  span.textContent = value;
  return span.innerHTML.replaceAll('"', '&quot;');
}
const $ = (id) => document.getElementById(id);
const { list, query, filter, preview, grid, browse, prev, next, side, zoom, indexButton } =
  Object.fromEntries([...document.querySelectorAll('[id]')].map((el) => [el.id, el]));
const dot = (s) => '<span class="dot ' + s.kind + '" aria-hidden="true"></span>';
const image = (s, d) => 'shots/' + s.id + '-' + d + '.png';
const label = (d) => (d === 'desktop' ? 'Desktop' : 'Phone');
let mode = innerWidth < 760 ? 'phone' : 'both';
let shown = states;
let overview = false;
let current = states.find((s) => s.id === location.hash.slice(1)) || states[0];
$('total').textContent =
  states.length + ' states   ·   Playwright   /   ' + new Date(buildTime).toLocaleDateString();
function showIndex(visible) {
  side.classList.toggle('open', visible);
  indexButton.setAttribute('aria-expanded', visible);
  indexButton.textContent = visible ? 'Close' : 'Browse states';
}
function choose(s) {
  if (!s) return;
  current = s;
  overview = false;
  showIndex(false);
  history.replaceState(null, '', '#' + s.id);
  render();
  const node = list.querySelector('[aria-current]');
  if (node) {
    const y = node.getBoundingClientRect().top - list.getBoundingClientRect().top;
    if (y < 0 || y + node.clientHeight > list.clientHeight)
      list.scrollTop += y - list.clientHeight / 2;
  }
}
function update() {
  const words = query.value.toLowerCase().trim().split(/\s+/);
  shown = states.filter((s) => {
    const key = [s.id, s.title, s.group, s.kind, s.note || ''].join(' ').toLowerCase();
    return (!filter.value || filter.value === s.kind) && words.every((w) => key.includes(w));
  });
  const groups = Map.groupBy(shown, (s) => s.group);
  list.innerHTML = Array.from(groups, ([group, items]) => {
    const links = items.map(
      (s) => `<a href="#${s.id}" data-id="${s.id}">${dot(s)}${escapeLabel(s.title)}</a>`,
    );
    return `<h2>${escapeLabel(group)}<span>${items.length}</span></h2>${links.join('')}`;
  }).join('');
  list.scrollTop = 0;
  if (shown.length && !shown.includes(current)) current = shown[0];
  if (shown.length) history.replaceState(null, '', '#' + current.id);
  render();
}
function render() {
  const pos = shown.indexOf(current);
  const n = shown.length;
  $('count').textContent = n + ' / ' + states.length;
  $('empty').hidden = n > 0;
  preview.hidden = overview || !n;
  grid.hidden = !overview || !n;
  browse.setAttribute('aria-pressed', overview);
  browse.textContent = overview ? 'Detail' : 'Grid';
  prev.disabled = overview || pos <= 0;
  next.disabled = overview || pos >= n - 1;
  list.querySelectorAll('a').forEach((a) => {
    if (a.dataset.id === current.id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  document.querySelectorAll('[data-mode]').forEach((el) => {
    el.setAttribute('aria-pressed', el.dataset.mode === mode);
  });
  $('title').textContent = !n ? 'No results' : overview ? 'All matching screens' : current.title;
  $('crumb').innerHTML =
    overview || !n
      ? n + ' states'
      : dot(current) +
        escapeLabel(current.group) +
        ' &nbsp; / &nbsp; ' +
        current.kind +
        ' &nbsp; · &nbsp; ' +
        (pos + 1) +
        ' of ' +
        n;
  $('note').textContent =
    (!overview && current.note ? current.note + ' · ' : '') +
    'Playwright screenshots with simulated data. No live actions.';
  preview.innerHTML = grid.innerHTML = '';
  if (!n) return;
  const devices = mode === 'both' ? ['desktop', 'phone'] : [mode];
  if (overview) {
    grid.innerHTML = shown
      .map((s) => {
        const thumbs = devices
          .map((d) => `<img loading="lazy" alt="${label(d)}" src="${image(s, d)}">`)
          .join('');
        return `<button class="tile" data-id="${s.id}">
     <div class="thumb">${thumbs}</div>
     <small>${escapeLabel(s.group)} · ${s.kind}</small>
     <span class="row">${dot(s)}${escapeLabel(s.title)}</span>
   </button>`;
      })
      .join('');
  } else {
    preview.classList.toggle('single', mode !== 'both');
    preview.innerHTML = devices
      .map(
        (d) => `
    <figure class="${d}">
      <figcaption>${label(d)} <small>${viewports[d].width} px wide</small></figcaption>
      <button aria-label="Enlarge ${label(d)}" data-zoom="${d}">
        <img alt="${escapeLabel(current.title)} on ${label(d)}" src="${image(current, d)}">
      </button>
    </figure>`,
      )
      .join('');
  }
  document.querySelector('main').scrollTop = 0;
  window.scrollTo(0, 0);
}
query.oninput = filter.onchange = update;
$('clear').onclick = () => {
  query.value = filter.value = '';
  update();
};
browse.onclick = () => {
  overview = !overview;
  render();
};
prev.onclick = () => choose(shown[shown.indexOf(current) - 1]);
next.onclick = () => choose(shown[shown.indexOf(current) + 1]);
indexButton.onclick = () => showIndex(!side.classList.contains('open'));
document.addEventListener('click', (e) => {
  const link = e.target.closest('[data-id]');
  if (link) {
    e.preventDefault();
    choose(shown.find((s) => s.id === link.dataset.id));
  }
  const view = e.target.closest('[data-mode]');
  if (view) {
    mode = view.dataset.mode;
    render();
  }
  const magnify = e.target.closest('[data-zoom]');
  if (magnify) {
    zoom.querySelector('b').textContent = current.title;
    zoom.querySelector('img').src = image(current, magnify.dataset.zoom);
    zoom.querySelector('img').alt = current.title;
    zoom.showModal();
    zoom.scrollTop = 0;
  }
});
zoom.onclick = (e) => {
  if (e.target === zoom || e.target.closest('button')) zoom.close();
};
window.addEventListener('keydown', (e) => {
  if (zoom.open) return;
  if (e.key === 'Escape') showIndex(false);
  if (['INPUT', 'SELECT'].includes(e.target.tagName) || e.altKey || e.metaKey || e.ctrlKey) return;
  if (e.key === 'ArrowLeft') prev.click();
  if (e.key === 'ArrowRight') next.click();
  if (e.key === '/') {
    e.preventDefault();
    showIndex(true);
    query.focus();
  }
});
window.addEventListener('hashchange', () => {
  const item = states.find((s) => s.id === location.hash.slice(1));
  if (item) {
    if (!shown.includes(item)) $('clear').click();
    choose(item);
  }
});
update();
list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
