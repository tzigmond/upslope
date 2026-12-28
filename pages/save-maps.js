/* Saving trail maps for use without signal.
   Opening a trail map saves that one. A button saves all of them, for the night before a trip.
   sw.js finds the saved pieces when there is no answer from the internet.

   A map is made of square pictures, called tiles. Each zoom level cuts the world into four
   times as many. We save sharp ones for the ski area only and blurrier ones for the land
   around it. When a sharp one is missing, the map stretches a blurrier one, so nothing is blank. */
const TRAIL_BOX = 'upslope-trails-1', // sw.js uses the same name, and never clears it to make room
  SHARPEST = 12; // the ground heights stop here too

// Which tile a place is in, at one zoom level. The usual web map formula.
function tileAt(lon, lat, z) {
  const n = 2 ** z,
    r = (lat * Math.PI) / 180;
  return [Math.floor(((lon + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)];
}
/* Every tile one trail map needs, as "z/x/y". */
function tilesFor(trails) {
  const pts = [...trails.lifts.flatMap(l => l[1]), ...trails.runs.flatMap(r => r[2])],
    ends = i => [Math.min(...pts.map(p => p[i])), Math.max(...pts.map(p => p[i]))],
    [w, e] = ends(0),
    [s, n] = ends(1),
    out = [];
  for (let z = 5; z <= SHARPEST; z++) {
    const room = z === 12 ? 0.01 : z === 11 ? 0.05 : z === 10 ? 0.12 : 0.25, // degrees around the runs
      [x0, y0] = tileAt(w - room, n + room, z),
      [x1, y1] = tileAt(e + room, s - room, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${z}/${x}/${y}`);
  }
  return out;
}
const here = path => new URL(path, document.baseURI).href;
const trailFile = m => here(`data/trails/${slugOf(m)}.json`);
/* The pieces that every map shares: the map library, its lettering, and the list of tiles. */
function sharedPieces() {
  const { library, libraryCss, fonts, streets } = MAP_CONFIG;
  return [
    library,
    library.replace('.mjs', '-worker.mjs'),
    libraryCss,
    streets,
    here('data/forest/index.json'),
    ...['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic'].map(f =>
      fonts.replace('{fontstack}', encodeURIComponent(f)).replace('{range}', '0-255'),
    ),
  ];
}
/* Everything to save for some mountains, each address once, because neighbors share tiles. */
async function piecesFor(mountains) {
  const list = new Set(sharedPieces()),
    roads = (await (await fetch(MAP_CONFIG.streets)).json()).tiles[0];
  await Promise.all(
    mountains.map(async m => {
      const trails = await (await fetch(trailFile(m))).json();
      for (const f of [trailFile(m), here(`data/forest/${slugOf(m)}.webp`), here(pathOf(m))]) list.add(f);
      for (const t of tilesFor(trails)) {
        const [z, x, y] = t.split('/');
        for (const url of [MAP_CONFIG.terrain.tiles[0], roads])
          list.add(url.replace('{z}', z).replace('{x}', x).replace('{y}', y));
      }
    }),
  );
  return [...list];
}

/* What the panel says. "saved" lists the mountains whose every piece is on this device. */
const saving = { busy: false, done: 0, total: 0, saved: new Set(), failed: false };
const savedMark = m => here('saved-map/' + slugOf(m));
const canSave = () => 'caches' in globalThis && 'serviceWorker' in navigator;

async function checkSaved() {
  try {
    const box = await caches.open(TRAIL_BOX);
    for (const m of M) if (await box.match(savedMark(m))) saving.saved.add(keyOf(m));
  } catch {} // private windows can refuse
  tellSaving();
}
async function saveMaps(mountains) {
  const want = mountains.filter(m => !saving.saved.has(keyOf(m)));
  if (!canSave() || saving.busy || !want.length) return;
  Object.assign(saving, { busy: true, done: 0, total: 0, failed: false });
  tellSaving();
  try {
    // Ask for the lift report again, so sw.js has a copy even on someone's first visit.
    fetch(DATA_URL + 'status.json').catch(() => {});
    const box = await caches.open(TRAIL_BOX),
      list = await piecesFor(want);
    saving.total = list.length;
    const save = async url => {
      if (!(await box.match(url))) {
        // "force-cache" takes the browser's own copy if there is one. It also tells sw.js to
        // stay out of it, or every piece would be saved twice.
        const r = (await caches.match(url)) || (await fetch(url, { cache: 'force-cache' }));
        if (!r.ok) throw new Error(`${r.status} ${url}`);
        await box.put(url, r);
      }
      saving.done++;
      tellSaving();
    };
    // Four at a time, to be gentle with the free map services.
    const line = list.values();
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (const url of line) await save(url);
      }),
    );
    // Marked only now, so "saved" is never said about half a map.
    for (const m of want) {
      await box.put(savedMark(m), new Response('yes'));
      saving.saved.add(keyOf(m));
    }
  } catch (e) {
    console.info('Saving maps:', e);
    saving.failed = true;
  }
  saving.busy = false;
  tellSaving();
}
async function saveAll() {
  // Asks the browser not to clear these when space runs low. It may say no, which is fine.
  navigator.storage?.persist?.().catch(() => {});
  await saveMaps(M);
}

const ALL_SIZE = 'about 30 MB'; // measured, see tools/map_size.mjs
/* The line in the trail map's panel. Kept up to date while saving. */
function tellSaving() {
  const box = $('keep');
  if (!box) return;
  const mine = open && saving.saved.has(keyOf(open)),
    all = M.every(m => saving.saved.has(keyOf(m))),
    many = saving.total > 100,
    part = saving.total ? Math.floor((100 * saving.done) / saving.total) : 0;
  const words = saving.busy
    ? many
      ? `Saving all ${M.length} maps: ${part}%`
      : 'Saving this map for use without signal…'
    : all
      ? `✓ All ${M.length} trail maps are saved on this device.`
      : mine
        ? '✓ This map is saved on this device. It opens without signal.'
        : saving.failed
          ? 'The map could not be saved. Check your signal.'
          : '';
  const button =
    !all && !saving.busy
      ? el('button', { className: 'link', onclick: saveAll }, `Save all ${M.length} (${ALL_SIZE})`)
      : '';
  // Same words, same line: don't redraw a hundred times a second, or repeat it to a screen reader.
  if (box.dataset.says === words + !!button) return;
  box.dataset.says = words + !!button;
  box.replaceChildren(words, ' ', button);
}
