/* Checks the math and the rules in weather.js: wind chill, snow, clothes, warnings and
   the ranking. No browser and no internet needed. Run with: node --test */
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const code = ['weather.js', 'pages/text.js', 'pages/pack.js', 'pages/trails.js']
  .map(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'))
  .join('\n');
let run; // runs a line of code inside a fresh copy of weather.js

beforeEach(() => {
  const box = vm.createContext({
    addEventListener() {},
    cap: s => s[0].toUpperCase() + s.slice(1), // from pages/shared.js
    localStorage: {},
    draw() {},
    console,
    URL,
    AbortSignal,
    setTimeout,
    clearTimeout,
    DATA_URL: '',
  });
  vm.runInContext(code, box);
  run = (line, values = {}) => vm.runInContext(line, Object.assign(box, values));
});

/* A mountain with steady weather all ten days. Change any part to test one thing. */
function mountain(
  name,
  {
    village = 25,
    mid = 20,
    summit = 15,
    wind = 0,
    gust = 10,
    snow = [0, 0, 0],
    pack = 100,
    drive = 90,
    falling = 0,
    recent = true,
  } = {},
) {
  const time = Array.from({ length: 240 }, (_, i) => new Date(Date.UTC(2027, 0, 12, i)).toISOString().slice(0, 16));
  const hourly = t => ({
    time,
    temperature_2m: time.map(() => t),
    wind_speed_10m: time.map(() => wind),
    wind_gusts_10m: time.map(() => gust),
    snowfall: time.map((_, i) => (i >= 96 && i % 24 >= 8 && i % 24 <= 16 ? falling / 9 : 0)),
    rain: time.map(() => 0),
    weather_code: time.map(() => 0),
  });
  const days = snow.map((inches, i) => ({ date: `2027-01-${12 + i}`, snow: inches, maybe: inches > 0 }));
  return {
    id: name,
    name,
    st: 'CO',
    pass: ['ikon'],
    base: 9000,
    top: 12000,
    near: [],
    drive: { Denver: drive },
    status: null,
    models: null,
    wx: [hourly(village), hourly(summit), hourly(mid)],
    snow: pack == null ? null : { pct: pack },
    recent: recent ? { from: 'estimate', at: [], through: '2027-01-14', days } : null,
  };
}
const load = (...list) => run('M = list; day = 1', { list });
const tomorrow = m => (load(m), run('skiDay(M[0], 1)'));

test('wind chill matches the National Weather Service chart', () => {
  // From the chart at weather.gov, in °F and mph.
  for (const [t, w, expected] of [
    [30, 10, 21],
    [20, 20, 4],
    [0, 15, -19],
    [-10, 30, -39],
  ])
    assert.equal(Math.round(run(`feels(${t}, ${w})`)), expected);
});

test('wind chill phases in below 3 mph without a jump, and never warms the number', () => {
  assert.equal(run('feels(10, 0)'), 10);
  assert.equal(run('feels(55, 20)'), 55);
  for (const t of [-20, 0, 10, 30, 49]) {
    assert.ok(Math.abs(run(`feels(${t}, 2.99) - feels(${t}, 3)`)) < 0.1, 'jump at 3 mph');
    for (let w = 0; w < 20; w += 0.5)
      assert.ok(run(`feels(${t}, ${w + 0.5}) <= feels(${t}, ${w}) && feels(${t}, ${w}) <= ${t}`), `${t}°F, ${w} mph`);
  }
});

test('the big numbers are the average from 9am to noon', () => {
  const m = mountain('A');
  for (const [hour, t] of [
    [8, -30],
    [9, 0],
    [10, 4],
    [11, 8],
    [12, 12],
    [13, 40],
  ])
    m.wx[1].temperature_2m[96 + hour] = t;
  assert.equal(tomorrow(m).am.top.f, 6);
});

test('snow totals never claim more than the stations can tell', () => {
  const amount = (days, least) => run('amount(days, least)', { days, least });
  const d = (...a) => a.map(snow => ({ snow }));
  assert.equal(amount(d(0, 0, 0), 2), '0"');
  assert.equal(amount([{ snow: 0, maybe: true }], 2), '<2"');
  assert.equal(amount(d(1, 0, 0), 2), '<2"');
  assert.equal(amount(d(1, 1, 1), 2), '3"');
});

test('new snow is worked out from the water a station gained', () => {
  const water = [5, 5.2, 5.2, 5.5].map((value, i) => ({ date: `2027-01-${11 + i}`, value }));
  const got = run("recentAt(water, [], '2027-01-15')", { water });
  assert.deepEqual(
    Array.from(got.days, x => Math.round(x.snow)),
    [2, 0, 3],
  );
  assert.equal(got.through, '2027-01-14');
});

test('a station with a missing day, an old reading or a glitch is not used', () => {
  const days = (...v) => v.map((value, i) => ({ date: `2027-01-${11 + i}`, value }));
  assert.equal(run("recentAt(water, [], '2027-01-15')", { water: days(5, 5, null, 5) }), null, 'missing day');
  assert.equal(run("recentAt(water, [], '2027-01-19')", { water: days(5, 5, 5, 5) }), null, 'old reading');
  assert.equal(run("recentAt(water, [], '2027-01-15')", { water: days(5, 5, 25, 25) }), null, 'glitch');
});

test('the headline and the table show the same 3 day snow number', () => {
  for (const [snow, words] of [
    [[2, 0, 1], 'about 3" of snow in 3 days'],
    [[1, 0, 0], 'under 2" of snow in 3 days'],
    [[0, 0, 0], 'no new snow in 3 days'],
  ]) {
    const m = mountain('A', { snow });
    const d = tomorrow(m);
    assert.ok(run('reason(M[0], d)', { d }).startsWith(words), words);
  }
});

test('clothes get warmer as it gets colder, and "I run cold" adds warmth', () => {
  const wear = t => run('wear(d).short', { d: tomorrow(mountain('A', { village: t, mid: t, summit: t })) });
  const outfits = [40, 25, 10, -5, -25].map(wear);
  assert.equal(new Set(outfits).size, 5);
  assert.match(outfits[4], /Warmest/);
  const normal = wear(8);
  run('S.body = -8');
  assert.notEqual(wear(8), normal);
});

test('frostbite warnings use the coldest place, even if it is the village', () => {
  const short = o => Array.from(run('dangers(d)', { d: tomorrow(mountain('A', o)) }), r => r.short).join();
  assert.match(short({ village: -20, mid: 5, summit: 5 }), /frostbite/);
  assert.match(short({ summit: -20 }), /frostbite/);
  assert.equal(short({}), '');
});

test('our correction can never make a warning or the clothes warmer', () => {
  const m = mountain('A', { village: -20, mid: -20, summit: -20 });
  load(m);
  const add = Object.fromEntries(['village', 'mid', 'summit'].map(s => ['A|CO|' + s, Array(9).fill(15)]));
  run('CORRECTION = { made: new Date().toISOString(), day: "2027-01-16", add }', { add });
  const d = run('skiDay(M[0], 1)');
  assert.equal(d.fixed, true);
  assert.equal(d.base[1].f, -5);
  assert.equal(d.worst, -20);
  assert.equal(run('dangers(d).length', { d }), 1);
});

test('an old correction, or one for another day, is ignored', () => {
  load(mountain('A'));
  const add = Object.fromEntries(['village', 'mid', 'summit'].map(s => ['A|CO|' + s, Array(9).fill(5)]));
  const fixed = (made, day) =>
    run('CORRECTION = { made, day: when, add }; skiDay(M[0], 1).fixed', { made, when: day, add });
  assert.equal(fixed(new Date().toISOString(), '2027-01-16'), true);
  assert.equal(fixed(new Date(Date.now() - 16 * 36e5).toISOString(), '2027-01-16'), false);
  assert.equal(fixed(new Date().toISOString(), '2027-01-17'), false);
});

test('strong gusts warn that lifts may stop', () => {
  assert.match(
    run('dangers(d)[0].short', { d: tomorrow(mountain('A', { gust: 50 })) }),
    /50 mph gusts, lifts may hold/,
  );
});

test('the best day of the week is the one with the snow, and says what it beats', () => {
  const m = mountain('A');
  // 8 inches on the 4th day from now. The data starts 3 days ago.
  m.wx[1].snowfall = m.wx[1].time.map((_, i) => (i >= 168 && i < 176 ? 1 : 0));
  load(m);
  const w = run(
    '(({ n, next, d, m }) => ({ n, next: next.n, facts: dayFacts(d), why: edges(m, d, m, week(m).at(-1).d)[0][0] }))(bestDay(M[0]))',
  );
  assert.equal(w.n, 4);
  assert.match(w.facts, /^About 8" of new snow, light wind/);
  assert.equal(w.why, 'more fresh snow');
});
test('with nothing to choose between days, the soonest wins', () => {
  load(mountain('A'));
  assert.equal(run('bestDay(M[0]).n'), 1);
});
test('a mountain without a snow reading never claims snow that nobody measured', () => {
  load(mountain('A', { snow: [6, 6, 6] }), mountain('B', { recent: false }));
  assert.match(run('dayFacts(bestDay(M[1]).d)'), /^Little new snow/);
  assert.equal(run('bestOfWeek().m.name'), 'A');
});
test('a small hill is listed but is never the pick', () => {
  load({ ...mountain('Hill', { snow: [9, 9, 9] }), top: 9600 }, mountain('B'));
  assert.equal(run('best(M)[0].name'), 'Hill');
  assert.equal(run('eligible(M)[0].name'), 'B');
  assert.equal(run('bestOfWeek().m.name'), 'B');
});
test('choosing a pass limits the pick to mountains on it', () => {
  const a = mountain('A', { snow: [9, 9, 9] }),
    b = { ...mountain('B'), pass: ['epic'] };
  load(a, b);
  assert.equal(run("S.pass = 'epic'; eligible(M).map(m => m.name).join()"), 'B');
  assert.equal(run('bestOfWeek().m.name'), 'B');
});

const picked = (...list) => (load(...list), run('eligible(M)[0]?.name'));

test('more new snow wins when everything else is equal', () => {
  assert.equal(picked(mountain('Dry'), mountain('Snowy', { snow: [0, 3, 3] })), 'Snowy');
});

test('a mountain without snow data is never the pick', () => {
  assert.equal(picked(mountain('Unknown', { recent: false, falling: 12, pack: null }), mountain('Known')), 'Known');
  assert.equal(picked(mountain('Unknown', { recent: false })), undefined);
});

test('a long drive needs clearly better snow to win', () => {
  const far = snow => mountain('Far', { drive: 210, snow });
  assert.equal(picked(mountain('Near'), far([0, 1, 1])), 'Near');
  assert.equal(picked(mountain('Near'), far([0, 5, 5])), 'Far');
});

test('the reason given for the pick is the real one', () => {
  const why = (...list) => (load(...list), run('whyPick()'));
  assert.equal(why(mountain('A', { snow: [0, 3, 3] }), mountain('B')), 'Beats B with more fresh snow (6" vs 0").');
  assert.equal(
    why(mountain('A', { pack: 120 }), mountain('B', { pack: 80 })),
    'Beats B with a better snowpack (120% vs 80% of normal).',
  );
  assert.equal(why(mountain('A'), mountain('B', { drive: 240 })), 'Beats B with a shorter drive (1.5 hrs vs 4 hrs).');
  assert.equal(why(mountain('A'), mountain('B')), 'Nearly tied with B.');
  assert.equal(why(mountain('A')), '');
});

test('a village colder than the summit gets its true cause', () => {
  const note = (low, high) => run('coldVillage(d)', { d: { am: { base: low, top: high } } });
  assert.match(note({ t: 2, f: 2 }, { t: 10, f: 10 }), /cold air can settle/);
  assert.match(note({ t: 9, f: 1 }, { t: 8, f: 8 }), /more wind/);
  assert.equal(note({ t: 20, f: 20 }, { t: 8, f: -5 }), '');
});

test('temperatures convert to Celsius only when shown', () => {
  assert.equal(run('degU(32)'), '32°F');
  run("S.unit = 'C'");
  assert.equal(run('degU(32)'), '0°C');
  assert.equal(run('degU(-40)'), '\u221240°C');
});

test('the packing list has the basics, and follows the weather and the drive', () => {
  const codes = o => Array.from(run('packCodes(M[0], d)', { d: tomorrow(mountain('A', o)) }));
  const mild = codes({ village: 40, mid: 40, summit: 40, drive: 30 }),
    storm = codes({ village: 0, mid: -5, summit: -10, falling: 9 });
  for (const c of ['pass', 'helmet', 'boots', 'phone', 'water']) assert.ok(mild.includes(c) && storm.includes(c), c);
  assert.ok(mild.includes('hands0') && mild.includes('sun') && !mild.includes('car') && !mild.includes('dry'));
  assert.ok(
    storm.includes('hands3') &&
      storm.includes('low') &&
      storm.includes('spare') &&
      storm.includes('car') &&
      storm.includes('dry'),
  );
  assert.ok(run('list.every(c => ITEMS[c])', { list: [...mild, ...storm] }));
});

test('a shared packing list arrives exactly as it was sent', () => {
  const own = ['Extra socks. Two!', 'Café snacks & 50% off', '<b>hi</b>'];
  const got = run("readPackLink(packLink('2027-01-16', ['helmet', 'top3'], own))", { own });
  assert.deepEqual(JSON.parse(JSON.stringify(got)), { date: '2027-01-16', codes: ['helmet', 'top3'], own });
});

test('a broken or nasty packing link does no harm', () => {
  const read = h => run('readPackLink(h)', { h });
  for (const h of [
    '',
    '#map',
    '#pack=',
    '#pack=hello.helmet',
    '#pack=2027-01-16',
    '#pack=2027-99-99.helmet',
    '#pack=2027-01-16.nope.constructor',
  ])
    assert.equal(read(h), null, h);
  const long = read('#pack=2027-01-16._' + 'x'.repeat(500) + '._%E0%A4%A' + '._y'.repeat(99));
  assert.equal(long.own[0].length, 60);
  assert.equal(long.own.length, 2);
});

test('a run only gets a status the resort gave to that run', () => {
  const rows = [
    ['Oh No (U)', 'more_difficult', 'closed'],
    ['Oh No (L)', 'more_difficult', 'open'],
    ['Drain Pipe', 'extreme', 'open'],
    ['Marvin Garden', 'most_difficult', 'hold'],
    ['Far West (U)', 'easiest', 'open'],
  ];
  const at = name => run('statusOf(name, rows)', { name, rows });
  assert.equal(at('Upper Oh No').state, 'closed');
  assert.equal(at('Lower Oh No').state, 'open');
  assert.equal(at('Oh No').state, 'part');
  assert.equal(at('Oh No').say, 'Upper part closed, lower part open');
  assert.equal(at('Drain Pipe').state, 'open');
  assert.equal(at('Drain Pipe').level, 3);
  assert.equal(at('Marvin Gardens').state, 'closed'); // on hold is not open
  assert.equal(at('Far West').say, 'Upper part open'); // says only what was reported
  for (const n of ['Lower Far West', 'Drain', 'Nowhere', '']) assert.equal(at(n).state, 'unknown', n);
  assert.match(run('statusOf("Drain Pipe", undefined)').say, /not available/);
});

test('a lift is matched without its number, and is never called closed just because it is night', () => {
  const at = (name, rows) => run('statusOf(name, rows, true)', { name, rows });
  const rows = [
    ["Earl's Express #38", 'quad', 'closed', ''],
    ['Gondola One #1', 'gondola', 'scheduled', '8:30am to 4pm'],
    ['Peak 8 SuperConnect Upper', 'quad', 'open', ''],
    ['Peak 8 SuperConnect Lower', 'quad', 'closed', ''],
  ];
  assert.equal(at("Earl's Express Lift", rows).state, 'closed');
  assert.equal(at('Gondola One', rows).state, 'open');
  assert.equal(at('Gondola One', rows).more, '8:30am to 4pm');
  assert.equal(at('Peak 8 SuperConnect Upper', rows).state, 'open');
  assert.equal(at('Peak 8 SuperConnect Lower', rows).state, 'closed');
  assert.equal(at('Plunge Lift', [['Plunge Lift', '', 'resting', '']]).state, 'none');
});

test('a saved forecast is moved up to today, and thrown away when too old', () => {
  const day0 = Date.parse('2027-01-10T00:00Z'),
    time = Array.from({ length: 240 }, (_, i) => new Date(day0 + i * 36e5).toISOString().slice(0, 16)),
    wx = [{ time, temperature_2m: time.map((_, i) => i) }];
  // Three days of history come first, so this was saved on the 13th.
  const at = today => run('moveUp(wx, today)', { wx, today });
  assert.equal(at('2027-01-13')[0].time[72], '2027-01-13T00:00');
  assert.equal(at('2027-01-14')[0].time[72], '2027-01-14T00:00');
  assert.equal(at('2027-01-14')[0].temperature_2m[72], 96);
  assert.equal(at('2027-01-17'), null);
});
