/* The pages search engines read are saved files. If someone edits the text or adds a
   mountain and forgets "npm run build", this fails. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { files } from '../tools/build_pages.mjs';

test('the saved pages are up to date', () => {
  for (const [file, text] of files)
    assert.ok(
      existsSync(file) && readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === text,
      `${file} is out of date. Run: npm run build`,
    );
});

test('every page has what search engines need, before any code runs', () => {
  for (const [file, html] of files.filter(f => f[0].endsWith('index.html'))) {
    const description = html.match(/name="description" content="([^"]*)"/)[1];
    assert.ok(
      description.length > 70 && description.length < 200,
      `${file}: description is ${description.length} letters`,
    );
    assert.equal((html.match(/<h1/g) || []).length, 1, `${file} needs one main heading`);
    assert.equal((html.match(/rel="canonical"/g) || []).length, 1, file);
    JSON.parse(html.match(/ld\+json">(.*?)<\/script>/)[1]);
    const picture = html.match(/og:image" content="[^"]*\/upslope\/([^"]*)"/)[1];
    assert.ok(existsSync(picture), `${file}: ${picture} is missing`);
    for (const [, link] of html.matchAll(/<a [^>]*href="(?!https?:)([^"]*)"/g))
      assert.ok(
        existsSync((link === './' ? '' : link) + 'index.html'),
        `${file} links to ${link}, which does not exist`,
      );
  }
});

test('every mountain has a trail map near where it should be', () => {
  for (const m of JSON.parse(readFileSync('mountains.json', 'utf8'))) {
    const file = `data/trails/${`${m.name} ${m.state}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    assert.ok(existsSync(file), `${file} is missing. Run: python tools/trails.py`);
    const { lifts, runs, places, edge } = JSON.parse(readFileSync(file, 'utf8'));
    assert.ok(edge.length && places.some(p => p[0] === 'base'), `${file}: run python tools/trail_places.py`);
    assert.ok(
      existsSync(file.replace('trails', 'forest').replace('json', 'webp')),
      `${file}: run python tools/forest.py`,
    );
    assert.ok(lifts.length > 1 && runs.length > 8, file);
    for (const [lon, lat] of [...lifts.map(l => l[1]), ...runs.map(r => r[2]), places.map(p => p.slice(2))].flat())
      assert.ok(Math.abs(lon - m.lon) < 0.1 && Math.abs(lat - m.lat) < 0.1, `${file} has a point far away`);
  }
});
