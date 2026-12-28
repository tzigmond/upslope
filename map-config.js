// Where people can say they are driving from. The same names as in tools/drive_times.py.
const CITIES = {
  Denver: [39.7392, -104.9903],
  Boulder: [40.015, -105.2705],
  'Fort Collins': [40.5853, -105.0844],
  'Colorado Springs': [38.8339, -104.8214],
  Silverthorne: [39.6296, -106.0713],
  'Glenwood Springs': [39.5505, -107.3248],
  'Grand Junction': [39.0639, -108.5506],
};

/* Numbers our scheduled GitHub Action works out: tomorrow's correction, lifts and runs,
   and the live score. They sit on the repo's "data" branch. When testing on this
   computer, the copies in the live/ folder are used instead. */
const DATA_URL = ['localhost', '127.0.0.1'].includes(location.hostname)
  ? 'live/'
  : 'https://raw.githubusercontent.com/tzigmond/upslope/data/';

/* Every outside address the map uses, in one place. To change provider, change it
   here. None of these need an account or a key. */
const MAP_CONFIG = {
  library: 'https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl.mjs',
  libraryCss: 'https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl.css',
  // Roads, lakes, lifts and towns, from OpenStreetMap.
  streets: 'https://tiles.openfreemap.org/planet',
  fonts: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  // Ground height, stored as the colors of an image. "terrarium" is the recipe
  // for turning a color back into meters.
  terrain: {
    type: 'raster-dem',
    tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
    tileSize: 512,
    maxzoom: 12,
    encoding: 'terrarium',
    attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
  },
  // The other free choice, slower in our tests:
  terrainBackup: {
    type: 'raster-dem',
    tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
    tileSize: 256,
    maxzoom: 14,
    encoding: 'terrarium',
    attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Terrain Tiles</a>',
  },
  // Shown under still pictures of the map, where the map's own credits are missing.
  credit: '© Mapterhorn, OpenFreeMap, © OpenMapTiles, © OpenStreetMap',
  exaggeration: 1.25, // mountains drawn 25% taller, so they read on a phone
  towns: ['Denver', 'Boulder', 'Vail', 'Grand Junction', 'Fort Collins', 'Glenwood Springs'],
};
