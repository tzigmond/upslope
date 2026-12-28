/* ---------------------------------------------------------------------------
   Map page: the ranked list beside the map. The map itself is in map.js.
   ------------------------------------------------------------------------- */
const keys = () =>
  el(
    'div',
    { className: 'keys' },
    el('span', {}, `Feels like, 9am to noon, °${S.unit}`),
    el('span', {}, 'Summit'),
    el('span', {}, 'Village'),
  );
function drawMap() {
  const words = $('find').value.trim().toLowerCase(),
    named = m => !words || m.name.toLowerCase().includes(words);
  const passOk = m => S.pass === 'all' || (S.pass === 'both' ? m.pass.length : m.pass.includes(S.pass));
  const favs = best(M.filter(m => S.fav.includes(keyOf(m)) && named(m)));
  // A search looks at every state, so you never miss one because of the filter.
  let rest = M.filter(
    m => !favs.includes(m) && named(m) && passOk(m) && (words || S.state === 'US' || m.st === S.state),
  );
  const small = rest.length <= 45;
  if (small) rest = best(rest);

  $('lead').replaceChildren(...headline());
  const out = trouble ? [retry()] : [];
  if (favs.length) out.push(el('h2', { className: 'group' }, 'Your favorites'), keys(), ...favs.map(item));
  if (rest.length) {
    if (favs.length) out.push(el('h2', { className: 'group' }, 'More mountains'));
    out.push(keys(), ...rest.map(item));
  }
  if (!favs.length && !rest.length)
    out.push(el('p', { className: 'note' }, 'No mountains match. Try another state or pass.'));
  $('list').replaceChildren(...out);

  watcher.disconnect();
  if (!trouble) {
    favs.forEach(want);
    if (small) rest.forEach(want);
    else
      $('list')
        .querySelectorAll('.item')
        .forEach(c => watcher.observe(c));
  }
}
