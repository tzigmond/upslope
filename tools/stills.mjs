/* Takes the still pictures of each mountain's 3D view, using our own map.
   Run after adding a mountain:  node tools/stills.mjs        only mountains with no picture yet
   To take one again:            node tools/stills.mjs part-of-its-name
   Makes img/<mountain>.webp (wide), img/<mountain>-tall.webp (phones), and
   img/spots.json, which says where the summit and village sit in the wide one,
   so the page can put today's numbers on top. Needs Chrome. */
import { browser, serve } from './chrome.mjs';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
mkdirSync('img', { recursive: true });
const only = (process.argv[2] || '').toLowerCase(),
  site = await serve(8124);
const all = JSON.parse(readFileSync('mountains.json', 'utf8'))
  .map(m => ({
    name: m.name,
    id: (m.name + ' ' + (m.st || m.state || 'CO')).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  }))
  .filter(m => (only ? m.name.toLowerCase().includes(only) : !existsSync(`img/${m.id}.webp`)));
const spots = existsSync('img/spots.json') ? JSON.parse(readFileSync('img/spots.json', 'utf8')) : {};
// Only the map: no words, no labels, no credits (the page writes the credits itself).
const BARE =
  'header,#dayrow,#lead,#panel,#pins,#still,#credit,.maplibregl-control-container{display:none!important}#app{display:block!important}#stage{position:fixed!important;inset:0;height:100vh!important}#stage::before,#stage::after{display:none!important}';
// The tall one leaves its top half empty, because the headline goes there.
const SHAPES = [
  { end: '', w: 1200, h: 675, scale: 1.25, top: 130 },
  { end: '-tall', w: 390, h: 640, scale: 2, top: 330 },
];
let failed = 0;
try {
  await Promise.all(
    SHAPES.map(async s => {
      const b = await browser(),
        p = await b.page(s.w, s.h, s.scale);
      // Scenery only. Without this the colored runs and the trail map button end up in the picture.
      await p.cmd('Network.enable');
      await p.cmd('Network.setBlockedURLs', { urls: ['*data/trails/*'] });
      for (const m of all) {
        await p.go(`${site.url}mountains/${m.id}/`);
        if ((await p.until("document.querySelector('#stage.ready')", 30000)) < 0) {
          failed++;
          console.log('no map for', m.id);
          continue;
        }
        const at =
          await p.eval(`(() => { document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(BARE)} })); camera(false); map.jumpTo({ padding: { top: ${s.top}, bottom: 0, left: 0, right: 0 } });
        const f = q => { const c = map.project([q[1], q[0]]); return [c.x / innerWidth * 100, c.y / innerHeight * 100].map(n => +n.toFixed(1)); }; return new Promise(ok => map.once('idle', () => ok({ summit: f(open.summit), village: f(open.village) }))); })()`);
        await p.shot(`img/${m.id}${s.end}.webp`, { format: 'webp', quality: 72 });
        if (!s.end) spots[m.id] = at;
        console.log(m.id + s.end, JSON.stringify(at));
      }
      await b.close();
    }),
  );
  writeFileSync('img/spots.json', JSON.stringify(spots, null, 1) + '\n');
} finally {
  site.stop();
}
process.exit(failed ? 1 : 0);
