/* ---------------------------------------------------------------------------
   Puts it together: draws the right page, follows the address bar, and only
   then goes to get the map. Loaded last, after everything in pages/.
   ------------------------------------------------------------------------- */
function draw() {
  worked = new Map();
  try {
    drawPage();
  } finally {
    worked = null;
  }
}
function drawPage() {
  // An old forecast must never pass for a live one.
  $('saved').hidden = !savedAt;
  if (savedAt) $('saved').textContent = `No connection. This forecast was saved ${clock(savedAt)}.`;
  // Redrawing replaces the buttons, so keyboard focus and scroll are put back.
  const at = document.activeElement,
    row = at?.closest?.('.item, .all tbody tr')?.dataset.id,
    cls = at?.className,
    inHead = at?.closest?.('.all thead') && at.textContent.replace(/[▲▼]/g, ''),
    y = scrollY,
    py = $('panel').scrollTop;
  pick = eligible(M)[0] || null;
  document.body.dataset.view = view;
  setMeta();
  document
    .querySelectorAll('#menu a')
    .forEach(a => (a.dataset.to === view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.querySelectorAll('#days button').forEach((b, i) => b.setAttribute('aria-pressed', i === day));
  document.querySelectorAll('#units span').forEach(s => s.classList.toggle('on', s.dataset.u === S.unit));
  $('units').ariaLabel =
    S.unit === 'F' ? '°F °C: showing Fahrenheit. Switch to Celsius' : '°F °C: showing Celsius. Switch to Fahrenheit';
  document.querySelectorAll('#passes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === S.pass));
  $('tools').hidden = view !== 'map' && view !== 'home';
  $('search').hidden = view !== 'map';
  $('how-page').hidden = view !== 'how';
  $('days').hidden = $('lead').hidden = view === 'how';
  $('dayrow').hidden = view === 'how' || view === 'webcams'; // a camera only shows right now
  if (view === 'how') {
    $('list').replaceChildren();
    live().then(liveScore);
  } else
    ({
      home: drawHome,
      map: drawMap,
      mountains: drawMountains,
      webcams: drawWebcams,
      mountain: () => drawMountain(open),
    })[view]();
  // A still picture of the same 3D view sits under the live map. It shows while the
  // map loads, if the map fails, and always on a phone's home page.
  const m = open || (view === 'home' ? pick : null),
    src = m ? picture(m, phoneSize()) : '';
  $('still').hidden = !m || lost.has(src);
  if (m && $('still').getAttribute('src') !== src) $('still').src = src;
  if (m) $('still').alt = describe(m);
  $('credit').textContent = m ? MAP_CONFIG.credit : '';
  if (typeof drawPins === 'function') drawPins();
  scrollTo(0, y);
  $('panel').scrollTop = py;
  // The packing list is kept, not rebuilt, so typing in it can simply carry on.
  if (at?.closest?.('.pack')?.isConnected) at.focus({ preventScroll: true });
  else if (row) $('list').querySelector(`[data-id="${row}"] .${cls}`)?.focus({ preventScroll: true });
  else if (inHead)
    [...document.querySelectorAll('.all thead button')]
      .find(b => b.textContent.startsWith(inHead))
      ?.focus({ preventScroll: true });
  else if (cls === 'from') $('lead').querySelector('.from')?.focus({ preventScroll: true });
  else if (cls === 'star') $('lead').querySelector('.star')?.focus({ preventScroll: true });
}

/* Keeps the title, description and address tags right as people move around, so a
   shared or saved link always describes the page it came from. */
function setMeta() {
  const { title, description } = metaOf(view, open, M, NAMES.full),
    address = document.querySelector('[name=site-address]').content + (open ? pathOf(open) : PATHS[view]);
  if (document.title === title) return;
  document.title = title;
  for (const [tag, text] of [
    ['name=description', description],
    ['property="og:title"', title],
    ['property="og:description"', description],
    ['property="og:url"', address],
  ])
    document.querySelector(`meta[${tag}]`).content = text;
  document.querySelector('link[rel=canonical]').href = address;
}

/* ---------- Moving between pages ----------
   Every page has a real address and works when opened directly. Once our code is running,
   a click only swaps the words and moves the map we already have, which is much faster
   than loading a new page. The address bar still changes, so back and sharing work. */
function route(move) {
  if (typeof fullTrails === 'function') fullTrails(false);
  const path = location.href.split(/[?#]/)[0].slice(ROOT.length).replace('index.html', ''),
    before = open ? keyOf(open) : view;
  open = M.find(m => pathOf(m) === path) || null;
  view = open ? 'mountain' : Object.keys(PATHS).find(v => PATHS[v] === path) || 'home';
  $('about').innerHTML = open ? aboutHtml(open, M) : view === 'home' ? homeAbout(M, NAMES.short) : '';
  draw();
  if (move && before !== (open ? keyOf(open) : view)) {
    sharedDate = null;
    scrollTo(0, 0);
    $('panel').scrollTop = 0;
    document.querySelector(view === 'how' ? '#how-page h1' : '#lead h1[tabindex]')?.focus({ preventScroll: true });
  }
  if (typeof camera === 'function') camera(move);
  getMap();
}
function visit(address) {
  // Only the How it works page carries its long text, so going there is a normal page load.
  if (address === ROOT + PATHS.how && !document.querySelector('#how-page h1')) return location.assign(address);
  if (address !== location.href) history.pushState(null, '', address);
  route(true);
}
addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  // Leave new tabs, downloads and other websites to the browser.
  if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target || !M.length)
    return;
  const path = a.href.startsWith(ROOT) ? a.href.slice(ROOT.length) : null;
  if (path == null || !(Object.values(PATHS).includes(path) || M.some(m => pathOf(m) === path))) return;
  e.preventDefault();
  visit(a.href);
});
addEventListener('popstate', () => route(true));

/* Links from before December 27, 2026 looked like #copper-mountain-co. They still work. */
function oldLink() {
  const name = location.hash.slice(1),
    m = M.find(m => slugOf(m) === name),
    path = m ? pathOf(m) : { map: PATHS.map, mountains: PATHS.mountains, how: PATHS.how }[name];
  if (path == null) return false;
  if (name === 'how') location.replace(ROOT + path);
  else history.replaceState(null, '', ROOT + path);
  return true;
}
addEventListener('hashchange', () => {
  if (oldLink()) return route(true);
  takeSharedPack();
  draw();
});
let sizing;
addEventListener('resize', () => {
  clearTimeout(sizing);
  sizing = setTimeout(() => {
    if (!M.length) return;
    draw();
    if (typeof camera === 'function') camera(false);
    getMap();
  }, 150);
});

for (let d = 0; d < 7; d++)
  $('days').append(
    el('button', {
      textContent: dayName(d),
      onclick: () => {
        day = d;
        sharedDate = null;
        draw();
      },
    }),
  );
// Once the page scrolls, the day bar needs a solid background behind it.
addEventListener('scroll', () => document.body.classList.toggle('stuck', scrollY > 50), { passive: true });
$('units').onclick = () => {
  S.unit = S.unit === 'F' ? 'C' : 'F';
  save();
  draw();
};
// Browsers let you pick up any picture and drag a ghost of it around. Not here.
addEventListener('dragstart', e => e.preventDefault());
$('state').onchange = e => {
  S.state = e.target.value;
  save();
  draw();
};
let typing;
$('find').oninput = () => {
  clearTimeout(typing);
  typing = setTimeout(draw, 250);
};
$('still').onerror = () => {
  lost.add($('still').getAttribute('src'));
  $('still').hidden = true;
};

/* The search, pass and state filters only appear once the list is long enough to
   need them. A hidden filter is reset, so a choice saved on an earlier visit can
   never hide mountains with no visible way to undo it. */
function filters() {
  const states = [...new Set(M.map(m => m.st))].sort(),
    passes = Object.keys(PASS_NAMES).filter(p => M.some(m => m.pass.includes(p)));
  const pickPass = passes.length > 1,
    pickState = states.length > 1;
  $('passes').hidden = !pickPass;
  $('state').hidden = !pickState;
  $('find').hidden = M.length <= 12;
  if (!pickPass || !['all', ...passes].includes(S.pass)) S.pass = 'all';
  if (!pickState || !states.includes(S.state)) S.state = 'US';
  if (pickPass)
    for (const [p, name] of [['all', 'All'], ...passes.map(p => [p, PASS_NAMES[p]])]) {
      const b = el('button', {
        textContent: name,
        onclick: () => {
          S.pass = p;
          save();
          draw();
        },
      });
      b.dataset.p = p;
      $('passes').append(b);
    }
  $('state').append(new Option('All states', 'US'), ...states.map(s => new Option(s, s)));
  $('state').value = S.state;
}

function noMap(e) {
  console.warn('Map unavailable:', e);
  document.body.classList.add('nomap');
  $('stage').classList.add('failed');
  $('map-box').replaceChildren('The map didn’t load. Everything else still works.');
  draw();
}

/* Gets the map the first time a page needs it, and only once. A phone's home page
   never does, so it saves about a megabyte there. The forecast goes first, so a
   slow connection is not spent on scenery before the numbers. */
let asking = false;
async function getMap() {
  if (asking || !(view === 'map' || view === 'mountain' || (view === 'home' && !phoneSize()))) return;
  asking = true;
  const started = Date.now();
  // Home's view is of the pick, so it also waits for that. Starting sooner would download all
  // of Colorado first and then fly to the mountain, which is twice the data.
  const ready = () => (view === 'home' ? pick : M.some(m => m.wx));
  while (!ready() && !trouble && Date.now() - started < 5000) await new Promise(r => setTimeout(r, 50));
  document.body.append(
    // Scripts added this way run in any order unless told otherwise.
    el('script', { src: 'pages/trails.js', async: false }),
    el('script', { src: 'pages/save-maps.js', async: false }),
    el('script', {
      src: 'map.js',
      async: false,
      onerror: () => noMap('map.js did not load'),
      onload: () => {
        drawPins();
        startMap().catch(noMap);
      },
    }),
  );
}

// Saves the site on this device, so it opens without signal. After everything else, so it
// never slows down the first visit. See sw.js.
addEventListener('load', () => setTimeout(() => navigator.serviceWorker?.register('sw.js').catch(() => {}), 4000));

const lost = new Set(); // still pictures that failed to load
(async () => {
  try {
    const r = await fetch('mountains.json');
    if (!r.ok) throw new Error(r.status);
    M = (await r.json()).map(toMountain);
  } catch {
    $('lead').replaceChildren(
      el('p', { className: 'warn' }, 'The mountain list didn’t load. Check your connection, then reload.'),
    );
    return;
  }
  filters();
  oldLink();
  route(false);
  takeSharedPack();
  draw();
})();
