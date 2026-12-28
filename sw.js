/* Lets the site open with no signal, which is most of a chairlift ride.
   Runs in the background, between the page and the internet. Three rules:
   - Our own files, and our data: the internet first, so nobody gets stuck on an old version.
     The saved copy is used only when there is no answer within a few seconds.
   - Map pictures and the map library: the saved copy first. They never change.
   - Forecasts are not handled here. weather.js saves those itself, with their time. */
const PAGES = 'upslope-pages-1',
  MAPS = 'upslope-maps-1',
  TRAILS = 'upslope-trails-1', // trail maps someone saved, by pages/save-maps.js. Never cleared here
  MOST = 900, // map pictures to keep, roughly 40 MB. The oldest go first
  PATIENCE = 5000;
const MAP_HOSTS = ['tiles.mapterhorn.com', 'tiles.openfreemap.org', 'unpkg.com'];
// Enough to open the site and every mountain on it. Trail maps are saved when someone opens one.
const START = [
  './',
  'map/',
  'mountains/',
  'style.css',
  'weather.js',
  'map-config.js',
  'map.js',
  'app.js',
  ...[
    'text',
    'shared',
    'home',
    'mountains',
    'webcams',
    'map-list',
    'pack',
    'mountain',
    'how',
    'trails',
    'save-maps',
  ].map(f => `pages/${f}.js`),
  'mountains.json',
];

addEventListener('install', e => {
  // One missing file must not stop the rest.
  e.waitUntil(caches.open(PAGES).then(box => Promise.allSettled(START.map(f => box.add(f)))));
  skipWaiting();
});
addEventListener('activate', e => {
  const ours = [PAGES, MAPS, TRAILS, 'upslope-forecast'];
  e.waitUntil(
    caches
      .keys()
      .then(all =>
        Promise.all(all.filter(k => k.startsWith('upslope-') && !ours.includes(k)).map(k => caches.delete(k))),
      )
      .then(() => clients.claim()),
  );
});

async function freshFirst(request) {
  const box = await caches.open(PAGES),
    saved = async () =>
      (await box.match(request, { ignoreSearch: true })) ||
      (await (await caches.open(TRAILS)).match(request, { ignoreSearch: true }));
  const get = fetch(request).then(r => {
    if (r.ok) box.put(request, r.clone());
    return r;
  });
  try {
    const slow = new Promise(r => setTimeout(r, PATIENCE)).then(saved);
    return (await Promise.race([get, slow])) || (await get);
  } catch (e) {
    const old = await saved();
    if (old) return old;
    // A mountain page nobody has opened yet. Home has every mountain, so go there.
    if (request.mode === 'navigate') return Response.redirect(registration.scope);
    throw e;
  }
}
let added = 0;
async function savedFirst(request) {
  const box = await caches.open(MAPS),
    kept = await caches.open(TRAILS),
    old = (await box.match(request)) || (await kept.match(request));
  if (old) return old;
  let r;
  try {
    r = await fetch(request);
  } catch (e) {
    // The road map's address has a date in it, which changes every week or so. A saved piece
    // with an older date still shows the same roads and lakes.
    const piece = request.url.match(/openfreemap\.org\/.*(\/\d+\/\d+\/\d+\.pbf)$/)?.[1],
      older = piece && (await kept.keys()).find(k => k.url.endsWith(piece));
    if (older) return kept.match(older);
    throw e;
  }
  if (r.ok) {
    box.put(request, r.clone());
    if (++added % 50 === 0) box.keys().then(all => all.slice(0, -MOST).forEach(k => box.delete(k)));
  }
  return r;
}
addEventListener('fetch', e => {
  const { request } = e,
    url = new URL(request.url);
  if (request.method !== 'GET' || request.headers.has('range')) return;
  if (request.cache === 'force-cache') return; // the page is saving this piece itself

  // This one names the newest map, so it does change.
  if (url.href === 'https://tiles.openfreemap.org/planet') e.respondWith(freshFirst(request));
  else if (MAP_HOSTS.includes(url.hostname)) e.respondWith(savedFirst(request));
  else if (url.origin === location.origin || url.pathname.startsWith('/tzigmond/upslope/data/'))
    e.respondWith(freshFirst(request));
});
