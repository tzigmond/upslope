/* ---------------------------------------------------------------------------
   The map. One map is made once and moved between the two pages, because
   each new one would cost a phone more memory and a fresh download.
   app.js loads this last. If anything here fails, the list is not affected.
   ------------------------------------------------------------------------- */
const phone = () => innerWidth < 800;
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SHORT = {
  'Arapahoe Basin': 'A-Basin',
  'Copper Mountain': 'Copper',
  'Aspen Mountain': 'Aspen Mtn',
  'Aspen Highlands': 'Highlands',
  'Monarch Mountain': 'Monarch',
  'Sunlight Mountain': 'Sunlight',
  'Echo Mountain': 'Echo',
  'Granby Ranch': 'Granby',
  'Ski Cooper': 'Cooper',
  'Crested Butte': 'Crested B.',
  Breckenridge: 'Breck',
  'Beaver Creek': 'Beaver Cr.',
};
let map = null,
  mapLibrary = null;
// The mountain the 3D view is about: the open one, or the headline pick on Home.
const subject = () => open || (view === 'home' ? pick : null);

/* Ground color by height in meters. On the state map, snow color starts near the
   tree line, 3,500 m. Lower mountains such as Steamboat would then look bare, so
   their own 3D view slides the colors down until the summit is snowy. */
const tint = top => {
  const down = Math.max(0, 3700 - top);
  return [
    'interpolate',
    ['linear'],
    ['elevation'],
    ...[
      [1500, '#151a3e'],
      [2300, '#1f2658'],
      [2800, '#2f3878'],
      [3200, '#525a9e'],
      [3500, '#a89cc6'],
      [3800, '#f0c9c6'],
      [4200, '#fff0ea'],
    ].flatMap(([h, c]) => [h - down, c]),
  ];
};

/* The look: indigo valleys and snowy peaks, lit from the east just before sunrise. */
function mapStyle() {
  const line = (id, layer, filter, paint, more = {}) => ({
    id,
    type: 'line',
    source: 'osm',
    'source-layer': layer,
    filter,
    paint,
    ...more,
  });
  return {
    version: 8,
    glyphs: MAP_CONFIG.fonts,
    // The height data is listed twice on purpose: MapLibre draws sharper shading
    // when the 3D shape and the shading do not share a source.
    sources: { osm: { type: 'vector', url: MAP_CONFIG.streets }, dem: MAP_CONFIG.terrain, shade: MAP_CONFIG.terrain },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#131838' } },
      { id: 'tint', type: 'color-relief', source: 'shade', paint: { 'color-relief-color': tint(3700) } },
      {
        id: 'shading',
        type: 'hillshade',
        source: 'shade',
        paint: {
          'hillshade-illumination-direction': 105,
          'hillshade-illumination-anchor': 'map',
          'hillshade-exaggeration': 0.55,
          'hillshade-shadow-color': '#0c1030',
          'hillshade-highlight-color': '#ffc4b0',
          'hillshade-accent-color': '#1a1f4a',
        },
      },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#0f1330' } },
      line('roads', 'transportation', ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]], {
        'line-color': '#aeb4e6',
        'line-opacity': 0.45,
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 13, 3],
      }),
      line(
        'lifts',
        'transportation',
        ['==', ['get', 'class'], 'aerialway'],
        { 'line-color': '#131838', 'line-width': 1.6, 'line-opacity': 0.8 },
        { minzoom: 10 },
      ),
      line('states', 'boundary', ['==', ['get', 'admin_level'], 4], {
        'line-color': '#8f97d4',
        'line-dasharray': [3, 2],
        'line-opacity': 0.6,
      }),
      {
        id: 'towns',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'place',
        maxzoom: 10,
        filter: ['in', ['get', 'name:en'], ['literal', MAP_CONFIG.towns]],
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 13 },
        paint: { 'text-color': '#c9cef0', 'text-halo-color': '#131838', 'text-halo-width': 1.5 },
      },
    ],
  };
}

/* Browsers stop drawing in background tabs, so a map there would never finish. */
const seen = () =>
  new Promise(ok => {
    if (!document.hidden) return ok();
    const f = () => {
      if (!document.hidden) {
        document.removeEventListener('visibilitychange', f);
        ok();
      }
    };
    document.addEventListener('visibilitychange', f);
  });

async function startMap() {
  await seen();
  document.head.append(
    Object.assign(document.createElement('link'), { rel: 'stylesheet', href: MAP_CONFIG.libraryCss }),
  );
  const lib = (mapLibrary = await import(MAP_CONFIG.library));
  const made = new lib.Map({
    container: 'map-box',
    style: mapStyle(),
    attributionControl: false,
    maxPitch: 75,
    // Phone screens are so sharp that smoothing edges adds work and little else.
    canvasContextAttributes: { antialias: !phone() },
    pixelRatio: Math.min(devicePixelRatio, phone() ? 2 : 3),
    center: [-106.2, 39.6],
    zoom: 7,
    // One finger scrolls the page, two move the map. Otherwise the map would trap
    // anyone trying to scroll past it.
    cooperativeGestures: true,
  });
  made.addControl(new lib.AttributionControl({ compact: false }), 'bottom-right');
  await new Promise((ok, no) => {
    // Give up after 20 seconds of actually being looked at.
    let left = 20;
    const slow = setInterval(() => {
      if (!document.hidden && --left <= 0) {
        clearInterval(slow);
        no(new Error('map took too long'));
      }
    }, 1000);
    made.once('load', () => {
      clearInterval(slow);
      ok();
    });
  }).catch(e => {
    made.remove();
    throw e;
  });
  made.setSky({
    'sky-color': '#232a63',
    'horizon-color': '#f4a99a',
    'fog-color': '#3a3a78',
    'sky-horizon-blend': 0.75,
    'horizon-fog-blend': 0.6,
    'fog-ground-blend': 0.75,
  });
  map = made;
  map.on('render', pins);
  // A click, a tap or a resize can stop a flight halfway, which used to leave the
  // Copper page looking at another mountain. If a flight ends early, finish it.
  map.on('moveend', () => {
    if (view === 'map') drawPins(); // zooming can split or join groups
    if (!flying) return;
    const to = flying;
    land();
    if (
      Math.abs(map.getZoom() - to.zoom) > 0.02 ||
      toKm([to.center[1], to.center[0]], [map.getCenter().lat, map.getCenter().lng]).far > 0.2
    )
      map.jumpTo(to);
  });
  $('stage').classList.add('ready');
  camera(false);
  showTrails();
}

const toKm = (a, b) => {
  const x = (b[1] - a[1]) * 111.32 * Math.cos((a[0] * Math.PI) / 180),
    y = (b[0] - a[0]) * 110.57;
  return { x, y, far: Math.hypot(x, y) };
};

let flownTo = null,
  flying = null;
/* While the camera flies, the map ignores fingers and the mouse. Scrolling the page still works. */
const land = () => {
  flying = null;
  $('map-box').style.pointerEvents = '';
};
/* Points the camera at all the mountains, or flies to the open one. */
function camera(move) {
  if (!map || !$('map-box').offsetHeight) return; // not on screen, such as on a phone's home page
  const m = subject();
  flownTo = m;
  land();
  $('map-all')?.remove();
  map.resize();
  map.setPaintProperty('tint', 'color-relief-color', tint(m ? m.top * 0.3048 : 3700));
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); // the last page's padding would add up
  if (m) {
    map.setTerrain({ source: 'dem', exaggeration: MAP_CONFIG.exaggeration });
    let look = { center: [m.lon, m.lat], zoom: 12, bearing: 0 };
    if (m.village && m.summit) {
      // Stand behind the village and look up at the summit. The farther apart
      // they are, the farther back the camera goes.
      const { x, y, far } = toKm(m.village, m.summit);
      look = {
        center: [(m.village[1] + m.summit[1]) / 2, (m.village[0] + m.summit[0]) / 2],
        bearing: (Math.atan2(x, y) * 180) / Math.PI,
        zoom: Math.max(11.4, Math.min(13.4, 12.85 - Math.log2(far / 3.8))) - (phone() ? 0.55 : 0),
      };
    }
    // Home's picture is shorter, so step back a little to keep the village in it.
    if (view === 'home') look.zoom -= 0.3;
    const pad = phone()
      ? { top: 120, bottom: 84, left: 12, right: 12 }
      : { top: 110, bottom: 40, left: 40, right: 390 };
    if (trailsFull) look = trailCamera(look.bearing, 50, pad);
    trailLight(trailsFull);
    const to = {
      ...look,
      pitch: trailsFull ? 50 : 66,
      // The full screen trail map has nothing beside it, so it sits in the middle.
      padding: trailsFull
        ? pad
        : phone()
          ? { top: 60, bottom: 0, left: 0, right: 0 }
          : {
              top: 120,
              bottom: view === 'home' ? 40 : 0,
              left: view === 'home' ? innerWidth * 0.42 : Math.min(320, innerWidth * 0.22),
              right: 0,
            },
    };
    if (move && !calm()) {
      map.flyTo({ ...to, duration: 3200 });
      flying = to;
      $('map-box').style.pointerEvents = 'none'; // set after flyTo, which first ends the last flight
    } else map.jumpTo(to);
  } else {
    trailLight(false);
    map.setTerrain(null); // flat again, which is lighter work for a phone
    map.fitBounds(boundsOf(M), {
      bearing: 0,
      pitch: 0,
      maxZoom: 9,
      padding: phone()
        ? { top: 70, bottom: 46, left: 116, right: 60 }
        : { top: 110, bottom: 120, left: 150, right: 170 },
      duration: move && !calm() ? 1600 : 0,
    });
  }
}

/* ---------- Crowded pins ----------
   Eight mountains sit within 30 miles of Copper, so on the state map their pins would hide
   each other. Mountains closer than this many pixels share one pin until someone zooms in. */
const CROWDED = 48;
const middleOf = group => ['lon', 'lat'].map(k => group.reduce((sum, m) => sum + m[k], 0) / group.length);
function crowds(list) {
  const groups = list.map(m => [m]);
  for (;;) {
    const at = groups.map(g => map.project(middleOf(g)));
    let close = CROWDED,
      pair = null;
    at.forEach((a, i) =>
      at.slice(0, i).forEach((b, j) => {
        const far = Math.hypot(a.x - b.x, a.y - b.y);
        if (far < close) [close, pair] = [far, [i, j]];
      }),
    );
    if (!pair) return groups;
    groups[pair[1]].push(...groups.splice(pair[0], 1)[0]); // i is always after j
  }
}
const boundsOf = list => {
  const lon = list.map(m => m.lon),
    lat = list.map(m => m.lat);
  return [
    [Math.min(...lon), Math.min(...lat)],
    [Math.max(...lon), Math.max(...lat)],
  ];
};
function zoomTo(group) {
  map.fitBounds(boundsOf(group), { padding: phone() ? 80 : 150, maxZoom: 11, duration: calm() ? 0 : 900 });
  if (!$('map-all'))
    $('stage').append(el('button', { id: 'map-all', textContent: 'Show all', onclick: () => camera(true) }));
}

/* ---------- Labels ----------
   Home: one pin per mountain with the summit number. Mountain page: two flags,
   standing on the village and the summit. */
function drawPins() {
  const box = $('pins'),
    m = subject(),
    ready = m => skiDay(m, day);
  box.replaceChildren(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  box.at = [];
  const tag = (f, write = deg) => {
    const b = el('b', {}, write(f));
    b.style.background = heat(f);
    return b;
  };
  if (m) {
    const d = ready(m);
    if (d && m.village && m.summit)
      for (const [name, spot, f, ft] of [
        ['Summit', m.summit, d.am.top.f, m.top],
        ['Village', m.village, d.am.base.f, m.base],
      ]) {
        box.append(
          el(
            'div',
            { className: 'flag' },
            tag(f, degU),
            el('span', {}, name, el('small', {}, ft.toLocaleString() + ' ft')),
          ),
        );
        box.at.push([spot[1], spot[0]]);
      }
  } else if (map)
    for (const group of crowds(M.filter(m => onPass(m) && ready(m)))) {
      if (group.length > 1) {
        const f = group.map(m => ready(m).am.top.f),
          range = `${deg(Math.min(...f))} to ${deg(Math.max(...f))}`,
          g = el('button', { className: 'pin group', onclick: () => zoomTo(group) }, el('b', {}, range));
        g.append(el('span', {}, `${group.length} mountains`));
        g.setAttribute('aria-label', `${group.length} mountains, summits feel like ${range}. Zoom in to see each one`);
        box.append(g);
        box.at.push(middleOf(group));
        continue;
      }
      const m = group[0],
        d = ready(m);
      const b = el(
        'a',
        { className: 'pin', href: pathOf(m) },
        tag(d.am.top.f),
        el('span', {}, SHORT[m.name] || m.name),
      );
      b.setAttribute('aria-label', `${m.name}, summit feels like ${degU(d.am.top.f)} from 9am to noon`);
      box.append(b);
      box.at.push([m.lon, m.lat]);
    }
  pins();
  showTrails();
  // On Home a new day can bring a new pick, and the camera follows it.
  if (map && view === 'home' && m !== flownTo) camera(true);
}

/* Runs on every frame while the map moves, so the labels stay on their spots. */
function pins() {
  const box = $('pins');
  if (!map || !box.at) return;
  const W = box.clientWidth,
    H = box.clientHeight,
    tags = [...box.children].slice(1);
  let P = tags.map((e, i) => {
    const p = map.project(box.at[i]);
    return {
      e,
      spot: [box.at[i][1], box.at[i][0]],
      ax: p.x,
      ay: p.y,
      x: p.x,
      y: p.y - 78,
      w: e.offsetWidth + 6,
      h: e.offsetHeight + 5,
    };
  });
  if (subject()) {
    // Seen from far away the two flags can cover each other. Lift the summit's.
    if (P.length === 2 && Math.abs(P[0].x - P[1].x) < P[0].w && P[1].y - P[0].y < P[0].h) P[0].y = P[1].y - P[0].h - 4;
  } else {
    // Zoomed in, mountains outside the picture would pile up along its edges.
    P = P.filter(p => {
      const on = p.ax >= 0 && p.ax <= W && p.ay >= 0 && p.ay <= H;
      p.e.style.visibility = on ? '' : 'hidden';
      return on;
    });
    // Each pin is pulled toward its spot and pushed off its neighbors,
    // over and over, until they settle.
    for (let k = 0; k < 120; k++) {
      for (const p of P) {
        p.x += (p.ax - p.x) * 0.03;
        p.y += (p.ay - p.h / 2 - 12 - p.y) * 0.03;
      }
      for (let i = 0; i < P.length; i++)
        for (let j = i + 1; j < P.length; j++) {
          const a = P[i],
            b = P[j];
          const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x),
            oy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
          if (ox <= 0 || oy <= 0) continue;
          const up = oy <= ox,
            push = (up ? (a.y <= b.y ? -oy : oy) : a.x <= b.x ? -ox : ox) / 2;
          a[up ? 'y' : 'x'] += push;
          b[up ? 'y' : 'x'] -= push;
        }
      for (const p of P) {
        p.x = Math.max(p.w / 2 + 6, Math.min(W - p.w / 2 - 6, p.x));
        p.y = Math.max(p.h / 2 + 6, Math.min(H - p.h / 2 - 24, p.y));
      }
    }
  }
  for (const p of P) p.e.style.transform = `translate(${p.x - (p.w - 6) / 2}px,${p.y - (p.h - 5) / 2}px)`;
  box.firstChild.innerHTML = P.map(
    p =>
      `<line x1="${p.x}" y1="${p.y}" x2="${p.ax}" y2="${p.ay}"/><circle cx="${p.ax}" cy="${p.ay}" r="${subject() ? 5 : 3.5}"/>`,
  ).join('');
}
