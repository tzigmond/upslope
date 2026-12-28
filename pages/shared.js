/* ---------------------------------------------------------------------------
   Pieces used on several pages: the headline, the star, one row of a list.
   ------------------------------------------------------------------------- */
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};
/* Where the site lives, such as https://tzigmond.github.io/upslope/. Each page's <base> tag
   says how far up that is. Pinning it to the full address keeps every short link working
   after the address bar changes. */
const ROOT = document.baseURI;
document.querySelector('base').href = ROOT;
// The site's names are set once, at the top of index.html. This fills in the rest.
const NAMES = {
  short: document.querySelector('[name=application-name]').content,
  full: document.querySelector('[property="og:site_name"]').content,
};
document.querySelectorAll('[data-name]').forEach(s => {
  s.textContent = NAMES[s.dataset.name];
});
document.querySelector('.brand').ariaLabel = NAMES.short + ', home';
let view = 'home'; // home, map, mountains, how, or mountain
let open = null; // the mountain being looked at, on its own page
let pick = null; // the headline mountain, or null if none can be recommended
const phoneSize = () => innerWidth < 800;

// Colors for a "feels like" number, from violet for brutal to orange for mild.
// The number is always shown as well, so nobody has to rely on the color.
const HEAT = [
  [-10, '#c4a4ff'],
  [5, '#8fb0ff'],
  [20, '#9adcf5'],
  [32, '#e6edf5'],
  [Infinity, '#ffc58a'],
];
const heat = f => HEAT.find(h => f < h[0])[1];
const dayName = (d, long) =>
  d === 0
    ? 'Today'
    : d === 1
      ? 'Tomorrow'
      : new Date(Date.now() + d * 864e5).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short' });
/* How much is open, who says so, and when. Used on the mountain page and the trail map. */
function statusLines(m) {
  const s = m.status;
  if (!s) return [el('p', { className: 'soft' }, 'Open or closed: we don’t have that for this mountain yet.')];
  const of = (x, what) => `${x.open} of ${x.total} ${what}`,
    next = s.lift_list.some(x => x[2] === 'scheduled');
  return [
    el(
      'p',
      {},
      s.lifts
        ? `${of(s.lifts, 'lifts')} ${next ? 'are open or set to run next' : 'are open'}, and ${of(s.runs, 'runs')}.`
        : `${of(s.runs, 'runs')} are open. This resort only reports its lifts while they run.`,
    ),
    el(
      'small',
      { className: isOld(m) ? 'warn' : '' },
      `Source: ${s.source}. ${isOld(m) ? 'This is old: updated' : 'Updated'} ${clock(s.checked)}.`,
    ),
  ];
}
const when = () => (day < 2 ? dayName(day).toLowerCase() : 'on ' + dayName(day, true));
const hour = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
const cap = s => s[0].toUpperCase() + s.slice(1);
const go = m => visit(ROOT + pathOf(m));
const picture = (m, tall) => `img/${slugOf(m)}${tall ? '-tall' : ''}.webp`;
const describe = m => `3D view of ${m.name}, drawn from height data`;

/* ---------- Pieces used on several pages ---------- */
function star(m, words) {
  const fav = S.fav.includes(keyOf(m));
  const b = el('button', {
    className: 'star',
    textContent: (fav ? '★' : '☆') + (words ? (fav ? ' Favorite' : ' Add to favorites') : ''),
    onclick: () => {
      S.fav = fav ? S.fav.filter(k => k !== keyOf(m)) : [...S.fav, keyOf(m)];
      save();
      draw();
    },
  });
  b.setAttribute('aria-pressed', fav);
  if (!words) b.setAttribute('aria-label', 'Favorite ' + m.name);
  return b;
}
function item(m) {
  const d = skiDay(m, day),
    info = el('div', {}, el('a', { className: 'open', href: pathOf(m) }, m.name));
  const row = el('article', { className: 'item' }, star(m), info);
  row.dataset.id = m.id;
  if (!d) {
    row.append(el('span', { className: 'wait' }, m.wx ? 'No forecast' : trouble ? '' : 'Loading…'));
    return row;
  }
  const risk = dangers(d),
    snow = snowText(m, d);
  if (d.gust >= 20 && d.gust < LIFT_WIND) snow.push(windText(d));
  if (snowDone && !m.recent) snow.push('ranked without snow data');
  if (m.top - m.base < SMALL_HILL) snow.push('a small hill, so never the pick');
  info.append(
    el('p', {}, wear(d).short),
    ...risk.map(r => el('small', { className: 'warn' }, '⚠ ' + r.short)),
    el('small', {}, snow.map(s => cap(s) + '.').join(' ')),
  );
  const top = el('b', { className: 'top', ariaLabel: 'Summit ' + deg(d.am.top.f) }, deg(d.am.top.f));
  top.style.background = heat(d.am.top.f);
  row.append(top, el('b', { ariaLabel: 'Village ' + deg(d.am.base.f) }, deg(d.am.base.f)));
  return row;
}
// Long lists only load the mountains you scroll to, which keeps us well under
// the weather service's free limits.
const watcher = new IntersectionObserver(
  seen => {
    for (const e of seen) if (e.isIntersecting) want(M[+e.target.dataset.id]);
  },
  { rootMargin: '300px' },
);

/* "1 h 40 min from Denver". Denver is only a starting guess. A person's real location
   is asked for only if they choose it, is used right here to find the nearest city,
   and is never sent or saved. */
function fromWhere(m) {
  const s = el(
    'select',
    { className: 'from', ariaLabel: 'Where you are driving from' },
    ...Object.keys(CITIES).map(c => new Option(c, c)),
    new Option('Near me', 'near'),
    new Option('Anywhere', 'any'),
  );
  s.value = S.from;
  if (!s.value) s.value = 'any';
  const use = city => {
    S.from = city;
    save();
    draw();
  };
  s.onchange = () => {
    if (s.value !== 'near') return use(s.value);
    const no = () => {
      s.value = S.from;
    }; // refused or failed: leave it as it was
    if (!navigator.geolocation) return no();
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        const far = ([la, lo]) => Math.hypot((la - c.latitude) * 69, (lo - c.longitude) * 53);
        const near = Object.keys(CITIES).sort((a, b) => far(CITIES[a]) - far(CITIES[b]))[0];
        use(far(CITIES[near]) < 100 ? near : 'any'); // too far away to be driving up for the day
      },
      no,
      { timeout: 10000, maximumAge: 36e5 },
    );
  };
  const t = m.drive[S.from];
  return el('p', { className: 'drive' }, t ? lasts(t) + ' drive from ' : 'Driving from ', s);
}
// When the drive changed the answer, say what it cost.
function farther() {
  const m = bestAnywhere(M)[0];
  if (!m || m === pick || !m.drive[S.from]) return '';
  return el(
    'p',
    { className: 'drive' },
    'Worth a longer drive: ',
    el('a', { href: pathOf(m) }, m.name),
    `, ${lasts(m.drive[S.from])}.`,
  );
}

/* The answer at the top of Home and Map. */
function headline() {
  const d = pick && skiDay(pick, day),
    loaded = M.some(m => skiDay(m, day));
  if (!d) {
    const hello = view === 'map' ? 'Colorado ski weather map' : `Tomorrow at ${M.length} Colorado ski mountains`;
    const why =
      trouble ||
      (!loaded
        ? M.some(m => m.wx)
          ? 'No forecast for this day yet.'
          : 'Getting the forecast…'
        : snowDone
          ? 'No top pick right now, because no snow station is answering.'
          : 'Checking the snow stations…');
    return [el('h1', { className: 'hello' }, hello), el('p', { className: trouble ? 'warn' : 'soft' }, why)];
  }
  // Just the name, with a small label. The next lines say why.
  return [
    el(
      'h1',
      {},
      el('span', { className: 'pick' }, dayName(day, true) + '’s pick '),
      el('a', { href: pathOf(pick) }, pick.name),
    ),
    temps(d),
    el('p', {}, cap(reason(pick, d)).replace(' and ', ', ').replace(' up top', '') + '.'),
    el('p', {}, wear(d).short + '.'),
    el('p', { className: 'why' }, whyPick(true)),
    ...dangers(d).map(r => el('p', { className: 'warn' }, '⚠ ' + r.short)),
    fromWhere(pick),
    moreAbout(d),
  ];
}
/* The numbers behind the pick, for anyone who wants them. */
let moreOpen = false;
function moreAbout(d) {
  const box = el(
    'details',
    { className: 'about-pick', open: moreOpen },
    el('summary', {}, 'More about this pick'),
    el('p', {}, whyPick()),
    coldNote(d),
    corrected(d),
    farther(),
  );
  box.ontoggle = () => (moreOpen = box.isConnected ? box.open : moreOpen);
  return box;
}
const temps = d =>
  el(
    'div',
    { className: 'temps' },
    el(
      'div',
      { className: 'now' },
      ...[
        ['Summit', d.am.top],
        ['Mid-mountain', d.am.mid],
        ['Village', d.am.base],
      ].map(([name, a]) => el('div', {}, el('b', {}, degU(a.f)), name)),
    ),
    el('small', {}, 'Feels like, 9am to noon'),
  );
const coldNote = d => (coldVillage(d) ? el('p', { className: 'soft fixed' }, coldVillage(d)) : '');
// Our number is the big one, and the normal forecast is always beside it.
const corrected = d =>
  d.fixed
    ? el(
        'p',
        { className: 'soft fixed' },
        `Corrected by our model. Normal forecast: summit ${degU(d.am.top.f0)}, middle ${degU(d.am.mid.f0)}, village ${degU(d.am.base.f0)}.`,
      )
    : '';
/* "Saturday at Winter Park": the best day and place this week. The link opens that
   mountain already set to that day. */
const goOn = (m, n, words) =>
  el('a', { href: pathOf(m), onclick: () => ((day = n), (sharedDate = null)) }, words || dayName(n, true));
const farOff = n =>
  n >= 4 ? el('p', { className: 'soft' }, `That is ${n} days away, so check again closer to it.`) : '';
const againstDay = ({ m, d, next }) =>
  next ? beats(dayName(next.n, true).replace('Tom', 'tom'), edges(m, d, m, next.d)) : '';
function weekBox() {
  const w = snowDone && bestOfWeek();
  if (!w) return '';
  return el(
    'section',
    { className: 'block week' },
    el('h2', {}, 'Best day this week'),
    el('p', { className: 'big-day' }, goOn(w.m, w.n, `${dayName(w.n, true)} at ${w.m.name}`)),
    el('p', {}, dayFacts(w.d) + ' ' + againstDay(w)),
    farOff(w.n),
  );
}
const retry = () =>
  el('button', {
    className: 'again',
    textContent: 'Try again',
    onclick: () => {
      trouble = '';
      draw();
    },
  });
const load = a => {
  if (!trouble) a.forEach(want);
};
