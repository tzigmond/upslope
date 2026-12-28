/* ---------------------------------------------------------------------------
   Weather, snow, ranking and what to wear. Nothing here touches the page.
   Every visitor's browser asks two free public services for data directly:
     Open-Meteo: hourly forecast at the exact height of the village, middle and summit
     USDA SNOTEL: snow depth, and how much water is in the snowpack
   A scheduled GitHub Action adds the rest: our correction for tomorrow, and lifts,
   runs and reported snow. There is still no server.
   ------------------------------------------------------------------------- */

/* The mountains live in mountains.json, so adding one never means touching this
   code. Each entry has a name, state, passes, location, village and summit
   height in feet, and its nearest snow station if there is a suitable one.
   data/all_us_mountains.json holds the rest of the US, ready to copy from. */
let M = [];
const toMountain = (r, id) => ({
  id,
  name: r.name,
  st: r.state,
  pass: r.passes || [],
  lat: r.lat,
  lon: r.lon,
  base: r.village_ft,
  top: r.summit_ft,
  sntl: r.station?.id,
  sname: r.station?.name,
  smi: r.station?.miles,
  wx: null,
  snow: null,
  near: r.snow_stations || [],
  stations: null,
  recent: null,
  status: null,
  report: null, // the resort's own snow report
  deep: null,
  models: null,
  // Where the 3D labels go, as [latitude, longitude]. See tools/map_points.py.
  village: r.village || null,
  summit: r.summit || null,
  feed: !!r.feed, // true if we may read the resort's own report
  drive: r.drive || {},
  cams: r.webcams || null, // the resort's own camera page
}); // minutes from each city. See tools/drive_times.py.

/* ---------- Choices, remembered in this browser only ---------- */
// Renaming this resets everyone's saved favorites and settings.
const KEY = 'Upslope';
let S = { pass: 'all', state: 'US', body: 0, fav: [], from: 'Denver', unit: 'F' };
// Storage can be blocked, so both directions are wrapped and failure is harmless.
try {
  S = { ...S, ...JSON.parse(localStorage[KEY] || '{}') };
} catch {}
const save = () => {
  try {
    localStorage[KEY] = JSON.stringify(S);
  } catch {}
};
const keyOf = m => m.name + '|' + m.st; // stays the same if the list is rebuilt
let day = 1; // day 0 is today, 1 is tomorrow
// A real minus sign, because a hyphen is easy to miss in front of a cold number.
// Everything is worked out in Fahrenheit. Only what is shown gets converted.
const shown = f => (S.unit === 'C' ? (f - 32) / 1.8 : f);
const minus = n => String(Math.round(n)).replace('-', '\u2212') + '°';
const deg = f => minus(shown(f));
const degU = f => deg(f) + S.unit; // with the letter, where a number stands alone

// A drive in words. Rounded to the half hour, because traffic matters more than ten minutes does.
const lasts = t => {
  if (t < 45) return t + ' min';
  const h = Math.round(t / 30) / 2;
  return h + (h === 1 ? ' hr' : ' hrs');
};

/* ---------- Weather math ---------- */
/* National Weather Service wind chill. The formula is meant for 50°F or colder and at least
   3 mph of wind. Cutting it off at 3 mph made the number jump: at 10°F, a breeze going from
   2.9 to 3 mph would suddenly feel several degrees colder. So below 3 mph we phase it in
   evenly instead, from nothing in still air to the full 3 mph chill. That part is our own
   choice, not the Weather Service's. It can only make a number colder, never warmer. */
const chill = (t, w) => Math.min(t, 35.74 + 0.6215 * t - 35.75 * w ** 0.16 + 0.4275 * t * w ** 0.16);
const feels = (t, w) => (t > 50 ? t : w < 3 ? t - ((t - chill(t, 3)) * w) / 3 : chill(t, w));
const PAST = 3,
  HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16];

/* One drawing of Home asks for the same mountain and day dozens of times, so while a page is
   being drawn each answer is kept. draw() in app.js starts a new list every time, because new
   weather, snow or corrections may have arrived since. */
let worked = null;
function skiDay(m, d) {
  if (!worked) return workOut(m, d);
  const key = m.id + '|' + d;
  if (!worked.has(key)) worked.set(key, workOut(m, d));
  return worked.get(key);
}
/* Pulls one ski day (8am to 4pm) out of the raw forecast for a mountain. */
function workOut(m, d) {
  if (!m.wx) return null;
  const start = (PAST + d) * 24; // the data begins three days ago
  const add = correctionFor(m, d, m.wx[1].time[start]?.slice(0, 10));
  // f is what we show. f0 is the normal forecast, before our model's correction.
  const at = (h, i, fix) => {
    const t0 = h.temperature_2m[i],
      t = t0 == null ? null : t0 + fix,
      w = h.wind_speed_10m[i];
    return {
      t,
      w,
      g: h.wind_gusts_10m[i],
      f: feels(t, w),
      f0: feels(t0, w),
      c: h.weather_code[i],
      s: h.snowfall[i] || 0,
      r: h.rain[i] || 0,
    };
  };
  const base = HOURS.map((h, k) => at(m.wx[0], start + h, add ? add.village[k] : 0)),
    top = HOURS.map((h, k) => at(m.wx[1], start + h, add ? add.summit[k] : 0)),
    mid = HOURS.map((h, k) => at(m.wx[2], start + h, add ? add.mid[k] : 0));
  if (base.concat(top, mid).some(x => x.t == null)) return null;
  // Snow on the ground by 8am comes from two places: what stations measured on
  // the days that are over, and what is forecast for the hours since. The
  // forecast's own record of past snow is not used: it showed under half an inch
  // at Steamboat when nearby stations and the snow report both said much more.
  const time = m.wx[1].time,
    open = start + 8,
    from = time[open - 72].slice(0, 10);
  const measured = m.recent ? recentSince(m.recent, from) : typicalRecent(from);
  let since = PAST * 24; // midnight this morning
  if (m.recent) {
    const i = time.findIndex(t => t.slice(0, 10) > m.recent.through);
    if (i >= 0) since = i;
  }
  let coming = 0;
  for (let i = Math.max(since, open - 72); i < open; i++) coming += m.wx[1].snowfall[i] || 0;
  const fresh = measured + coming;
  // The big numbers: the average from 9am to noon, when most people are out. One hour alone
  // could be a fluke of the forecast. Warnings and clothes still use the coldest hour.
  const morning = a =>
    Object.fromEntries(['t', 'w', 'f', 'f0'].map(k => [k, a.slice(1, 5).reduce((sum, x) => sum + x[k], 0) / 4]));
  const all = f => Math.min(...top.map(f)),
    max = (a, f) => Math.max(...a.map(f));
  return {
    base,
    mid,
    top,
    am: { base: morning(base), mid: morning(mid), top: morning(top) },
    fixed: !!add,
    give: giveOrTake(d, !!add),
    fresh,
    coming,
    falling: top.reduce((a, x) => a + x.s, 0),
    rain: base.reduce((a, x) => a + x.r, 0),
    cold: all(x => x.f),
    // Clothes and warnings use the coldest hour anywhere on the mountain, because cold air can
    // pool in the village. They also use whichever forecast is colder, ours or the normal one.
    worst: Math.min(...base.concat(mid, top).map(x => Math.min(x.f, x.f0))),
    warm: max(base, x => x.f),
    gust: max(top, x => x.g),
    cloudy: top.filter(x => x.c >= 3).length >= 5,
  };
}

/* Clothes from mildest to coldest. The packing list uses the same words. */
const TOPS = [
  'Light base layer, shell jacket',
  'Base layer, light fleece, shell',
  'Mid-weight base layer, fleece or thin puffy, shell',
  'Warm base layer, puffy, shell over it',
  'Warmest base layer, fleece and puffy, shell over it',
];
const LEGS = [
  'Shell pants',
  'Shell pants, light long underwear',
  'Ski pants, long underwear',
  'Ski pants, warm long underwear',
  'Insulated pants, warm long underwear',
];
const HANDS = [
  'Thin gloves',
  'Regular gloves',
  'Warm gloves, neck gaiter',
  'Mittens, face covering',
  'Mittens with hand warmers, no bare skin showing',
];
/* Turns the coldest and warmest moments of the day into clothes. Someone who
   runs cold is dressed as if it were 8 degrees colder, and the reverse. */
function wear(d) {
  const c = d.worst + +S.body,
    w = d.warm + +S.body;
  const tier = c >= 35 ? 0 : c >= 20 ? 1 : c >= 5 ? 2 : c >= -15 ? 3 : 4;
  const dim = d.cloudy || d.falling > 0.5, // flat light
    room = w - c >= 22 && tier > 0; // much warmer later in the day
  const out = [TOPS[tier], LEGS[tier], HANDS[tier], dim ? 'Low-light goggle lens' : 'Dark goggle lens, sunscreen'];
  if (d.rain > 0.02) out.push('Waterproof everything: rain is possible in the village');
  if (room) out.push('Room in a pocket or pack for a layer, because the village gets much warmer');
  return { list: out, short: out[0], tier, dim, room };
}

/* ---------- Recent snow ----------
   The resort's own number comes first. Without one, we estimate from the nearest snow
   stations. They weigh the snowpack, so new snow shows up as added water. Ten inches of
   snow for each inch of water is the usual rule. We checked it on 4,095 station-days
   here: on days it got 4 inches deeper or more, the middle ratio was 10.
   The smallest step a station reports is a tenth of an inch of water, about 1" of snow,
   and it can wobble by one step. So small totals say "under 2 inches", never zero. */
const SNOW_PER_WATER = 10,
  SMALL = 2,
  GLITCH = 5; // GLITCH: inches of water in one day
const addDays = (date, n) => new Date(Date.parse(date + 'T00:00Z') + n * 864e5).toISOString().slice(0, 10);
const byDate = values =>
  Object.fromEntries(values.filter(v => v.value != null).map(v => [v.date.slice(0, 10), v.value]));

/* The last 3 full days at one station, or null unless the newest reading is at most two
   days old and nothing in between is missing. */
function recentAt(water, depth, today) {
  const w = byDate(water),
    s = byDate(depth),
    through = Object.keys(w)
      .filter(d => d < today)
      .sort()
      .pop();
  if (!through || through < addDays(today, -2)) return null;
  const days = [];
  for (let n = 2; n >= 0; n--) {
    const date = addDays(through, -n),
      up = w[date] - w[addDays(date, -1)];
    if (!(Math.abs(up) < GLITCH)) return null; // a missing day or a broken sensor
    // Deeper snow without more water still means something may have fallen.
    days.push({
      date,
      snow: Math.max(0, up) * SNOW_PER_WATER,
      maybe: up > 0.01 || s[date] - s[addDays(date, -1)] >= 1,
    });
  }
  return { through, days };
}
function stationSnow(m) {
  const r = m.stations;
  if (!r) return null;
  return {
    from: 'estimate',
    at: r.at,
    through: r.through,
    days: [2, 1, 0].map(n => {
      const date = addDays(r.through, -n),
        a = r.at.map(s => s.days.find(d => d.date === date) || { snow: 0 });
      return { date, snow: a.reduce((t, x) => t + x.snow, 0) / a.length, maybe: a.some(x => x.maybe) };
    }),
  };
}
/* Resorts report totals for the last 24, 48 and 72 hours. Taking one from the next gives
   each day. A report more than 36 hours old is not used. */
function resortSnow(m) {
  const s = m.report;
  if (!s) return null;
  const at = colorado(s.published);
  if (Date.now() - at > 36 * 36e5) return null;
  const through = addDays(s.published.slice(0, 10), -1);
  return {
    from: s.source,
    via: s.via,
    at: [],
    through,
    published: at,
    days: [s.h72 - s.h48, s.h48 - s.h24, s.h24].map((snow, i) => ({ date: addDays(through, i - 2), snow })),
  };
}
// "2026-12-27 05:00" in Colorado, as a moment in time, wherever the visitor is.
function colorado(text) {
  const guess = Date.parse(text.replace(' ', 'T') + 'Z'),
    seen = new Date(guess).toLocaleString('sv', { timeZone: 'America/Denver' });
  return guess + (guess - Date.parse(seen.replace(' ', 'T') + 'Z'));
}
const recentSince = (recent, from) => recent.days.reduce((a, x) => a + (x.date >= from ? x.snow : 0), 0);
// With no reading, assume what the other mountains got, so it is not ranked up or down.
const typicalRecent = from => {
  const r = M.filter(m => m.recent);
  return r.length ? r.reduce((a, m) => a + recentSince(m.recent, from), 0) / r.length : 0;
};
const names = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));

function recentText(m) {
  const r = m.recent;
  if (!r) return m.near.length ? 'no snow reading right now' : 'no snow reading nearby';
  const n = totalSnow(r.days),
    who = r.from === 'estimate' ? `estimate from ${names(r.at.map(s => s.name))}` : `reported by ${r.from}`;
  if (r.from !== 'estimate')
    return (n >= 0.5 ? `${+n.toFixed(1)}" new in 3 days` : 'no new snow in 3 days') + ` (${who})`;
  if (!r.days.some(x => x.maybe)) return `no new snow in 3 days (${who})`;
  return (n >= SMALL ? `about ${Math.round(n)}" new in 3 days` : `under ${SMALL}" new in 3 days`) + ` (${who})`;
}

/* Snow day by day, for the little bars: the last 3 full days, then today and the next 6. */
const measuredDays = m => (m.recent ? m.recent.days : null);
function forecastDays(m) {
  if (!m.wx) return null;
  const { time, snowfall } = m.wx[1],
    days = [];
  for (let i = PAST * 24; i + 24 <= time.length; i += 24)
    days.push({ date: time[i].slice(0, 10), snow: snowfall.slice(i, i + 24).reduce((a, s) => a + (s || 0), 0) });
  return days;
}
const totalSnow = days => (days ? days.reduce((a, x) => a + x.snow, 0) : null);
/* Weather models often disagree about snow a week out. When their 7 day totals are 3 or
   more inches apart, one number would sound too sure, so the lowest and highest show. */
const FAR_APART = 3;
function snowRange(m) {
  const one = totalSnow(forecastDays(m));
  if (one == null || !m.models) return null;
  const all = [one, ...m.models],
    lo = Math.min(...all),
    hi = Math.max(...all);
  return hi - lo >= FAR_APART ? [lo, hi] : null;
}

/* Snow in one line: what fell, then what is on the way. */
function snowText(m, d) {
  const bits = [];
  // Measured snow is only news for today and tomorrow. Later days get forecasts.
  if (day <= 1) bits.push(recentText(m));
  if (d.coming >= 0.5) bits.push(`${d.coming.toFixed(1)}" more forecast before 8am`);
  if (d.falling >= 0.5) bits.push(`${d.falling.toFixed(1)}" forecast during the day`);
  return bits;
}
const windText = d =>
  d.gust >= 45
    ? `${Math.round(d.gust)} mph gusts, lifts may hold`
    : d.gust >= 30
      ? `gusty up top, ${Math.round(d.gust)} mph`
      : d.gust >= 20
        ? `breezy up top, ${Math.round(d.gust)} mph gusts`
        : 'light wind';

/* A snow total as the table writes it. The headline uses this too, so the two always agree.
   least is the smallest amount worth claiming: 2" for the stations, 1" for a resort or a forecast. */
const leastOf = r => (r.from === 'estimate' ? SMALL : 1); // a resort measures, so 1" is really 1"
function amount(days, least) {
  const total = totalSnow(days);
  return total >= least - 0.05
    ? Math.round(total) + '"'
    : total >= 0.1 || days.some(x => x.maybe)
      ? `<${least}"`
      : '0"';
}

/* Snow and wind in a few words, for the headline. Today and tomorrow use the same 3 days
   as the table. Later days are mostly forecast, so they use the total expected by 8am. */
function reason(m, d) {
  let snow = d.fresh >= 1 ? `about ${Math.round(d.fresh)}" of new snow` : 'little new snow',
    more = d.falling;
  if (day <= 1 && m.recent) {
    const n = amount(m.recent.days, leastOf(m.recent)),
      about = m.recent.from === 'estimate' ? 'about ' : '';
    snow =
      (n === '0"' ? 'no new snow' : (n[0] === '<' ? 'under ' + n.slice(1) : about + n) + ' of snow') + ' in 3 days';
    more += d.coming;
  }
  if (more >= 0.5) snow += `, ${more.toFixed(1)}" more on the way`;
  return snow + (d.gust >= 30 ? ', but ' : ' and ') + windText(d);
}

/* Things that can hurt someone. These use the forecast as it is and never soften it.
   At a wind chill of 18 below, bare skin can freeze in about 30 minutes. */
const FROSTBITE = -18,
  LIFT_WIND = 45;
function dangers(d) {
  const out = [];
  if (d.worst <= FROSTBITE)
    out.push({
      short: `Feels as cold as ${degU(d.worst)}, frostbite risk`,
      long: `It could feel like ${degU(d.worst)} on the mountain. Bare skin can freeze within 30 minutes, so cover up and take breaks inside.`,
    });
  if (d.gust >= LIFT_WIND)
    out.push({
      short: `${Math.round(d.gust)} mph gusts, lifts may hold`,
      long: `Gusts to ${Math.round(d.gust)} mph. Upper lifts could stop.`,
    });
  return out;
}

/* Ranking. Snow counts most, then the season's snowpack, then comfort. A
   mountain with no snowpack reading is given the average of the ones that have
   one, so missing data neither helps nor hurts it. A fixed guess would push it
   to the top in a dry year. The 70 is only used when nobody has a reading. */
const typicalPack = () => {
  const p = M.filter(m => m.snow).map(m => m.snow.pct);
  return p.length ? p.reduce((a, x) => a + x, 0) / p.length : 70;
};
// Kept as separate parts so whyPick can say which one decided it.
const parts = (m, d) => ({
  snow: 3 * Math.min(12, d.fresh + d.falling),
  pack: 0.3 * Math.min(130, m.snow ? m.snow.pct : typicalPack()),
  warm: 0.5 * Math.max(-20, Math.min(30, d.cold)),
  wind: -0.8 * Math.max(0, d.gust - 30),
});
const score = (m, d) => Object.values(parts(m, d)).reduce((a, x) => a + x, 0);

/* The headline pick must have a real snow reading behind it. A mountain without
   one is still listed, marked "ranked without snow data", but never recommended. */
const rank = (a, points) =>
  a
    .map(m => {
      const d = skiDay(m, day);
      return [m, d ? points(m, d) : -1e9];
    })
    .sort((a, b) => b[1] - a[1])
    .map(p => p[0]);
/* The drive counts too, because most people go up and back in a day. Up to 2 hours
   it hardly matters (an hour costs about 1" of new snow). Past that each extra hour
   costs about 4", so from Denver, Steamboat needs roughly 6" more than Copper to win.
   These weights are our judgment, not something measured. */
const DAY_TRIP = 120;
const tooFar = m => {
  const t = m.drive[S.from];
  return t ? 0.05 * Math.min(t, DAY_TRIP) + 0.2 * Math.max(0, t - DAY_TRIP) : 0;
};
const best = a => rank(a, (m, d) => score(m, d) - tooFar(m));
// "Which pass" also decides what can be the pick. No use sending an Epic skier to Copper.
const onPass = m => S.pass === 'all' || m.pass.includes(S.pass);
/* A hill with 600 feet of skiing can have the mildest summit in Colorado and still not be
   worth the trip for most people. So small hills are listed and ranked, but never the pick. */
const SMALL_HILL = 1000;
const canWin = m => onPass(m) && !!m.recent && m.top - m.base >= SMALL_HILL;
const eligible = a => best(a.filter(canWin)).filter(m => skiDay(m, day));
const bestAnywhere = a => rank(a.filter(canWin), score).filter(m => skiDay(m, day)); // conditions only

/* The one or two parts of the score that put one choice furthest ahead of another, with both
   numbers. It reads the real score, so a reason can't drift from the ranking. */
function edges(a, da, b, db) {
  const pa = { ...parts(a, da), drive: -tooFar(a) },
    pb = { ...parts(b, db), drive: -tooFar(b) };
  const inches = d => Math.round(d.fresh + d.falling) + '"';
  const say = {
    snow: ['more fresh snow', inches(da), inches(db)],
    pack: ['a better snowpack', a.snow && a.snow.pct + '%', b.snow && b.snow.pct + '% of normal'],
    warm: ['a milder summit', degU(da.cold), degU(db.cold) + ' at its coldest'],
    wind: ['less wind', Math.round(da.gust) + ' mph', Math.round(db.gust) + ' mph'],
    drive: ['a shorter drive', lasts(a.drive[S.from] || 0), lasts(b.drive[S.from] || 0)],
  };
  // Skip anything too small to matter, unknown, or that looks the same once rounded.
  return Object.keys(say)
    .filter(k => pa[k] - pb[k] >= 1 && say[k][1] && say[k][2] && !say[k][2].startsWith(say[k][1]))
    .sort((x, y) => pa[y] - pb[y] - (pa[x] - pb[x]))
    .slice(0, 2)
    .map(k => say[k]);
}
const beats = (name, won) =>
  won.length ? `Beats ${name}: ${won.map(w => w[0].replace(/^a /, '')).join(', ')}.` : `Nearly tied with ${name}.`;
/* Why the pick beat the runner-up. */
function whyPick(short) {
  const [a, b] = eligible(M);
  if (!b) return '';
  const won = edges(a, skiDay(a, day), b, skiDay(b, day));
  return short || !won.length
    ? beats(b.name, won)
    : `Beats ${b.name} with ${won.map(w => `${w[0]} (${w[1]} vs ${w[2]})`).join(' and ')}.`;
}

/* ---------- Best day this week ----------
   The same score, worked out for tomorrow and the 5 days after it. Today is left out because
   it may be half over. Forecasts get shakier with every day, so a later day has to be clearly
   better: each extra day costs as much as a third of an inch of snow. That is our judgment. */
const EACH_DAY = 1;
function week(m) {
  const out = [];
  for (let n = 1; n < 7; n++) {
    let d = skiDay(m, n);
    if (!d) continue;
    // With no snow reading, only count what is forecast. The filler used for ranking
    // mountains against each other would look like real snow here.
    if (!m.recent) d = { ...d, fresh: d.coming };
    out.push({ m, n, d, points: score(m, d) - EACH_DAY * (n - 1) });
  }
  return out.sort((a, b) => b.points - a.points);
}
// The best day at one mountain, and the next best to compare it with.
const bestDay = m => {
  const [top, next] = week(m);
  return top ? { ...top, next } : null;
};
// The best day and place together, with the drive counted, like the daily pick.
const bestOfWeek = () =>
  M.filter(canWin)
    .map(bestDay)
    .filter(Boolean)
    .sort((a, b) => b.points - tooFar(b.m) - (a.points - tooFar(a.m)))[0] || null;
/* The snow and wind that day, in a few words. */
const dayFacts = d => {
  const n = Math.round(d.fresh + d.falling);
  return (n >= 1 ? `About ${n}" of new snow` : 'Little new snow') + ', ' + windText(d).replace(' up top', '') + '.';
};

/* A village that feels colder than the summit looks like a mistake, so say why. There are two
   causes: the air itself is colder down there, or only the wind is stronger. Never guess. */
function coldVillage(d) {
  const low = d.am.base,
    high = d.am.top;
  if (low.f >= high.f - 3) return '';
  return low.t < high.t - 1
    ? 'Colder at the bottom: cold air can settle in valleys overnight.'
    : 'The village feels colder because more wind is forecast there.';
}

/* ---------- From our scheduled job ----------
   Every file carries the time it was made, and anything too old is ignored. */
let CORRECTION = null,
  SCORES = null,
  liveAsked = null;
const hoursOld = t => (Date.now() - Date.parse(t)) / 36e5;
function live() {
  return (liveAsked ||= Promise.all(
    ['correction', 'status', 'scores'].map(f =>
      fetch(DATA_URL + f + '.json', { signal: AbortSignal.timeout(8000) })
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null),
    ),
  ).then(([c, s, k]) => {
    CORRECTION = c;
    SCORES = k;
    // A day-old list of open lifts is worse than none.
    for (const m of M) {
      const x = s?.mountains[keyOf(m)];
      if (x && hoursOld(x.checked) < 24) {
        m.status = x;
      }
      // Snow is separate, because some resorts share it but not their lifts.
      m.report = s?.snow?.[keyOf(m)] || null;
      m.recent = resortSnow(m) || m.recent;
    }
  }));
}
const OLD_STATUS = 14; // the job runs twice a day. Hours until lifts and runs are marked as old
/* What to add to each hour at the village and summit. Only tomorrow has a proven
   correction. Every other day, and a file more than 15 hours old, means no change. */
function correctionFor(m, d, date) {
  if (d !== 1 || !CORRECTION || CORRECTION.day !== date || hoursOld(CORRECTION.made) > 15) return null;
  const village = CORRECTION.add[keyOf(m) + '|village'],
    mid = CORRECTION.add[keyOf(m) + '|mid'],
    summit = CORRECTION.add[keyOf(m) + '|summit'];
  return village && mid && summit ? { village, mid, summit } : null;
}
/* How far off this day usually is: 4 out of 5 past misses were smaller. */
function giveOrTake(d, fixed) {
  const g = CORRECTION?.give_or_take_f?.[d];
  if (!g || (d === 1 && !fixed)) return null;
  return g.village ? g : { village: g, mid: g, summit: g };
}
/* Total snow over the 7 days from four other weather models. Optional extra. */
async function models(group) {
  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    group.map(m => m.lat) +
    '&longitude=' +
    group.map(m => m.lon) +
    '&elevation=' +
    group.map(m => Math.round(m.top / 3.28084)) +
    '&daily=snowfall_sum&models=ecmwf_ifs025,gfs_seamless,icon_seamless,gem_seamless&precipitation_unit=inch&timezone=auto&forecast_days=7';
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) return;
    [await r.json()].flat().forEach((x, i) => {
      const all = Object.entries(x.daily)
        .filter(([k, v]) => k !== 'time' && v.every(n => n != null))
        .map(([, v]) => v.reduce((a, n) => a + n, 0));
      if (all.length) group[i].models = all;
    });
  } catch {}
}

/* ---------- Getting data ---------- */
const asked = new Set();
/* ---------- Without signal ----------
   The last good forecast is saved on this device, one small record per mountain, and used
   only when the weather service can't be reached. sw.js does the same for the pages and maps. */
let savedAt = null; // when the forecast on screen was saved, or null if it is live
const SAVED = 'upslope-forecast',
  savedUrl = m => new URL('saved/' + encodeURIComponent(keyOf(m)), document.baseURI).href;
async function keep(group) {
  try {
    const box = await caches.open(SAVED),
      at = Date.now();
    for (const m of group)
      if (m.wx && !m.saved) {
        const { wx, stations, recent, snow, deep, models } = m;
        await box.put(savedUrl(m), new Response(JSON.stringify({ at, wx, stations, recent, snow, deep, models })));
      }
  } catch {} // private windows can refuse. Then there is just nothing to fall back on
}
/* Days are found by counting from the start of the data, so an old forecast must be moved up
   to today first. Otherwise Friday's numbers would be shown as Saturday's. */
function moveUp(wx, today) {
  const late = Math.round((Date.parse(today) - Date.parse(wx[0].time[PAST * 24].slice(0, 10))) / 864e5);
  if (late < 0 || late > 2) return null; // too old to be worth trusting
  return wx.map(h => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, v.slice(late * 24)])));
}
async function bringBack(group) {
  const today = new Date().toLocaleDateString('sv', { timeZone: 'America/Denver' });
  try {
    const box = await caches.open(SAVED);
    for (const m of group) {
      const old = await (await box.match(savedUrl(m)))?.json(),
        wx = old && moveUp(old.wx, today);
      if (!wx) continue;
      const { at, ...rest } = old;
      Object.assign(m, rest, { wx, saved: true });
      savedAt = Math.min(savedAt ?? at, at);
    }
  } catch {}
  return group.some(m => m.wx);
}
let waiting = [],
  timer = 0,
  trouble = '',
  snowDone = false;
// Requests are gathered for a moment and sent together, 30 mountains at a time.
// All of Colorado fits in one request, so the pick never changes halfway through loading.
function want(m) {
  if (asked.has(m.id)) return;
  asked.add(m.id);
  waiting.push(m);
  clearTimeout(timer);
  timer = setTimeout(send, 60);
}
async function send() {
  while (waiting.length) {
    const group = waiting.splice(0, 30);
    // The ranking needs snow, so wait for it a little. If the snow stations are
    // slow, show the weather anyway and redraw when they answer.
    const snow = snowpack(group);
    await Promise.all([
      weather(group),
      Promise.race([Promise.all([snow, live()]), new Promise(r => setTimeout(r, 2500))]),
    ]);
    draw();
    Promise.all([snow, live()]).then(() => {
      snowDone = true;
      draw();
    });
    Promise.all([models(group), snow, live()]).then(() => {
      draw();
      keep(group);
    });
  }
}
const midOf = m => (m.base + m.top) / 2;
async function weather(group) {
  // Each mountain is asked for three times: at the village, the summit and halfway up.
  const each = f => group.flatMap(m => [f(m, 0), f(m, 1), f(m, 2)]).join(',');
  const url =
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    each(m => m.lat) +
    '&longitude=' +
    each(m => m.lon) +
    '&elevation=' +
    each((m, i) => Math.round([m.base, m.top, midOf(m)][i] / 3.28084)) +
    '&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,snowfall,rain,weather_code' +
    '&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=auto&forecast_days=7&past_days=' +
    PAST;
  try {
    // Without a limit, a stalled service would leave "Getting the forecast" up forever.
    const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(r.status);
    const data = await r.json();
    group.forEach((m, i) => (m.wx = [0, 1, 2].map(k => data[i * 3 + k].hourly)));
    group.forEach(m => (m.saved = false));
    trouble = '';
    savedAt = null;
  } catch (e) {
    if (await bringBack(group)) return;
    group.forEach(m => asked.delete(m.id)); // allow another try later
    trouble =
      e.message === '429'
        ? 'The free weather service is busy. Wait a minute, then try again.'
        : 'The forecast didn’t load. Check your connection, then try again.';
  }
}
async function snowpack(group) {
  const ids = [...new Set(group.flatMap(m => [m.sntl, ...m.near.map(s => s.id)]).filter(Boolean))];
  if (!ids.length) return;
  const iso = back => {
    const d = new Date(Date.now() - back * 864e5);
    return (
      d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
    );
  };
  try {
    const r = await fetch(
      'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data?stationTriplets=' +
        ids.join(',') +
        '&elements=WTEQ,SNWD&duration=DAILY&centralTendencyType=MEDIAN&beginDate=' +
        iso(7) +
        '&endDate=' +
        iso(0),
    );
    if (!r.ok) throw new Error(r.status);
    const found = await r.json(),
      depths = {},
      waters = {};
    for (const s of found)
      for (const [code, box] of [
        ['SNWD', depths],
        ['WTEQ', waters],
      ])
        box[s.stationTriplet] = s.data.find(x => x.stationElement.elementCode === code)?.values || [];
    for (const m of group) {
      const at = m.near
        .map(s => ({ ...s, ...recentAt(waters[s.id] || [], depths[s.id] || [], iso(0)) }))
        .filter(s => s.days);
      if (at.length)
        m.stations = {
          at,
          through: at
            .map(s => s.through)
            .sort()
            .pop(),
        };
      m.recent = resortSnow(m) || stationSnow(m);
    }
    for (const s of found) {
      const last = code =>
        (s.data.find(x => x.stationElement.elementCode === code)?.values || []).filter(v => v.value != null).pop();
      const water = last('WTEQ'),
        depth = last('SNWD');
      // Early in fall the normal is near zero and a percentage means nothing.
      for (const m of group)
        if (m.sntl === s.stationTriplet && m.smi <= 10 && depth) m.deep = { inches: depth.value, date: depth.date };
      if (!water || !(water.median >= 0.5)) continue;
      for (const m of group)
        if (m.sntl === s.stationTriplet)
          m.snow = { pct: Math.round((100 * water.value) / water.median), depth: depth?.value, date: water.date };
    }
  } catch {} // the page is still useful without it
}
