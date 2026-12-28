/* ---------------------------------------------------------------------------
   Home: the headline, the sortable table and a 3D preview.
   ------------------------------------------------------------------------- */
let sorted = { by: 'name', up: true }; // A to Z until someone taps a column
const COLUMNS = [
  { key: 'name', name: 'Mountain', of: m => m.name, up: true },
  {
    key: 'pass',
    name: 'Pass',
    of: m => m.pass.join() || null,
    cell: m => (m.pass.length ? passes(m) : null),
    up: true,
  },
  {
    key: 'drive',
    name: 'Drive',
    of: m => m.drive[S.from] ?? null,
    cell: m => (m.drive[S.from] ? lasts(m.drive[S.from]) : null),
    up: true,
  },
  {
    key: 'summit',
    name: 'Summit',
    unit: true,
    of: (m, d) => d && d.am.top.f,
    cell: (m, d) => {
      if (!d) return null;
      const chip = el('b', {}, deg(d.am.top.f));
      chip.style.background = heat(d.am.top.f);
      return chip;
    },
  },
  {
    key: 'village',
    name: 'Village',
    unit: true,
    of: (m, d) => d && d.am.base.f,
    cell: (m, d) => d && deg(d.am.base.f),
  },
  {
    key: 'last',
    name: 'Snow, last 3 days',
    short: 'Last 3 days',
    of: m => totalSnow(measuredDays(m)),
    cell: m =>
      m.recent ? noted(bars(measuredDays(m), 2), m.recent.from === 'estimate' ? 'estimate' : 'resort') : null,
  },
  {
    key: 'next',
    name: 'Snow, next 7 days',
    short: 'Next 7 days',
    of: m => totalSnow(forecastDays(m)),
    cell: m => bars(forecastDays(m), 1, snowRange(m)),
  },
  {
    key: 'depth',
    name: 'Snow depth',
    short: 'Depth',
    of: m => depthOf(m)?.inches ?? null,
    cell: m => {
      const x = depthOf(m);
      return x && noted(Math.round(x.inches) + '"', x.from);
    },
  },
  {
    key: 'pack',
    name: 'Snowpack, % of normal',
    of: m => (m.snow ? m.snow.pct : null),
    cell: m => (m.snow ? m.snow.pct + '%' : null),
  },
  {
    key: 'wind',
    name: 'Wind',
    short: 'Gusts',
    of: (m, d) => d && d.gust,
    cell: (m, d) => d && (d.gust >= LIFT_WIND ? '⚠ ' : '') + Math.round(d.gust),
    up: true,
  },
];
// A small word under a number saying where it came from.
const noted = (main, note) => el('span', { className: 'noted' }, main, el('small', {}, note));
// The resort measures its own snow. Failing that, the nearest station within 10 miles.
const depthOf = m =>
  m.recent && m.recent.from !== 'estimate'
    ? { inches: m.status.snow.depth, from: 'resort' }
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
// Our own plain labels. The real pass logos are trademarks, and using them could look
// like Ikon or Epic had approved this site.
const passes = m =>
  el('span', { className: 'passes' }, ...m.pass.map(p => el('span', { className: 'pass' }, PASS_NAMES[p] || p)));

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
function table() {
  const col = COLUMNS.find(c => c.key === sorted.by),
    value = m => col.of(m, skiDay(m, day)),
    fav = m => S.fav.includes(keyOf(m));
  mostSnow = Math.max(6, ...M.flatMap(m => [...(measuredDays(m) || []), ...(forecastDays(m) || [])].map(x => x.snow)));
  // Favorites always come first. A mountain with no reading goes last in its half,
  // whichever way the column is sorted. Ties go A to Z.
  const rows = [...M].sort((a, b) => {
    if (fav(a) !== fav(b)) return fav(b) - fav(a);
    const x = value(a),
      y = value(b),
      tie = a.name < b.name ? -1 : 1;
    if (x == null || y == null) return (x == null) - (y == null) || tie;
    return x === y ? tie : (x < y ? -1 : 1) * (sorted.up ? 1 : -1);
  });
  // A phone shows each mountain on two lines, which stops some browsers seeing a
  // table. The roles say it still is one, for people using a screen reader.
  const role = (node, r) => {
    node.setAttribute('role', r);
    return node;
  };
  const head = role(
    el(
      'tr',
      {},
      role(el('th', { scope: 'col', className: 'c-star', ariaLabel: 'Favorite' }), 'columnheader'),
      ...COLUMNS.map(c => {
        const on = c.key === sorted.by,
          th = role(
            el(
              'th',
              { scope: 'col', className: 'c-' + c.key },
              el(
                'button',
                {
                  onclick: () => {
                    sorted = { by: c.key, up: on ? !sorted.up : !!c.up };
                    draw();
                  },
                },
                c.name,
                c.unit ? el('span', { className: 'unit' }, ' °' + S.unit) : '',
                el('span', { className: 'arrow' }, on ? (sorted.up ? '▲' : '▼') : ''),
              ),
            ),
            'columnheader',
          );
        if (on) th.setAttribute('aria-sort', sorted.up ? 'ascending' : 'descending');
        return th;
      }),
    ),
    'row',
  );
  const body = rows.map(m => {
    const d = skiDay(m, day),
      row = role(
        el(
          'tr',
          { className: fav(m) ? 'fav' : '' },
          role(el('td', { className: 'c-star' }, star(m)), 'cell'),
          role(el('th', { scope: 'row', className: 'c-name' }, el('a', { href: pathOf(m) }, m.name)), 'rowheader'),
          ...COLUMNS.slice(1).map(c => {
            const v = c.cell(m, d),
              wait = !d || !snowDone,
              td = role(el('td', { className: 'c-' + c.key }, v || (wait ? '–' : 'no data')), 'cell');
            td.dataset.label = c.short || c.name;
            if (!v) {
              td.classList.add('none');
              if (wait) td.ariaLabel = 'loading';
            }
            return td;
          }),
        ),
        'row',
      );
    row.dataset.id = m.id;
    return row;
  });
  return el(
    'section',
    { className: 'block' },
    el('h2', {}, `All ${M.length} mountains ${when()}`),
    role(
      el(
        'table',
        { className: 'all' },
        role(el('thead', {}, head), 'rowgroup'),
        role(el('tbody', {}, ...body), 'rowgroup'),
      ),
      'table',
    ),
    el(
      'div',
      { className: 'soft fine notes' },
      el(
        'p',
        {},
        `Summit and village: feels like, 9am to noon, in °${S.unit}${M.some(m => skiDay(m, day)?.fixed) ? ', corrected by our model' : ''}. Wind: strongest gust up top, in mph. Drive: dry roads and no traffic.`,
      ),
      el(
        'p',
        {},
        'Snow, last 3 days: the resort’s own report where we have one. "Estimate" means worked out from the water in the snow at nearby stations. Next 7 days: today and the 6 after it, at the summit. Two numbers mean the weather models disagree a lot. "No data" means no station or report is close enough.',
      ),
    ),
  );
}

function preview() {
  // The headline mountain is already at the top, so show the next one we can stand behind.
  const m = eligible(M).filter(x => x !== pick)[0];
  if (!m) return '';
  const d = skiDay(m, day),
    spots = SPOTS[slugOf(m)];
  const shot = el(
    'div',
    { className: 'shot' },
    el('img', {
      src: picture(m),
      alt: describe(m),
      loading: 'lazy',
      onerror: () => shot.classList.add('bare'),
    }),
  );
  for (const [name, f, at] of [
    ['Summit', d.am.top.f, spots?.summit],
    ['Village', d.am.base.f, spots?.village],
  ])
    if (at) {
      const tag = el('b', {}, degU(f)),
        flag = el('div', { className: 'flag' }, tag, el('span', {}, name));
      tag.style.background = heat(f);
      flag.style.left = at[0] + '%';
      flag.style.top = at[1] + '%';
      shot.append(flag);
    }
  shot.append(el('small', { className: 'credit' }, MAP_CONFIG.credit));
  return el(
    'section',
    { className: 'block' },
    el('h2', {}, `See ${m.name} in 3D`),
    el(
      'a',
      { className: 'peek', href: pathOf(m) },
      shot,
      el('p', {}, `${m.name}: ${reason(m, d)}. `, el('span', { className: 'link' }, 'Open the full page')),
    ),
  );
}

function drawHome() {
  $('lead').replaceChildren(...headline());
  const out = trouble ? [retry()] : [];
  out.push(table(), preview());
  $('list').replaceChildren(...out);
  load(M);
}
