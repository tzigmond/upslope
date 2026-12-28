/* Stands in for the outside world, so tests never depend on today's weather.
   This function is copied into the page before any of our code runs. It freezes the
   clock at Friday January 15, 2027, 11am in Colorado, and answers every request with
   made-up but realistic data. It must not use anything from outside itself. */
export function fakeInternet() {
  const NOW = Date.parse('2027-01-15T18:00:00Z');
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [NOW]));
    }
    static now() {
      return NOW;
    }
  };
  const dayAt = n => new RealDate(Date.UTC(2027, 0, 15 + n)).toISOString().slice(0, 10);
  const list = (url, key) => url.searchParams.get(key).split(',');

  // Ten days of hourly weather. Higher is colder and windier, afternoons are warmer.
  function hourly(lat, meters) {
    const h = {
      time: [],
      temperature_2m: [],
      wind_speed_10m: [],
      wind_gusts_10m: [],
      snowfall: [],
      rain: [],
      weather_code: [],
    };
    for (let i = 0; i < 240; i++) {
      const hour = i % 24;
      const wind = 4 + (meters - 2400) / 150 + (lat % 1) * 4;
      h.time.push(`${dayAt(Math.floor(i / 24) - 3)}T${String(hour).padStart(2, '0')}:00`);
      h.temperature_2m.push(34 - (meters - 2400) / 90 + 8 * Math.sin(((hour - 9) / 24) * 2 * Math.PI) - i / 40);
      h.wind_speed_10m.push(wind);
      h.wind_gusts_10m.push(wind * 1.8);
      h.snowfall.push(i > 100 && i < 110 ? 0.3 + (lat % 1) / 5 : 0);
      h.rain.push(0);
      h.weather_code.push(i % 48 > 24 ? 3 : 0);
    }
    return h;
  }

  function forecast(url) {
    const lats = list(url, 'latitude').map(Number);
    const meters = list(url, 'elevation').map(Number);
    if (url.searchParams.has('daily'))
      return lats.map(lat => ({
        daily: { time: [], snowfall_sum_a: Array(7).fill(lat % 1), snowfall_sum_b: Array(7).fill(1.5) },
      }));
    return lats.map((lat, i) => ({ hourly: hourly(lat, meters[i]) }));
  }

  // Each station gains a little water every day. The amount depends on its number.
  function stations(url) {
    return list(url, 'stationTriplets').map(id => {
      const gain = (parseInt(id) % 4) / 10;
      const days = [-7, -6, -5, -4, -3, -2, -1, 0];
      const values = f => days.map((n, i) => ({ date: dayAt(n), ...f(i) }));
      return {
        stationTriplet: id,
        data: [
          { stationElement: { elementCode: 'WTEQ' }, values: values(i => ({ value: 6 + i * gain, median: 8 })) },
          { stationElement: { elementCode: 'SNWD' }, values: values(i => ({ value: 30 + i * gain * 10, median: 40 })) },
        ],
      };
    });
  }

  const add = {};
  for (const [name, change] of [
    ['Winter Park', -2],
    ['Copper Mountain', 1],
    ['Steamboat', 0.5],
  ])
    for (const spot of ['village', 'mid', 'summit']) add[`${name}|CO|${spot}`] = Array(9).fill(change);
  const files = {
    'correction.json': {
      made: '2027-01-15T10:00-07:00',
      day: dayAt(1),
      add,
      give_or_take_f: { 1: { village: 6, mid: 4, summit: 3 }, 2: 5 },
    },
    'scores.json': {
      total: { days: 12, plain: 3.1, ours: 2.7, days_better: 9 },
      nws: { days: 5, theirs: 2.9, plain: 3.2, ours: 2.6 },
    },
    'status.json': {
      mountains: {
        'Copper Mountain|CO': {
          source: 'Copper Mountain',
          checked: '2027-01-15T10:30-07:00',
          lifts: { open: 20, total: 24 },
          runs: { open: 100, total: 157 },
          lift_list: [
            ['American Eagle', '', 'open'],
            ['Storm King', '', 'closed'],
          ],
          run_list: [
            ['Far East', 'most_difficult', 'open', ''],
            ['Oh No (U)', 'more_difficult', 'closed', ''],
            ['Oh No (L)', 'more_difficult', 'open', ''],
          ],
        },
      },
      snow: {
        'Copper Mountain|CO': {
          source: 'Copper Mountain',
          published: '2027-01-15 05:00',
          h24: 1,
          h48: 3,
          h72: 4,
          depth: 41,
        },
      },
    },
  };

  const real = globalThis.fetch;
  globalThis.fetch = async (address, options) => {
    const url = new URL(address, globalThis.location?.href || 'http://localhost/');
    const file = url.pathname.split('/').pop();
    let body;
    if (url.hostname === 'api.open-meteo.com') body = forecast(url);
    else if (url.hostname === 'wcc.sc.egov.usda.gov') body = stations(url);
    else if (files[file]) body = files[file];
    else if (url.hostname === 'localhost') return real(address, options);
    else throw new Error('Tests must not reach the real internet: ' + url);
    return { ok: true, status: 200, json: async () => structuredClone(body) };
  };
}
