/* Lists every lift and run whose name we could not match between a resort's report and
   OpenStreetMap, using the same matching the website uses.

       node tools/trail_names.mjs

   Reads live/status.json, or the newest one from the data branch, and writes
   data/trails/names-to-check.md. A run on that list is still on the map, but it says
   "The resort does not list its status" instead of guessing. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const site = vm.createContext({ document: {}, addEventListener() {}, cap: s => s });
vm.runInContext(read('pages/text.js') + read('pages/trails.js'), site);
const { nameKey, liftKey, slugOf } = vm.runInContext('({ nameKey, liftKey, slugOf })', site);
const status = JSON.parse(
  existsSync(new URL('../live/status.json', import.meta.url))
    ? read('live/status.json')
    : execFileSync('git', ['show', 'origin/data:status.json'], { encoding: 'utf8' }),
).mountains;

const out = [
  '# Lift and run names to check',
  '',
  'Made by `node tools/trail_names.mjs`. These names did not match between the resort’s report and OpenStreetMap, so the map shows no status for them. Nothing is guessed.',
];
for (const m of JSON.parse(read('mountains.json')).filter(m => status[`${m.name}|${m.state}`])) {
  const s = status[`${m.name}|${m.state}`],
    map = JSON.parse(read(`data/trails/${slugOf({ name: m.name, st: m.state })}.json`));
  for (const [what, theirs, ours] of [
    ['lifts', s.lift_list, map.lifts],
    ['runs', s.run_list, map.runs],
  ]) {
    const key = what === 'lifts' ? liftKey : nameKey;
    const missing = (a, b) => {
      const keys = new Set(b.map(x => key(x[0]).key));
      return [...new Set(a.map(x => x[0]))].filter(n => !keys.has(key(n).key)).sort();
    };
    const names = a => (a.length ? a.map(n => '- ' + (n || '(no name)')).join('\n') : 'None.');
    const a = missing(theirs, ours),
      b = missing(ours, theirs);
    console.log(`${m.name}: ${theirs.length - a.length} of ${theirs.length} ${what} matched`);
    out.push(
      '',
      `## ${m.name} ${what}`,
      '',
      `Reported by the resort, not on the map (${a.length}):`,
      '',
      names(a),
      '',
      `On the map, not in the resort’s report (${b.length}):`,
      '',
      names(b),
    );
  }
}
writeFileSync(new URL('../data/trails/names-to-check.md', import.meta.url), out.join('\n') + '\n');
