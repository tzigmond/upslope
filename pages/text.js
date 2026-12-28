/* ---------------------------------------------------------------------------
   Page addresses, titles, descriptions, and the plain facts about each mountain.
   Used twice: in the browser, and by tools/build_pages.mjs, which writes a real
   page for each address so search engines and shared links have something to read.
   Nothing here touches the page or needs a forecast.
   ------------------------------------------------------------------------- */
const slugOf = m => (m.name + ' ' + m.st).toLowerCase().replace(/[^a-z0-9]+/g, '-');
// Every address, counted from the site's own folder. Home is the folder itself.
const PATHS = { home: '', map: 'map/', mountains: 'mountains/', webcams: 'webcams/', how: 'how-it-works/' };
const pathOf = m => PATHS.mountains + slugOf(m) + '/';
const STATES = { CO: 'Colorado' };
const PASS_NAMES = { ikon: 'Ikon', epic: 'Epic' };

const feet = n => n.toLocaleString('en-US') + ' ft';
const listed = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));
const safe = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/* The title and description of a page, for the browser tab, search results and shared links. */
function metaOf(view, m, all, name) {
  if (view === 'mountain')
    return {
      title: `${m.name} weather tomorrow: summit and village | ${name}`,
      description: `How cold ${m.name}, ${STATES[m.st] || m.st} will feel tomorrow at the summit (${feet(m.top)}), mid-mountain and village (${feet(m.base)}), hour by hour, with wind, snow and what to wear.`,
    };
  return {
    home: {
      title: `Colorado ski weather for tomorrow | ${name}`,
      description: `See what tomorrow will feel like at ${all.length} Colorado ski mountains, from village to summit, with snow, wind, what to wear and the best pick for the drive.`,
    },
    map: {
      title: `Colorado ski weather map | ${name}`,
      description: `A map of ${all.length} Colorado ski mountains showing how cold each summit will feel, today and up to 6 days ahead, ranked by snow, wind, warmth and drive.`,
    },
    mountains: {
      title: `${all.length} Colorado ski mountains and their weather | ${name}`,
      description: `Pick from ${all.length} Colorado ski mountains to see how tomorrow will feel at the summit, mid-mountain and village, with wind, snow and what to wear.`,
    },
    webcams: {
      title: `Colorado ski resort webcams | ${name}`,
      description: `Links to the official webcams at ${all.filter(m => m.cams).length} Colorado ski mountains, plus Colorado’s road cameras, so you can see the snow, the crowds and I-70 before you drive.`,
    },
    how: {
      title: `How our ski forecast works, and how accurate it is | ${name}`,
      description:
        'Where the numbers come from, how we rank mountains, how a machine learning model corrects tomorrow’s temperature, and an honest look at how well it does.',
    },
  }[view];
}

/* One line per mountain. The link goes to the resort's own camera page, in a new tab. */
const camsHtml = all => {
  const row = (name, address, note) =>
    `<li><a href="${address}" target="_blank" rel="noopener"><b>${safe(name)}</b><span>${note} <span aria-hidden="true">↗</span></span></a></li>`;
  const none = all.filter(m => !m.cams).map(m => safe(m.name));
  return `<ul class="cams">${row('Roads and I-70', 'https://www.cotrip.org/', 'State road cameras')}${all
    .filter(m => m.cams)
    .map(m => row(m.name, m.cams, 'Open webcams'))
    .join(
      '',
    )}</ul>${none.length ? `<p class="soft fine pad">We didn’t find a camera page for ${listed(none)}.</p>` : ''}`;
};

const milesApart = (a, b) => {
  const x = (b.lon - a.lon) * 69.17 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(x, (b.lat - a.lat) * 68.7);
};

/* What is always true about a mountain, in a few sentences. Every fact comes from
   mountains.json, so nothing here is guessed. */
function aboutHtml(m, all) {
  const rise = m.top - m.base,
    cooler = n => Math.round((rise / 1000) * n);
  const near = all
    .filter(x => x !== m)
    .map(x => [x, milesApart(m, x)])
    .sort((a, b) => a[1] - b[1])
    .slice(0, 3);
  const drives = Object.entries(m.drive).sort((a, b) => a[1] - b[1]);
  const stations = m.near.map(s => `${s.name} (${s.miles} mile${s.miles === 1 ? '' : 's'})`);
  const estimate = `government snow stations nearby: ${listed(stations)}`;
  const snow = m.feed
    ? `New snow here comes from the resort’s own report. If that is missing, we estimate it from ${estimate}.`
    : stations.length
      ? `New snow here is an estimate from ${estimate}.`
      : 'There is no government snow station within 10 miles, so we say there is no snow reading instead of guessing.';
  const pass = m.pass.length ? ` It is on the ${listed(m.pass.map(p => PASS_NAMES[p] || p))} Pass.` : '';
  return [
    `<h2>About ${safe(m.name)}</h2>`,
    `<p>${safe(m.name)} is a ski mountain in ${STATES[m.st] || m.st}. The village sits at ${feet(m.base)} and the summit at ${feet(m.top)}, a rise of ${feet(rise)}.${pass}</p>`,
    `<p>Air usually cools about 3 to 5°F for every 1,000 ft you climb. Here that makes the summit roughly ${cooler(3)} to ${cooler(5)}°F colder than the village before any wind. On calm, clear mornings it can flip, because cold air sinks into the valley.</p>`,
    `<p>${safe(snow)}</p>`,
    drives.length
      ? `<p>The drive on dry roads with no traffic: ${listed(drives.map(([city, t]) => `${lasts(t)} from ${city}`))}.</p>`
      : '',
    near.length
      ? `<p>Close by: ${listed(near.map(([x, d]) => `<a href="${pathOf(x)}">${safe(x.name)}</a> (${d < 1.5 ? '1 mile' : Math.round(d) + ' miles'})`))}, measured in a straight line.</p>`
      : '',
  ].join('\n');
}
const homeAbout = (all, name) =>
  `<h2>Colorado ski weather, from village to summit</h2>
<p>A normal forecast gives one number for a whole mountain. ${name} gives three, because the village and the summit can feel like different days. Tomorrow’s temperatures are corrected with a model trained on real mountain stations. <a href="${PATHS.how}">See how it works and how accurate it is</a>.</p>`;
