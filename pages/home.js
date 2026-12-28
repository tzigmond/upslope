/* ---------------------------------------------------------------------------
   Home: the headline and the sortable table.
   ------------------------------------------------------------------------- */
let sorted = { by: 'name', up: true }; // A to Z until someone taps a column
const opened = new Set(); // rows someone has tapped open
/* Only what people need to choose. Everything else is one tap away, in rowDetails. */
const COLUMNS = [
  { key: 'name', name: 'Mountain', of: m => m.name, up: true },
  {
    key: 'summit',
    name: 'Summit',
    of: (m, d) => d && d.am.top.f,
    cell: (m, d) => {
      if (!d) return null;
      const chip = el('b', {}, deg(d.am.top.f));
      chip.style.background = heat(d.am.top.f);
      return chip;
    },
  },
  { key: 'village', name: 'Village', of: (m, d) => d && d.am.base.f, cell: (m, d) => d && deg(d.am.base.f) },
  {
    key: 'last',
    name: 'New snow',
    of: m => totalSnow(measuredDays(m)),
    // ~ marks our own estimate. A resort's report is shown as it is.
    cell: m => {
      if (!m.recent) return null;
      const n = amount(measuredDays(m), leastOf(m.recent));
      return (m.recent.from === 'estimate' && /^[1-9]/.test(n) ? '~' : '') + n;
    },
  },
  {
    key: 'next',
    name: 'Next 7 days',
    of: m => totalSnow(forecastDays(m)),
    cell: m => {
      const r = snowRange(m);
      return r ? `${Math.round(r[0])}\u2013${Math.round(r[1])}"` : m.wx && amount(forecastDays(m), 1);
    },
  },
  {
    key: 'drive',
    name: 'Drive',
    of: m => m.drive[S.from] ?? null,
    cell: m => (m.drive[S.from] ? lasts(m.drive[S.from]) : null),
    up: true,
  },
];
// A small word under a number saying where it came from.
const noted = (main, note) => el('span', { className: 'noted' }, main, el('small', {}, note));
// The resort measures its own snow. Failing that, the nearest station within 10 miles.
const depthOf = m =>
  // Aspen's mountains report new snow but no depth.
  m.recent && m.recent.from !== 'estimate' && m.report?.depth != null
    ? { inches: m.report.depth, from: 'resort' }
    : m.deep
      ? { inches: m.deep.inches, from: 'station' }
      : null;
const clock = t => {
  const d = new Date(t),
    today = d.toDateString() === new Date().toDateString();
  return d
    .toLocaleString('en-US', { ...(today ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' })
    .replace(' AM', 'am')
    .replace(' PM', 'pm');
};
const isOld = m => hoursOld(m.status.checked) > OLD_STATUS;
/* One small bar per day, then the total. Every bar in the table shares one scale, so a
   taller bar always means more snow, whichever mountain it belongs to. */
const TALL = 26; // pixels
let mostSnow = 6; // inches at full height, more in a big storm
function bars(days, least, range) {
  if (!days) return null;
  const inches = x =>
    x.snow >= least - 0.05 ? Math.round(x.snow) + '"' : x.snow >= 0.1 || x.maybe ? `under ${least}"` : 'none';
  const box = el(
    'span',
    { className: 'bars' },
    ...days.map(x => {
      const some = x.snow >= 0.1,
        i = el('i', {
          className: some ? 'some' : '',
          title: `${new Date(x.date + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}: ${inches(x)}`,
        });
      i.style.height = (some ? Math.max(4, Math.round((TALL * x.snow) / mostSnow)) : 2) + 'px';
      return i;
    }),
  );
  box.ariaHidden = 'true'; // the total beside it says what matters
  return el(
    'span',
    { className: 'snow' },
    box,
    el(
      'span',
      { className: 'sum' },
      range ? `${Math.round(range[0])} to ${Math.round(range[1])}"` : amount(days, least),
    ),
  );
}
/* What a tapped row shows: the numbers that help once you are choosing between two. */
function rowDetails(m, d) {
  const depth = depthOf(m),
    fact = (name, ...value) => el('div', {}, el('dt', {}, name), el('dd', {}, ...value));
  const from = m.recent && (m.recent.from === 'estimate' ? 'estimate' : 'resort');
  return [
    el(
      'dl',
      {},
      fact('Snow, last 3 days', m.recent ? noted(bars(measuredDays(m), leastOf(m.recent)), from) : 'no data'),
      fact('Snow, next 7 days', bars(forecastDays(m), 1, snowRange(m)) || 'no data'),
      fact('Mid-mountain', d ? degU(d.am.mid.f) : 'no data'),
      fact('Gusts up top', d ? (d.gust >= LIFT_WIND ? '⚠ ' : '') + Math.round(d.gust) + ' mph' : 'no data'),
      fact('Snow depth', depth ? noted(Math.round(depth.inches) + '"', depth.from) : 'no data'),
      fact('Snowpack', m.snow ? m.snow.pct + '% of normal' : 'no data'),
      ...(m.pass.length ? [fact('Pass', listed(m.pass.map(p => PASS_NAMES[p] || p)))] : []),
    ),
    el('p', { className: 'acts' }, el('a', { className: 'link', href: pathOf(m) }, `Open ${m.name}`), star(m, true)),
  ];
}
function table() {
  const col = COLUMNS.find(c => c.key === sorted.by),
    value = m => col.of(m, skiDay(m, day)),
    fav = m => S.fav.includes(keyOf(m));
  mostSnow = Math.max(6, ...M.flatMap(m => [...(measuredDays(m) || []), ...(forecastDays(m) || [])].map(x => x.snow)));
  // Favorites always come first. A mountain with no reading goes last in its half,
  // whichever way the column is sorted. Ties go A to Z.
  const rows = M.filter(onPass).sort((a, b) => {
    if (fav(a) !== fav(b)) return fav(b) - fav(a);
    const x = value(a),
      y = value(b),
      tie = a.name < b.name ? -1 : 1;
    if (x == null || y == null) return (x == null) - (y == null) || tie;
    return x === y ? tie : (x < y ? -1 : 1) * (sorted.up ? 1 : -1);
  });
  const head = el(
    'tr',
    {},
    ...COLUMNS.map(c => {
      const on = c.key === sorted.by;
      const sort = () => {
        sorted = { by: c.key, up: on ? !sorted.up : !!c.up };
        draw();
      };
      const arrow = el('span', { className: 'arrow' }, on ? (sorted.up ? '▲' : '▼') : '');
      const th = el('th', { scope: 'col', className: 'c-' + c.key }, el('button', { onclick: sort }, c.name, arrow));
      if (on) th.setAttribute('aria-sort', sorted.up ? 'ascending' : 'descending');
      return th;
    }),
  );
  const body = rows.flatMap(m => {
    const d = skiDay(m, day),
      wait = !d || !snowDone,
      isOpen = opened.has(m.id);
    const name = el(
      'button',
      { className: 'more', id: 'row-' + m.id },
      el('span', {}, m.name, fav(m) ? el('span', { className: 'faved', ariaLabel: ', favorite' }, ' ★') : ''),
      // On a phone the drive sits under the name instead of in its own column.
      m.drive[S.from] ? el('small', {}, lasts(m.drive[S.from]) + ' drive') : '',
    );
    name.setAttribute('aria-expanded', isOpen);
    name.setAttribute('aria-controls', 'more-' + m.id);
    const row = el(
      'tr',
      { className: fav(m) ? 'fav' : '' },
      el('th', { scope: 'row', className: 'c-name' }, name),
      ...COLUMNS.slice(1).map(c => {
        const v = c.cell(m, d),
          td = el('td', { className: 'c-' + c.key }, v || (wait ? '–' : 'no data'));
        if (!v) {
          td.classList.add('none');
          if (wait) td.ariaLabel = 'loading';
        }
        return td;
      }),
    );
    const rest = el('tr', { id: 'more-' + m.id, className: 'rest', hidden: !isOpen });
    rest.append(el('td', { colSpan: COLUMNS.length }, ...(isOpen ? rowDetails(m, d) : [])));
    row.dataset.id = rest.dataset.id = m.id;
    // The whole row can be tapped. The name is the button, for keyboards and screen readers.
    row.onclick = () => {
      isOpen ? opened.delete(m.id) : opened.add(m.id);
      draw();
    };
    return [row, rest];
  });
  return el(
    'section',
    { className: 'block' },
    el(
      'h2',
      {},
      `${S.pass === 'all' ? 'All ' + rows.length : rows.length + ' ' + PASS_NAMES[S.pass]} mountains ${when()}`,
    ),
    el('table', { className: 'all' }, el('thead', {}, head), el('tbody', {}, ...body)),
    el(
      'p',
      { className: 'soft fine' },
      'Feels like, 9am to noon. New snow is the last 3 days, and ~ means our estimate. Tap a mountain for more.',
    ),
  );
}

function drawHome() {
  $('lead').replaceChildren(...headline());
  const out = trouble ? [retry()] : [];
  out.push(weekBox(), table());
  $('list').replaceChildren(...out);
  load(M);
}
