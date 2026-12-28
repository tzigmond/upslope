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
async function visit(hash = '', { width = 390, extra = '' } = {}) {
  const page = await chrome.page(width, 844, 1, width < 800);
  await page.cmd('Emulation.setTimezoneOverride', { timezoneId: 'America/Denver' });
  await page.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(${fakeInternet})();${extra}` });
  await page.cmd('Network.enable');
  await page.cmd('Network.setBlockedURLs', { urls: ['*unpkg.com*', '*fonts.googleapis.com*'] });
  await page.go(site.url + hash);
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
    await page.eval(`({ pick: document.querySelector('#lead h1').textContent, best: pick.name, why: document.querySelector('.why').textContent,
    rows: document.querySelectorAll('.all tbody tr').length, mountains: M.length, wide: document.documentElement.scrollWidth - innerWidth })`);
  assert.equal(seen.pick, seen.best);
  assert.match(seen.why, /^(Beats|Nearly tied with) /);
  assert.equal(seen.rows, seen.mountains);
  assert.equal(seen.wide, 0, 'the page scrolls sideways');
  noErrors();
});

test('every page and every mountain opens without an error', async () => {
  const page = await visit();
  const titles =
    await page.eval(`(async () => { const out = []; for (const x of ['map', 'mountains', 'how', ...M.map(m => linkOf(m).slice(1))]) {
    location.hash = x; await new Promise(r => setTimeout(r, 60)); out.push(document.querySelector(x === 'how' ? '#how-page h1' : '#lead h1')?.textContent); } return out })()`);
  assert.equal(titles.length, 12);
  assert.ok(titles.every(Boolean), 'a page has no heading: ' + titles);
  noErrors();
});

test('favorites move to the top and survive a reload', async () => {
  const page = await visit();
  await page.eval(
    "localStorage.clear(); [...document.querySelectorAll('.all tbody tr')].at(-1).querySelector('.star').click()",
  );
  const first = "document.querySelector('.all tbody th a').textContent";
  const name = await page.eval(first);
  await page.go(site.url + '?again');
  await page.until("location.search && typeof snowDone !== 'undefined' && snowDone");
  assert.equal(await page.eval(first), name);
  assert.equal(await page.eval('S.fav.length'), 1);
  await page.eval('localStorage.clear()');
});

test('if the weather service fails, people get a message and a way to try again', async () => {
  const page = await visit('', {
    extra:
      "const f = fetch; globalThis.fetch = (u, o) => String(u).includes('open-meteo') ? Promise.reject(new Error('down')) : f(u, o);",
  });
  assert.match(await page.eval("document.querySelector('#lead').innerText"), /didn’t load/);
  assert.equal(await page.eval("!!document.querySelector('.again')"), true);
});
