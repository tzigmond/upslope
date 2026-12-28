/* ---------------------------------------------------------------------------
   Webcams: links to each resort's own camera page. We only link. Copying or framing
   someone else's pictures would need their permission, and would slow this page down.
   The addresses are "webcams" in mountains.json.
   ------------------------------------------------------------------------- */
function drawWebcams() {
  const fav = m => S.fav.includes(keyOf(m));
  $('lead').replaceChildren(
    el('h1', { tabIndex: -1 }, 'Webcams'),
    el('p', {}, 'See the mountain right now. Each link opens the resort’s own cameras.'),
  );
  // Built from the same text the saved page has, so the two can't disagree.
  $('list').innerHTML = camsHtml([...M].sort((a, b) => fav(b) - fav(a) || a.name.localeCompare(b.name)));
}
