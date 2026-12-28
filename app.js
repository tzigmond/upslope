/* ---------------------------------------------------------------------------
   The page. Draws the headline, the list and the mountain page, and only
   then goes to get the map.
   ------------------------------------------------------------------------- */
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const PASSES = { ikon: 'Ikon', epic: 'Epic' };
// The site's names are set once, at the top of index.html. This fills in the rest.
const NAMES = { short: document.querySelector('[name=application-name]').content, full: document.querySelector('[property="og:site_name"]').content };
document.querySelectorAll('[data-name]').forEach(s => { s.textContent = NAMES[s.dataset.name]; });
document.querySelector('.brand').ariaLabel = NAMES.short + ', home';
let view = 'home';                           // home, map, mountains, how, or mountain
let open = null;                             // the mountain being looked at, on its own page
let pick = null;                             // the headline mountain, or null if none can be recommended
const PAGES = ['map', 'mountains', 'how'];
const phoneSize = () => innerWidth < 800;

// Colors for a "feels like" number, from violet for brutal to orange for mild.
// The number is always shown as well, so nobody has to rely on the color.
const HEAT = [[-10, '#c4a4ff'], [5, '#8fb0ff'], [20, '#9adcf5'], [32, '#e6edf5'], [Infinity, '#ffc58a']];
const heat = f => HEAT.find(h => f < h[0])[1];
const dayName = (d, long) => d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : new Date(Date.now() + d * 864e5).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short' });
const when = () => day < 2 ? dayName(day).toLowerCase() : 'on ' + dayName(day, true);
const hour = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
const cap = s => s[0].toUpperCase() + s.slice(1);
const linkOf = m => '#' + (m.name + ' ' + m.st).toLowerCase().replace(/[^a-z0-9]+/g, '-');
const go = m => { location.hash = m ? linkOf(m) : 'mountains'; };
const picture = (m, tall) => `img/${linkOf(m).slice(1)}${tall ? '-tall' : ''}.webp`;

/* ---------- Pieces used on several pages ---------- */
function star(m) {
  const fav = S.fav.includes(keyOf(m));
  const b = el('button', { className: 'star', textContent: fav ? '★' : '☆', onclick: () => { S.fav = fav ? S.fav.filter(k => k !== keyOf(m)) : [...S.fav, keyOf(m)]; save(); draw(); } });
  b.setAttribute('aria-pressed', fav); b.setAttribute('aria-label', 'Favorite ' + m.name);
  return b;
}
function item(m) {
  const d = skiDay(m, day), info = el('div', {}, el('button', { className: 'open', onclick: () => go(m) }, m.name));
  const row = el('article', { className: 'item' }, star(m), info);
  row.dataset.id = m.id;
  if (!d) { row.append(el('span', { className: 'wait' }, m.wx ? 'No forecast' : trouble ? '' : 'Loading…')); return row; }
  const risk = dangers(d), snow = snowText(m, d);
  if (d.gust >= 20 && d.gust < LIFT_WIND) snow.push(windText(d));
  if (snowDone && !m.recent) snow.push('ranked without snow data');
  info.append(el('p', {}, wear(d).short), ...risk.map(r => el('small', { className: 'warn' }, '⚠ ' + r.short)), el('small', {}, snow.map(s => cap(s) + '.').join(' ')));
  const top = el('b', { className: 'top', ariaLabel: 'Summit ' + deg(d.top[1].f) }, deg(d.top[1].f)); top.style.background = heat(d.top[1].f);
  row.append(top, el('b', { ariaLabel: 'Village ' + deg(d.base[1].f) }, deg(d.base[1].f)));
  return row;
}
// Long lists only load the mountains you scroll to, which keeps us well under
// the weather service's free limits.
const watcher = new IntersectionObserver(seen => { for (const e of seen) if (e.isIntersecting) want(M[+e.target.dataset.id]); }, { rootMargin: '300px' });

/* "1 h 40 min from Denver". Denver is only a starting guess. A person's real location
   is asked for only if they choose it, is used right here to find the nearest city,
   and is never sent or saved. */
// Rounded to the half hour, because traffic matters more than ten minutes does.
const lasts = t => { if (t < 45) return t + ' min'; const h = Math.round(t / 30) / 2; return h + (h === 1 ? ' hr' : ' hrs'); };
function fromWhere(m) {
  const s = el('select', { className: 'from', ariaLabel: 'Where you are driving from' }, ...Object.keys(CITIES).map(c => new Option(c, c)), new Option('Near me', 'near'), new Option('Anywhere', 'any'));
  s.value = S.from; if (!s.value) s.value = 'any';
  const use = city => { S.from = city; save(); draw(); };
  s.onchange = () => {
    if (s.value !== 'near') return use(s.value);
    const no = () => { s.value = S.from; };        // refused or failed: leave it as it was
    if (!navigator.geolocation) return no();
    navigator.geolocation.getCurrentPosition(({ coords: c }) => {
      const far = ([la, lo]) => Math.hypot((la - c.latitude) * 69, (lo - c.longitude) * 53);
      const near = Object.keys(CITIES).sort((a, b) => far(CITIES[a]) - far(CITIES[b]))[0];
      use(far(CITIES[near]) < 100 ? near : 'any');  // too far away to be driving up for the day
    }, no, { timeout: 10000, maximumAge: 36e5 });
  };
  const t = m.drive[S.from];
  return el('p', { className: 'drive' }, t ? lasts(t) + ' drive from ' : 'Driving from ', s);
}
// When the drive changed the answer, say what it cost.
function farther() {
  const m = bestAnywhere(M)[0]; if (!m || m === pick || !m.drive[S.from]) return '';
  return el('p', { className: 'drive' }, 'Worth a longer drive: ', el('a', { href: linkOf(m) }, m.name), `, ${lasts(m.drive[S.from])}.`);
}

/* The answer at the top of Home and Map. */
function headline() {
  const d = pick && skiDay(pick, day), loaded = M.some(m => skiDay(m, day));
  if (!d) return [el(loaded ? 'h1' : 'p', { className: trouble ? 'warn' : loaded ? '' : 'soft' }, trouble || (!loaded ? (M.some(m => m.wx) ? 'No forecast for this day yet.' : 'Getting the forecast…')
    : snowDone ? 'No top pick right now, because no snow station is answering.' : 'Checking the snow stations…'))];
  // Just the name, with a small label. The next lines say why.
  return [
    el('p', { className: 'pick' }, dayName(day, true) + '’s pick'),
    el('button', { onclick: () => go(pick) }, el('h1', {}, pick.name)),
    temps(d), el('p', {}, cap(reason(pick, d)).replace(' and ', ', ').replace(' up top', '') + '.'), el('p', {}, wear(d).short + '.'), corrected(d), ...dangers(d).map(r => el('p', { className: 'warn' }, '⚠ ' + r.short)), fromWhere(pick), farther()];
}
const temps = d => el('div', { className: 'temps' }, el('div', { className: 'now' }, ...[['Summit', d.top], ['Mid-mountain', d.mid], ['Village', d.base]].map(([name, a]) => el('div', {}, el('b', {}, degU(a[1].f)), name))), el('small', {}, 'Feels like at 9am'));
// Our number is the big one, and the normal forecast is always beside it.
const corrected = d => d.fixed ? el('p', { className: 'soft fixed' }, `Corrected by our model. Normal forecast: summit ${degU(d.top[1].f0)}, middle ${degU(d.mid[1].f0)}, village ${degU(d.base[1].f0)}.`) : '';
const retry = () => el('button', { className: 'again', textContent: 'Try again', onclick: () => { trouble = ''; draw(); } });
const load = a => { if (!trouble) a.forEach(want); };

/* ---------- Home ---------- */
let sorted = { by: 'name', up: true };       // A to Z until someone taps a column
const COLUMNS = [
  { key: 'name', name: 'Mountain', of: m => m.name, up: true },
  { key: 'pass', name: 'Pass', of: m => m.pass.join() || null, cell: m => m.pass.length ? passes(m) : null, up: true },
  { key: 'drive', name: 'Drive', of: m => m.drive[S.from] ?? null, cell: m => m.drive[S.from] ? lasts(m.drive[S.from]) : null, up: true },
  { key: 'summit', name: 'Summit', unit: true, of: (m, d) => d && d.top[1].f, cell: (m, d) => { if (!d) return null; const chip = el('b', {}, deg(d.top[1].f)); chip.style.background = heat(d.top[1].f); return chip; } },
  { key: 'village', name: 'Village', unit: true, of: (m, d) => d && d.base[1].f, cell: (m, d) => d && deg(d.base[1].f) },
  { key: 'last', name: 'Snow, last 3 days', short: 'Last 3 days', of: m => totalSnow(measuredDays(m)), cell: m => m.recent ? noted(bars(measuredDays(m), 2), m.recent.from === 'estimate' ? 'estimate' : 'resort') : null },
  { key: 'next', name: 'Snow, next 7 days', short: 'Next 7 days', of: m => totalSnow(forecastDays(m)), cell: m => bars(forecastDays(m), 1, snowRange(m)) },
  { key: 'depth', name: 'Snow depth', short: 'Depth', of: m => depthOf(m)?.inches ?? null, cell: m => { const x = depthOf(m); return x && noted(Math.round(x.inches) + '"', x.from); } },
  { key: 'pack', name: 'Snowpack, % of normal', of: m => m.snow ? m.snow.pct : null, cell: m => m.snow ? m.snow.pct + '%' : null },
  { key: 'wind', name: 'Wind', short: 'Gusts', of: (m, d) => d && d.gust, cell: (m, d) => d && (d.gust >= LIFT_WIND ? '⚠ ' : '') + Math.round(d.gust), up: true },
  { key: 'lifts', name: 'Lifts open', of: m => m.status ? m.status.lifts.open : null, cell: m => openCount(m, 'lifts') },
  { key: 'runs', name: 'Runs open', of: m => m.status ? m.status.runs.open : null, cell: m => openCount(m, 'runs') },
];
// A small word under a number saying where it came from.
const noted = (main, note, old) => el('span', { className: 'noted' }, main, el('small', { className: old ? 'warn' : '' }, note));
// The resort measures its own snow. Failing that, the nearest station within 10 miles.
const depthOf = m => m.recent && m.recent.from !== 'estimate' ? { inches: m.status.snow.depth, from: 'resort' } : m.deep ? { inches: m.deep.inches, from: 'station' } : null;
const clock = t => { const d = new Date(t), today = d.toDateString() === new Date().toDateString(); return d.toLocaleString('en-US', { ...today ? {} : { weekday: 'short' }, hour: 'numeric', minute: '2-digit' }).replace(' AM', 'am').replace(' PM', 'pm'); };
const isOld = m => hoursOld(m.status.checked) > OLD_STATUS;
const openCount = (m, what) => m.status ? noted(`${m.status[what].open} of ${m.status[what].total}`, (isOld(m) ? 'old, ' : '') + clock(m.status.checked), isOld(m)) : null;
// Our own plain labels. The real pass logos are trademarks, and using them could look
// like Ikon or Epic had approved this site.
const passes = m => el('span', { className: 'passes' }, ...m.pass.map(p => el('span', { className: 'pass' }, PASSES[p] || p)));

/* One small bar per day, then the total. Every bar in the table shares one scale, so a
   taller bar always means more snow, whichever mountain it belongs to. */
const TALL = 26;                             // pixels
let mostSnow = 6;                            // inches at full height, more in a big storm
// least is the smallest amount worth claiming: 2" for the stations, 1" for a forecast.
function bars(days, least, range) {
  if (!days) return null;
  const inches = x => x.snow >= least - .05 ? Math.round(x.snow) + '"' : x.snow >= .1 || x.maybe ? `under ${least}"` : 'none';
  const total = totalSnow(days), box = el('span', { className: 'bars' }, ...days.map(x => {
    const some = x.snow >= .1, i = el('i', { className: some ? 'some' : '', title: `${new Date(x.date + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}: ${inches(x)}` });
    i.style.height = (some ? Math.max(4, Math.round(TALL * x.snow / mostSnow)) : 2) + 'px'; return i;
  }));
  box.ariaHidden = 'true';                   // the total beside it says what matters
  return el('span', { className: 'snow' }, box, el('span', { className: 'sum' }, range ? `${Math.round(range[0])} to ${Math.round(range[1])}"` : total >= least - .05 ? Math.round(total) + '"' : total >= .1 || days.some(x => x.maybe) ? `<${least}"` : '0"'));
}
function table() {
  const col = COLUMNS.find(c => c.key === sorted.by), value = m => col.of(m, skiDay(m, day)), fav = m => S.fav.includes(keyOf(m));
  mostSnow = Math.max(6, ...M.flatMap(m => [...measuredDays(m) || [], ...forecastDays(m) || []].map(x => x.snow)));
  // Favorites always come first. A mountain with no reading goes last in its half,
  // whichever way the column is sorted. Ties go A to Z.
  const rows = [...M].sort((a, b) => {
    if (fav(a) !== fav(b)) return fav(b) - fav(a);
    const x = value(a), y = value(b), tie = a.name < b.name ? -1 : 1;
    if (x == null || y == null) return (x == null) - (y == null) || tie;
    return x === y ? tie : (x < y ? -1 : 1) * (sorted.up ? 1 : -1);
  });
  // A phone shows each mountain on two lines, which stops some browsers seeing a
  // table. The roles say it still is one, for people using a screen reader.
  const role = (node, r) => { node.setAttribute('role', r); return node; };
  const head = role(el('tr', {}, role(el('td', { className: 'c-star' }), 'cell'), ...COLUMNS.map(c => {
    const on = c.key === sorted.by, th = role(el('th', { scope: 'col', className: 'c-' + c.key }, el('button', { onclick: () => { sorted = { by: c.key, up: on ? !sorted.up : !!c.up }; draw(); } }, c.name, c.unit ? el('span', { className: 'unit' }, ' °' + S.unit) : '', el('span', { className: 'arrow' }, on ? (sorted.up ? '▲' : '▼') : ''))), 'columnheader');
    if (on) th.setAttribute('aria-sort', sorted.up ? 'ascending' : 'descending');
    return th;
  })), 'row');
  const body = rows.map(m => {
    const d = skiDay(m, day), row = role(el('tr', { className: fav(m) ? 'fav' : '' }, role(el('td', { className: 'c-star' }, star(m)), 'cell'),
      role(el('th', { scope: 'row', className: 'c-name' }, el('a', { href: linkOf(m) }, m.name)), 'rowheader'),
      ...COLUMNS.slice(1).map(c => {
        const v = c.cell(m, d), wait = !d || !snowDone, td = role(el('td', { className: 'c-' + c.key }, v || (wait ? '–' : 'no data')), 'cell');
        td.dataset.label = c.short || c.name;
        if (!v) { td.classList.add('none'); if (wait) td.ariaLabel = 'loading'; }
        return td;
      })), 'row');
    row.dataset.id = m.id;
    return row;
  });
  return el('section', { className: 'block' }, el('h2', {}, `All ${M.length} mountains ${when()}`),
    role(el('table', { className: 'all' }, role(el('thead', {}, head), 'rowgroup'), role(el('tbody', {}, ...body), 'rowgroup')), 'table'),
    el('div', { className: 'soft fine notes' },
      el('p', {}, `Summit and village: feels like at 9am, in °${S.unit}${M.some(m => skiDay(m, day)?.fixed) ? ', corrected by our model' : ''}. Wind: strongest gust up top, in mph. Drive: dry roads and no traffic.`),
      el('p', {}, 'Snow, last 3 days: the resort’s own report where we have one. "Estimate" means worked out from the water in the snow at nearby stations. Next 7 days: today and the 6 after it, at the summit. Two numbers mean the weather models disagree a lot.'),
      el('p', {}, 'Lifts and runs: ' + (M.filter(m => m.status).map(m => `${m.status.source}, updated ${clock(m.status.checked)}`).join('; ') || 'no report right now') + '. "No data" means we have no source we are allowed to use yet, not that it is closed.')));
}

function preview() {
  // The headline mountain is already at the top, so show the next one we can stand behind.
  const m = eligible(M).filter(x => x !== pick)[0]; if (!m) return '';
  const d = skiDay(m, day), spots = SPOTS[linkOf(m).slice(1)];
  const shot = el('div', { className: 'shot' }, el('img', { src: picture(m), alt: `3D view of ${m.name}`, loading: 'lazy', onerror: () => shot.classList.add('bare') }));
  for (const [name, f, at] of [['Summit', d.top[1].f, spots?.summit], ['Village', d.base[1].f, spots?.village]]) if (at) {
    const tag = el('b', {}, degU(f)), flag = el('div', { className: 'flag' }, tag, el('span', {}, name)); tag.style.background = heat(f); flag.style.left = at[0] + '%'; flag.style.top = at[1] + '%'; shot.append(flag);
  }
  shot.append(el('small', { className: 'credit' }, MAP_CONFIG.credit));
  return el('section', { className: 'block' }, el('h2', {}, `See ${m.name} in 3D`), el('a', { className: 'peek', href: linkOf(m) }, shot,
    el('p', {}, `${m.name}: ${reason(m, d)}. `, el('span', { className: 'link' }, 'Open the full page'))));
}

function drawHome() {
  $('lead').replaceChildren(...headline());
  const out = trouble ? [retry()] : [];
  out.push(table(), preview());
  $('list').replaceChildren(...out);
  load(M);
}

/* ---------- All the mountains ---------- */
function drawMountains() {
  $('lead').replaceChildren(el('h1', { tabIndex: -1 }, 'Mountains'), el('p', {}, `How each one will feel at 9am ${when()}, from A to Z.`));
  $('list').replaceChildren(...trouble ? [el('p', { className: 'note warn' }, trouble), retry()] : [], el('div', { className: 'gallery' }, ...[...M].sort((a, b) => a.name.localeCompare(b.name)).map(m => {
    const d = skiDay(m, day), img = el('img', { src: picture(m), alt: '', loading: 'lazy', onerror: () => img.remove() });
    return el('article', { className: 'tile' }, el('a', { href: linkOf(m) }, img, el('h2', {}, m.name)), star(m),
      el('p', {}, d ? `Summit ${degU(d.top[1].f)}, village ${degU(d.base[1].f)}` : 'Loading…'),
      el('small', {}, `${m.base.toLocaleString()} to ${m.top.toLocaleString()} ft, a ${(m.top - m.base).toLocaleString()} ft rise`));
  })), el('p', { className: 'soft fine pad' }, 'Pictures: ' + MAP_CONFIG.credit));
  load(M);
}

/* ---------- Map ---------- */
const keys = () => el('div', { className: 'keys' }, el('span', {}, `Feels like at 9am, °${S.unit}`), el('span', {}, 'Summit'), el('span', {}, 'Village'));
function drawMap() {
  const words = $('find').value.trim().toLowerCase(), named = m => !words || m.name.toLowerCase().includes(words);
  const passOk = m => S.pass === 'all' || (S.pass === 'both' ? m.pass.length : m.pass.includes(S.pass));
  const favs = best(M.filter(m => S.fav.includes(keyOf(m)) && named(m)));
  // A search looks at every state, so you never miss one because of the filter.
  let rest = M.filter(m => !favs.includes(m) && named(m) && passOk(m) && (words || S.state === 'US' || m.st === S.state));
  const small = rest.length <= 45;
  if (small) rest = best(rest);

  $('lead').replaceChildren(...headline());
  const out = trouble ? [retry()] : [];
  if (favs.length) out.push(el('h2', { className: 'group' }, 'Your favorites'), keys(), ...favs.map(item));
  if (rest.length) { if (favs.length) out.push(el('h2', { className: 'group' }, 'More mountains')); out.push(keys(), ...rest.map(item)); }
  if (!favs.length && !rest.length) out.push(el('p', { className: 'note' }, 'No mountains match. Try another state or pass.'));
  $('list').replaceChildren(...out);

  watcher.disconnect();
  if (!trouble) { favs.forEach(want); if (small) rest.forEach(want); else $('list').querySelectorAll('.item').forEach(c => watcher.observe(c)); }
}

/* ---------- Mountain page ---------- */
function drawMountain(m) {
  want(m);
  const d = skiDay(m, day), title = el('h1', { tabIndex: -1 }, m.name);
  const top = [el('button', { className: 'back', onclick: () => go(null) }, 'All mountains'), el('div', { className: 'name' }, title, star(m))];
  if (!d) {
    $('lead').replaceChildren(...top, el('p', { className: trouble ? 'warn' : 'soft' }, trouble || (m.wx ? 'No forecast for this day yet.' : 'Getting the forecast…')));
    $('list').replaceChildren(...trouble ? [el('button', { className: 'again', textContent: 'Try again', onclick: () => { trouble = ''; draw(); } })] : []);
    return;
  }
  const gap = Math.round(shown(d.base[1].f)) - Math.round(shown(d.top[1].f)), much = S.unit === 'C' ? 1 : 3, sec = (name, ...kids) => el('section', { className: 'sec' }, el('h2', {}, name), ...kids);
  $('lead').replaceChildren(...top, el('p', {}, gap > much ? `The summit feels ${gap}°${S.unit} colder than the village at 9am ${when()}.` : gap < -much ? `The village feels ${-gap}°${S.unit} colder than the summit at 9am ${when()}.` : `The village and summit feel about the same at 9am ${when()}.`),
    // The flags on the map show these numbers. Without a map they still need a home.
    ...document.body.classList.contains('nomap') || !m.village ? [temps(d)] : [el('p', {}, `Mid-mountain feels like ${degU(d.mid[1].f)}.`)], corrected(d));

  const w = wear(d), clothes = sec('What to wear', el('p', {}, w.list[0]), el('ul', {}, ...w.list.slice(1).map(t => el('li', {}, t))), warmth());
  clothes.classList.add('wear');
  // The packing list will go here, right after what to wear.
  const numbers = el('details', {}, el('summary', {}, 'See the numbers'), el('table', {},
    el('thead', {}, el('tr', {}, ...['Hour', `Village °${S.unit}`, `Middle °${S.unit}`, `Summit °${S.unit}`, ...d.fixed ? ['Normal forecast'] : [], 'Gusts'].map(t => el('th', {}, t)))),
    el('tbody', {}, ...HOURS.map((h, i) => el('tr', {}, el('th', {}, hour(h)), el('td', {}, deg(d.base[i].f)), el('td', {}, deg(d.mid[i].f)), el('td', {}, deg(d.top[i].f)), ...d.fixed ? [el('td', { className: 'soft' }, [d.base, d.mid, d.top].map(a => deg(a[i].f0)).join(', '))] : [], el('td', {}, Math.round(d.top[i].g) + ' mph'))))));
  const risk = dangers(d);
  $('list').replaceChildren(
    ...risk.length ? [el('div', { className: 'danger' }, ...risk.map(r => el('p', {}, '⚠ ' + r.long)))] : [],
    el('div', { className: 'cols' },
      el('div', {}, clothes, sec(`How it feels, hour by hour, °${S.unit}`, el('div', { className: 'plot', id: 'feel' }), sure(d), numbers), openSection(m)),
      el('div', {}, sec('Wind at the summit, mph', el('p', {}, cap(windText(d)) + '. Exposed ridges can be windier.'), el('div', { className: 'plot', id: 'wind' })), sec('Snow', ...snowSection(m, d)))));
  charts(d);
}

// Said in temperature, not "feels like", because that is what was measured.
function sure(d) {
  if (!d.give) return '';
  const n = f => Math.round(S.unit === 'C' ? f / 1.8 : f) + '°', { village: v, mid, summit: s } = d.give;
  return el('small', {}, `Give or take ${v === s ? n(v) : `${n(v)} in the village, ${n(mid)} mid-mountain and ${n(s)} at the summit`}. 4 out of 5 past ${d.fixed ? 'corrected ' : ''}forecasts this far ahead were at least that close.`);
}

function openSection(m) {
  const s = m.status, out = [];
  if (!s) out.push(el('p', {}, 'No data. We don’t have a source we are allowed to use for this mountain yet.'));
  else out.push(el('p', {}, `${s.lifts.open} of ${s.lifts.total} lifts and ${s.runs.open} of ${s.runs.total} runs are open.`), el('small', { className: isOld(m) ? 'warn' : '' }, `Source: ${s.source}. ${isOld(m) ? 'This is old: updated' : 'Updated'} ${clock(s.checked)}.`),
    el('details', {}, el('summary', {}, 'See every lift'), el('table', {}, el('tbody', {}, ...s.lift_list.map(([name, , state]) => el('tr', {}, el('th', {}, name), el('td', {}, cap(state))))))));
  return el('section', { className: 'sec' }, el('h2', {}, 'Lifts and runs'), ...out);
}

function snowSection(m, d) {
  const out = [], s = m.snow, r = m.recent, text = snowText(m, d).map(t => cap(t.replace(/ \((estimate from|reported by) .*\)$/, '')) + '.').join(' ');
  if (text) out.push(el('p', {}, text));
  if (r && day <= 1) {
    if (r.from !== 'estimate') out.push(el('small', {}, `Source: ${r.from}’s snow report, updated ${clock(r.published)}.`));
    else {
      const rise = days => { const n = totalSnow(days); return n >= SMALL ? 'about ' + Math.round(n) + '"' : days.some(x => x.maybe) ? `under ${SMALL}"` : 'none'; };
      const date = new Date(r.through + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      out.push(el('small', {}, `Estimate, from how much water the snow gained at these USDA stations over 3 days, through ${date}. The resort may have measured a different amount.`),
        el('table', {}, el('tbody', {}, ...r.at.map(x => el('tr', {}, el('th', {}, x.name, el('small', {}, `${x.miles} mile${x.miles === 1 ? '' : 's'} away`)), el('td', {}, rise(x.days)))))));
    }
  }
  const range = snowRange(m);
  if (range) out.push(el('p', {}, `The next 7 days could bring ${Math.round(range[0])} to ${Math.round(range[1])}". The weather models disagree.`));
  const deep = depthOf(m);
  if (deep?.from === 'resort') out.push(el('p', {}, `The base is ${Math.round(deep.inches)}" deep, says the resort.`));
  out.push(el('p', {}, s ? `Snowpack is ${s.pct}% of normal${s.depth != null ? `, ${s.depth}" deep` : ''} at the ${m.sname} station, ${m.smi} mile${m.smi === 1 ? '' : 's'} away.`
    : m.sntl && m.smi <= 10 ? 'No snowpack reading right now.' : 'No snowpack station nearby.'));
  return out;
}

function warmth() {
  const s = el('select', { ariaLabel: 'How warm you run', onchange: () => { S.body = +s.value; save(); draw(); } }, new Option('I run cold', -8), new Option('I run normal', 0), new Option('I run hot', 8));
  s.value = S.body;
  return s;
}

/* ---------- Charts ----------
   Plain SVG, drawn as wide as the space it gets, so the text stays readable. */
function charts(d) {
  const plot = (id, H, right, label, paint, tip) => {
    const n = $(id), W = n.clientWidth, L = 36, x = i => L + i * (W - L - right) / 8;
    n.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${label}">${paint(x, W)}<line class="cross" y1="10" y2="${H - 26}" hidden/></svg>`;
    const cross = n.querySelector('.cross'), box = el('div', { className: 'tip', hidden: true }); n.append(box);
    n.onpointermove = e => {
      const i = Math.max(0, Math.min(8, Math.round((e.clientX - n.getBoundingClientRect().left - L) / ((W - L - right) / 8))));
      cross.removeAttribute('hidden'); cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
      box.hidden = false; box.replaceChildren(el('b', {}, hour(HOURS[i])), ...tip(i).map(t => el('div', {}, t))); box.style.left = Math.min(W - 126, x(i) + 8) + 'px';
    };
    n.onpointerleave = () => { box.hidden = true; cross.setAttribute('hidden', ''); };
  };
  const text = (x, y, t, a = 'middle', c = '') => `<text class="${c}" x="${x}" y="${y}" text-anchor="${a}">${t}</text>`;
  const hours = (x, y) => HOURS.map((h, i) => i % 2 ? '' : text(x(i), y, hour(h))).join('');

  // Drawn in the chosen unit, so the grid lines land on round numbers either way.
  const all = [...d.base, ...d.mid, ...d.top].map(p => shown(p.f)), by = S.unit === 'C' ? 5 : 10, lo = Math.floor((Math.min(...all) - 1) / by) * by, hi = Math.ceil((Math.max(...all) + 1) / by) * by, H = 230, step = hi - lo > 6 * by ? 2 * by : by;
  plot('feel', H, 66, `Feels like in °${S.unit}, 8am to 4pm. Village ${d.base.map(p => deg(p.f)).join(', ')}. Middle ${d.mid.map(p => deg(p.f)).join(', ')}. Summit ${d.top.map(p => deg(p.f)).join(', ')}.`, (x, W) => {
    const y = f => 12 + (hi - f) * (H - 42) / (hi - lo); let s = hours(x, H - 6);
    for (let f = hi; f >= lo; f -= step) s += `<line class="grid${f === 0 ? ' zero' : ''}" x1="36" x2="${W - 66}" y1="${y(f)}" y2="${y(f)}"/>` + text(28, y(f) + 4, minus(f), 'end');
    // The names sit at the line ends. Lines that finish close together get their names
    // pushed apart, working down from the highest one, then back up if they run too low.
    const ends = [['base', 'Village'], ['mid', 'Middle'], ['top', 'Summit']].map(([k, name]) => ({ k, name, y: y(shown(d[k][8].f)) })).sort((a, b) => a.y - b.y);
    ends.forEach((e, n) => { e.at = n ? Math.max(e.y, ends[n - 1].at + 18) : e.y; });
    for (let n = 2; n >= 0; n--) ends[n].at = Math.min(ends[n].at, n === 2 ? H - 34 : ends[n + 1].at - 18);
    for (const { k, name, y: end, at } of ends) s += `<polyline class="${k}" points="${d[k].map((p, i) => x(i) + ',' + y(shown(p.f))).join(' ')}"/><circle class="${k}" cx="${x(8)}" cy="${end}" r="5"/>` + text(x(8) + 11, at + 5, name, 'start', 'name');
    return s;
  }, i => ['Village ' + degU(d.base[i].f), 'Middle ' + degU(d.mid[i].f), 'Summit ' + degU(d.top[i].f)]);

  const g = d.top.map(p => p.g), most = Math.max(40, ...g), peak = g.indexOf(Math.max(...g)), h = 140;
  plot('wind', h, 20, `Summit gusts in mph, 8am to 4pm: ${g.map(Math.round).join(', ')}.`, (x, W) => {
    const y = f => 22 + (most - f) * (h - 48) / most, w = Math.min(22, (W - 56) / 8 - 6); let s = hours(x, h - 5);
    for (let f = 0; f <= most; f += 20) s += `<line class="grid" x1="24" x2="${W}" y1="${y(f)}" y2="${y(f)}"/>` + text(18, y(f) + 4, f, 'end');
    g.forEach((f, i) => { const a = x(i) - w / 2, r = Math.min(4, y(0) - y(f)); s += `<path class="bar" d="M${a} ${y(0)}V${y(f) + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z"/>`; if (i === peak) s += text(x(i), y(f) - 6, Math.round(f), 'middle', 'name'); });
    return s;
  }, i => [`Gusts ${Math.round(g[i])} mph`, `Steady ${Math.round(d.top[i].w)} mph`]);
}

/* ---------- The live score, on How it works ---------- */
function liveScore() {
  const t = SCORES?.total;
  $('live-score').textContent = !t ? 'The first scores show up here once the stations report. Every guess is saved the evening before, so it can’t be changed later.'
    : `So far: ${t.days} day${t.days === 1 ? '' : 's'}. The normal forecast was off by ${t.plain.toFixed(1)}°F on average, and ours by ${t.ours.toFixed(1)}°F. Ours was closer on ${t.days_better} of ${t.days}.${t.days < 20 ? ' That is too few days to judge by.' : ''}`;
}

/* ---------- Putting it together ---------- */
function draw() {
  // Redrawing replaces the buttons, so keyboard focus and scroll are put back.
  const at = document.activeElement, row = at?.closest?.('.item, .all tbody tr')?.dataset.id, cls = at?.className, inHead = at?.closest?.('.all thead') && at.textContent.replace(/[▲▼]/g, ''), y = scrollY, py = $('panel').scrollTop;
  pick = eligible(M)[0] || null;
  document.body.dataset.view = view;
  document.title = (open ? open.name + ' | ' : { map: 'Map | ', mountains: 'Mountains | ', how: 'How it works | ' }[view] || '') + NAMES.full;
  document.querySelectorAll('#menu a').forEach(a => a.dataset.to === view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.querySelectorAll('#days button').forEach((b, i) => b.setAttribute('aria-pressed', i === day));
  document.querySelectorAll('#units span').forEach(s => s.classList.toggle('on', s.dataset.u === S.unit));
  $('units').ariaLabel = S.unit === 'F' ? 'Temperatures in Fahrenheit. Switch to Celsius' : 'Temperatures in Celsius. Switch to Fahrenheit';
  document.querySelectorAll('#passes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === S.pass));
  $('tools').hidden = view !== 'map'; $('how-page').hidden = view !== 'how'; $('days').hidden = $('lead').hidden = view === 'how';
  $('dayrow').hidden = view === 'how';
  if (view === 'how') { $('list').replaceChildren(); live().then(liveScore); } else ({ home: drawHome, map: drawMap, mountains: drawMountains, mountain: () => drawMountain(open) })[view]();
  // A still picture of the same 3D view sits under the live map. It shows while the
  // map loads, if the map fails, and always on a phone's home page.
  const m = open || (view === 'home' ? pick : null), src = m ? picture(m, phoneSize()) : '';
  $('still').hidden = !m || lost.has(src); if (m && $('still').getAttribute('src') !== src) $('still').src = src;
  $('credit').textContent = m ? MAP_CONFIG.credit : '';
  if (typeof drawPins === 'function') drawPins();
  scrollTo(0, y); $('panel').scrollTop = py;
  if (row) $('list').querySelector(`[data-id="${row}"] .${cls}`)?.focus({ preventScroll: true });
  else if (inHead) [...document.querySelectorAll('.all thead button')].find(b => b.textContent.startsWith(inHead))?.focus({ preventScroll: true });
  else if (cls === 'from') $('lead').querySelector('.from')?.focus({ preventScroll: true });
  else if (cls === 'star') $('lead').querySelector('.star')?.focus({ preventScroll: true });
}

// The address bar holds the page, so the back button works and any page can be
// shared as a link.
function route(move) {
  const was = location.hash, name = was.slice(1), before = open ? keyOf(open) : view;
  open = M.find(m => linkOf(m) === was) || null;
  view = open ? 'mountain' : PAGES.includes(name) ? name : 'home';
  draw();
  if (move && before !== (open ? keyOf(open) : view)) { scrollTo(0, 0); $('panel').scrollTop = 0; document.querySelector(view === 'how' ? '#how-page h1' : '#lead h1[tabindex]')?.focus({ preventScroll: true }); }
  if (typeof camera === 'function') camera(move);
  getMap();
}
addEventListener('hashchange', () => route(true));
let sizing; addEventListener('resize', () => { clearTimeout(sizing); sizing = setTimeout(() => { if (!M.length) return; draw(); if (typeof camera === 'function') camera(false); getMap(); }, 150); });

for (let d = 0; d < 7; d++) $('days').append(el('button', { textContent: dayName(d), onclick: () => { day = d; draw(); } }));
// Once the page scrolls, the day bar needs a solid background behind it.
addEventListener('scroll', () => document.body.classList.toggle('stuck', scrollY > 50), { passive: true });
$('units').onclick = () => { S.unit = S.unit === 'F' ? 'C' : 'F'; save(); draw(); };
// Browsers let you pick up any picture and drag a ghost of it around. Not here.
addEventListener('dragstart', e => e.preventDefault());
$('state').onchange = e => { S.state = e.target.value; save(); draw(); };
let typing; $('find').oninput = () => { clearTimeout(typing); typing = setTimeout(draw, 250); };
$('still').onerror = () => { lost.add($('still').getAttribute('src')); $('still').hidden = true; };

/* The search, pass and state filters only appear once the list is long enough to
   need them. A hidden filter is reset, so a choice saved on an earlier visit can
   never hide mountains with no visible way to undo it. */
function filters() {
  const states = [...new Set(M.map(m => m.st))].sort(), passes = Object.keys(PASSES).filter(p => M.some(m => m.pass.includes(p)));
  const pickPass = passes.length > 1, pickState = states.length > 1;
  $('passes').hidden = !pickPass; $('state').hidden = !pickState; $('find').hidden = M.length <= 12;
  if (!pickPass || !['all', 'both', ...passes].includes(S.pass)) S.pass = 'all';
  if (!pickState || !states.includes(S.state)) S.state = 'US';
  if (pickPass) for (const [p, name] of [...passes.map(p => [p, PASSES[p]]), ['both', 'Any pass'], ['all', 'All']]) {
    const b = el('button', { textContent: name, onclick: () => { S.pass = p; save(); draw(); } }); b.dataset.p = p; $('passes').append(b);
  }
  $('state').append(new Option('All states', 'US'), ...states.map(s => new Option(s, s)));
  $('state').value = S.state;
}

function noMap(e) {
  console.warn('Map unavailable:', e);
  document.body.classList.add('nomap'); $('stage').classList.add('failed');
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
  document.body.append(el('script', { src: 'map.js', onerror: () => noMap('map.js did not load'), onload: () => { drawPins(); startMap().catch(noMap); } }));
}

const lost = new Set();                      // still pictures that failed to load
let SPOTS = {};                              // where the summit and village sit in each still picture
(async () => {
  try {
    const r = await fetch('mountains.json');
    if (!r.ok) throw new Error(r.status);
    M = (await r.json()).map(toMountain);
  } catch {
    $('lead').replaceChildren(el('p', { className: 'warn' }, 'The mountain list didn’t load. Check your connection, then reload.'));
    return;
  }
  fetch('img/spots.json').then(r => r.json()).then(s => { SPOTS = s; draw(); }).catch(() => {});
  filters(); route(false);
})();
