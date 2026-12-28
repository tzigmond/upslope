/* ---------------------------------------------------------------------------
   How it works: the live score. The rest of that page is written in index.html.
   ------------------------------------------------------------------------- */
function liveScore() {
  const t = SCORES?.total;
  $('live-score').textContent = !t
    ? 'The first scores show up here once the stations report. Every guess is saved the evening before, so it can’t be changed later.'
    : `So far: ${t.days} day${t.days === 1 ? '' : 's'}. The normal forecast was off by ${t.plain.toFixed(1)}°F on average, and ours by ${t.ours.toFixed(1)}°F. Ours was closer on ${t.days_better} of ${t.days}.${t.days < 20 ? ' That is too few days to judge by.' : ''}`;
  // The National Weather Service is compared on the same hours as ours, adjusted for height.
  const n = SCORES?.nws;
  if (n)
    $('live-score').textContent +=
      ` On the ${n.days} day${n.days === 1 ? '' : 's'} we also saved the National Weather Service forecast, it was off by ${n.theirs.toFixed(1)}°F and ours by ${n.ours.toFixed(1)}°F.`;
}
