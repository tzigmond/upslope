/* ---------------------------------------------------------------------------
   How it works: the live score. The rest of that page is written in index.html.
   ------------------------------------------------------------------------- */
function liveScore() {
  const t = SCORES?.total;
  $('live-score').textContent = !t
    ? 'The first scores show up here once the stations report. Every guess is saved the evening before, so it can’t be changed later.'
    : `So far: ${t.days} day${t.days === 1 ? '' : 's'}. The normal forecast was off by ${t.plain.toFixed(1)}°F on average, and ours by ${t.ours.toFixed(1)}°F. Ours was closer on ${t.days_better} of ${t.days}.${t.days < 20 ? ' That is too few days to judge by.' : ''}`;
}
