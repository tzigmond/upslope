/* ---------------------------------------------------------------------------
   The packing list on a mountain's page: basics, plus what this mountain, this day
   and this forecast call for. It is saved on this device only. A share link carries
   the list itself, after a #, a part of the address that browsers never send to any
   website. So nobody needs an account, and we never see anyone's list.
   ------------------------------------------------------------------------- */

/* Every item we can suggest, by a short code. Codes go into share links, so never
   reuse or rename one, or old links would show the wrong thing. */
const ITEMS = {
  pass: 'Pass or lift ticket',
  helmet: 'Helmet',
  boots: 'Boots',
  skis: 'Skis and poles, or board',
  socks: 'Ski socks',
  ...Object.fromEntries(TOPS.map((t, i) => ['top' + i, t])),
  ...Object.fromEntries(LEGS.map((t, i) => ['legs' + i, t])),
  ...Object.fromEntries(HANDS.map((t, i) => ['hands' + i, t])),
  dark: 'Goggles, dark lens',
  low: 'Goggles, low-light lens',
  sun: 'Sunscreen and lip balm',
  rain: 'Waterproof everything: rain is possible',
  spare: 'Spare gloves, because snow soaks through',
  room: 'A small pack, to stash a layer when it warms up',
  phone: 'Charged phone, kept in an inside pocket',
  water: 'Water and snacks',
  car: 'Snow brush, and tires or chains ready for snow',
  dry: 'Dry clothes for the drive home',
};

/* The codes for one mountain on one day. */
function packCodes(m, d) {
  const w = wear(d),
    snowy = d.fresh + d.falling >= 4 || d.falling >= 1;
  return [
    'pass',
    'helmet',
    'boots',
    'skis',
    'socks',
    'top' + w.tier,
    'legs' + w.tier,
    'hands' + w.tier,
    w.dim ? 'low' : 'dark',
    ...(w.dim ? [] : ['sun']),
    ...(d.rain > 0.02 ? ['rain'] : []),
    ...(snowy ? ['spare'] : []),
    ...(w.room ? ['room'] : []),
    'phone',
    'water',
    ...(snowy ? ['car'] : []),
    ...(m.drive[S.from] >= 60 ? ['dry'] : []),
  ];
}

/* ---------- Share links ----------
   Such as #pack=2027-01-16.helmet.boots.top2._Extra%20batteries
   Our items travel as codes. Someone's own items start with _ and carry their words. */
const LONGEST = 60, // letters in one item
  MOST = 30; // own items in one list
const packLink = (date, codes, own) =>
  '#pack=' + [date, ...codes, ...own.map(t => '_' + encodeURIComponent(t).replaceAll('.', '%2E'))].join('.');
// Anyone can write a link, so nothing in it is trusted: unknown codes are dropped, words
// are shortened, and they are only ever shown as plain text.
function readPackLink(hash) {
  const [date, ...rest] = (hash.match(/^#pack=(.*)$/)?.[1] || '').split('.');
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || isNaN(Date.parse(date))) return null;
  const words = t => {
    try {
      return decodeURIComponent(t.slice(1)).trim().slice(0, LONGEST);
    } catch {
      return '';
    }
  };
  const codes = [...new Set(rest.filter(c => Object.hasOwn(ITEMS, c)))],
    own = [...new Set(rest.filter(c => c[0] === '_').map(words))].filter(Boolean).slice(0, MOST);
  return codes.length || own.length ? { date, codes, own } : null;
}

/* ---------- Saved lists ----------
   One per mountain and date: the boxes that are ticked, someone's own items, and the
   codes if it came from a friend. A friend's list stays exactly as they sent it. */
const PACK_KEY = 'Upslope-packing';
let packs = {};
try {
  packs = JSON.parse(localStorage[PACK_KEY] || '{}');
} catch {}
const packAt = (m, date) => (packs[slugOf(m) + '|' + date] ??= { done: [], own: [] });
function savePacks() {
  // Lists from more than two weeks ago, and ones nobody touched, are dropped.
  const old = addDays(new Date(Date.now()).toISOString().slice(0, 10), -14);
  for (const [k, p] of Object.entries(packs))
    if (k.split('|')[1] < old || !(p.done.length || p.own.length || p.shared)) delete packs[k];
  try {
    localStorage[PACK_KEY] = JSON.stringify(packs);
  } catch {}
}

/* A shared link was opened: keep the list, and show its day if we still have a forecast. */
let sharedDate = null; // set when the shared day is not one of the 7 on screen
function takeSharedPack() {
  const got = open && readPackLink(location.hash);
  if (!got) return;
  history.replaceState(null, '', location.href.split('#')[0]);
  const p = packAt(open, got.date);
  p.shared = got.codes;
  p.own = [...new Set([...got.own, ...p.own])].slice(0, MOST);
  savePacks();
  const today = new Date(Date.now()).toLocaleDateString('sv', { timeZone: 'America/Denver' }),
    ahead = Math.round((Date.parse(got.date) - Date.parse(today)) / 864e5);
  if (ahead >= 0 && ahead < 7) day = ahead;
  else sharedDate = got.date;
  packOpen = true;
}

/* ---------- On the page ----------
   The page is redrawn whenever new numbers arrive. The list is kept and put back, so
   nothing half typed is lost and it stays open. */
let packBox = null,
  packOpen = false;
function packing(m, d) {
  const date = sharedDate || m.wx[1].time[(PAST + day) * 24].slice(0, 10),
    saved = () => packAt(m, date);
  const codes = () => saved().shared || packCodes(m, d);
  const mark = JSON.stringify([m.name, date, codes(), S.unit]);
  if (packBox?.mark === mark) return packBox;

  const count = el('summary', {}),
    list = el('ul', {}),
    note = el('small', { className: 'from-friend' });
  const tally = () => {
    const all = [...codes(), ...saved().own.map(t => '_' + t)];
    count.textContent = `Packing list: ${all.filter(c => saved().done.includes(c)).length} of ${all.length} packed`;
  };
  const row = (code, text) => {
    const tick = el('input', { type: 'checkbox', checked: saved().done.includes(code) });
    tick.onchange = () => {
      const p = saved();
      p.done = tick.checked ? [...p.done, code] : p.done.filter(c => c !== code);
      savePacks();
      tally();
    };
    const li = el('li', {}, el('label', {}, tick, el('span', {}, text)));
    if (code[0] === '_')
      li.append(
        el('button', {
          className: 'drop',
          ariaLabel: 'Remove ' + text,
          textContent: '×',
          onclick: () => {
            const p = saved();
            p.own = p.own.filter(t => t !== text);
            p.done = p.done.filter(c => c !== code);
            savePacks();
            fill();
          },
        }),
      );
    return li;
  };
  const fill = () => {
    list.replaceChildren(...codes().map(c => row(c, ITEMS[c])), ...saved().own.map(t => row('_' + t, t)));
    const on = new Date(date + 'T12:00').toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
    note.replaceChildren(
      ...(saved().shared
        ? [
            `A friend shared this list, for ${on}. `,
            el('button', {
              textContent: 'Use my own instead',
              onclick: () => {
                delete saved().shared;
                sharedDate = null;
                savePacks();
                draw();
              },
            }),
          ]
        : [`For ${on}, from this forecast. Saved on this device only.`]),
    );
    tally();
  };

  const input = el('input', {
    type: 'text',
    maxLength: LONGEST,
    placeholder: 'Add your own',
    ariaLabel: 'Add your own item',
  });
  const form = el('form', {}, input, el('button', { textContent: 'Add' }));
  form.onsubmit = e => {
    e.preventDefault();
    const text = input.value.trim(),
      p = saved();
    if (text && !p.own.includes(text) && p.own.length < MOST) p.own.push(text);
    input.value = '';
    savePacks();
    fill();
  };
  const share = el('button', { className: 'share', textContent: 'Share this list' });
  share.onclick = async () => {
    const url = ROOT + pathOf(m) + packLink(date, codes(), saved().own);
    try {
      // Phones have a share sheet. Computers get the link copied instead.
      if (navigator.share && phoneSize()) return await navigator.share({ title: `Packing list for ${m.name}`, url });
      await navigator.clipboard.writeText(url);
      share.textContent = 'Link copied';
    } catch (e) {
      if (e.name === 'AbortError') return; // they closed the share sheet
      share.replaceWith(
        el('input', {
          type: 'text',
          readOnly: true,
          value: url,
          ariaLabel: 'Link to this list',
          onfocus: e => e.target.select(),
        }),
      );
    }
    setTimeout(() => (share.textContent = 'Share this list'), 2500);
  };

  packBox = el('details', { className: 'pack', open: packOpen }, count, note, list, form, share);
  packBox.ontoggle = () => (packOpen = packBox.isConnected ? packBox.open : packOpen);
  packBox.mark = mark;
  fill();
  return packBox;
}
