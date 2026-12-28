/* How much saving every trail map takes, for the words on the button.
     node tools/map_size.mjs
   Adds up the real sizes, asking the map services for each piece once. */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url),
  read = f => readFileSync(new URL(f, root), 'utf8'),
  site = vm.createContext({ console, URL, Math, document: { baseURI: 'http://localhost/' }, fetch: local });
async function local(url, options) {
  const u = new URL(url);
  return u.hostname === 'localhost' ? new Response(readFileSync(new URL('.' + u.pathname, root))) : fetch(url, options);
}
const code = f => read(f).replaceAll(/^import .*$/gm, '');
vm.runInContext(
  `const location = { hostname: 'x' }; ${code('map-config.js')}
   const slugOf = m => (m.name + ' ' + m.state).toLowerCase().replace(/[^a-z0-9]+/g, '-'), pathOf = m => 'mountains/' + slugOf(m) + '/index.html';
   ${code('pages/save-maps.js')}`,
  site,
);
site.all = JSON.parse(read('mountains.json'));
const urls = await vm.runInContext('piecesFor(all)', site),
  line = urls.values(),
  sizes = {};
await Promise.all(
  Array.from({ length: 6 }, async () => {
    for (const u of line) {
      const r = await local(u),
        host = new URL(u).hostname;
      if (!r.ok) console.log(r.status, u);
      sizes[host] = (sizes[host] || 0) + (await r.arrayBuffer()).byteLength / 1e6;
    }
  }),
);
console.log(
  urls.length,
  'pieces, MB:',
  sizes,
  'total',
  Object.values(sizes)
    .reduce((a, b) => a + b, 0)
    .toFixed(1),
);
