/* Writes a real page for every address on the site. Run it after changing index.html,
   tools/how.html, pages/text.js or mountains.json:   npm run build
   Search engines and link previews mostly read the page as it is sent, before our code
   runs. So each page is sent with its own title, description, heading and facts.
   index.html is the pattern for all of them. Only the parts between the "build" marks
   change. Nothing here needs the internet, and the site itself still needs no build. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import vm from 'node:vm';

const read = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const box = vm.createContext({ localStorage: {}, setTimeout, clearTimeout, URL });
vm.runInContext(read('weather.js') + read('pages/text.js'), box);
box.list = JSON.parse(read('mountains.json'));
const all = vm.runInContext('M = list.map(toMountain)', box);
const { slugOf, pathOf, metaOf, aboutHtml, homeAbout, camsHtml, PATHS, safe, feet, STATES } = vm.runInContext(
  '({ slugOf, pathOf, metaOf, aboutHtml, homeAbout, camsHtml, PATHS, safe, feet, STATES })',
  box,
);

const pattern = read('index.html');
const setting = name => pattern.match(new RegExp(`(?:name|property)="${name}" content="([^"]*)"`))[1];
const SHORT = setting('application-name'),
  FULL = setting('og:site_name'),
  SITE = setting('site-address');
const aToZ = [...all].sort((a, b) => a.name.localeCompare(b.name));

/* Facts for search engines, in the format they ask for. Only things that are true and
   visible on the page: no ratings, no reviews. */
function facts(view, m, address, meta) {
  const site = { '@type': 'WebSite', '@id': SITE + '#site', name: FULL, alternateName: SHORT, url: SITE };
  const page = {
    '@type': 'WebPage',
    '@id': address,
    url: address,
    name: meta.title,
    description: meta.description,
    inLanguage: 'en-US',
    isPartOf: { '@id': site['@id'] },
  };
  if (view === 'home') return [site, page];
  const step = (position, name, item) => ({ '@type': 'ListItem', position, name, item });
  const trail = [step(1, 'Home', SITE)];
  if (m) {
    trail.push(step(2, 'Mountains', SITE + PATHS.mountains), step(3, m.name, address));
    page.about = {
      '@type': 'SkiResort',
      name: m.name,
      address: { '@type': 'PostalAddress', addressRegion: m.st, addressCountry: 'US' },
      geo: { '@type': 'GeoCoordinates', latitude: m.lat, longitude: m.lon },
    };
  } else
    trail.push(step(2, { map: 'Map', mountains: 'Mountains', webcams: 'Webcams', how: 'How it works' }[view], address));
  page.breadcrumb = { '@type': 'BreadcrumbList', itemListElement: trail };
  return [site, page];
}

function build(view, m) {
  const path = m ? pathOf(m) : PATHS[view],
    address = SITE + path,
    meta = metaOf(view, m, all, FULL),
    up = '../'.repeat(path.split('/').length - 1) || './',
    image = `img/preview/${m ? slugOf(m) : 'home'}.jpg`;
  const link = x => `<li><a href="${pathOf(x)}">${safe(x.name)}</a>, ${feet(x.base)} to ${feet(x.top)}</li>`;
  const parts = {
    head: `<base href="${up}">
<title>${safe(meta.title)}</title>
<meta name="description" content="${safe(meta.description)}">
<link rel="canonical" href="${address}">
<meta property="og:title" content="${safe(meta.title)}">
<meta property="og:description" content="${safe(meta.description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${address}">
<meta property="og:image" content="${SITE + image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${m ? safe(m.name) : 'A snowy Colorado mountain'} at sunrise, drawn in 3D, with the words: What will tomorrow feel like up there?">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': facts(view, m, address, meta) })}</script>`,
    lead: {
      home: `<h1 class="hello">Tomorrow at ${all.length} Colorado ski mountains</h1><p class="soft">Getting the forecast…</p>`,
      map: `<h1 class="hello">Colorado ski weather map</h1><p class="soft">Getting the forecast…</p>`,
      mountains: '<h1>Mountains</h1><p>Pick one to see how it will feel, hour by hour.</p>',
      webcams: '<h1>Webcams</h1><p>See the mountain right now. Each link opens the resort’s own cameras.</p>',
      how: '',
      mountain:
        m &&
        `<a class="back" href="${PATHS.mountains}">All mountains</a><div class="name"><h1>${safe(m.name)}</h1></div><p class="soft">Getting the forecast…</p>`,
    }[view],
    list:
      view === 'home' || view === 'mountains' || view === 'map'
        ? `<ul class="plain">${aToZ.map(link).join('')}</ul>`
        : view === 'webcams'
          ? camsHtml(aToZ)
          : '',
    how: view === 'how' ? read('tools/how.html').trim() : '',
    about: view === 'home' ? homeAbout(all, SHORT) : m ? aboutHtml(m, all) : '',
  };
  let html = pattern.replace(/<body data-view="\w+">/, `<body data-view="${view}">`);
  for (const [name, text] of Object.entries(parts)) {
    const mark = new RegExp(`(<!-- build:${name} -->)[\\s\\S]*?(<!-- /build -->)`);
    if (!mark.test(html)) throw new Error('index.html has no build mark for ' + name);
    // A function, because a $ in the text would otherwise mean something special.
    html = html.replace(mark, (_, a, b) => a + '\n' + text + '\n' + b);
  }
  // The names are filled in here too, so they show before our code runs.
  html = html.replace(
    /<span data-name="(short|full)">[^<]*<\/span>/g,
    (_, k) => `<span data-name="${k}">${k === 'short' ? SHORT : FULL}</span>`,
  );
  return [path + 'index.html', html];
}

export const files = [
  ...['map', 'mountains', 'webcams', 'how'].map(v => build(v)),
  ...all.map(m => build('mountain', m)),
  build('home'),
  // Google finds this through Search Console. A robots.txt in this folder would be ignored.
  [
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...Object.values(PATHS), ...all.map(pathOf)].map(p => `  <url><loc>${SITE + p}</loc></url>`).join('\n')}
</urlset>
`,
  ],
  // Shown by GitHub for any address in this folder that does not exist.
  [
    '404.html',
    `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<base href="${new URL(SITE).pathname}">
<title>Page not found | ${FULL}</title>
<link rel="icon" href="img/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="style.css">
</head>
<body data-view="how">
<main id="how-page">
<h1>That page isn’t here</h1>
<p>Try one of these instead: <a href="./">tomorrow’s pick</a>, the <a href="${PATHS.map}">map</a>, or a mountain.</p>
<ul class="plain">${aToZ.map(x => `<li><a href="${pathOf(x)}">${safe(x.name)}</a></li>`).join('')}</ul>
</main>
</body>
</html>
`,
  ],
];

/* "npm run build" writes the files. The tests only import the list, to check that
   the saved pages match what this would write. */
if (process.argv[1]?.endsWith('build_pages.mjs')) {
  for (const [file, text] of files) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  console.log('Wrote', files.length, 'files');
}
