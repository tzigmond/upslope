/* ---------------------------------------------------------------------------
   One mountain: what to wear, hour by hour, wind, snow, lifts and runs.
   ------------------------------------------------------------------------- */
function drawMountain(m) {
  want(m);
  const d = skiDay(m, day),
    title = el('h1', { tabIndex: -1 }, m.name);
  const top = [
    el('a', { className: 'back', href: PATHS.mountains }, 'All mountains'),
    el('div', { className: 'name' }, title, star(m)),
  ];
  if (!d) {
    $('lead').replaceChildren(
      ...top,
      el(
        'p',
        { className: trouble ? 'warn' : 'soft' },
        trouble || (m.wx ? 'No forecast for this day yet.' : 'Getting the forecast…'),
      ),
    );
    $('list').replaceChildren(
      ...(trouble
        ? [
            el('button', {
              className: 'again',
              textContent: 'Try again',
              onclick: () => {
                trouble = '';
                draw();
              },
            }),
          ]
        : []),
    );
    return;
  }
  const gap = Math.round(shown(d.am.base.f)) - Math.round(shown(d.am.top.f)),
    much = S.unit === 'C' ? 1 : 3,
    sec = (name, ...kids) => el('section', { className: 'sec' }, el('h2', {}, name), ...kids);
  $('lead').replaceChildren(
    ...top,
    el(
      'p',
      {},
      gap > much
        ? `The summit feels ${gap}°${S.unit} colder than the village from 9am to noon ${when()}.`
        : gap < -much
          ? `The village feels ${-gap}°${S.unit} colder than the summit from 9am to noon ${when()}.`
          : `The village and summit feel about the same from 9am to noon ${when()}.`,
    ),
    coldNote(d),
    // The flags on the map show these numbers. Without a map they still need a home.
    ...(document.body.classList.contains('nomap') || !m.village
      ? [temps(d)]
      : [el('p', {}, `Mid-mountain feels like ${degU(d.am.mid.f)}.`)]),
    corrected(d),
  );

  const w = wear(d),
    clothes = sec(
      'What to wear',
      el('p', {}, w.list[0]),
      el('ul', {}, ...w.list.slice(1).map(t => el('li', {}, t))),
      warmth(),
      packing(m, d),
    );
  clothes.classList.add('wear');
  const numbers = el(
    'details',
    {},
    el('summary', {}, 'See the numbers'),
    el(
      'table',
      {},
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          ...[
            'Hour',
            `Village °${S.unit}`,
            `Middle °${S.unit}`,
            `Summit °${S.unit}`,
            ...(d.fixed ? ['Normal forecast'] : []),
            'Gusts',
          ].map(t => el('th', {}, t)),
        ),
      ),
      el(
        'tbody',
        {},
        ...HOURS.map((h, i) =>
          el(
            'tr',
            {},
            el('th', {}, hour(h)),
            el('td', {}, deg(d.base[i].f)),
            el('td', {}, deg(d.mid[i].f)),
            el('td', {}, deg(d.top[i].f)),
            ...(d.fixed
              ? [el('td', { className: 'soft' }, [d.base, d.mid, d.top].map(a => deg(a[i].f0)).join(', '))]
              : []),
            el('td', {}, Math.round(d.top[i].g) + ' mph'),
          ),
        ),
      ),
    ),
  );
  const risk = dangers(d);
  $('list').replaceChildren(
    ...(risk.length ? [el('div', { className: 'danger' }, ...risk.map(r => el('p', {}, '⚠ ' + r.long)))] : []),
    el(
      'div',
      { className: 'cols' },
      el(
        'div',
        {},
        clothes,
        sec(`How it feels, hour by hour, °${S.unit}`, el('div', { className: 'plot', id: 'feel' }), sure(d), numbers),
        openSection(m),
      ),
      el(
        'div',
        {},
        sec(
          'Wind at the summit, mph',
          el('p', {}, cap(windText(d)) + '. Exposed ridges can be windier.'),
          el('div', { className: 'plot', id: 'wind' }),
        ),
        sec('Snow', ...snowSection(m, d)),
        sec('The week here', weekDays(), el('div', { className: 'plot', id: 'week' })),
        bestHere(m, sec),
      ),
    ),
  );
  charts(d);
  weekChart(m);
}

/* The best day at this one mountain, for people who already know where they are going. */
function bestHere(m, sec) {
  const w = snowDone && bestDay(m);
  if (!w) return '';
  return sec(
    'Best day here this week',
    el('p', { className: 'big-day' }, el('button', { onclick: () => ((day = w.n), draw()) }, dayName(w.n, true))),
    el('p', {}, dayFacts(w.d) + ' ' + againstDay(w)),
    farOff(w.n),
    m.recent ? '' : el('p', { className: 'soft' }, 'There is no snow reading nearby, so this only uses the forecast.'),
  );
}

// Said in temperature, not "feels like", because that is what was measured.
function sure(d) {
  if (!d.give) return '';
  const n = f => Math.round(S.unit === 'C' ? f / 1.8 : f) + '°',
    { village: v, mid, summit: s } = d.give;
  return el(
    'small',
    {},
    `Give or take ${v === s ? n(v) : `${n(v)} in the village, ${n(mid)} mid-mountain and ${n(s)} at the summit`}. 4 out of 5 past ${d.fixed ? 'corrected ' : ''}forecasts this far ahead were at least that close.`,
  );
}

const statusTable = rows =>
  el(
    'table',
    {},
    el(
      'tbody',
      {},
      ...rows.map(([name, , state, more]) =>
        el(
          'tr',
          {},
          el('th', {}, name),
          el(
            'td',
            {},
            cap(state === 'resting' ? 'not running now' : state) + (more && more !== 'not_groomed' ? ', ' + more : ''),
          ),
        ),
      ),
    ),
  );
function openSection(m) {
  const s = m.status,
    out = [];
  if (!s)
    out.push(
      el(
        'p',
        {},
        'We don’t have open or closed status for this mountain yet. The trail map at the top shows where everything is.',
      ),
    );
  else
    out.push(
      ...statusLines(m),
      el('details', {}, el('summary', {}, 'See every lift'), statusTable(s.lift_list)),
      // The same list the trail map draws, for anyone who can't use the map.
      s.run_list ? el('details', {}, el('summary', {}, 'See every run'), statusTable(s.run_list)) : '',
    );
  return el('section', { className: 'sec' }, el('h2', {}, 'Lifts and runs'), ...out);
}

function snowSection(m, d) {
  const out = [],
    s = m.snow,
    r = m.recent,
    text = snowText(m, d)
      .map(t => cap(t.replace(/ \((estimate from|reported by) .*\)$/, '')) + '.')
      .join(' ');
  if (text) out.push(el('p', {}, text));
  if (r && day <= 1) {
    if (r.from !== 'estimate')
      out.push(
        el(
          'small',
          {},
          `Source: ${r.from}’s snow report${r.via ? `, collected by ${r.via}` : ''}, updated ${clock(r.published)}.`,
        ),
      );
    else {
      const rise = days => {
        const n = totalSnow(days);
        return n >= SMALL ? 'about ' + Math.round(n) + '"' : days.some(x => x.maybe) ? `under ${SMALL}"` : 'none';
      };
      const date = new Date(r.through + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      out.push(
        el(
          'small',
          {},
          `Estimate, from how much water the snow gained at these USDA stations over 3 days, through ${date}. The resort may have measured a different amount.`,
        ),
        el(
          'table',
          {},
          el(
            'tbody',
            {},
            ...r.at.map(x =>
              el(
                'tr',
                {},
                el('th', {}, x.name, el('small', {}, `${x.miles} mile${x.miles === 1 ? '' : 's'} away`)),
                el('td', {}, rise(x.days)),
              ),
            ),
          ),
        ),
      );
    }
  }
  const range = snowRange(m);
  if (range)
    out.push(
      el(
        'p',
        {},
        `The next 7 days could bring ${Math.round(range[0])} to ${Math.round(range[1])}". The weather models disagree.`,
      ),
    );
  const deep = depthOf(m);
  if (deep?.from === 'resort') out.push(el('p', {}, `The base is ${Math.round(deep.inches)}" deep, says the resort.`));
  out.push(
    el(
      'p',
      {},
      s
        ? `Snowpack is ${s.pct}% of normal${s.depth != null ? `, ${s.depth}" deep` : ''} at the ${m.sname} station, ${m.smi} mile${m.smi === 1 ? '' : 's'} away.`
        : m.sntl && m.smi <= 10
          ? 'No snowpack reading right now.'
          : 'No snowpack station nearby.',
    ),
  );
  return out;
}

function warmth() {
  const s = el(
    'select',
    {
      ariaLabel: 'How warm you run',
      onchange: () => {
        S.body = +s.value;
        save();
        draw();
      },
    },
    new Option('I run cold', -8),
    new Option('I run normal', 0),
    new Option('I run hot', 8),
  );
  s.value = S.body;
  return s;
}

/* ---------- The week ----------
   One column per day: how the village and summit feel, new snow, and the strongest gust.
   The same numbers as the rest of the page, so nothing here can disagree with them. */
function weekDays() {
  const row = el('div', { className: 'week-days' });
  for (let n = 0; n < 7; n++) {
    const b = el('button', {
      textContent: n ? new Date(Date.now() + n * 864e5).toLocaleDateString('en-US', { weekday: 'short' }) : 'Today',
      onclick: () => ((day = n), draw()),
    });
    b.setAttribute('aria-pressed', n === day);
    row.append(b);
  }
  return row;
}
function weekChart(m) {
  const box = $('week'),
    days = Array.from({ length: 7 }, (_, n) => skiDay(m, n)),
    snow = forecastDays(m) || [],
    W = box.clientWidth,
    mid = i => ((i + 0.5) * W) / 7,
    text = (x, y, t, c = '') => `<text class="${c}" x="${x}" y="${y}" text-anchor="middle">${t}</text>`,
    temps = days.flatMap(d => (d ? [shown(d.am.top.f), shown(d.am.base.f)] : []));
  if (!temps.length) return;
  const hi = Math.max(...temps),
    lo = Math.min(...temps),
    y = f => 46 + ((hi - f) * 74) / Math.max(hi - lo, 10),
    most = Math.max(6, ...snow.map(x => x.snow));
  let s =
    `<rect class="now" x="${(day * W) / 7}" y="0" width="${W / 7}" height="270" rx="10"/>` +
    text(4, 14, 'Feels like, 9am to noon', 'lab');
  for (const [k, up] of [
    ['base', -11],
    ['top', 21],
  ]) {
    const at = days.map((d, i) => d && [mid(i), y(shown(d.am[k].f)), d.am[k].f]).filter(Boolean),
      // Whichever is higher that day gets its number above the line, so the two never touch.
      above = days.map(d => d && d.am.base.f >= d.am.top.f === (k === 'base')).filter(x => x !== null);
    s += `<polyline class="${k}" points="${at.map(p => p.slice(0, 2)).join(' ')}"/>`;
    at.forEach(
      ([a, b, f], i) =>
        (s += `<circle class="${k}" cx="${a}" cy="${b}" r="4"/>` + text(a, b + (above[i] ? -11 : 21), deg(f), 'name')),
    );
  }
  s += text(4, 166, 'New snow', 'lab');
  snow.forEach((x, i) => {
    const h = x.snow >= 0.1 ? Math.max(3, (x.snow / most) * 34) : 0;
    s += `<rect class="bar" x="${mid(i) - 11}" y="${222 - h}" width="22" height="${h}" rx="3"/>`;
    s += text(mid(i), 216 - h, x.snow >= 0.95 ? Math.round(x.snow) + '"' : x.snow >= 0.1 ? '&lt;1"' : '0"', 'name');
  });
  s += text(4, 244, 'Gusts up top, mph', 'lab');
  days.forEach((d, i) => d && (s += text(mid(i), 263, (d.gust >= LIFT_WIND ? '⚠ ' : '') + Math.round(d.gust), 'name')));
  const say = days.map(
    (d, i) =>
      d &&
      `${dayName(i, true)}: summit ${degU(d.am.top.f)}, village ${degU(d.am.base.f)}, snow ${Math.round(snow[i]?.snow || 0)} inches, gusts ${Math.round(d.gust)} mph`,
  );
  box.innerHTML = `<svg viewBox="0 0 ${W} 270" height="270" role="img" aria-label="${say.filter(Boolean).join('. ')}">${s}</svg>
    <p class="week-key"><i class="base"></i>Village <i class="top"></i>Summit</p>`;
}

/* ---------- Charts ----------
   Plain SVG, drawn as wide as the space it gets, so the text stays readable. */
function charts(d) {
  const plot = (id, H, right, label, paint, tip) => {
    const n = $(id),
      W = n.clientWidth,
      L = 36,
      x = i => L + (i * (W - L - right)) / 8;
    n.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" aria-label="${label}">${paint(x, W)}<line class="cross" y1="10" y2="${H - 26}" hidden/></svg>`;
    const cross = n.querySelector('.cross'),
      box = el('div', { className: 'tip', hidden: true });
    n.append(box);
    n.onpointermove = e => {
      const i = Math.max(
        0,
        Math.min(8, Math.round((e.clientX - n.getBoundingClientRect().left - L) / ((W - L - right) / 8))),
      );
      cross.removeAttribute('hidden');
      cross.setAttribute('x1', x(i));
      cross.setAttribute('x2', x(i));
      box.hidden = false;
      box.replaceChildren(el('b', {}, hour(HOURS[i])), ...tip(i).map(t => el('div', {}, t)));
      box.style.left = Math.min(W - 126, x(i) + 8) + 'px';
    };
    n.onpointerleave = () => {
      box.hidden = true;
      cross.setAttribute('hidden', '');
    };
  };
  const text = (x, y, t, a = 'middle', c = '') => `<text class="${c}" x="${x}" y="${y}" text-anchor="${a}">${t}</text>`;
  const hours = (x, y) => HOURS.map((h, i) => (i % 2 ? '' : text(x(i), y, hour(h)))).join('');

  // Drawn in the chosen unit, so the grid lines land on round numbers either way.
  const all = [...d.base, ...d.mid, ...d.top].map(p => shown(p.f)),
    by = S.unit === 'C' ? 5 : 10,
    lo = Math.floor((Math.min(...all) - 1) / by) * by,
    hi = Math.ceil((Math.max(...all) + 1) / by) * by,
    H = 230,
    step = hi - lo > 6 * by ? 2 * by : by;
  plot(
    'feel',
    H,
    66,
    `Feels like in °${S.unit}, 8am to 4pm. Village ${d.base.map(p => deg(p.f)).join(', ')}. Middle ${d.mid.map(p => deg(p.f)).join(', ')}. Summit ${d.top.map(p => deg(p.f)).join(', ')}.`,
    (x, W) => {
      const y = f => 12 + ((hi - f) * (H - 42)) / (hi - lo);
      let s = hours(x, H - 6);
      for (let f = hi; f >= lo; f -= step)
        s +=
          `<line class="grid${f === 0 ? ' zero' : ''}" x1="36" x2="${W - 66}" y1="${y(f)}" y2="${y(f)}"/>` +
          text(28, y(f) + 4, minus(f), 'end');
      // The names sit at the line ends. Lines that finish close together get their names
      // pushed apart, working down from the highest one, then back up if they run too low.
      const ends = [
        ['base', 'Village'],
        ['mid', 'Middle'],
        ['top', 'Summit'],
      ]
        .map(([k, name]) => ({ k, name, y: y(shown(d[k][8].f)) }))
        .sort((a, b) => a.y - b.y);
      ends.forEach((e, n) => {
        e.at = n ? Math.max(e.y, ends[n - 1].at + 18) : e.y;
      });
      for (let n = 2; n >= 0; n--) ends[n].at = Math.min(ends[n].at, n === 2 ? H - 34 : ends[n + 1].at - 18);
      for (const { k, name, y: end, at } of ends)
        s +=
          `<polyline class="${k}" points="${d[k].map((p, i) => x(i) + ',' + y(shown(p.f))).join(' ')}"/><circle class="${k}" cx="${x(8)}" cy="${end}" r="5"/>` +
          text(x(8) + 11, at + 5, name, 'start', 'name');
      return s;
    },
    i => ['Village ' + degU(d.base[i].f), 'Middle ' + degU(d.mid[i].f), 'Summit ' + degU(d.top[i].f)],
  );

  const g = d.top.map(p => p.g),
    most = Math.max(40, ...g),
    peak = g.indexOf(Math.max(...g)),
    h = 140;
  plot(
    'wind',
    h,
    20,
    `Summit gusts in mph, 8am to 4pm: ${g.map(Math.round).join(', ')}.`,
    (x, W) => {
      const y = f => 22 + ((most - f) * (h - 48)) / most,
        w = Math.min(22, (W - 56) / 8 - 6);
      let s = hours(x, h - 5);
      for (let f = 0; f <= most; f += 20)
        s += `<line class="grid" x1="24" x2="${W}" y1="${y(f)}" y2="${y(f)}"/>` + text(18, y(f) + 4, f, 'end');
      g.forEach((f, i) => {
        const a = x(i) - w / 2,
          r = Math.min(4, y(0) - y(f));
        s += `<path class="bar" d="M${a} ${y(0)}V${y(f) + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z"/>`;
        if (i === peak) s += text(x(i), y(f) - 6, Math.round(f), 'middle', 'name');
      });
      return s;
    },
    i => [`Gusts ${Math.round(g[i])} mph`, `Steady ${Math.round(d.top[i].w)} mph`],
  );
}
