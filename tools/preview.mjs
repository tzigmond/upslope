/* Makes the pictures people see when a link is shared: img/preview/home.jpg and one per
   mountain. The logo in them is copied from the header in index.html.
   Run again after adding a mountain, or if the name or look changes:  node tools/preview.mjs
   They show no temperatures, because apps keep old copies for weeks. Needs Chrome. */
import { browser, serve } from './chrome.mjs';
import { mkdirSync } from 'node:fs';
mkdirSync('img/preview', { recursive: true });
const site = await serve(8125);
try {
  const b = await browser();
  const p = await b.page(1200, 630);
  await p.go(site.url + 'how-it-works/'); // only for its fonts, colors, names and credits
  await p.until("typeof NAMES !== 'undefined' && M.length");
  await p.eval(`(async () => {
    const box = document.createElement('div');
    box.innerHTML = '<img><h1></h1><p>What will tomorrow feel like up there?</p><b></b><small></small>';
    box.append(document.querySelector('.brand svg').cloneNode(true));
    box.querySelector('small').textContent = MAP_CONFIG.credit;
    const style = document.createElement('style');
    style.textContent = \`body{margin:0}#preview{position:fixed;inset:0;overflow:hidden;color:#fff;background:#131838}
      #preview img{position:absolute;width:100%;height:100%;object-fit:cover}
      #preview::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,#131838f2 5%,#13183899 50%,#13183800 80%)}
      #preview :is(h1,p,b,small){position:absolute;z-index:1;margin:0;color:#fff}
      #preview h1{left:70px;bottom:325px;width:760px;font-size:100px;font-weight:800;letter-spacing:-.04em;line-height:1}
      #preview p{left:74px;top:330px;width:520px;font-size:42px;font-weight:600;line-height:1.2;color:#ffc4b0}
      #preview svg{position:absolute;z-index:1;left:74px;top:46px;height:52px;aspect-ratio:234/196}
      #preview.home svg{top:66px;height:120px}
      #preview b{left:150px;top:52px;font-size:34px;font-weight:700}
      #preview small{right:16px;bottom:12px;font-size:16px}\`;
    box.id = 'preview';
    document.head.append(style);
    document.body.replaceChildren(box);
  })()`);
  const shots = await p.eval("['home', ...M.map(slugOf)]");
  for (const name of shots) {
    await p.eval(`(async () => {
      const m = M.find(m => slugOf(m) === '${name}'), box = document.getElementById('preview'), img = box.querySelector('img');
      box.querySelector('h1').textContent = m ? m.name : NAMES.full;
      box.className = m ? '' : 'home'; // Home has no small name, so its symbol is bigger
      box.querySelector('b').textContent = m ? NAMES.full : '';
      img.src = picture(m || M.find(m => m.name === 'Winter Park'));
      await img.decode();
      await document.fonts.ready;
    })()`);
    await new Promise(r => setTimeout(r, 150));
    await p.shot(`img/preview/${name}.jpg`, { format: 'jpeg', quality: 80 });
  }
  await b.close();
  console.log('Made', shots.length, 'pictures');
} finally {
  site.stop();
}
process.exit(0);
