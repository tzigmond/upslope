/* ---------------------------------------------------------------------------
   Mountains: a picture of each one, A to Z.
   ------------------------------------------------------------------------- */
function drawMountains() {
  $('lead').replaceChildren(
    el('h1', { tabIndex: -1 }, 'Mountains'),
    el('p', {}, `How each one will feel at 9am ${when()}, from A to Z.`),
  );
  $('list').replaceChildren(
    ...(trouble ? [el('p', { className: 'note warn' }, trouble), retry()] : []),
    el(
      'div',
      { className: 'gallery' },
      ...[...M]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(m => {
          const d = skiDay(m, day),
            img = el('img', { src: picture(m), alt: describe(m), loading: 'lazy', onerror: () => img.remove() });
          return el(
            'article',
            { className: 'tile' },
            el('a', { href: pathOf(m) }, img, el('h2', {}, m.name)),
            star(m),
            el('p', {}, d ? `Summit ${degU(d.top[1].f)}, village ${degU(d.base[1].f)}` : 'Loading…'),
            el(
              'small',
              {},
              `${m.base.toLocaleString()} to ${m.top.toLocaleString()} ft, a ${(m.top - m.base).toLocaleString()} ft rise`,
            ),
          );
        }),
    ),
    el('p', { className: 'soft fine pad' }, 'Pictures: ' + MAP_CONFIG.credit),
  );
  load(M);
}
