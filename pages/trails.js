/* ---------------------------------------------------------------------------
   The 3D trail map: lifts and runs drawn on the mountain we already have.
   Loaded just before map.js, only when a page needs the map.

   Two sources, never mixed up. OpenStreetMap says WHERE a run is. Only the resort says
   whether it is OPEN. If the resort does not list a run, we say so. We never guess.
   ------------------------------------------------------------------------- */
const LEVELS = [
  { name: 'Easier', sign: '●', color: '#5ad08b' },
  { name: 'More difficult', sign: '■', color: '#5aa7ff' },
  { name: 'Most difficult', sign: '◆', color: '#05060f' },
  { name: 'Experts only', sign: '◆◆', color: '#05060f' },
];
// The resort's own words for the same four levels.
const FEED_LEVELS = { easiest: 0, more_difficult: 1, most_difficult: 2, extreme: 3 };

/* ---------- Matching names ----------
   The resort writes "Oh No (U)" where OpenStreetMap says "Upper Oh No". So a name is
   split into the part of the run it means, and a plain key. Names that still differ are
   left unmatched and listed in data/trails/names-to-check.md for a person to look at. */
function nameKey(name) {
  const s = name.toLowerCase().replace(/\u2019/g, "'"),
    half = s.match(/\((u|m|l)\)|\b(upper|middle|lower)\b/);
  return {
    half: half ? (half[1] || half[2])[0] : '',
    key: s
      .replace(/\((u|m|l)\)|\b(upper|middle|lower)\b/g, '')
      .replace(/\/.*$/, '') // "The Taco / Curecanti"
      .replace(/ on .*$/, '') // "Central Park on Loverly"
      .replace(/&/g, 'and')
      .replace(/\bez\b/g, 'easy')
      .replace(/[^a-z0-9]/g, '')
      .replace(/s$/, ''), // "Marvin Garden" and "Marvin Gardens"
  };
}
const PARTS = { u: 'upper part', m: 'middle part', l: 'lower part' };

/* What the resort says about one name: { state, say, level }.
   rows are [name, difficulty or type, status, ...] straight from the resort. */
function statusOf(name, rows) {
  if (!rows) return { state: 'none', say: 'Open or closed: status not available' };
  const { key, half } = nameKey(name);
  const same = key ? rows.map(r => ({ r, at: nameKey(r[0]) })).filter(x => x.at.key === key) : [];
  // The exact part first, then a row about the whole run, then every part of it.
  // "Upper X" is never given the status of "X (L)".
  const exact = same.filter(x => x.at.half === half),
    use = exact.length ? exact : half ? same.filter(x => !x.at.half) : same;
  if (!use.length) return { state: 'unknown', say: 'The resort does not list its status' };
  const words = [...new Set(use.map(x => x.r[2]))],
    level = Math.max(...use.map(x => FEED_LEVELS[x.r[1]] ?? -1));
  const tell = s => s.replaceAll('_', ' ');
  return {
    state: words.length > 1 ? 'part' : words[0] === 'open' ? 'open' : 'closed',
    say: cap(
      exact.length && words.length === 1
        ? tell(words[0])
        : use.map(x => `${PARTS[x.at.half] || 'one part'} ${tell(x.r[2])}`).join(', '),
    ),
    ...(level >= 0 ? { level } : {}),
  };
}

/* One mountain's lifts and runs as map shapes, with what we know about each. */
function trailShapes(m, trails) {
  const make = (kind, name, line, area, level, rows) => {
    const s = statusOf(name, rows);
    return {
      type: 'Feature',
      geometry: area ? { type: 'Polygon', coordinates: [line] } : { type: 'LineString', coordinates: line },
      // The resort's own difficulty wins over the map's.
      properties: {
        kind,
        name: name || 'No name on the map',
        level: s.level ?? level ?? -1,
        state: s.state,
        say: s.say,
      },
    };
  };
  const shapes = [
    ...trails.runs.map(([name, level, line, area]) => make('run', name, line, area, level, m.status?.run_list)),
    ...trails.lifts.map(([name, line]) => make('lift', name, line, 0, -1, m.status?.lift_list)),
  ];
  shapes.forEach((s, i) => (s.id = s.properties.id = i));
  return { type: 'FeatureCollection', features: shapes };
}

/* ---------- Drawing ---------- */
const GLOW = '#ffb59e';
function trailLayers() {
  const is = (...tests) => ['all', ...tests],
    run = ['==', ['get', 'kind'], 'run'],
    lift = ['==', ['get', 'kind'], 'lift'],
    shut = ['==', ['get', 'state'], 'closed'],
    line = ['==', ['geometry-type'], 'LineString'];
  const color = ['match', ['get', 'level'], ...LEVELS.flatMap((l, i) => [i, l.color]), '#9aa0c8'];
  // Black runs need a pale edge to be seen on dark ground, the rest a dark one.
  const edge = ['case', ['>=', ['get', 'level'], 2], '#e3e7ff', '#0c1030'];
  const wide = (a, b) => ['interpolate', ['linear'], ['zoom'], 11, a, 15, b];
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  const layer = (id, filter, paint, layout = round) => ({
    id: 'trail-' + id,
    type: 'line',
    source: 'trails',
    filter,
    paint,
    layout,
  });
  return [
    {
      id: 'trail-area',
      type: 'fill',
      source: 'trails',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': color, 'fill-opacity': ['case', shut, 0.12, 0.3] },
    },
    layer('chosen', ['==', ['get', 'id'], -1], { 'line-color': GLOW, 'line-width': wide(8, 16), 'line-opacity': 0.9 }),
    layer('edge', is(run, line, ['!', shut]), {
      'line-color': edge,
      'line-width': wide(2.4, 7.5),
      'line-opacity': 0.9,
    }),
    layer('edge-shut', is(run, line, shut), { 'line-color': edge, 'line-width': wide(1.6, 5), 'line-opacity': 0.3 }),
    layer('run', is(run, line, ['!', shut]), { 'line-color': color, 'line-width': wide(1.3, 4.5) }),
    // Faded and dashed, so closed never depends on color alone.
    layer(
      'run-shut',
      is(run, line, shut),
      { 'line-color': color, 'line-width': wide(1.1, 3.5), 'line-opacity': 0.6, 'line-dasharray': [2, 2] },
      {},
    ),
    layer('lift-edge', is(lift, ['!', shut]), { 'line-color': '#0c1030', 'line-width': wide(3, 7) }),
    layer('lift', is(lift, ['!', shut]), { 'line-color': GLOW, 'line-width': wide(1.6, 3.6) }),
    layer(
      'lift-shut',
      is(lift, shut),
      { 'line-color': GLOW, 'line-width': wide(1.4, 3), 'line-opacity': 0.5, 'line-dasharray': [2, 2] },
      {},
    ),
    {
      id: 'trail-names',
      type: 'symbol',
      source: 'trails',
      minzoom: 13,
      filter: ['!=', ['get', 'name'], 'No name on the map'],
      layout: {
        'symbol-placement': 'line-center',
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'text-offset': [0, 1.1],
        // Standing up and level, or names on a steep slope can't be read.
        'text-rotation-alignment': 'viewport',
        'text-pitch-alignment': 'viewport',
        'icon-image': ['case', lift, 'sign-lift', ['concat', 'sign-', ['to-string', ['get', 'level']]]],
        'icon-rotation-alignment': 'viewport',
        'icon-pitch-alignment': 'viewport',
        'text-optional': true,
        // When there isn't room for every name, lifts win.
        'symbol-sort-key': ['case', lift, 0, 1],
      },
      paint: {
        'text-color': '#fff',
        'text-halo-color': '#0c1030',
        'text-halo-width': 1.6,
        'text-opacity': ['case', shut, 0.65, 1],
        'icon-opacity': ['case', shut, 0.55, 1],
      },
    },
  ];
}

/* The signs skiers know: circle, square, diamond, two diamonds, and T for a lift. Drawn
   here, because the map's free fonts do not have them all. */
function trailSign(level) {
  const c = Object.assign(document.createElement('canvas'), { width: level === 3 ? 60 : 36, height: 36 }),
    g = c.getContext('2d');
  g.fillStyle = level === 'lift' ? GLOW : (LEVELS[level]?.color ?? '#9aa0c8');
  g.strokeStyle = level >= 2 ? '#fff' : '#0c1030';
  g.lineWidth = 3;
  const shape = x => {
    g.beginPath();
    if (level === 1) g.rect(7, 7, 22, 22);
    else if (level >= 2)
      [
        [x, 4],
        [x + 13, 18],
        [x, 32],
        [x - 13, 18],
      ].forEach(p => g.lineTo(...p));
    else g.arc(18, 18, 12, 0, 7);
    g.closePath();
    g.fill();
    g.stroke();
  };
  shape(level === 3 ? 17 : 18);
  if (level === 3) shape(43);
  if (level === 'lift') {
    g.fillStyle = '#10142f';
    g.font = '800 17px sans-serif';
    g.textAlign = 'center';
    g.fillText('T', 18, 24);
  }
  return g.getImageData(0, 0, c.width, c.height);
}

/* ---------- On the page ---------- */
const trailFiles = {}; // each mountain's file is fetched once
let trailsShown = '', // which mountain and which status are drawn now
  trailsFull = false;
async function showTrails() {
  if (!map) return;
  const m = view === 'mountain' ? open : null,
    want = m ? pathOf(m) + (m.status?.checked || '') : '';
  if (want === trailsShown) return;
  trailsShown = want;
  tellTrail(null);
  let data = null;
  if (m)
    data = await (trailFiles[slugOf(m)] ??= fetch(`data/trails/${slugOf(m)}.json`)
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null));
  // The scenery and the numbers come first. A slow phone would otherwise freeze for longer.
  if (data && !map.getSource('trails') && !map.loaded()) await new Promise(ok => map.once('idle', ok));
  if (want !== trailsShown) return; // they moved on while it loaded
  if (data && !map.getSource('trails')) {
    map.addSource('trails', { type: 'geojson', data: trailShapes(m, data), attribution: '' });
    for (const l of trailLayers().filter(l => l.type !== 'symbol')) map.addLayer(l);
    map.on('click', tapTrail);
  } else map.getSource('trails')?.setData(data ? trailShapes(m, data) : { type: 'FeatureCollection', features: [] });
  // The map's own thin lift lines would show twice.
  map.setLayoutProperty('lifts', 'visibility', data ? 'none' : 'visible');
  trailButton(m, data);
}

/* A finger is wide and a run is thin, so look a little around the tap and take the
   closest kind of thing: a line before a patch. */
function tapTrail(e) {
  const r = phoneSize() ? 14 : 7,
    box = [
      [e.point.x - r, e.point.y - r],
      [e.point.x + r, e.point.y + r],
    ];
  const lines = ['trail-lift', 'trail-lift-shut', 'trail-run', 'trail-run-shut'];
  if (map.getLayer('trail-names')) lines.push('trail-names');
  let hit = null;
  for (const l of [lines, ['trail-area']])
    hit ??= map.queryRenderedFeatures(e.point, { layers: l })[0] ?? map.queryRenderedFeatures(box, { layers: l })[0];
  tellTrail(hit?.properties);
}
function tellTrail(p) {
  $('trail-card')?.remove();
  if (map?.getLayer('trail-chosen')) map.setFilter('trail-chosen', ['==', ['get', 'id'], p ? p.id : -1]);
  if (!p || !open) return;
  const s = open.status,
    level = LEVELS[p.level];
  $('stage').append(
    el(
      'div',
      { id: 'trail-card', role: 'status' },
      el(
        'div',
        {},
        el('b', {}, p.name),
        el('p', {}, p.kind === 'lift' ? 'Lift' : level ? `${level.sign} ${level.name}` : 'Run, difficulty not listed'),
        el('p', { className: 'say-' + p.state }, p.say + '.'),
        s ? el('small', {}, `${s.source}, ${clock(s.checked)}${isOld(open) ? '. This is old.' : ''}`) : '',
      ),
      el('button', { textContent: '×', ariaLabel: 'Close', onclick: () => tellTrail(null) }),
    ),
  );
}

function trailButton(m, data) {
  $('trail-open')?.remove();
  if (data)
    $('stage').append(
      el('button', { id: 'trail-open', textContent: 'Open the trail map', onclick: () => fullTrails(true) }),
    );
}

/* The trail map fills the screen, so one finger can move it. In the page, one finger has
   to keep scrolling. Opening it adds a step to the history, so a phone's back button
   closes the map instead of leaving the mountain. */
let trailTools = null;
function fullTrails(on) {
  if (on === trailsFull || !map) return;
  trailsFull = on;
  document.body.classList.toggle('trails-full', on);
  map.cooperativeGestures[on ? 'disable' : 'enable']();
  $('trail-bar')?.remove();
  tellTrail(null);
  if (on) {
    history.pushState(null, '', location.href);
    trailTools = new mapLibrary.NavigationControl({ visualizePitch: true });
    map.addControl(trailTools, 'top-right');
    const close = el('button', { textContent: 'Close', onclick: () => history.back() });
    const sign = (s, name) => el('span', {}, el('i', {}, s), ' ' + name);
    $('stage').prepend(
      el(
        'div',
        { id: 'trail-bar' },
        el('div', {}, el('h2', {}, open.name), close),
        el('p', {}, ...LEVELS.map(l => sign(l.sign, l.name)), sign('━', 'Lift')),
        el(
          'p',
          {},
          open.status
            ? 'Faded and dashed means closed. Tap a line for its name.'
            : 'Open or closed: status not available. Tap a line for its name.',
        ),
      ),
    );
    close.focus({ preventScroll: true });
    camera(false);
    // Names and signs are the slowest part, so they load the first time someone opens this.
    if (!map.getLayer('trail-names')) {
      for (const l of [-1, 0, 1, 2, 3, 'lift']) map.addImage('sign-' + l, trailSign(l), { pixelRatio: 2 });
      map.addLayer(trailLayers().find(l => l.type === 'symbol'));
    }
  } else {
    map.removeControl(trailTools);
    $('trail-open')?.focus({ preventScroll: true });
  }
}
addEventListener('keydown', e => {
  if (e.key === 'Escape' && trailsFull) history.back();
});
