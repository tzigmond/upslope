/* Opens the real site in Chrome with a fake internet and checks what people see.
   If Chrome is somewhere unusual, set CHROME to its path. Run with: node --test */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { browser, serve } from '../tools/chrome.mjs';
import { fakeInternet } from './fake-internet.mjs';

let site, chrome;
before(async () => {
  site = await serve(8130);
  chrome = await browser();
});
after(async () => {
  await chrome?.close();
  site?.stop();
});

/* Opens one page. The map library is blocked, which also proves the site works without it. */
async function visit(path = '', { width = 390, extra = '' } = {}) {
  const page = await chrome.page(width, 844, 1, width < 800);
  await page.cmd('Emulation.setTimezoneOverride', { timezoneId: 'America/Denver' });
  await page.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeInternet})();${extra}` });
  await page.cmd('Network.enable');
  await page.cmd('Network.setBlockedURLs', { urls: ['*unpkg.com*', '*fonts.googleapis.com*'] });
  await page.go(site.url + path);
  const ready = await page.until(
    "typeof snowDone !== 'undefined' && (snowDone || trouble) && !!document.querySelector('#lead').innerText",
    10000,
  );
  assert.ok(ready >= 0, 'the page never finished loading');
  return page;
}
const noErrors = () =>
  assert.deepEqual(
    chrome.logs.filter(l => !l.includes('Map unavailable')),
    [],
  );

test('home shows a pick, its reason, and all the mountains', async () => {
  const page = await visit();
  const seen =
    await page.eval(`({ pick: document.querySelector('#lead h1 a').textContent, best: pick.name, why: document.querySelector('.why').textContent,
    rows: document.querySelectorAll('.all tbody tr:not(.rest)').length, mountains: M.length, wide: document.documentElement.scrollWidth - innerWidth })`);
  assert.equal(seen.pick, seen.best);
  assert.match(seen.why, /^(Beats|Nearly tied with) /);
  assert.equal(seen.rows, seen.mountains);
  assert.equal(seen.wide, 0, 'the page scrolls sideways');
  noErrors();
});

test('every page and every mountain has its own address, title and heading', async () => {
  const page = await visit();
  const paths = await page.eval('[...Object.values(PATHS), ...M.map(pathOf)]');
  const seen = [];
  for (const path of paths) {
    await page.go(site.url + path);
    await page.until(
      `location.pathname === '/${path}' && typeof M !== 'undefined' && M.length && !!document.querySelector('.now, .tile, .cams, #how-page h1, .plot svg')`,
      8000,
    );
    seen.push(
      await page.eval(`({ title: document.title, address: document.querySelector('link[rel=canonical]').href,
      headings: [...document.querySelectorAll('h1')].filter(h => h.offsetParent).length, words: document.body.innerText.split(/\\s+/).length })`),
    );
  }
  assert.equal(new Set(seen.map(s => s.title)).size, paths.length, 'two pages share a title');
  seen.forEach((s, i) => {
    assert.ok(s.address.endsWith('/upslope/' + paths[i]), s.address);
    assert.equal(s.headings, 1, paths[i] + ' needs exactly one main heading');
    assert.ok(s.words > 100, paths[i] + ' has almost no text');
  });
  noErrors();
});

test('links move between pages without reloading, and the back button works', async () => {
  const page = await visit('mountains/');
  await page.eval("window.same = true; document.querySelector('.tile a').click()");
  assert.equal(await page.eval('same && location.pathname'), '/mountains/arapahoe-basin-co/');
  assert.match(await page.eval('document.title'), /^Arapahoe Basin weather/);
  await page.eval('history.back()');
  assert.ok((await page.until("same && location.pathname === '/mountains/' && view === 'mountains'", 3000)) >= 0);
});

test('links from before the pages had addresses still work', async () => {
  const page = await visit('#eldora-co');
  assert.equal(await page.eval('location.pathname + open.name'), '/mountains/eldora-co/Eldora');
});

test('tapping a mountain shows the rest, and favorites move up and survive a reload', async () => {
  const page = await visit();
  const names = "[...document.querySelectorAll('.all .more')].map(b => b.querySelector('span').firstChild.data)";
  const before = await page.eval(names);
  assert.equal(await page.eval("document.querySelectorAll('.all .rest:not([hidden])').length"), 0);
  await page.eval("[...document.querySelectorAll('.all .more')].at(-1).click()");
  const rest = await page.eval("document.querySelector('.all .rest:not([hidden])').innerText");
  assert.match(rest, /Gusts up top[\s\S]*Snowpack[\s\S]*Open Wolf Creek/);
  await page.eval("document.querySelector('.all .rest:not([hidden]) .star').click()");
  assert.equal((await page.eval(names))[0], before.at(-1));
  await page.go(site.url + '?again');
  await page.until("location.search && typeof snowDone !== 'undefined' && snowDone");
  assert.equal((await page.eval(names))[0], before.at(-1));
  assert.equal(await page.eval('S.fav.length'), 1);
  await page.eval('localStorage.clear()');
});

test('the headline and the table never disagree about new snow', async () => {
  const page = await visit();
  const [words, cell] = await page.eval(
    '[document.querySelector(\'#lead\').innerText, document.querySelector(`tr[data-id="${pick.id}"] .c-last`).textContent]',
  );
  assert.ok(words.includes(`About ${cell.slice(1)} of snow in 3 days`), `${cell} is not in: ${words}`);
});

test('if the weather service fails, people get a message and a way to try again', async () => {
  // Nothing saved from an earlier visit.
  await (await visit()).eval("caches.delete('upslope-forecast')");
  const page = await visit('', {
    extra:
      "const f = fetch; globalThis.fetch = (u, o) => String(u).includes('open-meteo') ? Promise.reject(new Error('down')) : f(u, o);",
  });
  assert.match(await page.eval("document.querySelector('#lead').innerText"), /didn’t load/);
  assert.equal(await page.eval("!!document.querySelector('.again')"), true);
});

test('the webcams page links to every camera in a new tab, and a pass narrows the list', async () => {
  const home = await visit(),
    page = await visit();
  await page.eval("document.querySelector('#menu [data-to=webcams]').click()");
  const [links, cams, safe] = await page.eval(
    "[document.querySelectorAll('.cams a').length, M.filter(m => m.cams).length, [...document.querySelectorAll('.cams a')].every(a => a.target === '_blank' && a.href.startsWith('https:'))]",
  );
  assert.equal(links, cams + 1); // and the state's road cameras
  assert.ok(safe);
  assert.match(await home.eval("document.querySelector('.week').innerText"), /Best day this week[\s\S]+ at /);
  await home.eval("document.querySelector('#passes [data-p=epic]').click()");
  assert.equal(
    await home.eval(
      '[pick, ...M.filter(m => document.querySelector(`tr[data-id="${m.id}"]`))].every(m => m.pass.includes(\'epic\'))',
    ),
    true,
  );
  await home.eval('localStorage.clear()');
  noErrors();
});

test('the packing list saves ticks and own items, and a friend gets the same list', async () => {
  const page = await visit('mountains/copper-mountain-co/');
  const texts = "[...document.querySelectorAll('.pack li')].map(x => x.innerText.replace(/\\W+$/, ''))";
  await page.eval(`document.querySelector('.pack summary').click()`);
  await page.eval(`document.querySelectorAll('.pack [type=checkbox]')[1].click();
    document.querySelector('.pack form input').value = 'Lucky hat'; document.querySelector('.pack form button').click()`);
  const mine = await page.eval(texts);
  assert.ok(mine.includes('Lucky hat') && mine.includes('Helmet'));
  // New weather numbers redraw the page. The list must stay open and keep what is typed.
  assert.equal(
    await page.eval(
      "document.querySelector('.pack form input').value = 'half typ'; draw(); document.querySelector('.pack').open && document.querySelector('.pack form input').value",
    ),
    'half typ',
  );
  await page.go(site.url + 'mountains/copper-mountain-co/?again');
  await page.until("location.search && !!document.querySelector('.pack')");
  assert.match(await page.eval("document.querySelector('.pack summary').textContent"), /: 1 of /);
  const link = await page.eval("packLink('2027-01-17', packCodes(open, skiDay(open, 1)), ['Lucky hat'])");
  await page.eval('localStorage.clear()');

  const friend = await visit('mountains/copper-mountain-co/' + link);
  await friend.until("!!document.querySelector('.pack')");
  assert.deepEqual(await friend.eval(texts), mine);
  assert.equal(await friend.eval('day'), 2);
  assert.match(
    await friend.eval("document.querySelector('.from-friend').textContent"),
    /A friend shared this list, for Sunday, Jan 17/,
  );
  await friend.eval('localStorage.clear()');
  noErrors();
});

test('without signal, the last forecast is shown and says when it was saved', async () => {
  const first = await visit();
  assert.ok(
    (await first.until(
      "caches.open('upslope-forecast').then(b => b.keys()).then(k => (globalThis.n = k.length)), globalThis.n >= 24",
    )) >= 0,
  );
  const offline =
    "const f = fetch; globalThis.fetch = (u, o) => /open-meteo|usda/.test(u) ? Promise.reject(new Error('down')) : f(u, o);";
  for (const path of ['', 'mountains/vail-co/']) {
    const page = await visit(path, { extra: offline });
    assert.match(await page.eval("document.querySelector('#saved').innerText"), /No connection.*saved/);
    assert.match(
      await page.eval("document.querySelector('#list').innerText + document.querySelector('#lead').innerText"),
      /°/,
    );
  }
  assert.equal(await first.eval("document.querySelector('#saved').hidden"), true);
});

test('the label under the mouse says what a run is and whether it is open', async () => {
  const page = await visit('mountains/copper-mountain-co/');
  await page.until("typeof trailPanel === 'function'");
  // No map is drawn in the tests, so stand in for the few parts of it the label uses.
  const said = await page.eval(`fetch('data/trails/copper-mountain-co.json').then(r => r.json()).then(t => {
    map = { getCanvas: () => document.body, getContainer: () => document.body, getLayer: () => null };
    const find = name => trailShapes(open, t).features.find(f => f.properties.name.startsWith(name)).properties,
      label = () => document.querySelector('#trail-hover')?.innerText;
    const out = {};
    showHover(find('American Eagle'), { x: 10, y: 10 });
    out.lift = label();
    showHover(find('Storm King'), { x: 20, y: 10 });
    out.closed = label();
    out.count = document.querySelectorAll('#trail-hover').length;
    showHover(null);
    out.gone = label();
    map = null;
    return out;
  })`);
  assert.match(said.lift, /American Eagle[\s\S]*Lift[\s\S]*Open/);
  assert.match(said.closed, /Storm King[\s\S]*Closed/);
  assert.equal(said.count, 1);
  assert.equal(said.gone, undefined);
  noErrors();
});

test('one trail map can be worked out as a short list of pieces, and saving says when it is done', async () => {
  const page = await visit('mountains/copper-mountain-co/');
  await page.until("typeof tilesFor === 'function'");
  const got = await page.eval(`fetch('data/trails/copper-mountain-co.json').then(r => r.json()).then(async t => {
    trailData = trailShapes(open, t);
    const tiles = tilesFor(t), words = () => document.querySelector('#keep').innerText;
    // Stand in for the map services, which tests must not reach.
    const list = piecesFor, real = fetch;
    piecesFor = async () => ['https://example.test/a', 'https://example.test/b'];
    globalThis.fetch = async (u, o) => (String(u).includes('example.test') ? new Response(u.endsWith('b') && broken ? null : 'x', { status: u.endsWith('b') && broken ? 500 : 200 }) : real(u, o));
    let broken = true;
    trailPanel();
    await saveMaps([open]);
    const out = { tiles, once: new Set(tiles).size, failed: words() };
    broken = false;
    await saveMaps([open]);
    out.saved = words();
    out.facts = document.querySelector('.facts').innerText;
    piecesFor = list;
    globalThis.fetch = real;
    await caches.delete('upslope-trails-1');
    return out;
  })`);
  assert.ok(got.tiles.includes('12/840/1558'), 'the tile Copper is in');
  assert.ok(got.once === got.tiles.length && got.once < 80, `${got.once} tiles`);
  assert.match(got.failed, /could not be saved/); // half a map is never called saved
  assert.match(got.saved, /This map is saved/);
  assert.match(got.facts, /20\/24[\s\S]*100\/157[\s\S]*1"[\s\S]*41"/);
});

test('the trail list finds runs and lifts, and its switch hides what is closed', async () => {
  const page = await visit('mountains/copper-mountain-co/');
  await page.until("typeof trailPanel === 'function'");
  const names = await page.eval(`fetch('data/trails/copper-mountain-co.json').then(r => r.json()).then(t => {
    trailData = trailShapes(open, t);
    trailPanel();
    const list = () => document.querySelector('#trail-list').innerText,
      press = n => document.querySelectorAll('.two button')[n].click(),
      out = { open: list() };
    press(1);
    out.all = list();
    press(0);
    Object.assign(document.querySelector('#trail-find'), { value: 'storm' }).oninput();
    out.found = list();
    return out;
  })`);
  assert.match(names.open, /American Eagle/);
  assert.doesNotMatch(names.open, /Storm King/);
  assert.match(names.all, /Storm King/);
  assert.match(names.found, /Storm King\s+Closed/); // searching finds closed things too, and says so
  noErrors();
});
