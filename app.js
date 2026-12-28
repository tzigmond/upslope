/* ---------------------------------------------------------------------------
   Puts it together: draws the right page, follows the address bar, and only
   then goes to get the map. Loaded last, after everything in pages/.
   ------------------------------------------------------------------------- */
function draw() {
  // Redrawing replaces the buttons, so keyboard focus and scroll are put back.
  const at = document.activeElement,
    row = at?.closest?.('.item, .all tbody tr')?.dataset.id,
    cls = at?.className,
    inHead = at?.closest?.('.all thead') && at.textContent.replace(/[▲▼]/g, ''),
    y = scrollY,
    py = $('panel').scrollTop;
  pick = eligible(M)[0] || null;
  document.body.dataset.view = view;
  document.title =
    (open ? open.name + ' | ' : { map: 'Map | ', mountains: 'Mountains | ', how: 'How it works | ' }[view] || '') +
    NAMES.full;
  document
    .querySelectorAll('#menu a')
    .forEach(a => (a.dataset.to === view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.querySelectorAll('#days button').forEach((b, i) => b.setAttribute('aria-pressed', i === day));
  document.querySelectorAll('#units span').forEach(s => s.classList.toggle('on', s.dataset.u === S.unit));
  $('units').ariaLabel =
    S.unit === 'F' ? 'Temperatures in Fahrenheit. Switch to Celsius' : 'Temperatures in Celsius. Switch to Fahrenheit';
  document.querySelectorAll('#passes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === S.pass));
  $('tools').hidden = view !== 'map';
  $('how-page').hidden = view !== 'how';
  $('days').hidden = $('lead').hidden = view === 'how';
  $('dayrow').hidden = view === 'how';
  if (view === 'how') {
    $('list').replaceChildren();
    live().then(liveScore);
  } else ({ home: drawHome, map: drawMap, mountains: drawMountains, mountain: () => drawMountain(open) })[view]();
  // A still picture of the same 3D view sits under the live map. It shows while the
  // map loads, if the map fails, and always on a phone's home page.
  const m = open || (view === 'home' ? pick : null),
    src = m ? picture(m, phoneSize()) : '';
  $('still').hidden = !m || lost.has(src);
  if (m && $('still').getAttribute('src') !== src) $('still').src = src;
  $('credit').textContent = m ? MAP_CONFIG.credit : '';
  if (typeof drawPins === 'function') drawPins();
  scrollTo(0, y);
  $('panel').scrollTop = py;
  if (row) $('list').querySelector(`[data-id="${row}"] .${cls}`)?.focus({ preventScroll: true });
  else if (inHead)
    [...document.querySelectorAll('.all thead button')]
      .find(b => b.textContent.startsWith(inHead))
      ?.focus({ preventScroll: true });
  else if (cls === 'from') $('lead').querySelector('.from')?.focus({ preventScroll: true });
  else if (cls === 'star') $('lead').querySelector('.star')?.focus({ preventScroll: true });
}

// The address bar holds the page, so the back button works and any page can be
// shared as a link.
function route(move) {
  const was = location.hash,
    name = was.slice(1),
    before = open ? keyOf(open) : view;
  open = M.find(m => linkOf(m) === was) || null;
  view = open ? 'mountain' : PAGES.includes(name) ? name : 'home';
  draw();
  if (move && before !== (open ? keyOf(open) : view)) {
    scrollTo(0, 0);
    $('panel').scrollTop = 0;
    document.querySelector(view === 'how' ? '#how-page h1' : '#lead h1[tabindex]')?.focus({ preventScroll: true });
  }
  if (typeof camera === 'function') camera(move);
  getMap();
}
addEventListener('hashchange', () => route(true));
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
    passes = Object.keys(PASSES).filter(p => M.some(m => m.pass.includes(p)));
  const pickPass = passes.length > 1,
    pickState = states.length > 1;
  $('passes').hidden = !pickPass;
  $('state').hidden = !pickState;
  $('find').hidden = M.length <= 12;
  if (!pickPass || !['all', 'both', ...passes].includes(S.pass)) S.pass = 'all';
  if (!pickState || !states.includes(S.state)) S.state = 'US';
  if (pickPass)
    for (const [p, name] of [...passes.map(p => [p, PASSES[p]]), ['both', 'Any pass'], ['all', 'All']]) {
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
  while (!M.some(m => m.wx) && !trouble && Date.now() - started < 5000) await new Promise(r => setTimeout(r, 50));
  document.body.append(
    el('script', {
      src: 'map.js',
      onerror: () => noMap('map.js did not load'),
      onload: () => {
        drawPins();
        startMap().catch(noMap);
      },
    }),
  );
}

const lost = new Set(); // still pictures that failed to load
let SPOTS = {}; // where the summit and village sit in each still picture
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
  fetch('img/spots.json')
    .then(r => r.json())
    .then(s => {
      SPOTS = s;
      draw();
    })
    .catch(() => {});
  filters();
  route(false);
})();
