/* ---------------------------------------------------------------------------
   BRR: weather, snow, ranking and what to wear. Nothing here touches the page.
   Every visitor's browser asks two free public services for data directly:
     Open-Meteo: hourly forecast at the exact height of the village and summit
     USDA SNOTEL: snow depth, and how much water is in the snowpack
   Because of that there is no server to run, and any free static host works.
   ------------------------------------------------------------------------- */

/* The mountains live in mountains.json, so adding one never means touching this
   code. Each entry has a name, state, passes, location, village and summit
   height in feet, and its nearest snow station if there is a suitable one.
   data/all_us_mountains.json holds the rest of the US, ready to copy from. */
let M = [];
const toMountain = (r, id) => ({ id, name: r.name, st: r.state, pass: r.passes || [], lat: r.lat, lon: r.lon, base: r.village_ft, top: r.summit_ft,
  sntl: r.station?.id, sname: r.station?.name, smi: r.station?.miles, wx: null, snow: null,
  near: r.snow_stations || [], recent: null,
  // Where the 3D labels go, as [latitude, longitude]. See tools/map_points.py.
  village: r.village || null, summit: r.summit || null,
  drive: r.drive || {} });                  // minutes from each city. See tools/drive_times.py.

/* ---------- Choices, remembered in this browser only ---------- */
const KEY = 'brr';
let S = { pass: 'all', state: 'US', body: 0, fav: [], from: 'Denver', unit: 'F' };
// Storage can be blocked, so both directions are wrapped and failure is harmless.
try { S = { ...S, ...JSON.parse(localStorage[KEY] || '{}') }; } catch {}
const save = () => { try { localStorage[KEY] = JSON.stringify(S); } catch {} };
const keyOf = m => m.name + '|' + m.st;      // stays the same if the list is rebuilt
let day = 1;                                 // day 0 is today, 1 is tomorrow
// A real minus sign, because a hyphen is easy to miss in front of a cold number.
// Everything is worked out in Fahrenheit. Only what is shown gets converted.
const shown = f => S.unit === 'C' ? (f - 32) / 1.8 : f;
const minus = n => String(Math.round(n)).replace('-', '\u2212') + '°';
const deg = f => minus(shown(f));
const degU = f => deg(f) + S.unit;           // with the letter, where a number stands alone

/* ---------- Weather math ---------- */
// National Weather Service wind chill. It only applies at 50F or colder with at
// least 3 mph of wind; outside that range the plain temperature is used.
const feels = (t, w) => t > 50 || w < 3 ? t : Math.min(t, 35.74 + 0.6215 * t - 35.75 * w ** 0.16 + 0.4275 * t * w ** 0.16);
const PAST = 3, HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16];

/* Pulls one ski day (8am to 4pm) out of the raw forecast for a mountain. */
function skiDay(m, d) {
  if (!m.wx) return null;
  const start = (PAST + d) * 24;             // the data begins three days ago
  const at = (h, i) => ({ t: h.temperature_2m[i], w: h.wind_speed_10m[i], g: h.wind_gusts_10m[i], f: feels(h.temperature_2m[i], h.wind_speed_10m[i]), c: h.weather_code[i], s: h.snowfall[i] || 0, r: h.rain[i] || 0 });
  const base = HOURS.map(h => at(m.wx[0], start + h)), top = HOURS.map(h => at(m.wx[1], start + h));
  if (base.concat(top).some(x => x.t == null)) return null;
  // Snow on the ground by 8am comes from two places: what stations measured on
  // the days that are over, and what is forecast for the hours since. The
  // forecast's own record of past snow is not used: it showed under half an inch
  // at Steamboat when nearby stations and the snow report both said much more.
  const time = m.wx[1].time, open = start + 8, from = time[open - 72].slice(0, 10);
  const measured = m.recent ? recentSince(m.recent, from) : typicalRecent(from);
  let since = PAST * 24;                     // midnight this morning
  if (m.recent) { const i = time.findIndex(t => t.slice(0, 10) > m.recent.through); if (i >= 0) since = i; }
  let coming = 0;
  for (let i = Math.max(since, open - 72); i < open; i++) coming += m.wx[1].snowfall[i] || 0;
  const fresh = measured + coming;
  const all = f => Math.min(...top.map(f)), max = (a, f) => Math.max(...a.map(f));
  return { base, top, fresh, coming, falling: top.reduce((a, x) => a + x.s, 0), rain: base.reduce((a, x) => a + x.r, 0),
    cold: all(x => x.f), warm: max(base, x => x.f), gust: max(top, x => x.g),
    cloudy: top.filter(x => x.c >= 3).length >= 5 };
}

/* Turns the coldest and warmest moments of the day into clothes. Someone who
   runs cold is dressed as if it were 8 degrees colder, and the reverse. */
function wear(d) {
  const c = d.cold + +S.body, w = d.warm + +S.body, out = [];
  const tier = c >= 35 ? 0 : c >= 20 ? 1 : c >= 5 ? 2 : c >= -15 ? 3 : 4;
  out.push(['Light base layer, shell jacket', 'Base layer, light fleece, shell', 'Mid-weight base layer, fleece or thin puffy, shell', 'Warm base layer, puffy, shell over it', 'Warmest base layer, fleece and puffy, shell over it'][tier]);
  out.push(['Shell pants', 'Shell pants, light long underwear', 'Ski pants, long underwear', 'Ski pants, warm long underwear', 'Insulated pants, warm long underwear'][tier]);
  out.push(['Thin gloves', 'Regular gloves', 'Warm gloves, neck gaiter', 'Mittens, face covering', 'Mittens with hand warmers, no bare skin showing'][tier]);
  out.push(d.cloudy || d.falling > .5 ? 'Low-light goggle lens' : 'Dark goggle lens, sunscreen');
  if (d.rain > .02) out.push('Waterproof everything: rain is possible in the village');
  if (w - c >= 22 && tier) out.push('Room in a pocket or pack for a layer, because the village gets much warmer');
  return { list: out, short: out[0] };
}

/* ---------- Recent snow, estimated from snow depth ----------
   Stations measure how deep the snow is, not how much fell. Adding up the days
   when the depth went up gives an estimate. A sensor also wobbles by an inch, so
   small rises are not counted: on 1,535 dry station-days in winter 2024-25, a rise
   of 2 inches or more showed up only about 0.4% of the time, and a 1 inch rise
   about 2.5%. Snow also packs down as it falls, so the estimate can run low.
   Up to three stations within 10 miles are averaged, because a single one can sit
   in a much snowier or drier spot than the resort. */
const REAL_RISE = 2, GLITCH = 30;            // inches in one day
const addDays = (date, n) => new Date(Date.parse(date + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);

/* values is a list of end of day depths. Returns null unless the last reading is
   at most two days old and the four days ending there are all present. */
function recentAt(values, today) {
  const depth = Object.fromEntries(values.filter(v => v.value != null).map(v => [v.date.slice(0, 10), v.value]));
  const through = Object.keys(depth).filter(d => d < today).sort().pop();
  if (!through || through < addDays(today, -2)) return null;
  const rises = [];
  for (let n = 2; n >= 0; n--) {
    const d = addDays(through, -n), up = depth[d] - depth[addDays(d, -1)];
    if (!(Math.abs(up) < GLITCH)) return null;  // a missing day or a broken sensor
    rises.push({ date: d, up });
  }
  return { through, rises };
}
const counted = (rises, from = '') => rises.reduce((a, r) => a + (r.up >= REAL_RISE && r.date >= from ? r.up : 0), 0);
const recentSince = (recent, from) => recent.at.reduce((a, s) => a + counted(s.rises, from), 0) / recent.at.length;
// With no station, assume what the other mountains got, so it is not ranked up or down.
const typicalRecent = from => { const r = M.filter(m => m.recent); return r.length ? r.reduce((a, m) => a + recentSince(m.recent, from), 0) / r.length : 0; };
const names = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);

function recentText(m) {
  if (!m.recent) return m.near.length ? 'no snow reading right now' : 'no snow reading nearby';
  const n = recentSince(m.recent, ''), who = names(m.recent.at.map(s => s.name));
  // "No new snow" needs every station to agree, not even a 1 inch rise.
  if (m.recent.at.every(s => s.rises.every(r => r.up < 1))) return `no new snow in 3 days (${who})`;
  return (n >= 1 ? `about ${Math.round(n)}" new in 3 days` : 'under 2" new in 3 days') + ` (estimate from ${who})`;
}

/* Snow day by day, for the little bars. Measured: the last 3 full days, averaged over
   the stations, with the same 2" rule as everywhere else. A smaller rise is marked
   "maybe" instead of being called zero. Forecast: today and the next 6 days up top. */
function measuredDays(m) {
  if (!m.recent) return null;
  return [2, 1, 0].map(n => {
    const date = addDays(m.recent.through, -n), ups = m.recent.at.map(s => s.rises.find(r => r.date === date)?.up ?? 0);
    return { date, snow: ups.reduce((a, u) => a + (u >= REAL_RISE ? u : 0), 0) / ups.length, maybe: ups.some(u => u >= 1) };
  });
}
function forecastDays(m) {
  if (!m.wx) return null;
  const { time, snowfall } = m.wx[1], days = [];
  for (let i = PAST * 24; i + 24 <= time.length; i += 24) days.push({ date: time[i].slice(0, 10), snow: snowfall.slice(i, i + 24).reduce((a, s) => a + (s || 0), 0) });
  return days;
}
const totalSnow = days => days ? days.reduce((a, x) => a + x.snow, 0) : null;

/* Snow in one line: what fell, then what is on the way. */
function snowText(m, d) {
  const bits = [];
  // Measured snow is only news for today and tomorrow. Later days get forecasts.
  if (day <= 1) bits.push(recentText(m));
  if (d.coming >= .5) bits.push(`${d.coming.toFixed(1)}" more forecast before 8am`);
  if (d.falling >= .5) bits.push(`${d.falling.toFixed(1)}" forecast during the day`);
  return bits;
}
const windText = d => d.gust >= 45 ? `${Math.round(d.gust)} mph gusts, lifts may hold` : d.gust >= 30 ? `gusty up top, ${Math.round(d.gust)} mph` : d.gust >= 20 ? `breezy up top, ${Math.round(d.gust)} mph gusts` : 'light wind';

/* Snow and wind in a few words, for the headline. */
function reason(m, d) {
  const snow = d.fresh >= 1 ? `about ${Math.round(d.fresh)}" of new snow` : 'little new snow';
  return (d.falling >= .5 ? `${snow}, ${d.falling.toFixed(1)}" more during the day` : snow) + (d.gust >= 30 ? ', but ' : ' and ') + windText(d);
}

/* Things that can hurt someone. These use the forecast as it is and never soften it.
   At a wind chill of 18 below, bare skin can freeze in about 30 minutes. */
const FROSTBITE = -18, LIFT_WIND = 45;
function dangers(d) {
  const out = [];
  if (d.cold <= FROSTBITE) out.push({ short: `Feels as cold as ${degU(d.cold)}, frostbite risk`, long: `It could feel like ${degU(d.cold)} at the summit. Bare skin can freeze within 30 minutes, so cover up and take breaks inside.` });
  if (d.gust >= LIFT_WIND) out.push({ short: `${Math.round(d.gust)} mph gusts, lifts may hold`, long: `Gusts to ${Math.round(d.gust)} mph. Upper lifts could stop.` });
  return out;
}

/* Ranking. Snow counts most, then the season's snowpack, then comfort. A
   mountain with no snowpack reading is given the average of the ones that have
   one, so missing data neither helps nor hurts it. A fixed guess would push it
   to the top in a dry year. The 70 is only used when nobody has a reading. */
const typicalPack = () => { const p = M.filter(m => m.snow).map(m => m.snow.pct); return p.length ? p.reduce((a, x) => a + x, 0) / p.length : 70; };
const score = (m, d) => 3 * Math.min(12, d.fresh + d.falling) + .3 * Math.min(130, m.snow ? m.snow.pct : typicalPack())
  + .5 * Math.max(-20, Math.min(30, d.cold)) - .8 * Math.max(0, d.gust - 30);

/* The headline pick must have a real snow reading behind it. A mountain without
   one is still listed, marked "ranked without snow data", but never recommended. */
const rank = (a, points) => a.map(m => { const d = skiDay(m, day); return [m, d ? points(m, d) : -1e9]; }).sort((a, b) => b[1] - a[1]).map(p => p[0]);
/* The drive counts too, because most people go up and back in a day. Up to 2 hours
   it hardly matters (an hour costs about 1" of new snow). Past that each extra hour
   costs about 4", so from Denver, Steamboat needs roughly 6" more than Copper to win.
   These weights are our judgment, not something measured. */
const DAY_TRIP = 120;
const tooFar = m => { const t = m.drive[S.from]; return t ? .05 * Math.min(t, DAY_TRIP) + .2 * Math.max(0, t - DAY_TRIP) : 0; };
const best = a => rank(a, (m, d) => score(m, d) - tooFar(m));
const bestAnywhere = a => rank(a, score).filter(m => m.recent && skiDay(m, day));   // conditions only
const eligible = a => best(a).filter(m => m.recent && skiDay(m, day));

/* ---------- Getting data ---------- */
const asked = new Set();
let waiting = [], timer = 0, trouble = '', snowDone = false;
// Requests are gathered for a moment and sent together, 20 mountains at a time.
function want(m) {
  if (asked.has(m.id)) return;
  asked.add(m.id); waiting.push(m);
  clearTimeout(timer); timer = setTimeout(send, 60);
}
async function send() {
  while (waiting.length) {
    const group = waiting.splice(0, 20);
    // The ranking needs snow, so wait for it a little. If the snow stations are
    // slow, show the weather anyway and redraw when they answer.
    const snow = snowpack(group);
    await Promise.all([weather(group), Promise.race([snow, new Promise(r => setTimeout(r, 2500))])]);
    draw(); snow.then(() => { snowDone = true; draw(); });
  }
}
async function weather(group) {
  // Each mountain is asked for twice: once at village height, once at the summit.
  const twice = f => group.flatMap(m => [f(m, 0), f(m, 1)]).join(',');
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + twice(m => m.lat) + '&longitude=' + twice(m => m.lon)
    + '&elevation=' + twice((m, i) => Math.round((i ? m.top : m.base) / 3.28084))
    + '&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,snowfall,rain,weather_code'
    + '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&forecast_days=7&past_days=' + PAST;
  try {
    // Without a limit, a stalled service would leave "Getting the forecast" up forever.
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    group.forEach((m, i) => m.wx = [data[i * 2].hourly, data[i * 2 + 1].hourly]);
    trouble = '';
  } catch (e) {
    group.forEach(m => asked.delete(m.id));  // allow another try later
    trouble = e.message === '429' ? 'The free weather service is busy. Wait a minute, then try again.' : 'The forecast didn’t load. Check your connection, then try again.';
  }
}
async function snowpack(group) {
  const ids = [...new Set(group.flatMap(m => [m.sntl, ...m.near.map(s => s.id)]).filter(Boolean))];
  if (!ids.length) return;
  const iso = back => { const d = new Date(Date.now() - back * 864e5); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  try {
    const r = await fetch('https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=' + ids.join(',')
      + '&elements=WTEQ,SNWD&duration=DAILY&centralTendencyType=MEDIAN&beginDate=' + iso(7) + '&endDate=' + iso(0));
    if (!r.ok) throw new Error(r.status);
    const found = await r.json(), depths = {};
    for (const s of found) depths[s.stationTriplet] = s.data.find(x => x.stationElement.elementCode === 'SNWD')?.values || [];
    for (const m of group) {
      const at = m.near.map(s => ({ ...s, ...recentAt(depths[s.id] || [], iso(0)) })).filter(s => s.rises);
      if (at.length) m.recent = { at, through: at.map(s => s.through).sort().pop() };
    }
    for (const s of found) {
      const last = code => (s.data.find(x => x.stationElement.elementCode === code)?.values || []).filter(v => v.value != null).pop();
      const water = last('WTEQ'), depth = last('SNWD');
      // Early in fall the normal is near zero and a percentage means nothing.
      if (!water || !(water.median >= .5)) continue;
      for (const m of group) if (m.sntl === s.stationTriplet) m.snow = { pct: Math.round(100 * water.value / water.median), depth: depth?.value, date: water.date };
    }
  } catch {}                                 // the page is still useful without it
}
