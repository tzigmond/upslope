/* ---------------------------------------------------------------------------
   BRR: the page. Draws the headline, the list and the mountain page, and only
   then goes to get the map.
   ------------------------------------------------------------------------- */
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const PASSES = { ikon: 'Ikon', epic: 'Epic' };
let open = null;                             // the mountain being looked at, or null for home

// Colors for a "feels like" number, from violet for brutal to orange for mild.
// The number is always shown as well, so nobody has to rely on the color.
const HEAT = [[-10, '#c4a4ff'], [5, '#8fb0ff'], [20, '#9adcf5'], [32, '#e6edf5'], [Infinity, '#ffc58a']];
const heat = f => HEAT.find(h => f < h[0])[1];
const dayName = (d, long) => d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : new Date(Date.now() + d * 864e5).toLocaleDateString('en-US', { weekday: long ? 'long' : 'short' });
const when = () => day < 2 ? dayName(day).toLowerCase() : 'on ' + dayName(day, true);
const hour = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
const cap = s => s[0].toUpperCase() + s.slice(1);
const linkOf = m => '#' + (m.name + ' ' + m.st).toLowerCase().replace(/[^a-z0-9]+/g, '-');
const go = m => { location.hash = m ? linkOf(m) : ''; };

/* ---------- Home ---------- */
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
  info.append(el('p', {}, wear(d).short), ...risk.map(r => el('small', { className: 'warn' }, '⚠ ' + r.short)), el('small', {}, snow.map(s => cap(s) + '.').join(' ')));
  const top = el('b', { className: 'top', ariaLabel: 'Summit ' + deg(d.top[1].f) }, deg(d.top[1].f)); top.style.background = heat(d.top[1].f);
  row.append(top, el('b', { ariaLabel: 'Village ' + deg(d.base[1].f) }, deg(d.base[1].f)));
  return row;
}
const best = a => a.map(m => [m, skiDay(m, day)]).sort((a, b) => (b[1] ? score(...b) : -1e9) - (a[1] ? score(...a) : -1e9)).map(p => p[0]);

// Long lists only load the mountains you scroll to, which keeps us well under
// the weather service's free limits.
const watcher = new IntersectionObserver(seen => { for (const e of seen) if (e.isIntersecting) want(M[+e.target.dataset.id]); }, { rootMargin: '300px' });

function drawHome() {
  const words = $('find').value.trim().toLowerCase(), named = m => !words || m.name.toLowerCase().includes(words);
  const passOk = m => S.pass === 'all' || (S.pass === 'both' ? m.pass.length : m.pass.includes(S.pass));
  const favs = best(M.filter(m => S.fav.includes(keyOf(m)) && named(m)));
  // A search looks at every state, so you never miss one because of the filter.
  let rest = M.filter(m => !favs.includes(m) && named(m) && passOk(m) && (words || S.state === 'US' || m.st === S.state));
  const small = rest.length <= 45;
  if (small) rest = best(rest);

  const pick = best([...favs, ...rest])[0], d = pick && skiDay(pick, day);
  $('lead').replaceChildren(...!d ? [el('p', { className: trouble ? 'warn' : 'soft' }, trouble || (pick && pick.wx ? 'No forecast for this day yet.' : 'Getting the forecast…'))] : [
    el('button', { onclick: () => go(pick) }, el('h1', {}, `${pick.name} looks best ${when()}.`)),
    el('div', { className: 'now' }, el('div', {}, el('b', {}, deg(d.top[1].f)), 'summit feels like, 9am'), el('div', {}, el('b', {}, deg(d.base[1].f)), 'village feels like, 9am')),
    el('p', {}, wear(d).short + '.'), ...dangers(d).map(r => el('p', { className: 'warn' }, '⚠ ' + r.short))]);

  const out = [];
  if (trouble) out.push(el('button', { className: 'again', textContent: 'Try again', onclick: () => { trouble = ''; draw(); } }));
  const keys = () => el('div', { className: 'keys' }, el('span', {}, 'Feels like at 9am'), el('span', {}, 'Summit'), el('span', {}, 'Village'));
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
  const gap = Math.round(d.base[1].f - d.top[1].f), sec = (name, ...kids) => el('section', { className: 'sec' }, el('h2', {}, name), ...kids);
  $('lead').replaceChildren(...top, el('p', {}, gap > 3 ? `The summit feels ${gap}° colder than the village at 9am ${when()}.` : gap < -3 ? `The village feels ${-gap}° colder than the summit at 9am ${when()}.` : `The village and summit feel about the same at 9am ${when()}.`),
    // The flags on the map show these numbers. Without a map they still need a home.
    ...document.body.classList.contains('nomap') || !m.village ? [el('div', { className: 'now' }, el('div', {}, el('b', {}, deg(d.top[1].f)), 'summit feels like, 9am'), el('div', {}, el('b', {}, deg(d.base[1].f)), 'village feels like, 9am'))] : []);

  const w = wear(d), clothes = sec('What to wear', el('p', {}, w.list[0]), el('ul', {}, ...w.list.slice(1).map(t => el('li', {}, t))), warmth());
  clothes.classList.add('wear');
  // The packing list will go here, right after what to wear.
  const numbers = el('details', {}, el('summary', {}, 'See the numbers'), el('table', {},
    el('thead', {}, el('tr', {}, ...['Hour', 'Village', 'Summit', 'Gusts'].map(t => el('th', {}, t)))),
    el('tbody', {}, ...HOURS.map((h, i) => el('tr', {}, el('th', {}, hour(h)), el('td', {}, deg(d.base[i].f)), el('td', {}, deg(d.top[i].f)), el('td', {}, Math.round(d.top[i].g) + ' mph'))))));
  const risk = dangers(d);
  $('list').replaceChildren(
    ...risk.length ? [el('div', { className: 'danger' }, ...risk.map(r => el('p', {}, '⚠ ' + r.long)))] : [],
    el('div', { className: 'cols' },
      el('div', {}, clothes, sec('How it feels, hour by hour', el('div', { className: 'plot', id: 'feel' }), numbers)),
      el('div', {}, sec('Wind at the summit, mph', el('p', {}, cap(windText(d)) + '. Exposed ridges can be windier.'), el('div', { className: 'plot', id: 'wind' })), sec('Snow', ...snowSection(m, d)))));
  charts(d);
}

function snowSection(m, d) {
  const out = [], s = m.snow, text = snowText(m, d).map(t => cap(t.replace(/ \((estimate from .*|.*)\)$/, '')) + '.').join(' ');
  if (text) out.push(el('p', {}, text));
  if (m.recent && day <= 1) {
    const rise = r => { const n = counted(r); return n ? n + '"' : r.some(x => x.up >= 1) ? 'under 2"' : 'none'; };
    const date = new Date(m.recent.through + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    out.push(el('small', {}, `Estimated from how much deeper the snow got at these stations over 3 days, through ${date}. The resort may have measured a different amount.`),
      el('table', {}, el('tbody', {}, ...m.recent.at.map(x => el('tr', {}, el('th', {}, x.name, el('small', {}, `${x.miles} mile${x.miles === 1 ? '' : 's'} away`)), el('td', {}, rise(x.rises)))))));
  }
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

  const all = [...d.base, ...d.top].map(p => p.f), lo = Math.floor((Math.min(...all) - 2) / 10) * 10, hi = Math.ceil((Math.max(...all) + 2) / 10) * 10, H = 230, step = hi - lo > 60 ? 20 : 10;
  plot('feel', H, 66, `Feels like, 8am to 4pm. Village ${d.base.map(p => deg(p.f)).join(', ')}. Summit ${d.top.map(p => deg(p.f)).join(', ')}.`, (x, W) => {
    const y = f => 12 + (hi - f) * (H - 42) / (hi - lo); let s = hours(x, H - 6);
    for (let f = hi; f >= lo; f -= step) s += `<line class="grid${f === 0 ? ' zero' : ''}" x1="36" x2="${W - 66}" y1="${y(f)}" y2="${y(f)}"/>` + text(28, y(f) + 4, deg(f), 'end');
    // The names sit at the line ends, nudged apart if the lines finish together.
    const e = [y(d.base[8].f), y(d.top[8].f)], tight = Math.abs(e[0] - e[1]) < 18, mid = (e[0] + e[1]) / 2, first = e[0] <= e[1] ? 0 : 1;
    ['base', 'top'].forEach((k, n) => { s += `<polyline class="${k}" points="${d[k].map((p, i) => x(i) + ',' + y(p.f)).join(' ')}"/><circle class="${k}" cx="${x(8)}" cy="${e[n]}" r="5"/>` + text(x(8) + 11, (tight ? mid + (n === first ? -9 : 9) : e[n]) + 5, n ? 'Summit' : 'Village', 'start', 'name'); });
    return s;
  }, i => ['Village ' + deg(d.base[i].f), 'Summit ' + deg(d.top[i].f)]);

  const g = d.top.map(p => p.g), most = Math.max(40, ...g), peak = g.indexOf(Math.max(...g)), h = 140;
  plot('wind', h, 20, `Summit gusts in mph, 8am to 4pm: ${g.map(Math.round).join(', ')}.`, (x, W) => {
    const y = f => 22 + (most - f) * (h - 48) / most, w = Math.min(22, (W - 56) / 8 - 6); let s = hours(x, h - 5);
    for (let f = 0; f <= most; f += 20) s += `<line class="grid" x1="24" x2="${W}" y1="${y(f)}" y2="${y(f)}"/>` + text(18, y(f) + 4, f, 'end');
    g.forEach((f, i) => { const a = x(i) - w / 2, r = Math.min(4, y(0) - y(f)); s += `<path class="bar" d="M${a} ${y(0)}V${y(f) + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z"/>`; if (i === peak) s += text(x(i), y(f) - 6, Math.round(f), 'middle', 'name'); });
    return s;
  }, i => [`Gusts ${Math.round(g[i])} mph`, `Steady ${Math.round(d.top[i].w)} mph`]);
}

/* ---------- Putting it together ---------- */
function draw() {
  // Redrawing replaces the buttons, so keyboard focus and scroll are put back.
  const at = document.activeElement, row = at?.closest?.('.item')?.dataset.id, cls = at?.className, y = scrollY, py = $('panel').scrollTop;
  document.body.dataset.view = open ? 'mountain' : 'home';
  document.title = open ? open.name + ' | Brr' : 'Brr';
  $('tools').hidden = !!open;
  document.querySelectorAll('#days button').forEach((b, i) => b.setAttribute('aria-pressed', i === day));
  document.querySelectorAll('#passes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === S.pass));
  open ? drawMountain(open) : drawHome();
  if (typeof drawPins === 'function') drawPins();
  scrollTo(0, y); $('panel').scrollTop = py;
  if (row) $('list').querySelector(`[data-id="${row}"] .${cls}`)?.focus({ preventScroll: true });
  else if (cls === 'star') $('lead').querySelector('.star')?.focus({ preventScroll: true });
}

// The address bar holds the open mountain, so the back button works and a
// mountain can be shared as a link.
function route(move) {
  const was = open;
  open = M.find(m => linkOf(m) === location.hash) || null;
  draw();
  if (was !== open) { scrollTo(0, 0); $('panel').scrollTop = 0; if (move && open) $('lead').querySelector('h1')?.focus({ preventScroll: true }); }
  if (typeof camera === 'function') camera(move);
}
addEventListener('hashchange', () => route(true));
let sizing; addEventListener('resize', () => { clearTimeout(sizing); sizing = setTimeout(() => { if (!M.length) return; draw(); if (typeof camera === 'function') camera(false); }, 150); });

for (let d = 0; d < 7; d++) $('days').append(el('button', { textContent: dayName(d), onclick: () => { day = d; draw(); } }));
$('state').onchange = e => { S.state = e.target.value; save(); draw(); };
let typing; $('find').oninput = () => { clearTimeout(typing); typing = setTimeout(draw, 250); };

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
  $('map').replaceChildren('The map didn’t load. Everything else still works.');
  draw();
}

(async () => {
  try {
    const r = await fetch('mountains.json');
    if (!r.ok) throw new Error(r.status);
    M = (await r.json()).map(toMountain);
  } catch {
    $('lead').replaceChildren(el('p', { className: 'warn' }, 'The mountain list didn’t load. Check your connection, then reload.'));
    return;
  }
  filters(); route(false);
  // Only now the map. Waiting for the forecast first keeps a slow phone from
  // spending its connection on scenery before the numbers.
  const started = Date.now();
  while (!M.some(m => m.wx) && !trouble && Date.now() - started < 5000) await new Promise(r => setTimeout(r, 50));
  const s = el('script', { src: 'map.js', onerror: () => noMap('map.js did not load'), onload: () => { drawPins(); startMap().catch(noMap); } });
  document.body.append(s);
})();
