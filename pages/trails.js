/* ---------------------------------------------------------------------------
   The 3D trail map: lifts and runs drawn on the mountain we already have.
   Loaded just before map.js, only when a page needs the map.

   Two sources, never mixed up. OpenStreetMap says WHERE a run is. Only the resort says
   whether it is OPEN. If the resort does not list a run, we say so. We never guess.
   ------------------------------------------------------------------------- */
const LEVELS = [
  { name: 'Easier', sign: '●', color: '#1f9d55' },
  { name: 'More difficult', sign: '■', color: '#2b74ea' },
  { name: 'Most difficult', sign: '◆', color: '#0b0e22' },
  { name: 'Experts only', sign: '◆◆', color: '#0b0e22' },
];
const LIFT = '#e4572e',
  NAVY = '#1b2157',
  NO_NAME = 'No name on the map';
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
/* Lifts have the same trouble: "Earl's Express #38" and "Earl's Express Lift". */
function liftKey(name) {
  const short = name.replace(/#\s*\d+/, '').replace(/\b(chairlift|super ?chair|chair|lift|express)\b/gi, '');
  return nameKey(/[a-z0-9]/i.test(short) ? short : name);
}
const PARTS = { u: 'upper part', m: 'middle part', l: 'lower part' };

/* What the resort says about one name: { state, say, level }.
   rows are [name, difficulty or type, status, ...] straight from the resort. */
function statusOf(name, rows, lift) {
  if (!rows) return { state: 'none', say: 'Open or closed: status not available' };
  const read = lift ? liftKey : nameKey,
    { key, half } = read(name);
  const same = key ? rows.map(r => ({ r, at: read(r[0]) })).filter(x => x.at.key === key) : [];
  // The exact part first, then a row about the whole run, then every part of it.
  // "Upper X" is never given the status of "X (L)".
  const exact = same.filter(x => x.at.half === half),
    use = exact.length ? exact : half ? same.filter(x => !x.at.half) : same;
  if (!use.length) return { state: 'unknown', say: 'The resort does not list its status' };
  // In the evening a resort says "scheduled" for a lift that will run the next day.
  if (use.some(x => x.r[2] === 'resting'))
    return { state: 'none', say: 'This resort only reports its lifts while they run' };
  const words = [...new Set(use.map(x => x.r[2]))],
    good = w => w === 'open' || w === 'scheduled',
    level = Math.max(...use.map(x => FEED_LEVELS[x.r[1]] ?? -1));
  const tell = s => s.replaceAll('_', ' ');
  return {
    state: words.every(good) ? 'open' : words.some(good) ? 'part' : 'closed',
    say: cap(
      exact.length && words.length === 1
        ? tell(words[0])
        : words.length === 1 && use.length > 1 && !half
          ? tell(words[0]) + ', every part'
          : use.map(x => `${PARTS[x.at.half] || 'one part'} ${tell(x.r[2])}`).join(', '),
    ),
    // "9am to 4pm" for a lift, "groomed" for a run
    more: (use.length === 1 && use[0].r[3]?.replaceAll('_', ' ')) || '',
    ...(level >= 0 ? { level } : {}),
  };
}

/* One mountain's lifts and runs as map shapes, with what we know about each. */
function trailShapes(m, trails) {
  const make = (kind, name, line, area, level, rows) => {
    const s = statusOf(name, rows, kind === 'lift');
    return {
      type: 'Feature',
      geometry: area ? { type: 'Polygon', coordinates: [line] } : { type: 'LineString', coordinates: line },
      // The resort's own difficulty wins over the map's.
      properties: {
        kind,
        name: name || NO_NAME,
        level: s.level ?? level ?? -1,
        state: s.state,
        say: s.say,
        more: s.more || '',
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

/* Names that sit on one spot: villages, lodges, bowls and peaks, and each lift's name in the
   middle of its cable. A lift drawn in several pieces gets one name, on the longest. */
function placeShapes(m, trails) {
  const at = (kind, name, [lon, lat, feet], state = '') => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { kind, name: feet ? `${name}\n${feet.toLocaleString('en-US')} ft` : name, state },
  });
  const longest = {},
    size = l => Math.hypot(l.at(-1)[0] - l[0][0], l.at(-1)[1] - l[0][1]);
  for (const [name, line] of trails.lifts)
    if (name && !(size(longest[name] || [[0, 0]]) > size(line))) longest[name] = line;
  const half = line => [0, 1].map(i => (line[0][i] + line.at(-1)[i]) / 2);
  return {
    type: 'FeatureCollection',
    features: [
      ...(trails.places || []).map(([kind, name, ...spot]) => at(kind, name, spot)),
      ...Object.entries(longest).map(([name, line]) =>
        at(
          'lift',
          name.replace(/^(?!The )(.+?)( Express)? Lift$/i, '$1'),
          half(line),
          statusOf(name, m.status?.lift_list, true).state,
        ),
      ),
    ],
  };
}

/* ---------- Drawing ----------
   The ski area is lit like snow at sunrise, with its real forest, while the land around it
   stays in the indigo dark. So runs are strong colors with a white edge, like a paper map. */
const GLOW = '#ffb59e';
function trailLayers() {
  const is = (...tests) => ['all', ...tests],
    run = ['==', ['get', 'kind'], 'run'],
    lift = ['==', ['get', 'kind'], 'lift'],
    shut = ['==', ['get', 'state'], 'closed'],
    line = ['==', ['geometry-type'], 'LineString'];
  const color = ['match', ['get', 'level'], ...LEVELS.flatMap((l, i) => [i, l.color]), '#6d74a3'];
  // The resort has a report, but this run is not in it. Paler, so it never looks open.
  const sure = ['case', ['==', ['get', 'state'], 'unknown'], 0.45, 1];
  // Thinner too, so a slope full of them doesn't look like the main thing on the map.
  const by = w => ['case', ['==', ['get', 'state'], 'unknown'], w * 0.55, w];
  const wide = (a, b) => ['interpolate', ['linear'], ['zoom'], 11, by(a), 15, by(b)];
  const round = { 'line-cap': 'round', 'line-join': 'round' };
  const layer = (id, filter, paint, layout = round, source = 'trails') => ({
    id: 'trail-' + id,
    type: 'line',
    source,
    filter,
    paint,
    layout,
  });
  // Thin, gray and dashed, so closed never depends on color alone.
  const closed = { 'line-color': '#7a81ab', 'line-width': wide(0.9, 2.4), 'line-dasharray': [2.5, 1.5] };
  return [
    {
      id: 'trail-area',
      type: 'fill',
      source: 'trails',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': color, 'fill-opacity': ['case', shut, 0.06, 0.2] },
    },
    layer(
      'border',
      ['==', ['get', 'kind'], 'edge'],
      { 'line-color': '#c2410c', 'line-width': wide(1, 2.2), 'line-dasharray': [3, 2], 'line-opacity': 0.75 },
      {},
      'trail-edge',
    ),
    layer('chosen', ['==', ['get', 'id'], -1], { 'line-color': '#ffcf33', 'line-width': wide(9, 18) }),
    layer('run-shut', is(run, line, shut), closed, {}),
    layer('edge', is(run, line, ['!', shut]), {
      'line-color': '#fff',
      'line-width': wide(2.8, 9),
      'line-opacity': sure,
    }),
    layer('run', is(run, line, ['!', shut]), {
      'line-color': color,
      'line-width': wide(1.5, 5.5),
      'line-opacity': sure,
    }),
    layer('lift-shut', is(lift, shut), { ...closed, 'line-color': LIFT, 'line-opacity': 0.7 }, {}),
    layer('lift-edge', is(lift, ['!', shut]), { 'line-color': '#fff', 'line-width': wide(2.6, 6) }),
    layer('lift', is(lift, ['!', shut]), { 'line-color': LIFT, 'line-width': wide(1.4, 3.2) }),
  ];
}
/* Names, only on the full screen map. Later ones win when there isn't room for all, so
   villages beat lifts, and lifts beat runs. */
function nameLayers() {
  const upright = { 'text-rotation-alignment': 'viewport', 'text-pitch-alignment': 'viewport' },
    spot = (id, kind, more, layout, paint = {}) => ({
      id: 'trail-' + id,
      type: 'symbol',
      source: 'trail-places',
      filter: ['==', ['get', 'kind'], kind],
      ...more,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        ...upright,
        ...layout,
      },
      paint: { 'text-color': NAVY, 'text-halo-color': '#fff', 'text-halo-width': 1.6, ...paint },
    }),
    pill = icon => ({ 'icon-image': icon, 'icon-text-fit': 'both', 'text-padding': 3, 'icon-padding': 3 });
  const shut = ['==', ['get', 'state'], 'closed'];
  return [
    {
      id: 'trail-names',
      type: 'symbol',
      source: 'trails',
      minzoom: 12.7,
      filter: ['all', ['==', ['get', 'kind'], 'run'], ['!=', ['get', 'name'], NO_NAME]],
      layout: {
        'symbol-placement': 'line-center',
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 11.5,
        'text-offset': [0, 1.1],
        // Standing up and level, or names on a steep slope can't be read.
        ...upright,
        'icon-image': ['concat', 'sign-', ['to-string', ['get', 'level']]],
        'icon-rotation-alignment': 'viewport',
        'icon-pitch-alignment': 'viewport',
        'text-optional': true,
        'symbol-sort-key': ['case', shut, 1, 0],
      },
      paint: {
        'text-color': ['case', shut, '#5a6190', '#10142f'],
        'text-halo-color': '#fff',
        'text-halo-width': 1.6,
        'icon-opacity': ['case', shut, 0.5, 1],
      },
    },
    spot(
      'lodge',
      'lodge',
      { minzoom: 12.4 },
      { 'icon-image': 'sign-lodge', 'text-offset': [0, 0.9], 'text-anchor': 'top', 'text-size': 11.5 },
      { 'text-color': '#7a2e12' },
    ),
    spot(
      'peak',
      'peak',
      {},
      { 'icon-image': 'sign-peak', 'text-offset': [0, 0.7], 'text-anchor': 'top', 'text-size': 11 },
    ),
    spot(
      'lift-name',
      'lift',
      { minzoom: 11.8 },
      { ...pill(['case', shut, 'pill-shut', 'pill-lift']), 'text-size': 11 },
      { 'text-color': '#fff', 'text-halo-width': 0 },
    ),
    spot(
      'bowl',
      'area',
      {},
      {
        'text-transform': 'uppercase',
        'text-font': ['Noto Sans Italic'],
        'text-letter-spacing': 0.12,
        'text-size': 13,
        'text-max-width': 7,
      },
    ),
    spot(
      'base',
      'base',
      {},
      {
        ...pill('pill-base'),
        'text-size': 13,
        'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
        'text-radial-offset': 1.1,
      },
      { 'text-color': '#10142f', 'text-halo-width': 0 },
    ),
  ];
}
/* A rounded box that stretches to fit the words inside it. */
function pillImage(fill, edge) {
  const c = Object.assign(document.createElement('canvas'), { width: 44, height: 40 }),
    g = c.getContext('2d');
  g.beginPath();
  g.roundRect(2, 2, 40, 36, 12);
  g.fillStyle = fill;
  g.strokeStyle = edge;
  g.lineWidth = 3;
  g.fill();
  g.stroke();
  return [
    g.getImageData(0, 0, 44, 40),
    { pixelRatio: 2, stretchX: [[16, 28]], stretchY: [[15, 25]], content: [12, 6, 32, 34] },
  ];
}
function addSigns() {
  for (const l of [-1, 0, 1, 2, 3, 'peak', 'lodge']) map.addImage('sign-' + l, trailSign(l), { pixelRatio: 2 });
  map.addImage('pill-lift', ...pillImage(NAVY, '#fff'));
  map.addImage('pill-shut', ...pillImage('#6d74a3', '#fff'));
  map.addImage('pill-base', ...pillImage('#fff', NAVY));
}

/* The signs skiers know: circle, square, diamond and two diamonds, plus a peak and a lodge. Drawn
   here, because the map's free fonts do not have them all. */
function trailSign(level) {
  const c = Object.assign(document.createElement('canvas'), { width: level === 3 ? 60 : 36, height: 36 }),
    g = c.getContext('2d');
  g.fillStyle = level === 'peak' ? NAVY : level === 'lodge' ? '#c2410c' : (LEVELS[level]?.color ?? '#6d74a3');
  g.strokeStyle = '#fff';
  g.lineWidth = 3;
  const shape = x => {
    g.beginPath();
    if (level === 'peak')
      [
        [18, 6],
        [31, 30],
        [5, 30],
      ].forEach(p => g.lineTo(...p));
    else if (level === 'lodge')
      [
        [18, 5],
        [32, 18],
        [28, 18],
        [28, 31],
        [8, 31],
        [8, 18],
        [4, 18],
      ].forEach(p => g.lineTo(...p));
    else if (level === 1) g.rect(7, 7, 22, 22);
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
  return g.getImageData(0, 0, c.width, c.height);
}

/* ---------- On the page ---------- */
const trailFiles = {}; // each mountain's file is fetched once
let trailsShown = '', // which mountain and which status are drawn now
  trailsFull = false,
  trailData = null, // the shapes drawn now, for the search list
  forests = null;
const EMPTY = { type: 'FeatureCollection', features: [] },
  getJson = f =>
    fetch(f)
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null);
async function showTrails() {
  if (!map) return;
  const m = view === 'mountain' ? open : null,
    want = m ? pathOf(m) + (m.status?.checked || '') : '';
  if (want === trailsShown) return;
  trailsShown = want;
  tellTrail(null);
  let data = null,
    corners = null;
  if (m) {
    [data, forests] = await Promise.all([
      (trailFiles[slugOf(m)] ??= getJson(`data/trails/${slugOf(m)}.json`)),
      forests || getJson('data/forest/index.json'),
    ]);
    corners = forests?.[slugOf(m)];
  }
  // The scenery and the numbers come first. A slow phone would otherwise freeze for longer.
  if (data && !map.getSource('trails') && !map.loaded()) await new Promise(ok => map.once('idle', ok));
  if (want !== trailsShown) return; // they moved on while it loaded
  trailData = data ? trailShapes(m, data) : EMPTY;
  const edges = {
    type: 'FeatureCollection',
    features: (data?.edge || []).map(ring => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: ring },
      properties: { kind: 'edge' },
    })),
  };
  const sources = { trails: trailData, 'trail-places': data ? placeShapes(m, data) : EMPTY, 'trail-edge': edges };
  if (!map.getSource('trails')) {
    if (!data) return;
    for (const [id, data] of Object.entries(sources)) map.addSource(id, { type: 'geojson', data });
    for (const l of trailLayers()) map.addLayer(l);
    map.on('click', tapTrail);
    // Only with a real mouse. A finger can't hover, and phones send a fake move with each tap.
    if (matchMedia('(hover: hover)').matches) {
      map.on('mousemove', hoverTrail);
      for (const gone of ['mouseout', 'movestart']) map.on(gone, () => showHover(null));
    }
  } else for (const [id, data] of Object.entries(sources)) map.getSource(id).setData(data);
  snowPicture(m, corners);
  // The map's own thin lift lines would show twice. Lakes and roads need colors that suit snow.
  map.setLayoutProperty('lifts', 'visibility', data ? 'none' : 'visible');
  map.setPaintProperty('water', 'fill-color', data ? '#9cc3e6' : '#0f1330');
  map.setPaintProperty('roads', 'line-color', data ? '#e0a45c' : '#aeb4e6');
  map.setPaintProperty('roads', 'line-opacity', data ? 0.9 : 0.45);
  trailButton(m, data);
  if (trailsFull) trailPanel();
}
/* Snow and forest, under the shading so the slopes still look steep. See tools/forest.py. */
function snowPicture(m, corners) {
  if (map.getLayer('trail-snow')) map.removeLayer('trail-snow');
  if (map.getSource('trail-snow')) map.removeSource('trail-snow');
  if (!m || !corners) return;
  const [w, s, e, n] = corners;
  map.addSource('trail-snow', {
    type: 'image',
    url: new URL(`data/forest/${slugOf(m)}.webp`, document.baseURI).href,
    coordinates: [
      [w, n],
      [e, n],
      [e, s],
      [w, s],
    ],
  });
  map.addLayer(
    { id: 'trail-snow', type: 'raster', source: 'trail-snow', paint: { 'raster-fade-duration': 0 } },
    'shading',
  );
}

/* On the full screen map the land around goes dark and the shadows soften, so the ski area
   stands out like a lit model. */
function trailLight(on) {
  if (on)
    map.setPaintProperty('tint', 'color-relief-color', [
      'interpolate',
      ['linear'],
      ['elevation'],
      1500,
      '#10153a',
      4300,
      '#2c3678',
    ]);
  map.setPaintProperty('shading', 'hillshade-exaggeration', on ? 0.3 : 0.55);
  map.setPaintProperty('shading', 'hillshade-shadow-color', on ? '#4453a6' : '#0c1030');
  map.setPaintProperty('shading', 'hillshade-highlight-color', on ? '#fff3ea' : '#ffc4b0');
  map.setPaintProperty('shading', 'hillshade-accent-color', on ? '#5a68b5' : '#1a1f4a');
}
/* Where to stand so every run fits: look from the village up the hill, turn the runs to
   match, and measure how wide and how deep they are from there. */
function trailCamera(bearing, pitch, pad) {
  const pts = trailData.features.flatMap(f =>
    f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates,
  );
  const [lon, lat] = pts[0],
    k = Math.cos((lat * Math.PI) / 180) * 111320,
    a = (bearing * Math.PI) / 180,
    turned = pts.map(p => {
      const x = (p[0] - lon) * k,
        y = (p[1] - lat) * 110570;
      return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
    }),
    ends = i => [Math.min(...turned.map(p => p[i])), Math.max(...turned.map(p => p[i]))],
    [x0, x1] = ends(0),
    [y0, y1] = ends(1),
    mx = (x0 + x1) / 2,
    my = (y0 + y1) / 2,
    box = $('map-box'),
    wide = (x1 - x0) / (box.clientWidth - pad.left - pad.right),
    // Leaning back squashes the depth, but the height of the mountain gives some back.
    deep =
      ((y1 - y0) * (Math.cos((pitch * Math.PI) / 180) + (phone() ? 0.42 : 0.32))) /
      (box.clientHeight - pad.top - pad.bottom);
  return {
    center: [lon + (mx * Math.cos(a) + my * Math.sin(a)) / k, lat + (-mx * Math.sin(a) + my * Math.cos(a)) / 110570],
    zoom: Math.min(
      15,
      Math.log2((78271.5 * Math.cos((lat * Math.PI) / 180)) / (Math.max(wide * (phone() ? 1.2 : 1.1), deep) * 1.04)),
    ),
    bearing,
  };
}

/* A finger is wide and a run is thin, so look a little around the tap and take the
   closest kind of thing: a line before a patch. */
function trailAt(e) {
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
  return hit?.properties;
}
function tapTrail(e) {
  const p = trailAt(e);
  if (p) $('trail-panel')?.classList.remove('up'); // on a phone the list would cover the card
  showHover(null); // the card says the same, so don't say it twice
  tellTrail(p);
}
/* With a mouse, pointing is enough: a small label follows it. A mouse can move many times
   per picture drawn, and looking up what is under it takes time, so look once per picture. */
let hoverSoon = null,
  chosen = null;
function hoverTrail(e) {
  const waiting = hoverSoon;
  hoverSoon = e;
  if (waiting) return;
  requestAnimationFrame(() => {
    const last = hoverSoon;
    hoverSoon = null;
    if (last && !map.isMoving() && map.getLayer('trail-run')) showHover(trailAt(last), last.point);
  });
}
function showHover(p, at) {
  if (!p) hoverSoon = null; // so a look that was still waiting can't bring the label back
  let tip = $('trail-hover');
  if (!p && !tip) return;
  map.getCanvas().style.cursor = p ? 'pointer' : '';
  if (!p) {
    tip.remove();
    return glow(chosen);
  }
  if (tip?.dataset.id !== String(p.id)) {
    tip?.remove();
    // Hidden from screen readers: they can't point, and the list has the same words.
    tip = el('div', { id: 'trail-hover', ariaHidden: 'true' }, el('b', {}, p.name), el('span', {}, trailKind(p)));
    tip.append(el('span', { className: 'say-' + p.state }, trailSays(p)));
    tip.dataset.id = p.id;
    $('stage').append(tip);
    glow(p, chosen);
  }
  // Beside the pointer, on whichever side has more room.
  const { clientWidth: w, clientHeight: h } = map.getContainer(),
    x = at.x > w / 2 ? 'calc(-100% - 14px)' : '14px',
    y = at.y > h / 2 ? 'calc(-100% - 10px)' : '14px';
  tip.style.transform = `translate(${at.x}px, ${at.y}px) translate(${x}, ${y})`;
}
const trailKind = p =>
    p.kind === 'lift'
      ? 'Lift'
      : LEVELS[p.level]
        ? `${LEVELS[p.level].sign} ${LEVELS[p.level].name}`
        : 'Run, difficulty not listed',
  trailSays = p => p.say + (p.more ? ', ' + p.more : '') + '.';
/* Light up these runs or lifts on the map. */
function glow(...them) {
  if (map?.getLayer('trail-chosen'))
    map.setFilter('trail-chosen', ['in', ['get', 'id'], ['literal', them.filter(Boolean).flatMap(samePiece)]]);
}
/* Every piece of the run or lift someone picked, because one run is often drawn in parts. */
const samePiece = p =>
  p.name === NO_NAME
    ? [p.id]
    : trailData.features.filter(f => f.properties.kind === p.kind && f.properties.name === p.name).map(f => f.id);
function tellTrail(p) {
  $('trail-card')?.remove();
  $('trail-hover')?.remove();
  chosen = p || null;
  glow(chosen);
  if (!p || !open) return;
  const s = open.status;
  $('stage').append(
    el(
      'div',
      { id: 'trail-card', role: 'status' },
      el(
        'div',
        {},
        el('b', {}, p.name),
        el('p', {}, trailKind(p)),
        el('p', { className: 'say-' + p.state }, trailSays(p)),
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
let trailTools = [];
function fullTrails(on) {
  if (on === trailsFull || !map) return;
  trailsFull = on;
  document.body.classList.toggle('trails-full', on);
  map.cooperativeGestures[on ? 'disable' : 'enable']();
  $('trail-bar')?.remove();
  $('trail-panel')?.remove();
  tellTrail(null);
  if (on) {
    history.pushState(null, '', location.href);
    trailTools = [
      new mapLibrary.NavigationControl({ visualizePitch: true }),
      // Only asks when tapped. The spot is drawn on this phone and never sent or saved.
      new mapLibrary.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true }),
    ];
    for (const t of trailTools) map.addControl(t, 'top-right');
    const close = el('button', { textContent: 'Close', onclick: () => history.back() }),
      sign = (s, name, c) => el('span', {}, el('i', { className: 'sign-' + c }, s), ' ' + name);
    $('stage').prepend(
      el(
        'div',
        { id: 'trail-bar' },
        el('div', {}, el('h2', {}, open.name), close),
        el(
          'p',
          {},
          ...LEVELS.map((l, i) => sign(l.sign, l.name, i)),
          sign('━', 'Lift', 'lift'),
          ...(open.status ? [sign('- -', 'Closed', 'shut')] : []),
        ),
      ),
    );
    trailPanel();
    close.focus({ preventScroll: true });
    // Names and signs are the slowest part, so they load the first time someone opens this.
    if (!map.getLayer('trail-names')) {
      addSigns();
      for (const l of nameLayers()) map.addLayer(l);
    }
    camera(false);
    // Save this map once it is drawn, so saving never slows down what is on screen.
    const m = open;
    map.once('idle', () => checkSaved().then(() => saveMaps([m])));
  } else {
    for (const t of trailTools) map.removeControl(t);
    camera(false);
    $('trail-open')?.focus({ preventScroll: true });
  }
}

/* ---------- Find a run or lift ----------
   Beside the map on a computer. On a phone it is a drawer at the bottom. */
let onlyOpen = true;
/* The day at a glance: lifts, runs, and the resort's own snow. Only what the resort reported,
   so a mountain without a report shows fewer boxes, never a guess. */
function panelFacts(m) {
  const s = m.status,
    snow = m.recent && m.recent.from !== 'estimate' ? m.report : null,
    fact = (big, small, words) =>
      el('div', {}, el('dt', {}, words), el('dd', {}, big, small ? el('small', {}, small) : ''));
  const facts = [
    s?.lifts &&
      fact(
        s.lifts.open,
        '/' + s.lifts.total,
        s.lift_list.some(x => x[2] === 'scheduled') ? 'lifts set to run' : 'lifts open',
      ),
    s && fact(s.runs.open, '/' + s.runs.total, 'runs open'),
    snow && fact(+snow.h24.toFixed(1) + '"', '', 'new in 24 hours'),
    snow?.depth != null && fact(Math.round(snow.depth) + '"', '', 'base depth'),
  ].filter(Boolean);
  const source = statusLines(m).at(-1); // who said so, and when
  return [
    ...(facts.length ? [el('dl', { className: 'facts' }, ...facts)] : []),
    ...(s && !s.lifts ? [el('small', {}, 'This resort only reports its lifts while they run.')] : []),
    source,
  ];
}
function trailPanel() {
  const typed = $('trail-find')?.value || '',
    up = $('trail-panel')?.classList.contains('up');
  $('trail-panel')?.remove();
  if (!trailData?.features.length || !open) return;
  const known = !!open.status, // without a report there is nothing to filter by
    list = el('div', { id: 'trail-list' }),
    find = el('input', {
      id: 'trail-find',
      type: 'search',
      placeholder: 'Find a run or lift',
      ariaLabel: 'Find a run or lift',
      value: typed,
      oninput: () => fill(),
      onfocus: () => panel.classList.add('up'),
    }),
    switches = [true, false].map(v =>
      el('button', {
        textContent: v ? 'Open' : 'All',
        onclick: () => {
          onlyOpen = v;
          fill();
        },
      }),
    ),
    panel = el(
      'section',
      { id: 'trail-panel', ariaLabel: 'Runs and lifts', className: up ? 'up' : '' },
      el('button', {
        className: 'pull',
        textContent: 'Runs and lifts',
        onclick: () => panel.classList.toggle('up'),
      }),
      ...panelFacts(open),
      ...(known ? [el('small', {}, 'Pale runs on the map have no report.')] : []),
      el('div', { className: 'finder' }, find, ...(known ? [el('div', { className: 'two' }, ...switches)] : [])),
      list,
      ...(canSave() ? [el('p', { id: 'keep' })] : []),
    );
  const all = trailNames();
  function fill() {
    switches.forEach((b, i) => b.setAttribute('aria-pressed', (i === 0) === onlyOpen));
    const words = find.value.trim().toLowerCase(),
      // Searching looks at everything, so a closed run is found and said to be closed.
      show = all.filter(x =>
        words ? x.name.toLowerCase().includes(words) : !known || !onlyOpen || x.state === 'open' || x.state === 'part',
      );
    const groups = [
      ['Lifts', x => x.kind === 'lift'],
      ...LEVELS.map((l, i) => [`${l.sign} ${l.name}`, x => x.kind === 'run' && x.level === i]),
    ];
    groups.push(['Other runs and parks', x => x.kind === 'run' && !LEVELS[x.level]]);
    list.replaceChildren(
      ...groups.flatMap(([title, mine]) => {
        const rows = show.filter(mine);
        return rows.length
          ? [el('h3', {}, `${title}, ${rows.length}`), el('ul', {}, ...rows.map(x => el('li', {}, row(x))))]
          : [];
      }),
    );
    list.append(el('small', {}, 'Runs and lifts © OpenStreetMap. Forest © ESA WorldCover 2021.'));
    if (!show.length)
      list.prepend(
        el(
          'p',
          { className: 'soft' },
          words ? 'No run or lift by that name here.' : 'Nothing is listed as open right now.',
        ),
      );
  }
  const row = x => {
    const right = [
      x.state === 'closed' ? 'Closed' : x.state === 'part' ? 'Partly open' : '',
      x.more && x.more !== 'not groomed' ? cap(x.more) : '',
      x.ids.length ? '' : 'not on the map',
    ]
      .filter(Boolean)
      .join(', ');
    const b = el('button', { onclick: () => goToTrail(x) }, el('span', {}, x.name), ' ', el('small', {}, right));
    b.disabled = !x.ids.length;
    return b;
  };
  fill();
  $('stage').append(panel);
  tellSaving();
}
/* Each name once, from the map and from the resort's report. */
function trailNames() {
  const names = new Map();
  for (const { id, properties: p } of trailData.features) {
    if (p.name === NO_NAME) continue;
    const key = p.kind + p.name;
    if (names.has(key)) names.get(key).ids.push(id);
    else names.set(key, { ...p, ids: [id] });
  }
  // Things the resort lists that OpenStreetMap doesn't draw. Still worth knowing they are open.
  for (const [kind, rows, read] of [
    ['lift', open.status?.lift_list, liftKey],
    ['run', open.status?.run_list, nameKey],
  ]) {
    const drawn = new Set([...names.values()].filter(x => x.kind === kind).map(x => read(x.name).key));
    for (const r of rows || [])
      if (!drawn.has(read(r[0]).key)) {
        const s = statusOf(r[0], [r], kind === 'lift');
        names.set(kind + r[0], { kind, name: r[0], ids: [], ...s, level: s.level ?? -1 });
      }
  }
  return [...names.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}
function goToTrail(x) {
  $('trail-panel').classList.remove('up');
  const spots = trailData.features
      .filter(f => x.ids.includes(f.id))
      .flatMap(f => f.geometry.coordinates.flat(f.geometry.type === 'Polygon' ? 1 : 0)),
    of = (i, f) => f(...spots.map(p => p[i]));
  tellTrail({ ...x, id: x.ids[0] });
  map.fitBounds(
    [
      [of(0, Math.min), of(1, Math.min)],
      [of(0, Math.max), of(1, Math.max)],
    ],
    // The camera already leaves room for the bar and the list. This is a little extra.
    { padding: 50, maxZoom: 14.6, pitch: 45, bearing: map.getBearing(), duration: calm() ? 0 : 1200 },
  );
}
addEventListener('keydown', e => {
  if (e.key === 'Escape' && trailsFull) history.back();
});
